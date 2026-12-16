import json
import os
import subprocess
import sys
import tempfile
import traceback

MAX_CODE_LENGTH = 50000
MAX_INPUT_LENGTH = 20000
MAX_EVENTS = 500
MAX_OUTPUT_LENGTH = 10000
COMPILE_TIMEOUT = 20
DEBUG_TIMEOUT = 15


def make_result(
    status,
    events=None,
    truncated=False,
    output="",
    error_output="",
    error=None
):
    events = events or {}

    return {
        "status": status,
        "events": events.get("events", []),
        "eventCount": len(events.get("events", [])),
        "truncated": events.get("truncated", truncated),
        "output": output[:MAX_OUTPUT_LENGTH],
        "errorOutput": error_output[:MAX_OUTPUT_LENGTH],
        "outputTruncated": (
            len(output) > MAX_OUTPUT_LENGTH
            or len(error_output) > MAX_OUTPUT_LENGTH
        ),
        "error": error
    }


def create_gdb_script(
    script_path,
    source_path,
    input_path,
    output_path,
    error_path,
    events_path
):
    gdb_python = r'''
import gdb
import json

MAX_EVENTS = 500
events = []
truncated = False

SOURCE_PATH = SOURCE_PATH_VALUE
EVENTS_PATH = EVENTS_PATH_VALUE


def save_events():
    try:
        with open(EVENTS_PATH, "w") as events_file:
            json.dump({
                "events": events,
                "truncated": truncated
            }, events_file)
    except Exception:
        pass


def serialize_value(value, depth=0):
    try:
        value_type = value.type.strip_typedefs()
        type_code = value_type.code

        if depth >= 3:
            return "<" + str(value_type) + ">"

        if type_code == gdb.TYPE_CODE_BOOL:
            return bool(int(value))

        if type_code == gdb.TYPE_CODE_INT:
            return int(value)

        if type_code == gdb.TYPE_CODE_ENUM:
            return int(value)

        if type_code == gdb.TYPE_CODE_FLT:
            return float(value)

        if type_code == gdb.TYPE_CODE_ARRAY:
            items = []
            count = min(len(value), 20)

            for index in range(count):
                items.append(serialize_value(value[index], depth + 1))

            return items

        if type_code == gdb.TYPE_CODE_STRUCT:
            result = {}

            for field in value_type.fields()[:20]:
                if field.name:
                    try:
                        result[field.name] = serialize_value(
                            value[field.name],
                            depth + 1
                        )
                    except Exception:
                        result[field.name] = "<unavailable>"

            return result

        if type_code == gdb.TYPE_CODE_PTR:
            if int(value) == 0:
                return None

            try:
                target_type = value_type.target().strip_typedefs()

                if target_type.code == gdb.TYPE_CODE_INT:
                    if str(target_type) in ("char", "signed char"):
                        return value.string(errors="replace")[:200]
            except Exception:
                pass

            return str(value)

        return str(value)[:200]

    except Exception:
        try:
            return str(value)[:200]
        except Exception:
            return "<unavailable>"


def capture_variables(frame):
    variables = {}

    try:
        block = frame.block()

        while block is not None:
            for symbol in block:
                try:
                    if not (symbol.is_variable or symbol.is_argument):
                        continue

                    name = symbol.name

                    if not name or name in variables:
                        continue

                    try:
                        variables[name] = serialize_value(
                            frame.read_var(name)
                        )
                    except Exception:
                        variables[name] = "<unavailable>"

                except Exception:
                    continue

            block = block.superblock

    except Exception:
        pass

    return variables


class TraceBreakpoint(gdb.Breakpoint):

    def stop(self):
        global truncated

        try:
            frame = gdb.selected_frame()
            line_number = frame.find_sal().line

            if not line_number:
                return False

            if len(events) >= MAX_EVENTS:
                truncated = True
                save_events()
                return False

            source = ""

            try:
                with open(SOURCE_PATH, "r") as source_file:
                    source_lines = source_file.readlines()

                if 1 <= line_number <= len(source_lines):
                    source = source_lines[line_number - 1].strip()
            except Exception:
                pass

            events.append({
                "step": len(events) + 1,
                "type": "line",
                "line": line_number,
                "function": frame.name() or "unknown",
                "source": source,
                "variables": capture_variables(frame)
            })

            save_events()

        except Exception:
            pass

        return False


try:
    with open(SOURCE_PATH, "r") as source_file:
        source_lines = source_file.readlines()

    for line_number, source_line in enumerate(source_lines, start=1):
        if not source_line.strip():
            continue

        try:
            TraceBreakpoint(
                SOURCE_PATH + ":" + str(line_number),
                internal=True
            )
        except gdb.error:
            pass

except Exception:
    pass

save_events()
'''

    replacements = {
        "SOURCE_PATH_VALUE": repr(source_path),
        "EVENTS_PATH_VALUE": repr(events_path)
    }

    for placeholder, value in replacements.items():
        gdb_python = gdb_python.replace(placeholder, value)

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

    with tempfile.TemporaryDirectory(prefix="traceora_") as temp_dir:
        source_path = os.path.join(temp_dir, "program.cpp")
        executable_path = os.path.join(temp_dir, "program")
        input_path = os.path.join(temp_dir, "input.txt")
        output_path = os.path.join(temp_dir, "output.txt")
        error_path = os.path.join(temp_dir, "error.txt")
        events_path = os.path.join(temp_dir, "events.json")
        script_path = os.path.join(temp_dir, "gdb_trace.py")

        with open(source_path, "w") as source_file:
            source_file.write(code)

        with open(input_path, "w") as input_file:
            input_file.write(user_input)

        with open(output_path, "w") as output_file:
            output_file.write("")

        with open(error_path, "w") as error_file:
            error_file.write("")

        with open(events_path, "w") as events_file:
            json.dump({"events": [], "truncated": False}, events_file)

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
                "error",
                error={
                    "type": "CompilationTimeout",
                    "message": "C++ compilation exceeded the time limit."
                }
            )

        if compile_result.returncode != 0:
            return make_result(
                "error",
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
            error_path,
            events_path
        )

        run_command = (
            "run < " + input_path
            + " > " + output_path
            + " 2> " + error_path
        )

        debug_command = [
            "gdb",
            "-q",
            "--batch",
            "-ex", "set pagination off",
            "-ex", "set confirm off",
            "-ex", "set auto-load python-scripts off",
            "-ex", "set disable-randomization off",
            "-ex", gdb_command,
            "-ex", run_command,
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
                "error",
                error={
                    "type": "ExecutionTimeout",
                    "message": "C++ execution exceeded the time limit."
                }
            )

        try:
            with open(output_path, "r") as output_file:
                output = output_file.read()
        except Exception:
            output = ""

        try:
            with open(error_path, "r") as error_file:
                error_output = error_file.read()
        except Exception:
            error_output = ""

        try:
            with open(events_path, "r") as events_file:
                events = json.load(events_file)
        except Exception:
            events = {"events": [], "truncated": False}

        gdb_output = debug_result.stdout + "\n" + debug_result.stderr

        if "Program received signal" in gdb_output:
            return make_result(
                "error",
                events=events,
                output=output,
                error_output=error_output,
                error={
                    "type": "RuntimeError",
                    "message": "The C++ program stopped because of a runtime signal."
                }
            )

        if debug_result.returncode != 0:
            return make_result(
                "error",
                events=events,
                output=output,
                error_output=error_output,
                error={
                    "type": "DebuggerError",
                    "message": gdb_output[-1000:]
                }
            )

        return make_result(
            "success",
            events=events,
            output=output,
            error_output=error_output
        )


def main():
    try:
        request = json.load(sys.stdin)
        result = trace_cpp(request)

    except Exception as error:
        result = {
            "status": "error",
            "events": [],
            "eventCount": 0,
            "truncated": False,
            "output": "",
            "errorOutput": "",
            "outputTruncated": False,
            "error": {
                "type": type(error).__name__,
                "message": str(error)[:500],
                "traceback": traceback.format_exc()[-3000:]
            }
        }

    print(json.dumps(result, allow_nan=False))


if __name__ == "__main__":
    main()