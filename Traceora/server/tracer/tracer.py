import ast
import io
import json
import math
import sys
import traceback
from contextlib import redirect_stderr, redirect_stdout

MAX_EVENTS = 1000
MAX_OUTPUT_CHARS = 10000
MAX_CODE_LENGTH = 50000
MAX_INPUT_LENGTH = 20000
MAX_COLLECTION_ITEMS = 50
MAX_OBJECT_FIELDS = 25


def detect_type_name(value):
    if value is None:
        return "NoneType"
    if isinstance(value, bool):
        return "bool"
    if isinstance(value, int):
        return "int"
    if isinstance(value, float):
        return "float"
    if isinstance(value, str):
        return "str"
    if isinstance(value, list):
        return "list"
    if isinstance(value, tuple):
        return "tuple"
    if isinstance(value, dict):
        return "dict"
    if isinstance(value, set):
        return "set"
    return type(value).__name__


def serialize_value(value, depth=0, seen=None, max_depth=6):
    """Convert Python runtime values into JSON-safe structures with cycle safety."""
    if seen is None:
        seen = set()

    if value is None or isinstance(value, (bool, int)):
        return value

    if isinstance(value, float):
        return value if math.isfinite(value) else str(value)

    if isinstance(value, str):
        return value[:200]

    if callable(value) and not hasattr(value, "__dict__"):
        return f"<function {getattr(value, '__name__', 'anonymous')}>"

    obj_id = id(value)
    if obj_id in seen:
        return "<circular>"

    is_chain_node = hasattr(value, "__dict__") and bool(
        {"next", "left", "right", "children"} & set(vars(value).keys())
    )
    effective_max = max(max_depth, 30) if is_chain_node else max_depth

    if depth >= effective_max:
        return "<max depth>"

    if isinstance(value, (list, tuple)):
        seen.add(obj_id)
        try:
            items = [serialize_value(item, depth + 1, seen, effective_max) for item in value[:MAX_COLLECTION_ITEMS]]
            if len(value) > MAX_COLLECTION_ITEMS:
                items.append("<truncated>")
            return items
        finally:
            seen.remove(obj_id)

    if isinstance(value, set):
        seen.add(obj_id)
        try:
            items = [serialize_value(item, depth + 1, seen, effective_max) for item in list(value)[:MAX_COLLECTION_ITEMS]]
            return {"__type__": "set", "values": items}
        finally:
            seen.remove(obj_id)

    if type(value).__name__ == "deque":
        seen.add(obj_id)
        try:
            items = [serialize_value(item, depth + 1, seen, effective_max) for item in list(value)[:MAX_COLLECTION_ITEMS]]
            return {"__type__": "deque", "values": items}
        finally:
            seen.remove(obj_id)

    if type(value).__name__ == "PriorityQueue":
        seen.add(obj_id)
        try:
            raw_q = getattr(value, "queue", [])
            items = [serialize_value(item, depth + 1, seen, effective_max) for item in list(raw_q)[:MAX_COLLECTION_ITEMS]]
            return {"__type__": "heap", "values": items}
        finally:
            seen.remove(obj_id)

    if isinstance(value, dict):
        seen.add(obj_id)
        try:
            result = {}
            for key, item in list(value.items())[:MAX_COLLECTION_ITEMS]:
                if isinstance(key, (str, int, float, bool)) or key is None:
                    result[str(key)] = serialize_value(item, depth + 1, seen, effective_max)
            return result
        finally:
            seen.remove(obj_id)

    if hasattr(value, "__dict__"):
        seen.add(obj_id)
        try:
            result = {"__class__": type(value).__name__, "__id__": obj_id}
            for attr, attr_val in list(vars(value).items())[:MAX_OBJECT_FIELDS]:
                if not str(attr).startswith("__"):
                    result[str(attr)] = serialize_value(attr_val, depth + 1, seen, effective_max)
            return result
        finally:
            seen.remove(obj_id)

    return f"<{type(value).__name__}>"


def is_user_value(value):
    if value is None or isinstance(value, (bool, int, float, str, list, tuple, dict, set)):
        return True
    mod = getattr(type(value), "__module__", "")
    if mod == "builtins":
        return type(value).__name__ in ("deque",)
    if callable(value) and not hasattr(value, "__dict__"):
        return False
    return mod == "__main__" or hasattr(value, "__dict__") or type(value).__name__ == "deque"


def extract_variables(raw_locals, raw_globals, is_module):
    local_vars = {}
    global_vars = {}
    types = {}

    for name, val in raw_globals.items():
        if name.startswith("__") or not is_user_value(val):
            continue
        if callable(val) and not hasattr(val, "__dict__"):
            continue
        global_vars[name] = serialize_value(val)
        types[name] = detect_type_name(val)

    if not is_module:
        for name, val in raw_locals.items():
            if name.startswith("__") or not is_user_value(val):
                continue
            if callable(val) and not hasattr(val, "__dict__"):
                continue
            local_vars[name] = serialize_value(val)
            types[name] = detect_type_name(val)

    merged = {**global_vars, **local_vars} if not is_module else dict(global_vars)
    return merged, local_vars if not is_module else dict(global_vars), global_vars, types


