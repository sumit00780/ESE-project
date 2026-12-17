import json
import os
import re
import subprocess
import sys
import tempfile

MAX_EVENTS = 1000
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
    error_path,
    events_path
):
    gdb_python = r'''
import gdb
import json
import math
import os
import re
import sys

try:
    if "/usr/share/gcc/python" not in sys.path:
        sys.path.insert(0, "/usr/share/gcc/python")
    from libstdcxx.v6.printers import register_libstdcxx_printers
    register_libstdcxx_printers(None)
except Exception:
    pass

MAX_EVENTS = __MAX_EVENTS__
SOURCE_PATH = __SOURCE_PATH__
INPUT_PATH = __INPUT_PATH__
OUTPUT_PATH = __OUTPUT_PATH__
ERROR_PATH = __ERROR_PATH__
EVENTS_PATH = __EVENTS_PATH__

events = []
truncated = False
previous_location = None
steps = 0
MAX_STEPS = 5000

next_call_id = 1
active_calls = []
loop_iterations = {}

with open(SOURCE_PATH, "r") as source_file:
    source_lines = source_file.readlines()

loop_headers = {}
loop_re = re.compile(r'^\s*(for|while)\s*\(')
for idx, line_text in enumerate(source_lines, 1):
    m = loop_re.match(line_text)
    if m:
        loop_headers[idx] = m.group(1)


def is_user_frame(frame):
    try:
        sal = frame.find_sal()
        if sal is None or sal.symtab is None:
            return False
        return os.path.realpath(sal.symtab.fullname()) == os.path.realpath(SOURCE_PATH)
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


def get_frame_fp(frame):
    try:
        frame.select()
        return int(gdb.parse_and_eval("$fp"))
    except Exception:
        try:
            return int(frame.read_register("sp"))
        except Exception:
            return id(frame)


def is_chain_struct(value_type):
    try:
        field_names = {f.name for f in value_type.fields() if f.name}
        return bool(field_names & {"next", "left", "right", "children"})
    except Exception:
        return False


def serialize_stl_via_printer(value, type_str, depth, max_depth, seen):
    try:
        printer = gdb.default_visualizer(value)
        if printer is None or not hasattr(printer, "children"):
            return None

        # Map / Unordered Map -> tagged Map (libstdc++ yields alternating [i]=key, [i+1]=value)
        if type_str.startswith(("std::map<", "std::unordered_map<")):
            items = list(printer.children())
            entries = {}
            for idx in range(0, min(len(items) - 1, 100), 2):
                k_val = serialize_value(items[idx][1], depth + 1, seen, max_depth)
                v_val = serialize_value(items[idx + 1][1], depth + 1, seen, max_depth)
                entries[str(k_val)] = v_val
            return {"__type__": "Map", "entries": entries}

        # Set / Unordered Set -> tagged set
        if type_str.startswith(("std::set<", "std::unordered_set<")):
            items = []
            for _, child_val in list(printer.children())[:50]:
                items.append(serialize_value(child_val, depth + 1, seen, max_depth))
            return {"__type__": "set", "values": items}

        # Vector / Deque / List -> array
        if type_str.startswith(("std::vector<", "std::deque<", "std::list<", "std::__cxx11::list<")):
            items = []
            for _, child_val in list(printer.children())[:50]:
                items.append(serialize_value(child_val, depth + 1, seen, max_depth))
            return items
    except Exception:
        return None
    return None


def serialize_value(value, depth=0, seen=None, max_depth=6, obj_addr=None):
    if seen is None:
        seen = set()
    try:
        value_type = value.type.strip_typedefs()
        type_code = value_type.code
        type_str = str(value_type)

        if type_code == gdb.TYPE_CODE_BOOL:
            return bool(int(value))

        if type_code in (gdb.TYPE_CODE_INT, gdb.TYPE_CODE_ENUM):
            if str(value_type) in ("char", "signed char"):
                code_pt = int(value)
                if 32 <= code_pt <= 126:
                    return chr(code_pt)
            return int(value)

        if type_code == gdb.TYPE_CODE_FLT:
            fval = float(value)
            return fval if math.isfinite(fval) else str(fval)

        if type_str.startswith(("std::__cxx11::basic_string<", "std::basic_string<", "basic_string<")):
            try:
                dataplus = value["_M_dataplus"]["_M_p"]
                return dataplus.string(errors="replace")[:200]
            except Exception:
                return str(value)[:200]

        if depth >= max_depth:
            return "<max depth>"

        # STL containers: stack / queue / vector / deque / list / map / set
        if type_str.startswith("std::stack<"):
            try:
                inner = serialize_value(value["c"], depth + 1, seen, max_depth)
                if isinstance(inner, list):
                    return {"__type__": "stack", "values": inner}
            except Exception:
                pass

        if type_str.startswith("std::queue<"):
            try:
                inner = serialize_value(value["c"], depth + 1, seen, max_depth)
                if isinstance(inner, list):
                    return {"__type__": "queue", "values": inner}
            except Exception:
                pass

        if type_str.startswith("std::priority_queue<"):
            try:
                inner = serialize_value(value["c"], depth + 1, seen, max_depth)
                if isinstance(inner, list):
                    return {"__type__": "heap", "values": inner}
            except Exception:
                pass

        if type_str.startswith(("std::vector<", "vector<")):
            try:
                impl = value["_M_impl"]
                start = impl["_M_start"]
                finish = impl["_M_finish"]
                count = int(finish - start)
                if 0 <= count <= 10000:
                    items = []
                    for i in range(min(count, 50)):
                        items.append(serialize_value(start[i], depth + 1, seen, max_depth))
                    if count > 50:
                        items.append("<truncated>")
                    return items
            except Exception:
                pass

        if type_str.startswith("std::") or "__gnu_cxx::" in type_str:
            stl_val = serialize_stl_via_printer(value, type_str, depth, max_depth, seen)
            if stl_val is not None:
                return stl_val

        if type_code == gdb.TYPE_CODE_ARRAY:
            items = []
            try:
                low, high = value_type.range()
                total = (high - low + 1) if high >= low else 0
            except Exception:
                total = 0
            for idx in range(min(total, 50)):
                items.append(serialize_value(value[idx], depth + 1, seen, max_depth))
            if total > 50:
                items.append("<truncated>")
            return items

        if type_code in (gdb.TYPE_CODE_STRUCT, gdb.TYPE_CODE_UNION):
            next_max_depth = max_depth
            if is_chain_struct(value_type):
                next_max_depth = max(max_depth, 30)
                if depth >= next_max_depth:
                    return "<max depth>"

            result = {"__class__": type_str.split("<")[0].split("::")[-1]}
            if obj_addr is not None:
                result["__id__"] = obj_addr
            else:
                try:
                    if value.address is not None:
                        result["__id__"] = int(value.address)
                except Exception:
                    pass
            for field in value_type.fields()[:25]:
                if field.name and not field.is_base_class:
                    try:
                        if getattr(field, "artificial", False):
                            continue
                        result[field.name] = serialize_value(
                            value[field.name], depth + 1, seen, next_max_depth
                        )
                    except Exception:
                        pass
            return result

        if type_code == gdb.TYPE_CODE_PTR:
            addr = int(value)
            if addr == 0:
                return None
            try:
                target_type = value_type.target().strip_typedefs()
                if target_type.code == gdb.TYPE_CODE_INT and str(target_type) in ("char", "signed char", "const char"):
                    return value.string(errors="replace")[:200]
                if target_type.code == gdb.TYPE_CODE_STRUCT:
                    ptr_max = 30 if is_chain_struct(target_type) else max_depth
                    if depth >= ptr_max:
                        return "<max depth>"
                    if addr in seen:
                        return "<circular>"
                    seen.add(addr)
                    try:
                        # Dereferencing pointer keeps the same logical depth
                        return serialize_value(value.dereference(), depth, seen, ptr_max, obj_addr=addr)
                    finally:
                        seen.discard(addr)
            except Exception:
                pass
            return hex(addr)

        if type_code == gdb.TYPE_CODE_REF:
            return serialize_value(value.referenced_value(), depth, seen, max_depth)

        return str(value)[:200]
    except Exception:
        return "<unavailable>"


def capture_variables(frame, line, args_only=False):
    local_vars = {}
    arguments = {}
    types = {}

    try:
        block = frame.block()
    except Exception:
        return local_vars, arguments, types

    while block is not None:
        for symbol in block:
            try:
                if not (symbol.is_variable or symbol.is_argument):
                    continue
                name = symbol.name
                if not name or name in local_vars:
                    continue
                if args_only and not symbol.is_argument:
                    continue
                if not symbol.is_argument:
                    decl_line = getattr(symbol, "line", 0)
                    if decl_line and decl_line >= line:
                        continue
                try:
                    val = frame.read_var(name)
                    ser = serialize_value(val)
                    local_vars[name] = ser
                    types[name] = str(val.type.strip_typedefs())[:60]
                    if symbol.is_argument:
                        arguments[name] = ser
                except Exception:
                    pass
            except Exception:
                continue
        try:
            block = block.superblock
        except Exception:
            break

    return local_vars, arguments, types


class ReturnWatcher(gdb.FinishBreakpoint):
    def __init__(self, frame, call_info):
        super(ReturnWatcher, self).__init__(frame, internal=True)
        self.silent = True
        self.call_info = call_info

    def stop(self):
        global truncated
        try:
            if len(events) >= MAX_EVENTS:
                truncated = True
                return False
            ret_val = None
            try:
                if self.return_value is not None:
                    ret_val = serialize_value(self.return_value)
            except Exception:
                ret_val = None

            line = 1
            try:
                sal = gdb.selected_frame().find_sal()
                if sal and sal.line:
                    line = sal.line
            except Exception:
                pass

            events.append({
                "step": len(events) + 1,
                "type": "return",
                "line": line,
                "source": source_lines[line - 1].strip() if 1 <= line <= len(source_lines) else "",
                "function": self.call_info["func"],
                "callId": self.call_info["callId"],
                "parentCallId": self.call_info["parentCallId"],
                "depth": self.call_info["depth"],
                "variables": self.call_info.get("lastVars", {}),
                "scopes": {"local": self.call_info.get("lastVars", {}), "global": {}},
                "types": self.call_info.get("lastTypes", {}),
                "returnValue": ret_val,
                "metadata": {},
            })
            self.call_info["returned"] = True
        except Exception:
            pass
        return False

    def out_of_scope(self):
        pass


def reconcile_stack(user_frames):
    global next_call_id, truncated
    ordered = list(reversed(user_frames))
    frame_fps = [(f, f.name() or "unknown", get_frame_fp(f)) for f in ordered]

    while len(active_calls) > len(frame_fps):
        popped = active_calls.pop()
        for k in [k for k in loop_iterations if k[0] == popped["callId"]]:
            del loop_iterations[k]

    mismatch_idx = 0
    while mismatch_idx < len(active_calls) and mismatch_idx < len(frame_fps):
        ac = active_calls[mismatch_idx]
        _, fn_name, fp = frame_fps[mismatch_idx]
        if ac["func"] == fn_name and ac["fp"] == fp:
            mismatch_idx += 1
        else:
            break

    while len(active_calls) > mismatch_idx:
        popped = active_calls.pop()
        for k in [k for k in loop_iterations if k[0] == popped["callId"]]:
            del loop_iterations[k]

    for idx in range(mismatch_idx, len(frame_fps)):
        frame, fn_name, fp = frame_fps[idx]
        parent_id = active_calls[-1]["callId"] if active_calls else None
        call_id = next_call_id
        next_call_id += 1
        call_info = {
            "fp": fp,
            "func": fn_name,
            "callId": call_id,
            "parentCallId": parent_id,
            "depth": len(active_calls) + 1,
            "returned": False,
            "lastVars": {},
            "lastTypes": {},
        }
        active_calls.append(call_info)

        try:
            ReturnWatcher(frame, call_info)
        except Exception:
            pass

        if len(events) < MAX_EVENTS:
            sal = frame.find_sal()
            line = sal.line if sal and sal.line else 1
            local_vars, arguments, types = capture_variables(frame, line, args_only=True)
            call_info["lastVars"] = dict(local_vars)
            call_info["lastTypes"] = dict(types)
            events.append({
                "step": len(events) + 1,
                "type": "call",
                "line": line,
                "source": source_lines[line - 1].strip() if 1 <= line <= len(source_lines) else "",
                "function": fn_name,
                "callId": call_id,
                "parentCallId": parent_id,
                "depth": call_info["depth"],
                "arguments": arguments,
                "variables": local_vars,
                "scopes": {"local": local_vars, "global": {}},
                "types": types,
                "metadata": {},
            })
        else:
            truncated = True


gdb.execute("set pagination off")
gdb.execute("set confirm off")
gdb.execute("set print elements 50")
gdb.execute("set disable-randomization off")

gdb.execute("tbreak main")
gdb.execute("run < " + INPUT_PATH + " > " + OUTPUT_PATH + " 2> " + ERROR_PATH, to_string=True)

while steps < MAX_STEPS and len(events) < MAX_EVENTS:
    steps += 1
    try:
        stack = get_user_stack()
        if not stack:
            break

        reconcile_stack(stack)
        newest = stack[0]
        newest.select()
        sal = newest.find_sal()
        line = sal.line if sal else 0
        if line < 1 or line > len(source_lines):
            gdb.execute("step", to_string=True)
            continue

        source = source_lines[line - 1].strip()
        if not source:
            gdb.execute("step", to_string=True)
            continue

        current_call = active_calls[-1] if active_calls else None
        call_id = current_call["callId"] if current_call else None
        parent_id = current_call["parentCallId"] if current_call else None
        depth = current_call["depth"] if current_call else 0

        loc_key = (call_id, line)
        if loc_key != previous_location:
            previous_location = loc_key
            local_vars, _, types = capture_variables(newest, line, args_only=False)
            if current_call is not None:
                current_call["lastVars"] = dict(local_vars)
                current_call["lastTypes"] = dict(types)

            meta = {}
            if call_id is not None and line in loop_headers:
                iter_key = (call_id, line)
                iteration = loop_iterations.get(iter_key, 0) + 1
                loop_iterations[iter_key] = iteration
                meta = {
                    "loopLine": line,
                    "loopKind": loop_headers[line],
                    "iteration": iteration,
                    "phase": "condition",
                }

            events.append({
                "step": len(events) + 1,
                "type": "line",
                "line": line,
                "source": source,
                "function": current_call["func"] if current_call else (newest.name() or "main"),
                "callId": call_id,
                "parentCallId": parent_id,
                "depth": depth,
                "variables": local_vars,
                "scopes": {"local": local_vars, "global": {}},
                "types": types,
                "metadata": meta,
            })

        gdb.execute("step", to_string=True)
    except gdb.error:
        break
    except Exception:
        break

if steps >= MAX_STEPS or len(events) >= MAX_EVENTS:
    truncated = True

with open(EVENTS_PATH, "w") as events_file:
    json.dump({"events": events, "truncated": truncated}, events_file)
'''

    replacements = {
        "__MAX_EVENTS__": str(MAX_EVENTS),
        "__SOURCE_PATH__": repr(source_path),
        "__INPUT_PATH__": repr(input_path),
        "__OUTPUT_PATH__": repr(output_path),
        "__ERROR_PATH__": repr(error_path),
        "__EVENTS_PATH__": repr(events_path),
    }

    for key, value in replacements.items():
        gdb_python = gdb_python.replace(key, value)

    with open(script_path, "w") as script_file:
        script_file.write(gdb_python)

    return "python exec(open(" + repr(script_path) + ").read())"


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
        error_path = os.path.join(temp_dir, "error.txt")
        events_path = os.path.join(temp_dir, "events.json")
        script_path = os.path.join(temp_dir, "gdb_trace.py")
        executable_path = os.path.join(temp_dir, "program")

        with open(source_path, "w") as f:
            f.write(code)
        with open(input_path, "w") as f:
            f.write(user_input)

        compile_command = [
            "g++", "-std=c++17", "-O0", "-g", "-fno-omit-frame-pointer",
            source_path, "-o", executable_path
        ]

        try:
            compile_result = subprocess.run(
                compile_command, capture_output=True, text=True, timeout=COMPILE_TIMEOUT
            )
        except subprocess.TimeoutExpired:
            return make_result(
                status="error",
                error={"type": "CompilationTimeout", "message": "C++ compilation timed out."}
            )

        if compile_result.returncode != 0:
            return make_result(
                status="error",
                error_output=compile_result.stderr,
                error={"type": "CompilationError", "message": "C++ compilation failed."}
            )

        gdb_command = create_gdb_script(
            script_path, source_path, input_path, output_path, error_path, events_path
        )

        debug_command = [
            "gdb", "-q", "--batch",
            "-ex", "set auto-load python-scripts off",
            "-ex", "set disable-randomization off",
            "-ex", gdb_command,
            "--args", executable_path
        ]

        try:
            debug_result = subprocess.run(
                debug_command, capture_output=True, text=True, timeout=DEBUG_TIMEOUT
            )
        except subprocess.TimeoutExpired:
            return make_result(
                status="error",
                error={"type": "ExecutionTimeout", "message": "C++ execution timed out."}
            )

        output = ""
        if os.path.exists(output_path):
            with open(output_path, "r") as f:
                output = f.read(MAX_OUTPUT_CHARS + 1)

        prog_stderr = ""
        if os.path.exists(error_path):
            with open(error_path, "r") as f:
                prog_stderr = f.read(MAX_OUTPUT_CHARS + 1)

        events = []
        truncated = False
        if os.path.exists(events_path):
            try:
                with open(events_path, "r") as f:
                    event_data = json.load(f)
                events = event_data.get("events", [])
                truncated = event_data.get("truncated", False)
            except (OSError, json.JSONDecodeError):
                pass

        combined_gdb = (debug_result.stdout or "") + "\n" + (debug_result.stderr or "")
        error_output = prog_stderr or debug_result.stderr[:MAX_OUTPUT_CHARS]

        if "Program received signal" in combined_gdb:
            sig_line = ""
            for l in combined_gdb.splitlines():
                if "Program received signal" in l:
                    sig_line = l.strip()
                    break
            return make_result(
                status="error",
                events=events,
                truncated=truncated,
                output=output,
                error_output=error_output or sig_line,
                error={
                    "type": "RuntimeError",
                    "message": sig_line or "The C++ program stopped because of a runtime signal."
                }
            )

        if debug_result.returncode != 0:
            return make_result(
                status="error",
                events=events,
                truncated=truncated,
                output=output,
                error_output=error_output,
                error={"type": "DebuggerError", "message": "GDB could not complete execution."}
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
            error={"type": type(error).__name__, "message": str(error)[:500]}
        )

    print(json.dumps(result, allow_nan=False))
