require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

const assert = require("assert");
const http = require("http");
const express = require("express");

const { executeCode: executeWithPiston } = require("../src/services/pistonService");
const { executePythonTrace } = require("../src/services/pythonTraceService");
const { executeJavaScriptTrace } = require("../src/services/javascriptTraceService");
const { executeJavaTrace } = require("../src/services/javaTraceService");
const { executeCppTrace } = require("../src/services/cppTraceService");
const { analyzeCode } = require("../src/services/analysisService");
const codeRoutes = require("../src/routes/codeRoutes");
const traceRoutes = require("../src/routes/traceRoutes");
const analysisRoutes = require("../src/routes/analysisRoutes");
const errorMiddleware = require("../src/middleware/errorMiddleware");

const TRACERS = {
  python: executePythonTrace,
  javascript: executeJavaScriptTrace,
  java: executeJavaTrace,
  cpp: executeCppTrace,
};

const PROGRAMS = {
  python: {
    hello: { code: 'print("Hello, Traceora!")', expectedOut: "Hello, Traceora!" },
    varDecl: { code: "x = 42\nname = 'ada'\nprint(x, name)", expectedOut: "42 ada", checkVar: ["x", 42] },
    varUpdate: { code: "a = 5\na = a + 10\na *= 2\nprint(a)", expectedOut: "30", checkVar: ["a", 30] },
    arithmetic: { code: "x = 12\ny = 5\nprint(x + y, x - y, x * y, x // y)", expectedOut: "17 7 60 2" },
    ifElse: { code: "n = 7\nif n % 2 == 0:\n    res = 'even'\nelse:\n    res = 'odd'\nprint(res)", expectedOut: "odd", checkVar: ["res", "odd"] },
    forLoop: { code: "total = 0\nfor i in range(3):\n    total += i\nprint(total)", expectedOut: "3", minLineCount: 3 },
    whileLoop: { code: "c = 3\nwhile c > 0:\n    print(c)\n    c -= 1", expectedOut: "3\n2\n1" },
    nestedLoops: { code: "s = 0\nfor i in range(2):\n    for j in range(3):\n        s += 1\nprint(s)", expectedOut: "6", checkVar: ["s", 6] },
    arrays: { code: "arr = [10, 20]\narr.append(30)\narr[1] = 25\narr.pop()\nprint(len(arr), arr[0], arr[1])", expectedOut: "2 10 25", checkArray: "arr" },
    funcCall: { code: "def add(a, b):\n    return a + b\nprint(add(3, 4))", expectedOut: "7", expectedReturn: 7 },
    nestedCalls: { code: "def dbl(x):\n    return x * 2\ndef quad(x):\n    return dbl(x) + dbl(x)\nprint(quad(3))", expectedOut: "12", minCalls: 3 },
    factorial: { code: "def factorial(n):\n    if n <= 1:\n        return 1\n    return n * factorial(n - 1)\nprint(factorial(4))", expectedOut: "24", expectedCalls: 4, expectedFinalReturn: 24 },
    fibonacci: { code: "def fib(n):\n    if n <= 1:\n        return n\n    return fib(n - 1) + fib(n - 2)\nprint(fib(4))", expectedOut: "3", minCalls: 5, expectedFinalReturn: 3 },
    returnValue: { code: "def square(k):\n    return k * k\nv = square(9)\nprint(v)", expectedOut: "81", expectedReturn: 81 },
    userInput: { code: "val = input().strip()\nprint('hi ' + val)", input: "sumit\n", expectedOut: "hi sumit" },
    runtimeError: { code: "x = 1 / 0\nprint(x)" },
    syntaxError: { code: "def broken(:\n    pass" },
    infiniteLoop: { code: "while True:\n    x = 1" },
    largeOutput: { code: "for i in range(400):\n    print('0123456789012345678901234567890123456789')" },
    linkedList: {
      code: "class Node:\n    def __init__(self, val):\n        self.val = val\n        self.next = None\nhead = Node(10)\nhead.next = Node(20)\nprint(head.val, head.next.val)",
      expectedOut: "10 20",
      checkObjectProp: ["head", "next"],
    },
  },
  javascript: {
    hello: { code: 'console.log("Hello, Traceora!");', expectedOut: "Hello, Traceora!" },
    varDecl: { code: 'let x = 42;\nconst name = "ada";\nconsole.log(x, name);', expectedOut: "42 ada", checkVar: ["x", 42] },
    varUpdate: { code: "let a = 5;\na = a + 10;\na *= 2;\nconsole.log(a);", expectedOut: "30", checkVar: ["a", 30] },
    arithmetic: { code: "let x = 12, y = 5;\nconsole.log(x + y, x - y, x * y, Math.floor(x / y));", expectedOut: "17 7 60 2" },
    ifElse: { code: 'let n = 7, res = "";\nif (n % 2 === 0) res = "even";\nelse res = "odd";\nconsole.log(res);', expectedOut: "odd", checkVar: ["res", "odd"] },
    forLoop: { code: "let total = 0;\nfor (let i = 0; i < 3; i++) {\n  total += i;\n}\nconsole.log(total);", expectedOut: "3", minLineCount: 3 },
    whileLoop: { code: "let c = 3;\nwhile (c > 0) {\n  console.log(c);\n  c--;\n}", expectedOut: "3\n2\n1" },
    nestedLoops: { code: "let s = 0;\nfor (let i = 0; i < 2; i++) {\n  for (let j = 0; j < 3; j++) {\n    s++;\n  }\n}\nconsole.log(s);", expectedOut: "6", checkVar: ["s", 6] },
    arrays: { code: "let arr = [10, 20];\narr.push(30);\narr[1] = 25;\narr.pop();\nconsole.log(arr.length, arr[0], arr[1]);", expectedOut: "2 10 25", checkArray: "arr" },
    funcCall: { code: "function add(a, b) { return a + b; }\nconsole.log(add(3, 4));", expectedOut: "7", expectedReturn: 7 },
    nestedCalls: { code: "function dbl(x) { return x * 2; }\nfunction quad(x) { return dbl(x) + dbl(x); }\nconsole.log(quad(3));", expectedOut: "12", minCalls: 3 },
    factorial: { code: "function factorial(n) {\n  if (n <= 1) return 1;\n  return n * factorial(n - 1);\n}\nconsole.log(factorial(4));", expectedOut: "24", expectedCalls: 4, expectedFinalReturn: 24 },
    fibonacci: { code: "function fib(n) {\n  if (n <= 1) return n;\n  return fib(n - 1) + fib(n - 2);\n}\nconsole.log(fib(4));", expectedOut: "3", minCalls: 5, expectedFinalReturn: 3 },
    returnValue: { code: "function square(k) { return k * k; }\nlet v = square(9);\nconsole.log(v);", expectedOut: "81", expectedReturn: 81 },
    userInput: { code: 'let val = prompt();\nconsole.log("hi " + val);', input: "sumit", expectedOut: "hi sumit", skipPiston: true },
    runtimeError: { code: "let obj = null;\nconsole.log(obj.foo);" },
    syntaxError: { code: "function broken( {" },
    infiniteLoop: { code: "while (true) { let x = 1; }" },
    largeOutput: { code: "for (let i = 0; i < 400; i++) console.log('0123456789012345678901234567890123456789');" },
    linkedList: {
      code: "class Node { constructor(val) { this.val = val; this.next = null; } }\nlet head = new Node(10);\nhead.next = new Node(20);\nconsole.log(head.val, head.next.val);",
      expectedOut: "10 20",
      checkObjectProp: ["head", "next"],
    },
  },
  java: {
    hello: { code: 'public class Main { public static void main(String[] args) { System.out.println("Hello, Traceora!"); } }', expectedOut: "Hello, Traceora!" },
    varDecl: { code: 'public class Main { public static void main(String[] args) {\nint x = 42;\nString name = "ada";\nSystem.out.println(x + " " + name);\n} }', expectedOut: "42 ada", checkVar: ["x", 42] },
    varUpdate: { code: 'public class Main { public static void main(String[] args) {\nint a = 5;\na = a + 10;\na *= 2;\nSystem.out.println(a);\n} }', expectedOut: "30", checkVar: ["a", 30] },
    arithmetic: { code: 'public class Main { public static void main(String[] args) {\nint x = 12, y = 5;\nSystem.out.println((x+y)+" "+(x-y)+" "+(x*y)+" "+(x/y));\n} }', expectedOut: "17 7 60 2" },
    ifElse: { code: 'public class Main { public static void main(String[] args) {\nint n = 7;\nString res;\nif (n % 2 == 0) res = "even";\nelse res = "odd";\nSystem.out.println(res);\n} }', expectedOut: "odd", checkVar: ["res", "odd"] },
    forLoop: { code: 'public class Main { public static void main(String[] args) {\nint total = 0;\nfor (int i = 0; i < 3; i++) {\n  total += i;\n}\nSystem.out.println(total);\n} }', expectedOut: "3", minLineCount: 3 },
    whileLoop: { code: 'public class Main { public static void main(String[] args) {\nint c = 3;\nwhile (c > 0) {\n  System.out.println(c);\n  c--;\n}\n} }', expectedOut: "3\n2\n1" },
    nestedLoops: { code: 'public class Main { public static void main(String[] args) {\nint s = 0;\nfor (int i = 0; i < 2; i++) {\n  for (int j = 0; j < 3; j++) {\n    s++;\n  }\n}\nSystem.out.println(s);\n} }', expectedOut: "6", checkVar: ["s", 6] },
    arrays: { code: 'import java.util.*;\npublic class Main { public static void main(String[] args) {\nArrayList<Integer> arr = new ArrayList<>();\narr.add(10); arr.add(20); arr.add(30);\narr.set(1, 25);\narr.remove(arr.size() - 1);\nSystem.out.println(arr.size() + " " + arr.get(0) + " " + arr.get(1));\n} }', expectedOut: "2 10 25", checkArray: "arr" },
    funcCall: { code: 'public class Main {\nstatic int add(int a, int b) { return a + b; }\npublic static void main(String[] args) { System.out.println(add(3, 4)); }\n}', expectedOut: "7", expectedReturn: 7 },
    nestedCalls: { code: 'public class Main {\nstatic int dbl(int x) { return x * 2; }\nstatic int quad(int x) { return dbl(x) + dbl(x); }\npublic static void main(String[] args) { System.out.println(quad(3)); }\n}', expectedOut: "12", minCalls: 3 },
    factorial: { code: 'public class Main {\nstatic int factorial(int n) {\n  if (n <= 1) return 1;\n  return n * factorial(n - 1);\n}\npublic static void main(String[] args) { System.out.println(factorial(4)); }\n}', expectedOut: "24", expectedCalls: 5, expectedFinalReturn: 24 },
    fibonacci: { code: 'public class Main {\nstatic int fib(int n) {\n  if (n <= 1) return n;\n  return fib(n - 1) + fib(n - 2);\n}\npublic static void main(String[] args) { System.out.println(fib(4)); }\n}', expectedOut: "3", minCalls: 6, expectedFinalReturn: 3 },
    returnValue: { code: 'public class Main {\nstatic int square(int k) { return k * k; }\npublic static void main(String[] args) { int v = square(9); System.out.println(v); }\n}', expectedOut: "81", expectedReturn: 81 },
    userInput: { code: 'import java.util.*;\npublic class Main { public static void main(String[] args) {\nScanner sc = new Scanner(System.in);\nString val = sc.nextLine();\nSystem.out.println("hi " + val);\n} }', input: "sumit\n", expectedOut: "hi sumit" },
    runtimeError: { code: 'public class Main { public static void main(String[] args) { int x = 10 / 0; System.out.println(x); } }' },
    syntaxError: { code: 'public class Main { public static void main(String[] args) { int x = ; } }' },
    infiniteLoop: { code: 'public class Main { public static void main(String[] args) { while (true) {} } }' },
    largeOutput: { code: 'public class Main { public static void main(String[] args) {\nfor (int i = 0; i < 400; i++) System.out.println("0123456789012345678901234567890123456789");\n} }' },
    linkedList: {
      code: 'public class Main {\nstatic class Node { int val; Node next; Node(int v){ val = v; } }\npublic static void main(String[] args) {\nNode head = new Node(10);\nhead.next = new Node(20);\nSystem.out.println(head.val + " " + head.next.val);\n} }',
      expectedOut: "10 20",
      checkObjectProp: ["head", "next"],
    },
  },
  cpp: {
    hello: { code: '#include <iostream>\nint main() { std::cout << "Hello, Traceora!" << std::endl; return 0; }', expectedOut: "Hello, Traceora!" },
    varDecl: { code: '#include <iostream>\n#include <string>\nint main() {\nint x = 42;\nstd::string name = "ada";\nstd::cout << x << " " << name << std::endl;\nreturn 0;\n}', expectedOut: "42 ada", checkVar: ["x", 42] },
    varUpdate: { code: '#include <iostream>\nint main() {\nint a = 5;\na = a + 10;\na *= 2;\nstd::cout << a << std::endl;\nreturn 0;\n}', expectedOut: "30", checkVar: ["a", 30] },
    arithmetic: { code: '#include <iostream>\nint main() {\nint x = 12, y = 5;\nstd::cout << x+y << " " << x-y << " " << x*y << " " << x/y << std::endl;\nreturn 0;\n}', expectedOut: "17 7 60 2" },
    ifElse: { code: '#include <iostream>\n#include <string>\nint main() {\nint n = 7;\nstd::string res;\nif (n % 2 == 0) res = "even";\nelse res = "odd";\nstd::cout << res << std::endl;\nreturn 0;\n}', expectedOut: "odd", checkVar: ["res", "odd"] },
    forLoop: { code: '#include <iostream>\nint main() {\nint total = 0;\nfor (int i = 0; i < 3; i++) {\n  total += i;\n}\nstd::cout << total << std::endl;\nreturn 0;\n}', expectedOut: "3", minLineCount: 3 },
    whileLoop: { code: '#include <iostream>\nint main() {\nint c = 3;\nwhile (c > 0) {\n  std::cout << c << std::endl;\n  c--;\n}\nreturn 0;\n}', expectedOut: "3\n2\n1" },
    nestedLoops: { code: '#include <iostream>\nint main() {\nint s = 0;\nfor (int i = 0; i < 2; i++) {\n  for (int j = 0; j < 3; j++) {\n    s++;\n  }\n}\nstd::cout << s << std::endl;\nreturn 0;\n}', expectedOut: "6", checkVar: ["s", 6] },
    arrays: { code: '#include <iostream>\n#include <vector>\nint main() {\nstd::vector<int> arr = {10, 20};\narr.push_back(30);\narr[1] = 25;\narr.pop_back();\nstd::cout << arr.size() << " " << arr[0] << " " << arr[1] << std::endl;\nreturn 0;\n}', expectedOut: "2 10 25", checkArray: "arr" },
    funcCall: { code: '#include <iostream>\nint add(int a, int b) { return a + b; }\nint main() { std::cout << add(3, 4) << std::endl; return 0; }', expectedOut: "7", expectedReturn: 7 },
    nestedCalls: { code: '#include <iostream>\nint dbl(int x) { return x * 2; }\nint quad(int x) { return dbl(x) + dbl(x); }\nint main() { std::cout << quad(3) << std::endl; return 0; }', expectedOut: "12", minCalls: 3 },
    factorial: { code: '#include <iostream>\nint factorial(int n) {\n  if (n <= 1) return 1;\n  return n * factorial(n - 1);\n}\nint main() { std::cout << factorial(4) << std::endl; return 0; }', expectedOut: "24", expectedCalls: 5, expectedFinalReturn: 24 },
    fibonacci: { code: '#include <iostream>\nint fib(int n) {\n  if (n <= 1) return n;\n  return fib(n - 1) + fib(n - 2);\n}\nint main() { std::cout << fib(4) << std::endl; return 0; }', expectedOut: "3", minCalls: 6, expectedFinalReturn: 3 },
    returnValue: { code: '#include <iostream>\nint square(int k) { return k * k; }\nint main() { int v = square(9); std::cout << v << std::endl; return 0; }', expectedOut: "81", expectedReturn: 81 },
    userInput: { code: '#include <iostream>\n#include <string>\nint main() { std::string val; std::getline(std::cin, val); std::cout << "hi " << val << std::endl; return 0; }', input: "sumit\n", expectedOut: "hi sumit" },
    runtimeError: { code: '#include <iostream>\n#include <csignal>\nint main() { std::raise(SIGFPE); return 0; }' },
    syntaxError: { code: 'int main() { int x = ; return 0; }' },
    infiniteLoop: { code: 'int main() { while (true) {} return 0; }' },
    largeOutput: { code: '#include <iostream>\nint main() {\nfor (int i = 0; i < 400; i++) std::cout << "0123456789012345678901234567890123456789\\n";\nreturn 0;\n}' },
    linkedList: {
      code: '#include <iostream>\nstruct Node { int val; Node* next; Node(int v): val(v), next(nullptr) {} };\nint main() {\nNode* head = new Node(10);\nhead->next = new Node(20);\nstd::cout << head->val << " " << head->next->val << std::endl;\nreturn 0;\n}',
      expectedOut: "10 20",
      checkObjectProp: ["head", "next"],
    },
  },
};

