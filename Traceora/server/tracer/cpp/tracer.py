
import json
import os
import re
import subprocess
import sys
import tempfile

MAX_EVENTS = 500
MAX_CODE_LENGTH = 50000
MAX_INPUT_LENGTH = 20000
MAX_OUTPUT_CHARS = 10000
COMPILE_TIMEOUT = 20
DEBUG_TIMEOUT = 15


def make_result(
    status="success",
    events=None,
    truncated=False,
    output="",
    error_output="",
    error=None
):
    events = events or []

    return {
        "status": status,
        "events": events,
        "eventCount": len(events),
        "truncated": truncated,
        "output": output[:MAX_OUTPUT_CHARS],
        "errorOutput": error_output[:MAX_OUTPUT_CHARS],
        "outputTruncated": (
            len(output) > MAX_OUTPUT_CHARS
            or len(error_output) > MAX_OUTPUT_CHARS
        ),
        "error": error
    }


def create_gdb_script(
    script_path,
    source_path,
    input_path,
    output_path,
    events_path
):
    gdb_python = r'''
import gdb
import json
import os
import re

MAX_EVENTS = __MAX_EVENTS__
SOURCE_PATH = __SOURCE_PATH__
INPUT_PATH = __INPUT_PATH__
OUTPUT_PATH = __OUTPUT_PATH__
EVENTS_PATH = __EVENTS_PATH__

events = []
truncated = False
previous_signature = None
previous_location = None
steps = 0
MAX_STEPS = 5000


with open(SOURCE_PATH, "r") as source_file:
    source_lines = source_file.readlines()


# Find simple local variable declarations.
declarations = {}

declaration_pattern = re.compile(
    r'\b(?:int|long|short|float|double|char|bool|auto|string|std::string)'
    r'\s+(\w+)'
)

for line_number, source in enumerate(source_lines, 1):
    match = declaration_pattern.search(source)

    if match:
        declarations[match.group(1)] = line_number


def is_user_frame(frame):
    try:
        sal = frame.find_sal()

        if sal is None or sal.symtab is None:
            return False

        return (
            os.path.realpath(sal.symtab.fullname())
            == os.path.realpath(SOURCE_PATH)
        )
    except Exception:
        return False


def get_user_stack():
    frames = []
    frame = gdb.newest_frame()

    while frame is not None:
        if is_user_frame(frame):
            frames.append(frame)

        try:
            frame = frame.older()
        except Exception:
            break

    return frames


def get_snapshot(frame):
    try:
        sal = frame.find_sal()

        if sal is None or sal.symtab is None:
            return None

        if not is_user_frame(frame):
            return None

        line = sal.line

        if line < 1 or line > len(source_lines):
            return None

        source = source_lines[line - 1].strip()

        if not source:
            return None

        variables = {}

        block = frame.block()

        while block is not None:
            for symbol in block:
                try:
                    if not (
                        symbol.is_variable
                        or symbol.is_argument
                    ):
                        continue

                    name = symbol.name

                    if not name or name in variables:
                        continue

                    # Function arguments are already initialized.
                    if symbol.is_argument:
                        pass

                    # Local variables must be declared before
                    # the currently executing source line.
                    elif declarations.get(name, 999999) >= line:
                        continue

                    try:
                        value = frame.read_var(name)
                        variables[name] = str(value)[:200]
                    except Exception:
                        pass

                except Exception:
                    continue

            try:
                block = block.superblock
            except Exception:
                break

        return {
            "line": line,
            "function": frame.name() or "unknown",
            "source": source,
            "variables": variables
        }

    except Exception:
        return None


def add_event(event_type, frame, signature):
    global truncated, previous_location

    if len(events) >= MAX_EVENTS:
        truncated = True
        return

    snapshot = get_snapshot(frame)

    if snapshot is None:
        return

    location = (
        tuple(signature),
        snapshot["line"]
    )

    # Prevent consecutive duplicate events.
    if location == previous_location:
        return

    previous_location = location

    events.append({
        "step": len(events) + 1,
        "type": event_type,
        "line": snapshot["line"],
        "function": snapshot["function"],
        "source": snapshot["source"],
        "variables": snapshot["variables"]
    })


gdb.execute("set pagination off")
gdb.execute("set confirm off")
gdb.execute("set print elements 50")
gdb.execute("set step-mode on")
gdb.execute("set disable-randomization off")

# Start the program only once.
gdb.execute("tbreak main")
gdb.execute(
    "run < " + INPUT_PATH + " > " + OUTPUT_PATH,
    to_string=True
)


while steps < MAX_STEPS and len(events) < MAX_EVENTS:

    steps += 1

    try:
        stack = get_user_stack()

        if not stack:
            break

        current_frame = stack[0]

        signature = tuple(
            frame.name() or "unknown"
            for frame in stack
        )

        if previous_signature is None:
            event_type = "line"

        elif len(signature) > len(previous_signature):
            event_type = "call"

        elif len(signature) < len(previous_signature):
            event_type = "return"

        else:
            event_type = "line"

        add_event(
            event_type,
            current_frame,
            signature
        )

        previous_signature = signature

        # Execute one source-level step.
        gdb.execute("step", to_string=True)

    except gdb.error:
        break

    except Exception:
        break


if steps >= MAX_STEPS:
    truncated = True

if len(events) >= MAX_EVENTS:
    truncated = True

with open(EVENTS_PATH, "w") as events_file:
    json.dump({
        "events": events,
        "truncated": truncated
    }, events_file)
'''

    replacements = {
        "__MAX_EVENTS__": str(MAX_EVENTS),
        "__SOURCE_PATH__": repr(source_path),
        "__INPUT_PATH__": repr(input_path),
        "__OUTPUT_PATH__": repr(output_path),
        "__EVENTS_PATH__": repr(events_path)
    }

    for key, value in replacements.items():
        gdb_python = gdb_python.replace(key, value)

    with open(script_path, "w") as script_file:
        script_file.write(gdb_python)

    return (
        "python exec(open("
        + repr(script_path)
        + ").read())"
    )


