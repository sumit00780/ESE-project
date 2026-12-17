import com.sun.jdi.*;
import com.sun.jdi.connect.Connector;
import com.sun.jdi.connect.ListeningConnector;
import com.sun.jdi.event.*;
import com.sun.jdi.request.*;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class Tracer {

    private static final int MAX_EVENTS = 1500;
    private static final int MAX_CODE_LENGTH = 50000;
    private static final int MAX_INPUT_LENGTH = 20000;
    private static final int MAX_OUTPUT_CHARS = 10000;
    private static final int MAX_COLLECTION_ITEMS = 50;
    private static final long COMPILE_TIMEOUT_MS = 10000;
    private static final long DEBUG_TIMEOUT_MS = 11000;

    static class CallFrameInfo {
        int callId;
        Integer parentCallId;
        int depth;
        String functionName;
        int entryFrameCount;

        CallFrameInfo(int callId, Integer parentCallId, int depth, String functionName, int entryFrameCount) {
            this.callId = callId;
            this.parentCallId = parentCallId;
            this.depth = depth;
            this.functionName = functionName;
            this.entryFrameCount = entryFrameCount;
        }
    }

    static class TraceEvent {
        int step;
        String type;
        int line;
        String source;
        String function;
        Integer callId;
        Integer parentCallId;
        int depth;
        Map<String, Object> arguments;
        Map<String, Object> variables;
        Map<String, Object> localScope;
        Map<String, Object> globalScope;
        Map<String, String> types;
        boolean hasReturnValue;
        Object returnValue;
        Map<String, Object> metadata = new LinkedHashMap<>();
    }

    public static void main(String[] args) {
        System.setProperty("java.net.preferIPv4Stack", "true");
        try {
            String rawInput = readAll(System.in);
            Object parsed = new JsonParser(rawInput).parse();
            if (!(parsed instanceof Map)) {
                printErrorResult("InputError", "Invalid JSON payload.", "", "");
                return;
            }
            @SuppressWarnings("unchecked")
            Map<String, Object> payload = (Map<String, Object>) parsed;
            String code = payload.get("code") instanceof String ? (String) payload.get("code") : "";
            String userInput = payload.get("input") instanceof String ? (String) payload.get("input") : "";

            if (code.trim().isEmpty()) {
                printErrorResult("InputError", "Code must be a non-empty string.", "", "");
                return;
            }
            if (code.length() > MAX_CODE_LENGTH) {
                printErrorResult("InputError", "Code exceeds the 50,000 character limit.", "", "");
                return;
            }
            if (userInput.length() > MAX_INPUT_LENGTH) {
                printErrorResult("InputError", "Input exceeds the 20,000 character limit.", "", "");
                return;
            }

            runTrace(code, userInput);
        } catch (Exception e) {
            printErrorResult(
                e.getClass().getSimpleName(),
                e.getMessage() != null ? e.getMessage() : "Java tracer failed.",
                "",
                ""
            );
        }
    }

    private static void runTrace(String code, String userInput) throws Exception {
        Path tempDir = Files.createTempDirectory("traceora-java-");
        try {
            String mainClassName = detectMainClassName(code);
            String sourceFileName = mainClassName + ".java";
            Path sourcePath = tempDir.resolve(sourceFileName);
            Files.writeString(sourcePath, code, StandardCharsets.UTF_8);

            // Compile with debug symbols (-g)
            ProcessBuilder compilePb = new ProcessBuilder(
                "javac", "-g", "-encoding", "UTF-8", "-d", tempDir.toString(), sourcePath.toString()
            );
            Process compileProc = compilePb.start();
            StringBuilder compileOut = new StringBuilder();
            StringBuilder compileErr = new StringBuilder();
            Thread tOut = drainStream(compileProc.getInputStream(), compileOut);
            Thread tErr = drainStream(compileProc.getErrorStream(), compileErr);

            boolean compiledInTime = compileProc.waitFor(COMPILE_TIMEOUT_MS, java.util.concurrent.TimeUnit.MILLISECONDS);
            if (!compiledInTime) {
                compileProc.destroyForcibly();
                printErrorResult("CompilationTimeout", "Java compilation exceeded the time limit.", "", "");
                return;
            }
            tOut.join(1000);
            tErr.join(1000);

            if (compileProc.exitValue() != 0) {
                printErrorResult("CompilationError", "Java compilation failed.", "", compileErr.toString());
                return;
            }

            String[] sourceLines = code.split("\\r?\\n", -1);
            Map<Integer, String> loopHeaders = detectLoopHeaders(sourceLines);

            ListeningConnector connector = null;
            for (ListeningConnector lc : Bootstrap.virtualMachineManager().listeningConnectors()) {
                if ("com.sun.jdi.SocketListen".equals(lc.name())) {
                    connector = lc;
                    break;
                }
            }
            if (connector == null) {
                printErrorResult("TracerError", "JDI SocketListen connector not available.", "", "");
                return;
            }

            Map<String, Connector.Argument> connArgs = connector.defaultArguments();
            if (connArgs.containsKey("localAddress")) {
                connArgs.get("localAddress").setValue("127.0.0.1");
            }
            if (connArgs.containsKey("timeout")) {
                connArgs.get("timeout").setValue("5000");
            }

            String listenAddr = connector.startListening(connArgs);
            int colonIdx = listenAddr.lastIndexOf(':');
            String portStr = colonIdx >= 0 ? listenAddr.substring(colonIdx + 1) : listenAddr;
            String connectAddr = "127.0.0.1:" + portStr.trim();

            ProcessBuilder targetPb = new ProcessBuilder(
                "java",
                "-Djava.net.preferIPv4Stack=true",
                "-cp", tempDir.toString(),
                "-Xms16m", "-Xmx64m",
                "-XX:+UseSerialGC", "-XX:TieredStopAtLevel=1",
                "-agentlib:jdwp=transport=dt_socket,server=n,suspend=y,address=" + connectAddr,
                mainClassName
            );
            Process targetProc = targetPb.start();

            // Write stdin and close immediately
            try (OutputStream stdin = targetProc.getOutputStream()) {
                stdin.write(userInput.getBytes(StandardCharsets.UTF_8));
                stdin.flush();
            } catch (IOException ignored) {}

            StringBuilder stdoutBuf = new StringBuilder();
            StringBuilder stderrBuf = new StringBuilder();
            Thread outDrain = drainStream(targetProc.getInputStream(), stdoutBuf);
            Thread errDrain = drainStream(targetProc.getErrorStream(), stderrBuf);

            VirtualMachine vm;
            try {
                vm = connector.accept(connArgs);
            } catch (Exception acceptErr) {
                targetProc.destroyForcibly();
                outDrain.join(500);
                errDrain.join(500);
                throw new RuntimeException(
                    "JDI accept failed (" + connectAddr + "): " + acceptErr.getMessage()
                    + (stderrBuf.length() > 0 ? " | stderr: " + stderrBuf : ""),
                    acceptErr
                );
            } finally {
                try { connector.stopListening(connArgs); } catch (Exception ignored) {}
            }

            AtomicBoolean timedOut = new AtomicBoolean(false);
            Thread watchdog = new Thread(() -> {
                try {
                    Thread.sleep(DEBUG_TIMEOUT_MS);
                    timedOut.set(true);
                    try { vm.exit(1); } catch (Exception ignored) {}
                    targetProc.destroyForcibly();
                } catch (InterruptedException ignored) {}
            });
            watchdog.setDaemon(true);
            watchdog.start();

            List<TraceEvent> events = new ArrayList<>();
            boolean truncated = false;
            Map<String, Object> runtimeError = null;

            EventRequestManager erm = vm.eventRequestManager();

            MethodEntryRequest entryReq = erm.createMethodEntryRequest();
            addJdkExclusions(entryReq);
            entryReq.setSuspendPolicy(EventRequest.SUSPEND_EVENT_THREAD);
            entryReq.enable();

            MethodExitRequest exitReq = erm.createMethodExitRequest();
            addJdkExclusions(exitReq);
            exitReq.setSuspendPolicy(EventRequest.SUSPEND_EVENT_THREAD);
            exitReq.enable();

            ExceptionRequest excReq = erm.createExceptionRequest(null, false, true);
            excReq.setSuspendPolicy(EventRequest.SUSPEND_EVENT_THREAD);
            excReq.enable();

            Deque<CallFrameInfo> callStack = new ArrayDeque<>();
            Map<Integer, Map<Integer, Integer>> loopIterCounts = new HashMap<>();
            Map<Integer, Deque<Integer>> activeLoopsByCall = new HashMap<>();
            int nextCallId = 1;
            StepRequest activeStepReq = null;
            String lastSourceKey = "";
            String lastLineEventSig = "";

            EventQueue queue = vm.eventQueue();
            boolean vmRunning = true;

            while (vmRunning) {
                EventSet eventSet;
                try {
                    eventSet = queue.remove();
                } catch (VMDisconnectedException e) {
                    break;
                }

                for (Event ev : eventSet) {
                    if (ev instanceof VMDeathEvent || ev instanceof VMDisconnectEvent) {
                        vmRunning = false;
                        break;
                    }

                    if (ev instanceof MethodEntryEvent) {
                        MethodEntryEvent me = (MethodEntryEvent) ev;
                        Method method = me.method();
                        ReferenceType declType = method.declaringType();
                        if (!isUserType(declType, sourceFileName)
                            || method.name().equals("<clinit>")
                            || method.isSynthetic()
                            || method.isBridge()
                            || method.name().startsWith("lambda$")) {
                            continue;
                        }

                        if (activeStepReq == null) {
                            activeStepReq = erm.createStepRequest(me.thread(), StepRequest.STEP_LINE, StepRequest.STEP_INTO);
                            addJdkExclusions(activeStepReq);
                            activeStepReq.setSuspendPolicy(EventRequest.SUSPEND_EVENT_THREAD);
                            activeStepReq.enable();
                        }

                        if (events.size() >= MAX_EVENTS) {
                            truncated = true;
                            vm.exit(0);
                            vmRunning = false;
                            break;
                        }

                        int frameCount = safeFrameCount(me.thread());
                        Integer parentId = callStack.isEmpty() ? null : callStack.peek().callId;
                        int callId = nextCallId++;
                        String fnName = method.isConstructor()
                            ? "new " + simpleName(declType.name())
                            : formatMethodName(declType.name(), mainClassName, method.name());
                        CallFrameInfo frameInfo = new CallFrameInfo(callId, parentId, callStack.size() + 1, fnName, frameCount);
                        callStack.push(frameInfo);
                        activeLoopsByCall.put(callId, new ArrayDeque<>());

                        int line = safeLine(me.location());
                        if (line <= 0) line = findMethodDeclLine(method);

                        Snapshot snap = captureSnapshot(me.thread(), declType, true);
                        TraceEvent te = new TraceEvent();
                        te.step = events.size() + 1;
                        te.type = "call";
                        te.line = Math.max(1, line);
                        te.source = getSourceLine(sourceLines, te.line);
                        te.function = fnName;
                        te.callId = callId;
                        te.parentCallId = parentId;
                        te.depth = frameInfo.depth;
                        te.arguments = new LinkedHashMap<>(snap.arguments);
                        te.variables = new LinkedHashMap<>(snap.merged);
                        te.localScope = new LinkedHashMap<>(snap.local);
                        te.globalScope = new LinkedHashMap<>(snap.global);
                        te.types = new LinkedHashMap<>(snap.types);
                        events.add(te);
                    } else if (ev instanceof StepEvent) {
                        StepEvent se = (StepEvent) ev;
                        Location loc = se.location();
                        if (!isUserLocation(loc, sourceFileName)) {
                            continue;
                        }
                        Method stepMethod = loc.method();
                        if (stepMethod != null && (stepMethod.isSynthetic() || stepMethod.isBridge() || stepMethod.name().startsWith("lambda$"))) {
                            continue;
                        }

                        if (events.size() >= MAX_EVENTS) {
                            truncated = true;
                            vm.exit(0);
                            vmRunning = false;
                            break;
                        }

                        int line = loc.lineNumber();
                        if (line < 1 || line > sourceLines.length) continue;

                        CallFrameInfo current = callStack.isEmpty() ? null : callStack.peek();
                        Integer callId = current != null ? current.callId : null;
                        Integer parentId = current != null ? current.parentCallId : null;
                        int depth = current != null ? current.depth : 0;
                        String fnName = current != null ? current.functionName : "main";

                        String sig = callId + ":" + line;
                        if (sig.equals(lastLineEventSig)) {
                            continue;
                        }
                        lastLineEventSig = sig;

                        Snapshot snap = captureSnapshot(se.thread(), loc.declaringType(), false);
                        TraceEvent te = new TraceEvent();
                        te.step = events.size() + 1;
                        te.type = "line";
                        te.line = line;
                        te.source = getSourceLine(sourceLines, line);
                        te.function = fnName;
                        te.callId = callId;
                        te.parentCallId = parentId;
                        te.depth = depth;
                        te.variables = snap.merged;
                        te.localScope = snap.local;
                        te.globalScope = snap.global;
                        te.types = snap.types;

                        if (callId != null && loopHeaders.containsKey(line)) {
                            Map<Integer, Integer> counts = loopIterCounts.computeIfAbsent(callId, k -> new HashMap<>());
                            int iter = counts.getOrDefault(line, 0) + 1;
                            counts.put(line, iter);
                            te.metadata.put("loopLine", line);
                            te.metadata.put("loopKind", loopHeaders.get(line));
                            te.metadata.put("iteration", iter);
                            te.metadata.put("phase", "condition");
                        }

                        events.add(te);
                    } else if (ev instanceof MethodExitEvent) {
                        MethodExitEvent mx = (MethodExitEvent) ev;
                        Method method = mx.method();
                        ReferenceType declType = method.declaringType();
                        if (!isUserType(declType, sourceFileName)
                            || method.name().equals("<clinit>")
                            || method.isSynthetic()
                            || method.isBridge()
                            || method.name().startsWith("lambda$")) {
                            continue;
                        }
                        if (callStack.isEmpty()) continue;

                        if (events.size() >= MAX_EVENTS) {
                            truncated = true;
                            vm.exit(0);
                            vmRunning = false;
                            break;
                        }

                        CallFrameInfo popped = callStack.pop();
                        loopIterCounts.remove(popped.callId);
                        activeLoopsByCall.remove(popped.callId);
                        lastLineEventSig = "";

                        int line = safeLine(mx.location());
                        if (line <= 0) line = findMethodDeclLine(method);

                        Snapshot snap = captureSnapshot(mx.thread(), declType, false);
                        TraceEvent te = new TraceEvent();
                        te.step = events.size() + 1;
                        te.type = "return";
                        te.line = Math.max(1, line);
                        te.source = getSourceLine(sourceLines, te.line);
                        te.function = popped.functionName;
                        te.callId = popped.callId;
                        te.parentCallId = popped.parentCallId;
                        te.depth = popped.depth;
                        te.variables = snap.merged;
                        te.localScope = snap.local;
                        te.globalScope = snap.global;
                        te.types = snap.types;
                        te.hasReturnValue = true;
                        te.returnValue = serializeValue(mx.returnValue(), 0, new HashSet<>());
                        events.add(te);
                    } else if (ev instanceof ExceptionEvent) {
                        ExceptionEvent ex = (ExceptionEvent) ev;
                        Location loc = ex.location();
                        int line = isUserLocation(loc, sourceFileName) ? Math.max(1, safeLine(loc)) : 1;
                        String excTypeName = ex.exception().referenceType().name();
                        String excMsg = readExceptionMessage(ex.exception());

                        runtimeError = new LinkedHashMap<>();
                        runtimeError.put("type", simpleName(excTypeName));
                        runtimeError.put("message", excMsg != null && !excMsg.isEmpty() ? excMsg : excTypeName);
                        runtimeError.put("line", line);

                        if (events.size() < MAX_EVENTS) {
                            CallFrameInfo current = callStack.isEmpty() ? null : callStack.peek();
                            TraceEvent te = new TraceEvent();
                            te.step = events.size() + 1;
                            te.type = "error";
                            te.line = line;
                            te.source = getSourceLine(sourceLines, line);
                            te.function = current != null ? current.functionName : "main";
                            te.callId = current != null ? current.callId : null;
                            te.parentCallId = current != null ? current.parentCallId : null;
                            te.depth = current != null ? current.depth : 0;
                            te.variables = new LinkedHashMap<>();
                            te.localScope = new LinkedHashMap<>();
                            te.globalScope = new LinkedHashMap<>();
                            te.types = new LinkedHashMap<>();
                            te.metadata.put("exception", simpleName(excTypeName));
                            te.metadata.put("message", runtimeError.get("message"));
                            events.add(te);
                        }
                    }
                }

                if (vmRunning) {
                    try {
                        eventSet.resume();
                    } catch (VMDisconnectedException e) {
                        break;
                    }
                }
            }

            watchdog.interrupt();
            targetProc.waitFor(2000, java.util.concurrent.TimeUnit.MILLISECONDS);
            outDrain.join(1000);
            errDrain.join(1000);

            if (timedOut.get()) {
                runtimeError = new LinkedHashMap<>();
                runtimeError.put("type", "ExecutionTimeout");
                runtimeError.put("message", "Java execution exceeded the time limit.");
            } else if (runtimeError == null && targetProc.exitValue() != 0 && stderrBuf.length() > 0) {
                runtimeError = new LinkedHashMap<>();
                runtimeError.put("type", "RuntimeError");
                runtimeError.put("message", truncateStr(stderrBuf.toString().trim(), 500));
            }

            String outStr = stdoutBuf.toString();
            String errStr = stderrBuf.toString();
            boolean outTruncated = outStr.length() > MAX_OUTPUT_CHARS || errStr.length() > MAX_OUTPUT_CHARS;

            Map<String, Object> result = new LinkedHashMap<>();
            result.put("status", runtimeError != null ? "error" : "success");
            result.put("events", convertEvents(events));
            result.put("eventCount", events.size());
            result.put("truncated", truncated);
            result.put("output", truncateStr(outStr, MAX_OUTPUT_CHARS));
            result.put("errorOutput", truncateStr(errStr, MAX_OUTPUT_CHARS));
            result.put("outputTruncated", outTruncated);
            result.put("error", runtimeError);

            System.out.println(toJson(result));
        } finally {
            deleteRecursive(tempDir);
        }
    }

    private static void addJdkExclusions(EventRequest req) {
        String[] excludes = { "java.*", "javax.*", "sun.*", "jdk.*", "com.sun.*", "org.omg.*" };
        for (String ex : excludes) {
            if (req instanceof MethodEntryRequest) ((MethodEntryRequest) req).addClassExclusionFilter(ex);
            else if (req instanceof MethodExitRequest) ((MethodExitRequest) req).addClassExclusionFilter(ex);
            else if (req instanceof StepRequest) ((StepRequest) req).addClassExclusionFilter(ex);
        }
    }

    private static boolean isUserType(ReferenceType type, String sourceFileName) {
        if (type == null) return false;
        String name = type.name();
        if (name.startsWith("java.") || name.startsWith("javax.") || name.startsWith("sun.")
            || name.startsWith("jdk.") || name.startsWith("com.sun.")) {
            return false;
        }
        try {
            return sourceFileName.equals(type.sourceName());
        } catch (AbsentInformationException e) {
            return true;
        }
    }

    private static boolean isUserLocation(Location loc, String sourceFileName) {
        if (loc == null) return false;
        return isUserType(loc.declaringType(), sourceFileName);
    }

    private static int safeFrameCount(ThreadReference thread) {
        try { return thread.frameCount(); } catch (Exception e) { return 0; }
    }

    private static int safeLine(Location loc) {
        try { return loc != null ? loc.lineNumber() : -1; } catch (Exception e) { return -1; }
    }

    private static int findMethodDeclLine(Method method) {
        try {
            Location loc = method.location();
            return loc != null ? Math.max(1, loc.lineNumber()) : 1;
        } catch (Exception e) {
            return 1;
        }
    }

    private static String formatMethodName(String className, String mainClassName, String methodName) {
        if (className.equals(mainClassName)) return methodName;
        return simpleName(className) + "." + methodName;
    }

    private static String simpleName(String fqcn) {
        int idx = fqcn.lastIndexOf('.');
        return idx >= 0 ? fqcn.substring(idx + 1) : fqcn;
    }

    static class Snapshot {
        Map<String, Object> arguments = new LinkedHashMap<>();
        Map<String, Object> local = new LinkedHashMap<>();
        Map<String, Object> global = new LinkedHashMap<>();
        Map<String, Object> merged = new LinkedHashMap<>();
        Map<String, String> types = new LinkedHashMap<>();
    }

    private static Snapshot captureSnapshot(ThreadReference thread, ReferenceType declType, boolean entryOnly) {
        Snapshot snap = new Snapshot();
        try {
            if (thread.frameCount() == 0) return snap;
            StackFrame frame = thread.frame(0);

            if (declType != null) {
                for (Field field : declType.fields()) {
                    if (field.isStatic() && !field.isSynthetic()) {
                        Value v = declType.getValue(field);
                        snap.global.put(field.name(), serializeValue(v, 0, new HashSet<>()));
                        snap.types.put(field.name(), field.typeName());
                    }
                }
            }

            ObjectReference thisObj = frame.thisObject();
            if (thisObj != null) {
                Object serThis = serializeValue(thisObj, 0, new HashSet<>());
                snap.local.put("this", serThis);
                snap.types.put("this", simpleName(thisObj.referenceType().name()));
            }

            try {
                List<LocalVariable> visible = frame.visibleVariables();
                Map<LocalVariable, Value> values = frame.getValues(visible);
                for (LocalVariable lv : visible) {
                    if (entryOnly && !lv.isArgument()) continue;
                    Value val = values.get(lv);
                    Object ser = serializeValue(val, 0, new HashSet<>());
                    snap.local.put(lv.name(), ser);
                    snap.types.put(lv.name(), simpleName(lv.typeName()));
                    if (lv.isArgument()) {
                        snap.arguments.put(lv.name(), ser);
                    }
                }
            } catch (AbsentInformationException ignored) {}

            snap.merged.putAll(snap.global);
            snap.merged.putAll(snap.local);
        } catch (Exception ignored) {}
        return snap;
    }

    private static Object serializeValue(Value val, int depth, Set<Long> seen) {
        return serializeValue(val, depth, seen, 6);
    }

    private static Object serializeValue(Value val, int depth, Set<Long> seen, int maxDepth) {
        if (val == null) return null;
        if (val instanceof VoidValue) return null;
        if (val instanceof BooleanValue) return ((BooleanValue) val).value();
        if (val instanceof ByteValue) return ((ByteValue) val).value();
        if (val instanceof ShortValue) return ((ShortValue) val).value();
        if (val instanceof IntegerValue) return ((IntegerValue) val).value();
        if (val instanceof LongValue) return ((LongValue) val).value();
        if (val instanceof FloatValue) {
            float f = ((FloatValue) val).value();
            return Float.isFinite(f) ? f : String.valueOf(f);
        }
        if (val instanceof DoubleValue) {
            double d = ((DoubleValue) val).value();
            return Double.isFinite(d) ? d : String.valueOf(d);
        }
        if (val instanceof CharValue) return String.valueOf(((CharValue) val).value());
        if (val instanceof StringReference) return truncateStr(((StringReference) val).value(), 200);

        if (val instanceof ArrayReference) {
            if (depth >= maxDepth) return "<max depth>";
            ArrayReference arr = (ArrayReference) val;
            long id = arr.uniqueID();
            if (!seen.add(id)) return "<circular>";
            try {
                int len = arr.length();
                int limit = Math.min(len, MAX_COLLECTION_ITEMS);
                List<Object> items = new ArrayList<>();
                List<Value> raw = arr.getValues(0, limit);
                for (Value item : raw) {
                    items.add(serializeValue(item, depth + 1, seen, maxDepth));
                }
                if (len > MAX_COLLECTION_ITEMS) items.add("<truncated>");
                return items;
            } finally {
                seen.remove(id);
            }
        }

        if (val instanceof ObjectReference) {
            ObjectReference obj = (ObjectReference) val;
            String typeName = obj.referenceType().name();

            // Boxed primitives
            if (typeName.equals("java.lang.Integer") || typeName.equals("java.lang.Long")
                || typeName.equals("java.lang.Double") || typeName.equals("java.lang.Float")
                || typeName.equals("java.lang.Boolean") || typeName.equals("java.lang.Character")
                || typeName.equals("java.lang.Byte") || typeName.equals("java.lang.Short")) {
                Field f = obj.referenceType().fieldByName("value");
                if (f != null) return serializeValue(obj.getValue(f), depth, seen, maxDepth);
            }

            boolean isChainUserObj = !typeName.startsWith("java.") && !typeName.startsWith("javax.")
                && (obj.referenceType().fieldByName("next") != null
                    || obj.referenceType().fieldByName("left") != null
                    || obj.referenceType().fieldByName("right") != null
                    || obj.referenceType().fieldByName("children") != null);
            int effectiveMax = isChainUserObj ? Math.max(maxDepth, 30) : maxDepth;

            if (depth >= effectiveMax) {
                return "<max depth>";
            }

            long id = obj.uniqueID();
            if (!seen.add(id)) return "<circular>";
            try {
                // ArrayList / Vector / Stack
                if (typeName.equals("java.util.ArrayList") || typeName.equals("java.util.Vector")
                    || typeName.equals("java.util.Stack") || typeName.equals("java.util.Arrays$ArrayList")) {
                    if (typeName.equals("java.util.Arrays$ArrayList")) {
                        Field aField = obj.referenceType().fieldByName("a");
                        if (aField != null) return serializeValue(obj.getValue(aField), depth + 1, seen, effectiveMax);
                    }
                    Field dataField = obj.referenceType().fieldByName("elementData");
                    Field sizeField = obj.referenceType().fieldByName(
                        typeName.equals("java.util.ArrayList") ? "size" : "elementCount"
                    );
                    if (dataField != null && sizeField != null) {
                        Value arrVal = obj.getValue(dataField);
                        Value sizeVal = obj.getValue(sizeField);
                        if (arrVal instanceof ArrayReference && sizeVal instanceof IntegerValue) {
                            ArrayReference arr = (ArrayReference) arrVal;
                            int size = Math.min(((IntegerValue) sizeVal).value(), MAX_COLLECTION_ITEMS);
                            List<Object> items = new ArrayList<>();
                            for (int i = 0; i < size && i < arr.length(); i++) {
                                items.add(serializeValue(arr.getValue(i), depth + 1, seen, effectiveMax));
                            }
                            if (typeName.equals("java.util.Stack")) {
                                Map<String, Object> tagged = new LinkedHashMap<>();
                                tagged.put("__type__", "stack");
                                tagged.put("values", items);
                                return tagged;
                            }
                            return items;
                        }
                    }
                }

                // LinkedList
                if (typeName.equals("java.util.LinkedList")) {
                    Field firstField = obj.referenceType().fieldByName("first");
                    if (firstField != null) {
                        List<Object> items = new ArrayList<>();
                        Value cur = obj.getValue(firstField);
                        int count = 0;
                        while (cur instanceof ObjectReference && count++ < MAX_COLLECTION_ITEMS) {
                            ObjectReference nodeRef = (ObjectReference) cur;
                            Field itemF = nodeRef.referenceType().fieldByName("item");
                            Field nextF = nodeRef.referenceType().fieldByName("next");
                            items.add(itemF != null ? serializeValue(nodeRef.getValue(itemF), depth + 1, seen, effectiveMax) : null);
                            cur = nextF != null ? nodeRef.getValue(nextF) : null;
                        }
                        return items;
                    }
                }

                // PriorityQueue (0-indexed min/max binary heap backing array)
                if (typeName.equals("java.util.PriorityQueue")) {
                    Field queueF = obj.referenceType().fieldByName("queue");
                    Field sizeF = obj.referenceType().fieldByName("size");
                    Field compF = obj.referenceType().fieldByName("comparator");
                    if (queueF != null && sizeF != null) {
                        Value qVal = obj.getValue(queueF);
                        Value sVal = obj.getValue(sizeF);
                        Value compVal = compF != null ? obj.getValue(compF) : null;
                        if (qVal instanceof ArrayReference && sVal instanceof IntegerValue) {
                            ArrayReference arr = (ArrayReference) qVal;
                            int size = Math.min(((IntegerValue) sVal).value(), MAX_COLLECTION_ITEMS);
                            List<Object> items = new ArrayList<>();
                            for (int i = 0; i < size && i < arr.length(); i++) {
                                items.add(serializeValue(arr.getValue(i), depth + 1, seen, effectiveMax));
                            }
                            Map<String, Object> tagged = new LinkedHashMap<>();
                            tagged.put("__type__", "heap");
                            tagged.put("values", items);
                            tagged.put("hasComparator", compVal != null);
                            return tagged;
                        }
                    }
                }

                // ArrayDeque
                if (typeName.equals("java.util.ArrayDeque")) {
                    Field elemsF = obj.referenceType().fieldByName("elements");
                    Field headF = obj.referenceType().fieldByName("head");
                    Field tailF = obj.referenceType().fieldByName("tail");
                    if (elemsF != null && headF != null && tailF != null) {
                        Value elemsVal = obj.getValue(elemsF);
                        Value headVal = obj.getValue(headF);
                        Value tailVal = obj.getValue(tailF);
                        if (elemsVal instanceof ArrayReference && headVal instanceof IntegerValue && tailVal instanceof IntegerValue) {
                            ArrayReference arr = (ArrayReference) elemsVal;
                            int head = ((IntegerValue) headVal).value();
                            int tail = ((IntegerValue) tailVal).value();
                            int cap = arr.length();
                            List<Object> items = new ArrayList<>();
                            int idx = head;
                            int count = 0;
                            while (idx != tail && count++ < MAX_COLLECTION_ITEMS && cap > 0) {
                                items.add(serializeValue(arr.getValue(idx), depth + 1, seen, effectiveMax));
                                idx = (idx + 1) % cap;
                            }
                            Map<String, Object> tagged = new LinkedHashMap<>();
                            tagged.put("__type__", "queue");
                            tagged.put("values", items);
                            return tagged;
                        }
                    }
                }

                // HashMap / LinkedHashMap
                if (typeName.equals("java.util.HashMap") || typeName.equals("java.util.LinkedHashMap")) {
                    Field tableF = obj.referenceType().fieldByName("table");
                    Map<String, Object> mapOut = new LinkedHashMap<>();
                    if (tableF != null) {
                        Value tableVal = obj.getValue(tableF);
                        if (tableVal instanceof ArrayReference) {
                            ArrayReference tableArr = (ArrayReference) tableVal;
                            int count = 0;
                            for (int i = 0; i < tableArr.length() && count < MAX_COLLECTION_ITEMS; i++) {
                                Value nodeVal = tableArr.getValue(i);
                                while (nodeVal instanceof ObjectReference && count < MAX_COLLECTION_ITEMS) {
                                    ObjectReference nodeObj = (ObjectReference) nodeVal;
                                    Field kF = nodeObj.referenceType().fieldByName("key");
                                    Field vF = nodeObj.referenceType().fieldByName("value");
                                    Field nF = nodeObj.referenceType().fieldByName("next");
                                    Object kSer = kF != null ? serializeValue(nodeObj.getValue(kF), depth + 1, seen, effectiveMax) : "null";
                                    Object vSer = vF != null ? serializeValue(nodeObj.getValue(vF), depth + 1, seen, effectiveMax) : null;
                                    mapOut.put(String.valueOf(kSer), vSer);
                                    count++;
                                    nodeVal = nF != null ? nodeObj.getValue(nF) : null;
                                }
                            }
                        }
                    }
                    Map<String, Object> taggedMap = new LinkedHashMap<>();
                    taggedMap.put("__type__", "Map");
                    taggedMap.put("entries", mapOut);
                    return taggedMap;
                }

                // HashSet / LinkedHashSet
                if (typeName.equals("java.util.HashSet") || typeName.equals("java.util.LinkedHashSet")) {
                    Field mapF = obj.referenceType().fieldByName("map");
                    List<Object> setItems = new ArrayList<>();
                    if (mapF != null) {
                        Object backing = serializeValue(obj.getValue(mapF), depth + 1, seen, effectiveMax);
                        if (backing instanceof Map) {
                            setItems.addAll(((Map<?, ?>) backing).keySet());
                        }
                    }
                    Map<String, Object> tagged = new LinkedHashMap<>();
                    tagged.put("__type__", "Set");
                    tagged.put("values", setItems);
                    return tagged;
                }

                // User classes (Node, TreeNode, etc.)
                if (!typeName.startsWith("java.") && !typeName.startsWith("javax.")) {
                    Map<String, Object> fieldsMap = new LinkedHashMap<>();
                    fieldsMap.put("__class__", simpleName(typeName));
                    fieldsMap.put("__id__", id);
                    int count = 0;
                    for (Field f : obj.referenceType().allFields()) {
                        if (f.isStatic() || f.isSynthetic()) continue;
                        if (count++ >= 25) break;
                        fieldsMap.put(f.name(), serializeValue(obj.getValue(f), depth + 1, seen, effectiveMax));
                    }
                    return fieldsMap;
                }

                return "<" + simpleName(typeName) + ">";
            } finally {
                seen.remove(id);
            }
        }

        return "<" + simpleName(val.type().name()) + ">";
    }

    private static String readExceptionMessage(ObjectReference exc) {
        try {
            Field msgField = exc.referenceType().fieldByName("detailMessage");
            if (msgField != null) {
                Value v = exc.getValue(msgField);
                if (v instanceof StringReference) {
                    return ((StringReference) v).value();
                }
            }
        } catch (Exception ignored) {}
        return "";
    }

    private static String detectMainClassName(String code) {
        Matcher publicClass = Pattern.compile("\\bpublic\\s+class\\s+([A-Za-z_]\\w*)").matcher(code);
        if (publicClass.find()) return publicClass.group(1);

        Matcher anyClass = Pattern.compile("\\bclass\\s+([A-Za-z_]\\w*)").matcher(code);
        if (anyClass.find()) return anyClass.group(1);

        return "Main";
    }

    private static Map<Integer, String> detectLoopHeaders(String[] lines) {
        Map<Integer, String> map = new HashMap<>();
        Pattern p = Pattern.compile("^\\s*(for|while)\\s*\\(");
        for (int i = 0; i < lines.length; i++) {
            Matcher m = p.matcher(lines[i]);
            if (m.find()) {
                map.put(i + 1, m.group(1));
            }
        }
        return map;
    }

    private static String getSourceLine(String[] lines, int line) {
        if (line >= 1 && line <= lines.length) return lines[line - 1].trim();
        return "";
    }

    private static List<Map<String, Object>> convertEvents(List<TraceEvent> events) {
        List<Map<String, Object>> list = new ArrayList<>();
        for (TraceEvent te : events) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("step", te.step);
            m.put("type", te.type);
            m.put("line", te.line);
            m.put("source", te.source);
            m.put("function", te.function);
            m.put("callId", te.callId);
            m.put("parentCallId", te.parentCallId);
            m.put("depth", te.depth);
            if (te.arguments != null) m.put("arguments", te.arguments);
            m.put("variables", te.variables);
            Map<String, Object> scopes = new LinkedHashMap<>();
            scopes.put("local", te.localScope);
            scopes.put("global", te.globalScope);
            m.put("scopes", scopes);
            m.put("types", te.types);
            if (te.hasReturnValue) m.put("returnValue", te.returnValue);
            m.put("metadata", te.metadata);
            list.add(m);
        }
        return list;
    }

    private static Thread drainStream(InputStream is, StringBuilder sb) {
        Thread t = new Thread(() -> {
            try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                char[] buf = new char[1024];
                int n;
                while ((n = br.read(buf)) != -1) {
                    if (sb.length() < MAX_OUTPUT_CHARS + 500) {
                        sb.append(buf, 0, n);
                    }
                }
            } catch (IOException ignored) {}
        });
        t.setDaemon(true);
        t.start();
        return t;
    }

    private static String readAll(InputStream is) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = is.read(buf)) != -1) {
            baos.write(buf, 0, n);
        }
        return baos.toString(StandardCharsets.UTF_8);
    }

    private static String truncateStr(String s, int max) {
        if (s == null) return "";
        return s.length() <= max ? s : s.substring(0, max);
    }

    private static void deleteRecursive(Path root) {
        try {
            if (!Files.exists(root)) return;
            Files.walk(root)
                .sorted(Comparator.reverseOrder())
                .forEach(p -> { try { Files.deleteIfExists(p); } catch (IOException ignored) {} });
        } catch (IOException ignored) {}
    }

    private static void printErrorResult(String type, String message, String output, String errorOutput) {
        Map<String, Object> err = new LinkedHashMap<>();
        err.put("type", type);
        err.put("message", truncateStr(message, 500));

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("status", "error");
        res.put("events", Collections.emptyList());
        res.put("eventCount", 0);
        res.put("truncated", false);
        res.put("output", truncateStr(output, MAX_OUTPUT_CHARS));
        res.put("errorOutput", truncateStr(errorOutput, MAX_OUTPUT_CHARS));
        res.put("outputTruncated", output.length() > MAX_OUTPUT_CHARS || errorOutput.length() > MAX_OUTPUT_CHARS);
        res.put("error", err);
        System.out.println(toJson(res));
    }

    // Minimal compliant JSON serializer
    private static String toJson(Object value) {
        StringBuilder sb = new StringBuilder();
        writeJson(value, sb);
        return sb.toString();
    }

    @SuppressWarnings("unchecked")
    private static void writeJson(Object value, StringBuilder sb) {
        if (value == null) {
            sb.append("null");
        } else if (value instanceof Boolean || value instanceof Number) {
            sb.append(value.toString());
        } else if (value instanceof String) {
            sb.append('"');
            String s = (String) value;
            for (int i = 0; i < s.length(); i++) {
                char c = s.charAt(i);
                switch (c) {
                    case '"': sb.append("\\\""); break;
                    case '\\': sb.append("\\\\"); break;
                    case '\b': sb.append("\\b"); break;
                    case '\f': sb.append("\\f"); break;
                    case '\n': sb.append("\\n"); break;
                    case '\r': sb.append("\\r"); break;
                    case '\t': sb.append("\\t"); break;
                    default:
                        if (c < 0x20) sb.append(String.format("\\u%04x", (int) c));
                        else sb.append(c);
                }
            }
            sb.append('"');
        } else if (value instanceof Map) {
            sb.append('{');
            boolean first = true;
            for (Map.Entry<String, Object> e : ((Map<String, Object>) value).entrySet()) {
                if (!first) sb.append(',');
                first = false;
                writeJson(String.valueOf(e.getKey()), sb);
                sb.append(':');
                writeJson(e.getValue(), sb);
            }
            sb.append('}');
        } else if (value instanceof Collection) {
            sb.append('[');
            boolean first = true;
            for (Object item : (Collection<?>) value) {
                if (!first) sb.append(',');
                first = false;
                writeJson(item, sb);
            }
            sb.append(']');
        } else {
            writeJson(value.toString(), sb);
        }
    }

    // Minimal compliant JSON parser
    static class JsonParser {
        private final String s;
        private int pos = 0;

        JsonParser(String s) { this.s = s != null ? s : ""; }

        Object parse() {
            skipWs();
            if (pos >= s.length()) return null;
            return readValue();
        }

        private Object readValue() {
            skipWs();
            if (pos >= s.length()) throw new RuntimeException("Unexpected end of JSON");
            char c = s.charAt(pos);
            if (c == '{') return readObject();
            if (c == '[') return readArray();
            if (c == '"') return readString();
            if (c == 't') { pos += 4; return Boolean.TRUE; }
            if (c == 'f') { pos += 5; return Boolean.FALSE; }
            if (c == 'n') { pos += 4; return null; }
            return readNumber();
        }

        private Map<String, Object> readObject() {
            pos++; // '{'
            Map<String, Object> map = new LinkedHashMap<>();
            skipWs();
            if (pos < s.length() && s.charAt(pos) == '}') { pos++; return map; }
            while (pos < s.length()) {
                skipWs();
                String key = readString();
                skipWs();
                if (pos >= s.length() || s.charAt(pos) != ':') throw new RuntimeException("Expected ':'");
                pos++;
                Object val = readValue();
                map.put(key, val);
                skipWs();
                if (pos < s.length() && s.charAt(pos) == ',') { pos++; continue; }
                if (pos < s.length() && s.charAt(pos) == '}') { pos++; break; }
                throw new RuntimeException("Malformed JSON object");
            }
            return map;
        }

        private List<Object> readArray() {
            pos++; // '['
            List<Object> list = new ArrayList<>();
            skipWs();
            if (pos < s.length() && s.charAt(pos) == ']') { pos++; return list; }
            while (pos < s.length()) {
                list.add(readValue());
                skipWs();
                if (pos < s.length() && s.charAt(pos) == ',') { pos++; continue; }
                if (pos < s.length() && s.charAt(pos) == ']') { pos++; break; }
                throw new RuntimeException("Malformed JSON array");
            }
            return list;
        }

        private String readString() {
            if (s.charAt(pos) != '"') throw new RuntimeException("Expected string");
            pos++;
            StringBuilder sb = new StringBuilder();
            while (pos < s.length()) {
                char c = s.charAt(pos++);
                if (c == '"') return sb.toString();
                if (c == '\\' && pos < s.length()) {
                    char esc = s.charAt(pos++);
                    switch (esc) {
                        case '"': sb.append('"'); break;
                        case '\\': sb.append('\\'); break;
                        case '/': sb.append('/'); break;
                        case 'b': sb.append('\b'); break;
                        case 'f': sb.append('\f'); break;
                        case 'n': sb.append('\n'); break;
                        case 'r': sb.append('\r'); break;
                        case 't': sb.append('\t'); break;
                        case 'u':
                            if (pos + 4 <= s.length()) {
                                sb.append((char) Integer.parseInt(s.substring(pos, pos + 4), 16));
                                pos += 4;
                            }
                            break;
                        default: sb.append(esc);
                    }
                } else {
                    sb.append(c);
                }
            }
            throw new RuntimeException("Unterminated string");
        }

        private Number readNumber() {
            int start = pos;
            while (pos < s.length()) {
                char c = s.charAt(pos);
                if ("-0123456789.eE+".indexOf(c) == -1) break;
                pos++;
            }
            String num = s.substring(start, pos);
            return num.contains(".") || num.contains("e") || num.contains("E")
                ? Double.parseDouble(num)
                : Long.parseLong(num);
        }

        private void skipWs() {
            while (pos < s.length() && Character.isWhitespace(s.charAt(pos))) pos++;
        }
    }
}