function assertSequentialSteps(events) {
  for (let i = 0; i < events.length; i++) {
    assert.strictEqual(events[i].step, i + 1, `Expected step ${i + 1}, got ${events[i].step}`);
  }
}

async function runLanguageTests(lang) {
  const tracer = TRACERS[lang];
  const suite = PROGRAMS[lang];
  const results = [];

  async function testCase(name, fn) {
    try {
      await fn();
      results.push({ name, ok: true });
      console.log(`  [PASS] ${lang}: ${name}`);
    } catch (err) {
      results.push({ name, ok: false, error: err.message });
      console.error(`  [FAIL] ${lang}: ${name} -> ${err.message}`);
    }
  }

  // 1..15 + linkedList standard cases
  for (const key of [
    "hello",
    "varDecl",
    "varUpdate",
    "arithmetic",
    "ifElse",
    "forLoop",
    "whileLoop",
    "nestedLoops",
    "arrays",
    "funcCall",
    "nestedCalls",
    "factorial",
    "fibonacci",
    "returnValue",
    "userInput",
    "linkedList",
  ]) {
    const spec = suite[key];
    await testCase(key, async () => {
      const trace = await tracer({ code: spec.code, input: spec.input || "" });
      assert.strictEqual(trace.status, "success", `Expected success, got ${trace.status}: ${JSON.stringify(trace.error)}`);
      assert(trace.events.length > 0, "Expected non-empty events");
      assertSequentialSteps(trace.events);

      if (spec.expectedOut !== undefined) {
        assert.strictEqual(trace.output.trim(), spec.expectedOut);
      }

      if (!spec.skipPiston) {
        let piston = await executeWithPiston({ code: spec.code, language: lang, input: spec.input || "" });
        if (piston.run?.status === "TO" && (piston.run?.cpu_time || 0) < 1500) {
          piston = await executeWithPiston({ code: spec.code, language: lang, input: spec.input || "" });
        }
        assert.strictEqual(piston.execution.status, "success", `Piston failed: ${JSON.stringify(piston)}`);
        assert.strictEqual(piston.run.stdout.trim(), trace.output.trim(), "Trace output must match Piston output");
      }

      if (spec.checkVar) {
        const [vName, vVal] = spec.checkVar;
        const found = trace.events.some((e) => e.variables && e.variables[vName] === vVal);
        assert(found, `Expected variable ${vName}=${JSON.stringify(vVal)} in trace events`);
      }

      if (spec.checkArray) {
        const hasArr = trace.events.some((e) => e.variables && Array.isArray(e.variables[spec.checkArray]));
        assert(hasArr, `Expected array variable '${spec.checkArray}' in trace events`);
      }

      if (spec.checkObjectProp) {
        const [objName, propName] = spec.checkObjectProp;
        const hasObj = trace.events.some(
          (e) => e.variables && e.variables[objName] && typeof e.variables[objName] === "object" && propName in e.variables[objName]
        );
        assert(hasObj, `Expected ${objName}.${propName} in trace events`);
      }

      if (spec.minLineCount) {
        assert(trace.events.filter((e) => e.type === "line").length >= spec.minLineCount);
      }

      if (spec.expectedReturn !== undefined) {
        const hasRet = trace.events.some((e) => e.type === "return" && e.returnValue === spec.expectedReturn);
        assert(hasRet, `Expected returnValue ${spec.expectedReturn}`);
      }

      if (spec.minCalls) {
        const calls = trace.events.filter((e) => e.type === "call");
        assert(calls.length >= spec.minCalls, `Expected >= ${spec.minCalls} calls, got ${calls.length}`);
      }

      if (spec.expectedCalls) {
        const calls = trace.events.filter((e) => e.type === "call");
        assert.strictEqual(calls.length, spec.expectedCalls, `Expected ${spec.expectedCalls} calls, got ${calls.length}`);
        // Verify parent-child linkage
        const callIds = new Set(calls.map((c) => c.callId));
        for (const c of calls) {
          assert(c.callId != null, "callId must not be null");
          if (c.parentCallId != null) {
            assert(callIds.has(c.parentCallId), `Missing parentCallId ${c.parentCallId}`);
          }
        }
      }

      if (spec.expectedFinalReturn !== undefined) {
        const rets = trace.events.filter((e) => e.type === "return" && e.returnValue === spec.expectedFinalReturn);
        assert(rets.length > 0, `Expected returnValue ${spec.expectedFinalReturn}`);
      }
    });
  }

  // 16. Runtime error
  await testCase("runtimeError", async () => {
    const trace = await tracer({ code: suite.runtimeError.code });
    assert.strictEqual(trace.status, "error", "Runtime error should return status=error");
    assert(trace.error, "Expected error object");
  });

  // 17. Syntax / Compile error
  await testCase("syntaxError", async () => {
    const trace = await tracer({ code: suite.syntaxError.code });
    assert.strictEqual(trace.status, "error", "Syntax error should return status=error");
    assert(trace.error, "Expected error object");
  });

  // 18. Infinite loop timeout (or max event / timeout guard)
  await testCase("infiniteLoop", async () => {
    try {
      const trace = await tracer({ code: suite.infiniteLoop.code });
      // Either times out or truncates safely at MAX_EVENTS
      assert(trace.status === "error" || trace.truncated === true, "Infinite loop must timeout or truncate safely");
    } catch (err) {
      assert(/timed out|timeout/i.test(err.message), `Unexpected error: ${err.message}`);
    }
  });

  // 19. Large output
  await testCase("largeOutput", async () => {
    const trace = await tracer({ code: suite.largeOutput.code });
    assert(trace.output.length <= 10000, `Output length ${trace.output.length} exceeded 10,000 limit`);
    assert(trace.outputTruncated === true || trace.truncated === true, "Expected outputTruncated or truncated flag");
  });

  return results;
}