def trace_cpp(payload):
    code = payload.get("code", "")
    user_input = payload.get("input", "")

    if not isinstance(code, str) or not code.strip():
        raise ValueError("Code must be a non-empty string.")

    if len(code) > MAX_CODE_LENGTH:
        raise ValueError("Code exceeds the 50,000 character limit.")

    if not isinstance(user_input, str):
        raise ValueError("Input must be a string.")

    if len(user_input) > MAX_INPUT_LENGTH:
        raise ValueError("Input exceeds the 20,000 character limit.")

    with tempfile.TemporaryDirectory() as temp_dir:

        source_path = os.path.join(temp_dir, "program.cpp")
        input_path = os.path.join(temp_dir, "input.txt")
        output_path = os.path.join(temp_dir, "output.txt")
        events_path = os.path.join(temp_dir, "events.json")
        script_path = os.path.join(temp_dir, "gdb_trace.py")
        executable_path = os.path.join(temp_dir, "program")

        with open(source_path, "w") as file:
            file.write(code)

        with open(input_path, "w") as file:
            file.write(user_input)

        compile_command = [
            "g++",
            "-std=c++17",
            "-O0",
            "-g",
            "-fno-omit-frame-pointer",
            source_path,
            "-o",
            executable_path
        ]

        try:
            compile_result = subprocess.run(
                compile_command,
                capture_output=True,
                text=True,
                timeout=COMPILE_TIMEOUT
            )
        except subprocess.TimeoutExpired:
            return make_result(
                status="error",
                error={
                    "type": "TimeoutError",
                    "message": "C++ compilation timed out."
                }
            )

        if compile_result.returncode != 0:
            return make_result(
                status="error",
                error_output=compile_result.stderr,
                error={
                    "type": "CompilationError",
                    "message": "C++ compilation failed."
                }
            )

        gdb_command = create_gdb_script(
            script_path,
            source_path,
            input_path,
            output_path,
            events_path
        )

        debug_command = [
            "gdb",
            "-q",
            "--batch",
            "-ex", "set auto-load python-scripts off",
            "-ex", "set disable-randomization off",
            "-ex", gdb_command,
            "--args",
            executable_path
        ]

        try:
            debug_result = subprocess.run(
                debug_command,
                capture_output=True,
                text=True,
                timeout=DEBUG_TIMEOUT
            )
        except subprocess.TimeoutExpired:
            return make_result(
                status="error",
                error={
                    "type": "TimeoutError",
                    "message": "C++ execution timed out."
                }
            )

        output = ""

        if os.path.exists(output_path):
            with open(output_path, "r") as file:
                output = file.read(MAX_OUTPUT_CHARS + 1)

        events = []
        truncated = False

        if os.path.exists(events_path):
            try:
                with open(events_path, "r") as file:
                    event_data = json.load(file)

                events = event_data.get("events", [])
                truncated = event_data.get("truncated", False)

            except (OSError, json.JSONDecodeError):
                pass

        error_output = debug_result.stderr[:MAX_OUTPUT_CHARS]

        if debug_result.returncode != 0:
            return make_result(
                status="error",
                events=events,
                truncated=truncated,
                output=output,
                error_output=error_output,
                error={
                    "type": "DebuggerError",
                    "message": "GDB could not complete execution."
                }
            )

        return make_result(
            status="success",
            events=events,
            truncated=truncated,
            output=output,
            error_output=error_output
        )


if __name__ == "__main__":
    try:
        request = json.load(sys.stdin)
        result = trace_cpp(request)

    except Exception as error:
        result = make_result(
            status="error",
            error={
                "type": type(error).__name__,
                "message": str(error)[:500]
            }
        )

    print(json.dumps(result, allow_nan=False))
