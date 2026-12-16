
import json
import os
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
    gdb_python = f'''
import gdb
import json
import os

MAX_EVENTS = {MAX_EVENTS}

SOURCE_PATH = {source_path!r}
INPUT_PATH = {input_path!r}
OUTPUT_PATH = {output_path!r}
EVENTS_PATH = {events_path!r}

events = []
truncated = False
previous_location = None
previous_frame = None


def is_user_file(filename):
    if not filename:
        return False

    try:
        return (
            os.path.realpath(filename)
            == os.path.realpath(SOURCE_PATH)
        )
    except Exception:
        return False


def capture_variables(frame):
    variables = {{}}

    try:
        block = frame.block()
    except Exception:
        return variables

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

                try:
                    value = frame.read_var(name)
                    variables[name] = str(value)[:200]
                except Exception:
                    variables[name] = "<unavailable>"

            except Exception:
                continue

        try:
            block = block.superblock
        except Exception:
            break

    return variables


def get_snapshot(frame):
    try:
        sal = frame.find_sal()

        if sal is None or sal.symtab is None:
            return None

        filename = sal.symtab.fullname()

        if not is_user_file(filename):
            return None

        line = sal.line

        with open(SOURCE_PATH, "r") as file:
            lines = file.readlines()

        if line < 1 or line > len(lines):
            return None

        return {{
            "line": line,
            "function": frame.name() or "unknown",
            "source": lines[line - 1].strip(),
            "variables": capture_variables(frame)
        }}

    except Exception:
        return None


def add_event(event_type, frame):
    global truncated

    if len(events) >= MAX_EVENTS:
        truncated = True
        return

    snapshot = get_snapshot(frame)

    if snapshot is None:
        return

    if not snapshot["source"]:
        return

    if snapshot["source"] in ("{{", "}}", "{{}}"):
        return

    events.append({{
        "step": len(events) + 1,
        "type": event_type,
        "line": snapshot["line"],
        "function": snapshot["function"],
        "source": snapshot["source"],
        "variables": snapshot["variables"]
    }})


class TraceBreakpoint(gdb.Breakpoint):

    def __init__(self, location):
        super(TraceBreakpoint, self).__init__(
            location,
            gdb.BP_BREAKPOINT,
            internal=True
        )

    def stop(self):
        try:
            frame = gdb.selected_frame()
            add_event("line", frame)
        except Exception:
            pass

        return False


class FunctionReturnBreakpoint(gdb.FinishBreakpoint):

    def __init__(self, frame):
        super(FunctionReturnBreakpoint, self).__init__(
            frame,
            internal=True
        )

        self.silent = True

    def stop(self):
        try:
            frame = self.return_frame
            if frame is not None:
                add_event("return", frame)
        except Exception:
            pass

        return False

    def out(self):
        pass


def stop_handler(event):
    try:
        frame = gdb.selected_frame()

        if frame is None:
            return

        snapshot = get_snapshot(frame)

        if snapshot is None:
            return

        if snapshot["function"] != "main":
            add_event("call", frame)

    except Exception:
        pass


def exit_handler(event):
    global truncated

    if len(events) >= MAX_EVENTS:
        truncated = True


gdb.execute("set pagination off")
gdb.execute("set confirm off")
gdb.execute("set print elements 50")
gdb.execute("set breakpoint pending on")

# Set a breakpoint at main.
gdb.execute("tbreak main")

# Run with redirected input/output.
gdb.execute(
    "run < " + INPUT_PATH + " > " + OUTPUT_PATH,
    to_string=True
)

# Install breakpoints on executable source lines.
for line_number in range(1, len(open(SOURCE_PATH).readlines()) + 1):
    try:
        location = SOURCE_PATH + ":" + str(line_number)
        TraceBreakpoint(location)
    except Exception:
        pass

# Continue execution using GDB's breakpoint mechanism.
# Breakpoints are installed for future runs; execution is restarted
# so that all user-code lines can be captured.
try:
    gdb.execute("kill", to_string=True)
except Exception:
    pass

try:
    gdb.execute("run < " + INPUT_PATH + " > " + OUTPUT_PATH, to_string=True)
except Exception:
    pass

with open(EVENTS_PATH, "w") as events_file:
    json.dump({{
        "events": events,
        "truncated": truncated
    }}, events_file)
'''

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