async function runApiAndAnalysisTests() {
  console.log("\nRunning HTTP API validation & Analysis tests...");
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use("/api/code", codeRoutes);
  app.use("/api/trace", traceRoutes);
  app.use("/api/analyze", analysisRoutes);
  app.use(errorMiddleware);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 20. Empty or invalid code
    const rEmptyTrace = await fetch(`${baseUrl}/api/trace`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ language: "python", code: "   " }),
    });
    assert.strictEqual(rEmptyTrace.status, 400);
    console.log("  [PASS] API: empty code rejected (400) on /api/trace");

    const rInvalidLang = await fetch(`${baseUrl}/api/trace`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ language: "ruby", code: "puts 1" }),
    });
    assert.strictEqual(rInvalidLang.status, 400);
    console.log("  [PASS] API: unsupported language rejected (400) on /api/trace");

    const rEmptyExec = await fetch(`${baseUrl}/api/code/execute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ language: "python", code: "" }),
    });
    assert.strictEqual(rEmptyExec.status, 400);
    console.log("  [PASS] API: empty code rejected (400) on /api/code/execute");

    const analysis = analyzeCode({
      code: "def factorial(n):\n    if n <= 1:\n        return 1\n    return n * factorial(n - 1)\nprint(factorial(4))",
      language: "python",
    });
    assert(analysis.summary.includes("factorial"));
    assert(analysis.complexity.time.includes("O(n)"));
    console.log("  [PASS] Analysis: factorial explanation & O(n) complexity verified");

    const unbounded = analyzeCode({
      code: "while True:\n    x = 1",
      language: "python",
    });
    assert.strictEqual(unbounded.complexity.time, "Indeterminate");
    console.log("  [PASS] Analysis: unbounded loop honestly marked Indeterminate");
  } finally {
    if (typeof server.closeAllConnections === "function") {
      server.closeAllConnections();
    }
    await new Promise((resolve) => server.close(resolve));
  }
}

async function runVisualizerEngineTests() {
  console.log("\nRunning Data Structure Detection & Diff Engine tests...");
  const path = require("path");
  const { pathToFileURL } = require("url");
  const engineDir = path.join(__dirname, "..", "..", "client", "src", "components", "visualizer", "engine");

  const { detectDataStructure } = await import(pathToFileURL(path.join(engineDir, "detectDataStructure.js")).href);
  const { normalizeVariables, getVisualizableVariables } = await import(pathToFileURL(path.join(engineDir, "normalizeData.js")).href);
  const {
    computeVariableDiffs,
    computeLinearStructureHistory,
    detectArraySwapOrMove,
    computeLinkedListDiff,
    extractVisitedAndCurrent,
    extractIndexPointers,
  } = await import(pathToFileURL(path.join(engineDir, "diffTraceState.js")).href);

  // 1. Array
  assert.strictEqual(detectDataStructure([1, 2, 3], "nums"), "array");
  // 2. Stack
  assert.strictEqual(detectDataStructure([10, 20], "myStack"), "stack");
  // 3. Queue
  assert.strictEqual(detectDataStructure({ __type__: "deque", values: [1, 2] }, "q"), "queue");
  // 4. Linked List
  assert.strictEqual(detectDataStructure({ val: 1, next: { val: 2, next: null } }, "head"), "linkedlist");
  // 5. Tree
  assert.strictEqual(detectDataStructure({ val: 10, left: { val: 5, left: null, right: null }, right: null }, "root"), "tree");
  // 6. Graph
  assert.strictEqual(detectDataStructure({ A: ["B", "C"], B: ["D"], C: [], D: [] }, "graph"), "graph");

  const normalized = normalizeVariables({
    nums: [10, 20, 30],
    stack: [1, 2],
    q: { __type__: "deque", values: ["a", "b"] },
    head: { val: 1, next: { val: 2, next: null } },
    root: { val: 5, left: { val: 3, left: null, right: null }, right: { val: 8, left: null, right: null } },
    adj: { "0": ["1", "2"], "1": ["2"], "2": [] },
  });

  const vis = getVisualizableVariables(normalized);
  assert.strictEqual(vis.length, 6, `Expected 6 visualizable structures, got ${vis.length}`);
  assert.strictEqual(vis.find((v) => v.name === "head").linkedList.nodes.length, 2);
  assert.strictEqual(vis.find((v) => v.name === "root").tree.children.length, 2);
  assert.strictEqual(vis.find((v) => v.name === "adj").graph.vertices.length, 3);

  const diffs = computeVariableDiffs({ x: 1, arr: [1, 2] }, { x: 2, arr: [1, 2], y: 9 });
  assert.strictEqual(diffs.x.changed, true);
  assert.strictEqual(diffs.arr.changed, false);
  assert.strictEqual(diffs.y.isNew, true);

  const stackHist = computeLinearStructureHistory(
    [{ variables: { st: [1] } }, { variables: { st: [1, 2] } }, { variables: { st: [1] } }],
    2,
    "st",
    "stack"
  );
  assert(stackHist.operations.some((o) => o.action === "Push 2"));
  assert(stackHist.operations.some((o) => o.action === "Pop 2"));

  const ptrs = extractIndexPointers({ i: 1, mid: 1, k: 99 }, 3);
  assert.deepStrictEqual(ptrs[1], ["i", "mid"]);

  const swap = detectArraySwapOrMove([34, 12, 25], [12, 34, 25]);
  assert.deepStrictEqual(swap.swappedPairs, [[0, 1]]);
  assert.deepStrictEqual(swap.movedIndices, [0, 1]);

  const llDiff = computeLinkedListDiff(
    { val: 10, next: null },
    [{ index: 0, value: 10 }, { index: 1, value: 20 }]
  );
  assert.deepStrictEqual(llDiff.newIndices, [1]);

  const bfsState = extractVisitedAndCurrent({ visited: ["A"], queue: ["B", "C"], curr: "B" });
  assert(bfsState.visited.has("A"));
  assert(bfsState.frontier.has("B") && bfsState.frontier.has("C"));
  assert(bfsState.active.has("B"));

  console.log("  [PASS] Visualizer Engine: all 6 data structures + sorting swaps + linked-list diff + BFS frontier verified");

  // Extended structures: DSU, HashTable, Trie, Doubly LL, Array-backed Heap/SegTree
  assert.strictEqual(
    detectDataStructure({ __class__: "DSU", parent: [0, 0, 2], rank: [1, 0, 0] }, "dsu"),
    "dsu"
  );
  assert.strictEqual(
    detectDataStructure({ __type__: "Map", entries: [["a", 1], ["b", 2]] }, "mp"),
    "hashtable"
  );
  assert.strictEqual(
    detectDataStructure({ a: 2, b: 3 }, "freq"),
    "hashtable"
  );
  assert.strictEqual(
    detectDataStructure([1, 3, 2, 7], "nums"),
    "array"
  );
  assert.strictEqual(
    detectDataStructure([1, 3, 2, 7], "minHeap"),
    "heap"
  );
  assert.strictEqual(
    detectDataStructure({ __type__: "heap", values: [{ node: 1, distance: 2 }] }, "queueObj"),
    "heap"
  );
  assert.strictEqual(
    detectDataStructure([[{ node: 1, distance: 2 }], [{ node: 0, distance: 2 }]], "someNestedVar"),
    "graph"
  );
  assert.strictEqual(
    detectDataStructure({ __class__: "SegTree", tree: [0, 10, 4, 6], lazy: [0, 2, 0, 0] }, "st"),
    "segtree"
  );

  const extNorm = normalizeVariables({
    parent: [0, 0, 0, 3],
    rank: [1, 0, 0, 0],
    freq: { a: 2, b: 5 },
    trie: { isEnd: false, children: { c: { isEnd: false, children: { a: { isEnd: true, children: {} } } } } },
    dll: { val: 1, prev: null, next: { val: 2, prev: "<circular>", next: null } },
    minHeap: [1, 3, 2],
    segTree: [0, 10, 4, 6],
    lazy: [0, 2, 0, 0],
    customAdj: [[{ node: 1, distance: 5 }], [{ node: 0, distance: 5 }]],
  });
  const extVis = getVisualizableVariables(extNorm);
  assert(extVis.some((v) => v.type === "dsu" && v.dsu.parent.length === 4), "Expected scope-level DSU detection");
  assert(extVis.some((v) => v.type === "hashtable" && v.hashTable.entries.length === 2), "Expected HashTable normalization");
  const trieVar = extVis.find((v) => v.name === "trie");
  assert(trieVar && trieVar.tree.children[0].edgeLabel === "c", "Expected Trie edgeLabel='c'");
  assert(trieVar.tree.children[0].children[0].isEnd === true, "Expected Trie isEnd=true");
  const dllVar = extVis.find((v) => v.name === "dll");
  assert(dllVar && dllVar.linkedList.isDoubly === true, "Expected Doubly LL detection");
  const heapVar = extVis.find((v) => v.name === "minHeap");
  assert(heapVar && heapVar.type === "heap" && heapVar.heap.values.length === 3, "Expected Heap normalization");
  const segVar = extVis.find((v) => v.name === "segTree");
  assert(segVar && segVar.type === "segtree" && segVar.segTree.lazy[1] === 2, "Expected Lazy SegTree normalization");
  const adjVar = extVis.find((v) => v.name === "customAdj");
  assert(adjVar && adjVar.type === "graph" && adjVar.graph.weighted === true && adjVar.graph.edges[0].weight === 5, "Expected structural Pair adjacency list detection");
  console.log("  [PASS] Visualizer Engine (Extended): DSU, HashTable, Trie, Doubly LL, Heap, Lazy SegTree, and Structural Pair Graph verified");
}

async function runDataStructuresAndDsuTests() {
  console.log("\nRunning Acceptance & Advanced Data Structure Integration tests...");
  const path = require("path");
  const { pathToFileURL } = require("url");
  const engineDir = path.join(__dirname, "..", "..", "client", "src", "components", "visualizer", "engine");
  const { detectDataStructure } = await import(pathToFileURL(path.join(engineDir, "detectDataStructure.js")).href);
  const { buildLinkedListViewModel } = await import(pathToFileURL(path.join(engineDir, "diffTraceState.js")).href);

  const results = [];
  async function dsTest(name, fn) {
    try {
      await fn();
      results.push({ name, ok: true });
      console.log(`  [PASS] DS: ${name}`);
    } catch (err) {
      results.push({ name, ok: false, error: err.message });
      console.error(`  [FAIL] DS: ${name} -> ${err.message}`);
    }
  }

  // A. Exact Part 4 Java DSU Acceptance Test
  const javaDsuCode = `import java.util.Arrays;

public class DSU {

    int[] parent;
    int[] rank;
    int n;

    public DSU(int n) {
        this.n = n;
        parent = new int[n];
        rank = new int[n];

        for (int i = 0; i < n; i++) {
            parent[i] = i;
            rank[i] = 0;
        }
    }

    public int find(int x) {
        if (parent[x] != x) {
            parent[x] = find(parent[x]);
        }
        return parent[x];
    }

    public void union(int x, int y) {
        int rootX = find(x);
        int rootY = find(y);

        if (rootX == rootY) {
            return;
        }

        if (rank[rootX] < rank[rootY]) {
            parent[rootX] = rootY;
        }
        else if (rank[rootX] > rank[rootY]) {
            parent[rootY] = rootX;
        }
        else {
            parent[rootY] = rootX;
            rank[rootX]++;
        }
    }

    public boolean connected(int x, int y) {
        return find(x) == find(y);
    }

    public void display() {
        System.out.println("Parent: " + Arrays.toString(parent));
        System.out.println("Rank:   " + Arrays.toString(rank));
    }

    public static void main(String[] args) {

        DSU dsu = new DSU(7);

        System.out.println("Initial DSU:");
        dsu.display();

        dsu.union(0, 1);
        dsu.union(1, 2);
        dsu.union(3, 4);
        dsu.union(5, 6);
        dsu.union(4, 5);

        System.out.println("\\nAfter Union Operations:");
        dsu.display();

        System.out.println("\\nConnectivity Checks:");

        System.out.println("0 and 2: " + dsu.connected(0, 2));
        System.out.println("0 and 5: " + dsu.connected(0, 5));
        System.out.println("3 and 6: " + dsu.connected(3, 6));
        System.out.println("1 and 4: " + dsu.connected(1, 4));
    }
}`;

  await dsTest("Java DSU Acceptance Test (forest, path compression, union-by-rank, step history)", async () => {
    const trace = await executeJavaTrace({ code: javaDsuCode });
    assert.strictEqual(trace.status, "success", `DSU trace failed: ${JSON.stringify(trace.error)}`);
    assert.strictEqual(trace.truncated, false, "DSU trace should not truncate");
    assertSequentialSteps(trace.events);

    let piston = await executeWithPiston({ code: javaDsuCode, language: "java" });
    if (piston.run?.status === "TO" && (piston.run?.cpu_time || 0) < 1500) {
      piston = await executeWithPiston({ code: javaDsuCode, language: "java" });
    }
    assert.strictEqual(piston.execution.status, "success", `DSU Piston execution failed: ${JSON.stringify(piston)}`);
    assert.strictEqual(piston.run.stdout.trim(), trace.output.trim(), "DSU trace output must match Piston");

    const initStep = trace.events.find((e) => e.function === "main" && e.line === 61);
    assert(initStep && initStep.variables?.dsu, "Expected dsu at line 61");
    assert.strictEqual(detectDataStructure(initStep.variables.dsu, "dsu"), "dsu");
    assert.deepStrictEqual(initStep.variables.dsu.parent, [0, 1, 2, 3, 4, 5, 6]);
    assert.deepStrictEqual(initStep.variables.dsu.rank, [0, 0, 0, 0, 0, 0, 0]);

    const afterUnionStep = trace.events.find((e) => e.function === "main" && e.line === 70);
    assert(afterUnionStep && afterUnionStep.variables?.dsu, "Expected dsu at line 70 (after unions)");
    assert.deepStrictEqual(afterUnionStep.variables.dsu.parent, [0, 0, 0, 3, 3, 3, 5]);
    assert.deepStrictEqual(afterUnionStep.variables.dsu.rank, [1, 0, 0, 2, 0, 1, 0]);

    // Verify historical integrity: step at line 70 must not show future path-compressed [0,0,0,3,3,3,3]
    const unionCalls = trace.events.filter((e) => e.type === "call" && e.function === "union");
    assert.strictEqual(unionCalls.length, 5, "Expected 5 union() calls");
    assert(unionCalls.every((c) => c.variables?.this?.parent), "Expected 'this.parent' inside every union() call");

    const lastStep = trace.events[trace.events.length - 1];
    assert.deepStrictEqual(lastStep.variables.dsu.parent, [0, 0, 0, 3, 3, 3, 3]);
    assert(trace.output.includes("0 and 2: true"));
    assert(trace.output.includes("0 and 5: false"));
    assert(trace.output.includes("3 and 6: true"));
    assert(trace.output.includes("1 and 4: false"));
  });

  // B. C++ 10-node Linked List Creation & Reversal + Pointer Diff Model
  const cppRevCode = `#include <iostream>
using namespace std;
struct Node {
    int data;
    Node* next;
    Node(int val) { data = val; next = nullptr; }
};
Node* createList() {
    Node* head = nullptr;
    Node* tail = nullptr;
    for (int i = 1; i <= 10; i++) {
        Node* newNode = new Node(i);
        if (head == nullptr) { head = newNode; tail = newNode; }
        else { tail->next = newNode; tail = newNode; }
    }
    return head;
}
Node* reverseList(Node* head) {
    Node* prev = nullptr;
    Node* curr = head;
    while (curr != nullptr) {
        Node* nextNode = curr->next;
        curr->next = prev;
        prev = curr;
        curr = nextNode;
    }
    return prev;
}
int main() {
    Node* head = createList();
    head = reverseList(head);
    Node* t = head;
    while (t != nullptr) { cout << t->data << " "; t = t->next; }
    return 0;
}`;
  await dsTest("C++ 10-node Linked List Reversal & Disconnection/Reconnection ViewModel", async () => {
    const trace = await executeCppTrace({ code: cppRevCode });
    assert.strictEqual(trace.status, "success");
    assert.strictEqual(trace.output.trim(), "10 9 8 7 6 5 4 3 2 1");
    let sawDisconnect = false;
    let sawReconnect = false;
    for (let s = 1; s < trace.events.length; s++) {
      const vm = buildLinkedListViewModel(trace.events, s, "head");
      if (vm.actions.some((a) => a.kind === "disconnect")) sawDisconnect = true;
      if (vm.actions.some((a) => a.kind === "connect" && a.text.includes("Connected"))) sawReconnect = true;
    }
    assert(sawDisconnect && sawReconnect, "Expected live disconnection and reconnection actions during reversal");
  });

  // C. Stack, Queue, Map across Java & C++
  await dsTest("Java Stack, Queue (ArrayDeque), HashMap", async () => {
    const code = `import java.util.*;
public class Main {
  public static void main(String[] args) {
    Stack<Integer> st = new Stack<>();
    st.push(10); st.push(20);
    ArrayDeque<String> q = new ArrayDeque<>();
    q.add("A"); q.add("B");
    HashMap<String, Integer> mp = new HashMap<>();
    mp.put("k1", 100);
    System.out.println(st.peek() + " " + q.peek() + " " + mp.get("k1"));
  }
}`;
    const trace = await executeJavaTrace({ code });
    assert.strictEqual(trace.status, "success");
    assert.strictEqual(trace.output.trim(), "20 A 100");
    const lastVars = trace.events[trace.events.length - 1].variables;
    assert.strictEqual(detectDataStructure(lastVars.st, "st"), "stack");
    assert.strictEqual(detectDataStructure(lastVars.q, "q"), "queue");
    assert.strictEqual(detectDataStructure(lastVars.mp, "mp"), "hashtable");
  });

  await dsTest("C++ std::stack, std::queue, std::map, weighted graph", async () => {
    const code = `#include <iostream>
#include <stack>
#include <queue>
#include <map>
#include <vector>
int main() {
  std::stack<int> st; st.push(5); st.push(9);
  std::queue<int> q; q.push(1); q.push(2);
  std::map<std::string, int> mp; mp["x"] = 42;
  std::vector<std::vector<int>> graph = {{1, 2}, {2}, {0}};
  std::cout << st.top() << " " << q.front() << " " << mp["x"] << " " << graph.size() << std::endl;
  return 0;
}`;
    const trace = await executeCppTrace({ code });
    assert.strictEqual(trace.status, "success");
    assert.strictEqual(trace.output.trim(), "9 1 42 3");
    const lastVars = trace.events[trace.events.length - 1].variables;
    assert.strictEqual(detectDataStructure(lastVars.st, "st"), "stack");
    assert.strictEqual(detectDataStructure(lastVars.q, "q"), "queue");
    assert.strictEqual(detectDataStructure(lastVars.mp, "mp"), "hashtable");
    assert.strictEqual(detectDataStructure(lastVars.graph, "graph"), "graph");
  });

  // D. Python Trie, BST, Sorting, Binary Search
  await dsTest("Python Trie + Binary Search + Sorting swap trace", async () => {
    const code = `class TrieNode:
    def __init__(self):
        self.children = {}
        self.isEnd = False
trie = TrieNode()
trie.children["a"] = TrieNode()
trie.children["a"].isEnd = True
arr = [5, 2, 8]
arr[0], arr[1] = arr[1], arr[0]
l, r = 0, len(arr) - 1
mid = (l + r) // 2
print(trie.children["a"].isEnd, arr[0], mid)`;
    const trace = await executePythonTrace({ code });
    assert.strictEqual(trace.status, "success");
    assert.strictEqual(trace.output.trim(), "True 2 1");
    const lastVars = trace.events[trace.events.length - 1].variables;
    assert.strictEqual(detectDataStructure(lastVars.trie, "trie"), "tree");
    assert.deepStrictEqual(lastVars.arr, [2, 5, 8]);
  });

  // E. JS ES6 Class + Map + Graph
  await dsTest("JavaScript ES6 class DSU + Map", async () => {
    const code = `class DSU {
  constructor(n) {
    this.parent = Array.from({ length: n }, (_, i) => i);
    this.rank = new Array(n).fill(0);
  }
  union(x, y) { this.parent[y] = x; }
}
const dsu = new DSU(3);
dsu.union(0, 1);
const freq = new Map([["a", 1], ["b", 2]]);
console.log(dsu.parent[1], freq.get("b"));`;
    const trace = await executeJavaScriptTrace({ code });
    assert.strictEqual(trace.status, "success");
    assert.strictEqual(trace.output.trim(), "0 2");
    const lastVars = trace.events[trace.events.length - 1].variables;
    assert.strictEqual(detectDataStructure(lastVars.dsu, "dsu"), "dsu");
    assert.strictEqual(detectDataStructure(lastVars.freq, "freq"), "hashtable");
  });

  // F. Exact Java Dijkstra End-to-End Test (PriorityQueue<Pair>, ArrayList<ArrayList<Pair>>, Lambda, Relaxation, Continue)
  await dsTest("Java Dijkstra End-to-End (Pair graph, PriorityQueue lambda, relaxation, continue, step sync)", async () => {
    const dijkstraCode = `import java.util.*;

public class Dijkstra {
    static class Pair {
        int node;
        int distance;

        Pair(int node, int distance) {
            this.node = node;
            this.distance = distance;
        }
    }

    static void addEdge(ArrayList<ArrayList<Pair>> adj, int u, int v, int w) {
        adj.get(u).add(new Pair(v, w));
        adj.get(v).add(new Pair(u, w));
    }

    public static void main(String[] args) {
        int V = 5;
        ArrayList<ArrayList<Pair>> adj = new ArrayList<>();
        for (int i = 0; i < V; i++) {
            adj.add(new ArrayList<>());
        }

        addEdge(adj, 0, 1, 2);
        addEdge(adj, 0, 2, 4);
        addEdge(adj, 1, 2, 1);
        addEdge(adj, 2, 4, 3);
        addEdge(adj, 2, 3, 6);
        addEdge(adj, 4, 3, 1);

        int[] dist = new int[V];
        Arrays.fill(dist, Integer.MAX_VALUE);
        dist[0] = 0;

        PriorityQueue<Pair> pq = new PriorityQueue<>((a, b) -> a.distance - b.distance);
        pq.add(new Pair(0, 0));

        while (!pq.isEmpty()) {
            Pair current = pq.poll();
            int u = current.node;
            int d = current.distance;

            if (d > dist[u]) {
                continue;
            }

            for (Pair edge : adj.get(u)) {
                int v = edge.node;
                int weight = edge.distance;
                if (dist[u] + weight < dist[v]) {
                    dist[v] = dist[u] + weight;
                    pq.add(new Pair(v, dist[v]));
                }
            }
        }

        for (int i = 0; i < V; i++) {
            System.out.println("Node " + i + " = " + dist[i]);
        }
    }
}`;
    const trace = await executeJavaTrace({ code: dijkstraCode });
    assert.strictEqual(trace.status, "success", `Dijkstra trace failed: ${JSON.stringify(trace.error)}`);
    assert.strictEqual(trace.truncated, false, "Dijkstra trace should not truncate");
    assertSequentialSteps(trace.events);

    let piston = await executeWithPiston({ code: dijkstraCode, language: "java" });
    if (piston.run?.status === "TO" && (piston.run?.cpu_time || 0) < 1500) {
      piston = await executeWithPiston({ code: dijkstraCode, language: "java" });
    }
    assert.strictEqual(piston.execution.status, "success", "Dijkstra Piston execution failed");
    assert.strictEqual(piston.run.stdout.trim(), trace.output.trim(), "Dijkstra trace output must match Piston");

    for (let i = 0, exp = [0, 2, 3, 7, 6]; i < 5; i++) {
      assert(trace.output.includes(`Node ${i} = ${exp[i]}`), `Expected Node ${i} = ${exp[i]}`);
    }

    const contEvents = trace.events.filter((e) => e.source && /\bcontinue\b/.test(e.source));
    assert(contEvents.length >= 1, "Expected continue step for outdated PQ entry");

    const initDistStep = trace.events.find((e) => Array.isArray(e.variables?.dist) && e.variables.dist[0] === 0 && e.variables.dist[2] > 1e9);
    const relaxed2Step = trace.events.find((e) => Array.isArray(e.variables?.dist) && e.variables.dist[2] === 4);
    const improved2Step = trace.events.find((e) => Array.isArray(e.variables?.dist) && e.variables.dist[2] === 3);
    assert(initDistStep && relaxed2Step && improved2Step, "Expected distinct historical dist[2] states (INF -> 4 -> 3)");
    assert(initDistStep.step < relaxed2Step.step && relaxed2Step.step < improved2Step.step, "Historical snapshots must be ordered");

    const { normalizeVariables } = await import(pathToFileURL(path.join(engineDir, "normalizeData.js")).href);
    const multiStep = trace.events.find((e) => e.variables?.pq?.values?.length >= 2);
    assert(multiStep, "Expected PriorityQueue snapshot with >= 2 Pair entries");
    const norm = normalizeVariables(multiStep.variables);
    const adjVis = norm.find((v) => v.name === "adj");
    const pqVis = norm.find((v) => v.name === "pq");
    assert(adjVis && adjVis.type === "graph" && adjVis.graph.weighted === true && adjVis.graph.vertices.length === 5);
    assert(pqVis && pqVis.type === "heap" && pqVis.heap.values.length >= 2 && pqVis.heap.values[0].node !== undefined);
  });

  // G. Heaps / PriorityQueue across Java, Python, and C++ (empty, duplicates, single element, extraction)
  await dsTest("PriorityQueue / Heap (Java min-heap duplicates, Python queue.PriorityQueue, C++ priority_queue)", async () => {
    const javaHeap = await executeJavaTrace({
      code: `import java.util.*;
public class Main {
  public static void main(String[] args) {
    PriorityQueue<Integer> pq = new PriorityQueue<>();
    pq.add(5); pq.add(2); pq.add(5); pq.add(1);
    int top = pq.poll();
    System.out.println(top + " " + pq.peek() + " " + pq.size());
  }
}`,
    });
    assert.strictEqual(javaHeap.status, "success");
    assert.strictEqual(javaHeap.output.trim(), "1 2 3");
    assert(javaHeap.events.some((e) => e.variables?.pq?.__type__ === "heap" && e.variables.pq.values.length === 0));
    assert(javaHeap.events.some((e) => e.variables?.pq?.__type__ === "heap" && e.variables.pq.values.length === 4 && e.variables.pq.values[0] === 1));

    const pyHeap = await executePythonTrace({
      code: `from queue import PriorityQueue
pq = PriorityQueue()
pq.put(8); pq.put(3); pq.put(3)
top = pq.get()
print(top, pq.queue[0])`,
    });
    assert.strictEqual(pyHeap.status, "success");
    assert.strictEqual(pyHeap.output.trim(), "3 3");
    assert(pyHeap.events.some((e) => e.variables?.pq?.__type__ === "heap"));

    const cppHeap = await executeCppTrace({
      code: `#include <iostream>
#include <queue>
int main() {
  std::priority_queue<int> pq;
  pq.push(4); pq.push(9); pq.push(4);
  int top = pq.top(); pq.pop();
  std::cout << top << " " << pq.top() << std::endl;
  return 0;
}`,
    });
    assert.strictEqual(cppHeap.status, "success");
    assert.strictEqual(cppHeap.output.trim(), "9 4");
    assert(cppHeap.events.some((e) => e.variables?.pq?.__type__ === "heap" && e.variables.pq.values[0] === 9));
  });

  // H. Segment Tree (Build, Point Update, Range Query, Lazy Propagation) & Fenwick Tree (BIT)
  await dsTest("Segment Tree with Lazy Propagation & Fenwick Tree (BIT)", async () => {
    const segCode = `arr = [1, 3, 5, 7]
n = len(arr)
segTree = [0] * (4 * n)
lazy = [0] * (4 * n)

def build(node, s, e):
    if s == e:
        segTree[node] = arr[s]
        return
    m = (s + e) // 2
    build(2 * node, s, m)
    build(2 * node + 1, m + 1, e)
    segTree[node] = segTree[2 * node] + segTree[2 * node + 1]

def updateRange(node, s, e, l, r, val):
    if lazy[node] != 0:
        segTree[node] += (e - s + 1) * lazy[node]
        if s != e:
            lazy[2 * node] += lazy[node]
            lazy[2 * node + 1] += lazy[node]
        lazy[node] = 0
    if r < s or e < l:
        return
    if l <= s and e <= r:
        segTree[node] += (e - s + 1) * val
        if s != e:
            lazy[2 * node] += val
            lazy[2 * node + 1] += val
        return
    m = (s + e) // 2
    updateRange(2 * node, s, m, l, r, val)
    updateRange(2 * node + 1, m + 1, e, l, r, val)
    segTree[node] = segTree[2 * node] + segTree[2 * node + 1]

def query(node, s, e, l, r):
    if lazy[node] != 0:
        segTree[node] += (e - s + 1) * lazy[node]
        if s != e:
            lazy[2 * node] += lazy[node]
            lazy[2 * node + 1] += lazy[node]
        lazy[node] = 0
    if r < s or e < l:
        return 0
    if l <= s and e <= r:
        return segTree[node]
    m = (s + e) // 2
    return query(2 * node, s, m, l, r) + query(2 * node + 1, m + 1, e, l, r)

build(1, 0, n - 1)
updateRange(1, 0, n - 1, 0, 1, 10)
ans = query(1, 0, n - 1, 0, 3)
print(ans)`;
    const trace = await executePythonTrace({ code: segCode });
    assert.strictEqual(trace.status, "success");
    assert.strictEqual(trace.output.trim(), "36");
    const afterBuild = trace.events.find((e) => e.variables?.segTree?.[1] === 16);
    const withLazyPending = trace.events.find((e) => e.variables?.lazy && e.variables.lazy.some((v) => v === 10));
    const finalSeg = trace.events[trace.events.length - 1];
    assert(afterBuild && withLazyPending, "Expected historical Segment Tree build root=16 and pending lazy=10");
    assert.strictEqual(finalSeg.variables.segTree[1], 36);
    assert.strictEqual(detectDataStructure(finalSeg.variables.segTree, "segTree"), "segtree");

    const bitTrace = await executePythonTrace({
      code: `bit = [0, 0, 0, 0, 0]
def add(idx, val):
    while idx < len(bit):
        bit[idx] += val
        idx += idx & -idx
add(1, 5); add(2, 3)
print(bit[1], bit[2])`,
    });
    assert.strictEqual(bitTrace.status, "success");
    assert.strictEqual(bitTrace.output.trim(), "5 8");
    assert.strictEqual(detectDataStructure(bitTrace.events[bitTrace.events.length - 1].variables.bit, "bit"), "segtree");
  });

  // I. Disconnected & Cyclic Graph BFS
  await dsTest("Disconnected & Cyclic Graph BFS traversal", async () => {
    const code = `graph = {"0": ["1"], "1": ["0", "2"], "2": ["1", "0"], "3": ["4"], "4": ["3"]}
visited = []
queue = ["0"]
while queue:
    curr = queue.pop(0)
    if curr in visited:
        continue
    visited.append(curr)
    for nxt in graph[curr]:
        if nxt not in visited:
            queue.append(nxt)
print(",".join(visited))`;
    const trace = await executePythonTrace({ code });
    assert.strictEqual(trace.status, "success");
    assert.strictEqual(trace.output.trim(), "0,1,2");
    const lastVars = trace.events[trace.events.length - 1].variables;
    assert.strictEqual(detectDataStructure(lastVars.graph, "graph"), "graph");
  });

  return results;
}

(async () => {
  const argLang = process.argv.find((a) => a.startsWith("--lang="))?.split("=")[1];
  const langs = argLang ? [argLang] : ["python", "javascript", "java", "cpp"];

  let total = 0;
  let failed = 0;

  for (const lang of langs) {
    console.log(`\n=== Testing ${lang.toUpperCase()} ===`);
    const results = await runLanguageTests(lang);
    total += results.length;
    failed += results.filter((r) => !r.ok).length;
  }

  await runApiAndAnalysisTests();
  total += 5;

  await runVisualizerEngineTests();
  total += 1;

  const dsResults = await runDataStructuresAndDsuTests();
  total += dsResults.length;
  failed += dsResults.filter((r) => !r.ok).length;

  console.log(`\nSummary: ${total - failed}/${total} tests passed.`);
  process.exitCode = failed > 0 ? 1 : 0;
})();