def analyze_ast(code):
    """Extract loop header lines, conditional lines, and function parameter names."""
    tree = ast.parse(code, filename="<user_code>", mode="exec")
    loop_lines = {}
    if_lines = {}
    func_params = {}

    for node in ast.walk(tree):
        if isinstance(node, (ast.For, ast.AsyncFor, ast.While)):
            loop_lines[node.lineno] = {
                "kind": "for" if isinstance(node, (ast.For, ast.AsyncFor)) else "while",
                "endLine": getattr(node, "end_lineno", node.lineno),
                "bodyStart": node.body[0].lineno if node.body else node.lineno,
                "bodyEnd": getattr(node.body[-1], "end_lineno", node.lineno) if node.body else node.lineno,
            }
        elif isinstance(node, ast.If):
            if_lines[node.lineno] = {
                "bodyStart": node.body[0].lineno if node.body else node.lineno,
                "bodyEnd": getattr(node.body[-1], "end_lineno", node.lineno) if node.body else node.lineno,
                "hasElse": bool(node.orelse),
                "elseStart": node.orelse[0].lineno if node.orelse else None,
            }
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            params = [arg.arg for arg in node.args.posonlyargs + node.args.args + node.args.kwonlyargs]
            if node.args.vararg:
                params.append(node.args.vararg.arg)
            if node.args.kwarg:
                params.append(node.args.kwarg.arg)
            func_params[(node.name, node.lineno)] = params

    return loop_lines, if_lines, func_params


class LimitedOutput(io.StringIO):
    def __init__(self, limit):
        super().__init__()
        self.limit = limit
        self.truncated = False

    def write(self, text):
        remaining = self.limit - len(self.getvalue())
        if remaining <= 0:
            self.truncated = True
            return len(text)
        if len(text) > remaining:
            super().write(text[:remaining])
            self.truncated = True
        else:
            super().write(text)
        return len(text)


def run_trace(payload):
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

    try:
        loop_lines, if_lines, func_params = analyze_ast(code)
    except SyntaxError as err:
        return {
            "status": "error",
            "events": [],
            "eventCount": 0,
            "truncated": False,
            "output": "",
            "errorOutput": f"SyntaxError: {err.msg} (line {err.lineno})",
            "outputTruncated": False,
            "error": {
                "type": "SyntaxError",
                "message": f"{err.msg} (line {err.lineno})",
                "line": err.lineno,
            },
        }

    events = []
    truncated = False
    source_lines = code.splitlines()

    next_call_id = 1
    frame_to_call = {}
    call_stack = []
    loop_iterations = {}
    active_loops = {}
    pending_if = {}

    def finalize_pending_if(call_key, next_line):
        info = pending_if.pop(call_key, None)
        if not info:
            return
        idx, spec = info
        entered_body = spec["bodyStart"] <= next_line <= spec["bodyEnd"]
        events[idx]["metadata"]["conditionResult"] = entered_body
        events[idx]["metadata"]["branch"] = "if" if entered_body else ("else" if spec["hasElse"] else "skip")

    def trace_function(frame, event, arg):
        nonlocal truncated, next_call_id

        if frame.f_code.co_filename != "<user_code>":
            return None

        func_name = frame.f_code.co_name
        is_module = func_name == "<module>"

        # Skip internal comprehension frames so trace stays readable
        if not is_module and func_name.startswith("<"):
            return None

        if len(events) >= MAX_EVENTS:
            truncated = True
            return None

        if event not in ("line", "call", "return", "exception"):
            return trace_function

        line_number = frame.f_lineno
        source_line = source_lines[line_number - 1].strip() if 0 < line_number <= len(source_lines) else ""
        frame_key = id(frame)

        # Ignore top-level <module> call/return wrapper events, keep its line events
        if is_module and event in ("call", "return"):
            return trace_function

        if event == "call":
            parent_call = call_stack[-1] if call_stack else None
            call_id = next_call_id
            next_call_id += 1
            call_info = {
                "callId": call_id,
                "parentCallId": parent_call["callId"] if parent_call else None,
                "depth": len(call_stack) + 1,
                "function": func_name,
            }
            frame_to_call[frame_key] = call_info
            call_stack.append(call_info)
            active_loops[call_id] = []

            merged, local_vars, global_vars, types = extract_variables(
                frame.f_locals, frame.f_globals, False
            )

            param_names = func_params.get((func_name, frame.f_code.co_firstlineno))
            if param_names is not None:
                arguments = {p: local_vars[p] for p in param_names if p in local_vars}
            else:
                arguments = dict(local_vars)

            events.append({
                "step": len(events) + 1,
                "type": "call",
                "line": line_number,
                "source": source_line,
                "function": func_name,
                "callId": call_id,
                "parentCallId": call_info["parentCallId"],
                "depth": call_info["depth"],
                "arguments": arguments,
                "variables": merged,
                "scopes": {"local": local_vars, "global": global_vars},
                "types": types,
                "metadata": {},
            })
            return trace_function

        call_info = frame_to_call.get(frame_key)
        call_id = call_info["callId"] if call_info else None
        parent_call_id = call_info["parentCallId"] if call_info else (
            call_stack[-1]["callId"] if (is_module and call_stack) else None
        )
        depth = call_info["depth"] if call_info else 0
        display_func = "main" if is_module else func_name

        merged, local_vars, global_vars, types = extract_variables(
            frame.f_locals, frame.f_globals, is_module
        )

        if event == "line":
            call_key = call_id or 0
            finalize_pending_if(call_key, line_number)

            # Pop loops that have exited
            stack = active_loops.setdefault(call_key, [])
            while stack and not (stack[-1]["start"] <= line_number <= stack[-1]["end"]):
                stack.pop()

            metadata = {}
            if line_number in loop_lines:
                spec = loop_lines[line_number]
                iter_key = (call_key, line_number)
                iteration = loop_iterations.get(iter_key, 0) + 1
                loop_iterations[iter_key] = iteration
                if not stack or stack[-1]["start"] != line_number:
                    stack.append({"start": line_number, "end": spec["endLine"], "kind": spec["kind"]})
                metadata = {
                    "loopLine": line_number,
                    "loopKind": spec["kind"],
                    "iteration": iteration,
                    "phase": "condition",
                }
            elif stack:
                top_loop = stack[-1]
                iteration = loop_iterations.get((call_key, top_loop["start"]), 1)
                metadata = {
                    "loopLine": top_loop["start"],
                    "loopKind": top_loop["kind"],
                    "iteration": iteration,
                    "phase": "body",
                }

            event_index = len(events)
            events.append({
                "step": event_index + 1,
                "type": "line",
                "line": line_number,
                "source": source_line,
                "function": display_func,
                "callId": call_id,
                "parentCallId": parent_call_id,
                "depth": depth,
                "variables": merged,
                "scopes": {"local": local_vars, "global": global_vars},
                "types": types,
                "metadata": metadata,
            })

            if line_number in if_lines:
                pending_if[call_key] = (event_index, if_lines[line_number])

            return trace_function

        if event == "return":
            call_key = call_id or 0
            finalize_pending_if(call_key, line_number + 1)

            events.append({
                "step": len(events) + 1,
                "type": "return",
                "line": line_number,
                "source": source_line,
                "function": display_func,
                "callId": call_id,
                "parentCallId": parent_call_id,
                "depth": depth,
                "variables": merged,
                "scopes": {"local": local_vars, "global": global_vars},
                "types": types,
                "returnValue": serialize_value(arg),
                "metadata": {},
            })

            # Clean up loop counters scoped to this call
            for k in [k for k in loop_iterations if k[0] == call_key]:
                del loop_iterations[k]
            active_loops.pop(call_key, None)

            if call_info and call_stack and call_stack[-1]["callId"] == call_id:
                call_stack.pop()
            frame_to_call.pop(frame_key, None)
            return trace_function

        if event == "exception":
            exc_type, exc_val, _ = arg
            events.append({
                "step": len(events) + 1,
                "type": "error",
                "line": line_number,
                "source": source_line,
                "function": display_func,
                "callId": call_id,
                "parentCallId": parent_call_id,
                "depth": depth,
                "variables": merged,
                "scopes": {"local": local_vars, "global": global_vars},
                "types": types,
                "metadata": {
                    "exception": exc_type.__name__,
                    "message": str(exc_val)[:300],
                },
            })
            return trace_function

        return trace_function

    stdout_buffer = LimitedOutput(MAX_OUTPUT_CHARS)
    stderr_buffer = LimitedOutput(MAX_OUTPUT_CHARS)

    original_stdin = sys.stdin
    execution_error = None
    namespace = {"__name__": "__main__"}

    try:
        compiled_code = compile(code, "<user_code>", "exec")
        sys.stdin = io.StringIO(user_input)

        with redirect_stdout(stdout_buffer), redirect_stderr(stderr_buffer):
            sys.settrace(trace_function)
            try:
                exec(compiled_code, namespace)
            finally:
                sys.settrace(None)

    except BaseException as error:
        tb_entries = traceback.extract_tb(error.__traceback__)
        user_line = None
        for entry in reversed(tb_entries):
            if entry.filename == "<user_code>":
                user_line = entry.lineno
                break
        execution_error = {
            "type": type(error).__name__,
            "message": str(error)[:500],
            "line": user_line,
            "traceback": "".join(
                traceback.format_exception(type(error), error, error.__traceback__)
            )[-3000:],
        }
    finally:
        sys.settrace(None)
        sys.stdin = original_stdin

    return {
        "status": "error" if execution_error else "success",
        "events": events,
        "eventCount": len(events),
        "truncated": truncated,
        "output": stdout_buffer.getvalue(),
        "errorOutput": stderr_buffer.getvalue(),
        "outputTruncated": stdout_buffer.truncated or stderr_buffer.truncated,
        "error": execution_error,
    }


if __name__ == "__main__":
    try:
        request = json.load(sys.stdin)
        result = run_trace(request)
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
            },
        }

    print(json.dumps(result, allow_nan=False))
