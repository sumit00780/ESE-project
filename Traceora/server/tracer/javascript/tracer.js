const vm = require("vm");
const readline = require("readline");
const acorn = require("acorn");

const MAX_EVENTS = 500;
const MAX_OUTPUT_CHARS = 10000;
const MAX_CODE_LENGTH = 50000;
const MAX_INPUT_LENGTH = 20000;
const MAX_ARRAY_ITEMS = 100;
const MAX_OBJECT_PROPERTIES = 50;
const EXECUTION_TIMEOUT = 3000;

function makeError(type, message) {
  return { type, message: String(message).slice(0, 500) };
}

function serialize(value, depth = 0, seen = new WeakSet()) {
  if (value === null || value === undefined) {
    return value === undefined ? "undefined" : null;
  }

  if (typeof value === "string") return value.slice(0, 500);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString() + "n";
  if (typeof value === "function") return "<function>";
  if (typeof value === "symbol") return String(value);

  if (depth >= 4) return "<max depth>";
  if (seen.has(value)) return "<circular>";

  seen.add(value);

  let result;

  if (Array.isArray(value)) {
    result = value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((item) => serialize(item, depth + 1, seen));

    if (value.length > MAX_ARRAY_ITEMS) result.push("<truncated>");
  } else {
    result = {};

    for (const key of Object.keys(value).slice(0, MAX_OBJECT_PROPERTIES)) {
      try {
        result[key] = serialize(value[key], depth + 1, seen);
      } catch {
        result[key] = "<unavailable>";
      }
    }
  }

  seen.delete(value);
  return result;
}

function instrumentCode(code) {
  const ast = acorn.parse(code, {
    ecmaVersion: "latest",
    sourceType: "script",
    locations: true,
    allowHashBang: true,
  });

  const insertions = [];

  function patternNames(pattern, names = []) {
    if (!pattern) return names;

    switch (pattern.type) {
      case "Identifier":
        names.push(pattern.name);
        break;

      case "RestElement":
        patternNames(pattern.argument, names);
        break;

      case "AssignmentPattern":
        patternNames(pattern.left, names);
        break;

      case "ArrayPattern":
        pattern.elements.forEach((item) => patternNames(item, names));
        break;

      case "ObjectPattern":
        pattern.properties.forEach((item) => {
          if (item.type === "RestElement") {
            patternNames(item.argument, names);
          } else {
            patternNames(item.value, names);
          }
        });
        break;
    }

    return names;
  }

  function patternNamesList(params) {
    return params.flatMap((param) => patternNames(param, []));
  }

  function addInsertion(position, text) {
    insertions.push({ position, text });
  }

  function snapshot(names) {
    const unique = [...new Set(names)].filter(
      (name) =>
        name !== "__trace" &&
        name !== "__snapshot" &&
        name !== "__enterFunction" &&
        name !== "__returnFunction",
    );

    if (!unique.length) return "() => ({})";

    const properties = unique.map(
      (name) =>
        `${JSON.stringify(name)}: (typeof ${name} === "undefined" ? "undefined" : ${name})`,
    );

    return `() => ({${properties.join(",")}})`;
  }

  function traceCall(node, type, names) {
    if (!node.loc) return "";

    const line = node.loc.start.line;
    const callback = snapshot(names);

    return `__trace(${line},${JSON.stringify(type)},${callback});`;
  }

  function instrumentStatement(node, names, type = "line") {
    if (!node || !node.loc) return;

    const call = traceCall(node, type, names);

    if (node.type === "BlockStatement") {
      addInsertion(node.start + 1, `\n${call}`);
    } else {
      addInsertion(node.start, call);
    }
  }

  function instrumentFunction(node, inheritedNames, functionName) {
    if (!node.body || node.body.type !== "BlockStatement") {
      return;
    }

    const params = patternNamesList(node.params);
    const parameterSnapshot = snapshot(params);
    const functionLine = node.loc.start.line;

    const localNames = [...inheritedNames, ...params];

    addInsertion(
      node.body.start + 1,
      `\n__enterFunction(${JSON.stringify(functionName)},${functionLine},${parameterSnapshot});\n`,
    );

    // Capture implicit return when execution reaches the closing brace.
    addInsertion(
      node.body.end - 1,
      `\n__returnFunction(undefined,${node.body.loc.end.line},${snapshot(localNames)});\n`,
    );

    visitBlock(node.body, localNames, false);
  }

  function collectHoistedNames(node, names = []) {
    if (!node || typeof node !== "object") return names;

    if (
      node !== ast &&
      (node.type === "FunctionDeclaration" ||
        node.type === "FunctionExpression" ||
        node.type === "ArrowFunctionExpression")
    ) {
      return names;
    }

    if (node.type === "VariableDeclaration") {
      for (const declaration of node.declarations) {
        if (node.kind === "var") {
          patternNames(declaration.id, names);
        }
      }
    }

    if (node.type === "FunctionDeclaration" && node.id) {
      names.push(node.id.name);
    }

    for (const key of Object.keys(node)) {
      if (["loc", "start", "end"].includes(key)) continue;

      const value = node[key];

      if (Array.isArray(value)) {
        value.forEach((child) => {
          if (child && typeof child.type === "string") {
            collectHoistedNames(child, names);
          }
        });
      } else if (value && typeof value.type === "string") {
        collectHoistedNames(value, names);
      }
    }

    return names;
  }

  function instrumentReturn(node, names) {
    const line = node.loc.start.line;
    const callback = snapshot(names);

    if (node.argument) {
      addInsertion(node.argument.start, "__returnFunction(");

      addInsertion(node.argument.end, `,${line},${callback})`);
    } else {
      const returnKeywordEnd = node.start + "return".length;

      addInsertion(
        returnKeywordEnd,
        ` __returnFunction(undefined,${line},${callback})`,
      );
    }
  }

  function visitStatement(node, inheritedNames) {
    if (!node) return;

    const names = [...inheritedNames];

    if (node.type === "VariableDeclaration") {
      for (const declaration of node.declarations) {
        patternNames(declaration.id, names);
      }

      instrumentStatement(node, inheritedNames);

      node.declarations.forEach((declaration) => {
        if (declaration.init) {
          visitExpression(declaration.init, names);
        }
      });

      return;
    }

    if (node.type === "FunctionDeclaration") {
      if (node.id) names.push(node.id.name);

      instrumentStatement(node, inheritedNames);

      instrumentFunction(
        node,
        inheritedNames,
        node.id ? node.id.name : "<anonymous>",
      );

      return;
    }

    if (node.type === "BlockStatement") {
      visitBlock(node, names);
      return;
    }

    instrumentStatement(node, names);

    switch (node.type) {
      case "ExpressionStatement":
        visitExpression(node.expression, names);
        break;

      case "IfStatement":
        visitExpression(node.test, names);
        visitStatement(node.consequent, names);

        if (node.alternate) {
          visitStatement(node.alternate, names);
        }
        break;

      case "ForStatement": {
        const loopNames = [...names];

        if (node.init?.type === "VariableDeclaration") {
          node.init.declarations.forEach((declaration) => {
            patternNames(declaration.id, loopNames);
          });

          node.init.declarations.forEach((declaration) => {
            if (declaration.init) {
              visitExpression(declaration.init, loopNames);
            }
          });
        } else if (node.init) {
          visitExpression(node.init, names);
        }

        if (node.test) visitExpression(node.test, loopNames);
        if (node.update) visitExpression(node.update, loopNames);

        visitStatement(node.body, loopNames);
        break;
      }

      case "WhileStatement":
      case "DoWhileStatement":
        visitExpression(node.test, names);
        visitStatement(node.body, names);
        break;

      case "ForInStatement":
      case "ForOfStatement": {
        const loopNames = [...names];

        if (node.left.type === "VariableDeclaration") {
          node.left.declarations.forEach((declaration) => {
            patternNames(declaration.id, loopNames);
          });
        } else {
          visitExpression(node.left, names);
        }

        visitExpression(node.right, names);
        visitStatement(node.body, loopNames);
        break;
      }

      case "ReturnStatement":
        instrumentReturn(node, names);

        if (node.argument) {
          visitExpression(node.argument, names);
        }
        break;

      case "ThrowStatement":
        if (node.argument) {
          visitExpression(node.argument, names);
        }
        break;

      case "SwitchStatement":
        visitExpression(node.discriminant, names);

        node.cases.forEach((item) => {
          if (item.test) visitExpression(item.test, names);

          item.consequent.forEach((statement) => {
            visitStatement(statement, names);
          });
        });
        break;

      case "TryStatement":
        visitStatement(node.block, names);

        if (node.handler) {
          const catchNames = [
            ...names,
            ...patternNamesList([node.handler.param]),
          ];

          visitStatement(node.handler.body, catchNames);
        }

        if (node.finalizer) {
          visitStatement(node.finalizer, names);
        }
        break;

      case "LabeledStatement":
        visitStatement(node.body, names);
        break;

      default:
        break;
    }
  }

  function visitBlock(block, inheritedNames, addEntry = true) {
    const names = [...inheritedNames];

    for (const statement of block.body) {
      if (
        statement.type === "VariableDeclaration" &&
        statement.kind !== "var"
      ) {
        statement.declarations.forEach((declaration) => {
          patternNames(declaration.id, names);
        });
      }

      if (statement.type === "ClassDeclaration" && statement.id) {
        names.push(statement.id.name);
      }
    }

    const hoisted = collectHoistedNames(block, []);
    names.push(...hoisted);

    if (addEntry) {
      const entry = {
        type: "BlockStatement",
        start: block.start,
        end: block.end,
        loc: block.loc,
      };

      instrumentStatement(entry, inheritedNames);
    }

    for (const statement of block.body) {
      visitStatement(statement, names);
    }
  }

  function visitExpression(node, names) {
    if (!node || typeof node !== "object") return;

    if (
      node.type === "FunctionExpression" ||
      node.type === "ArrowFunctionExpression"
    ) {
      const functionName = node.id?.name || "<anonymous>";

      instrumentFunction(node, names, functionName);
      return;
    }

    for (const key of Object.keys(node)) {
      if (["loc", "start", "end"].includes(key)) continue;

      const value = node[key];

      if (Array.isArray(value)) {
        value.forEach((child) => {
          if (child && typeof child.type === "string") {
            visitExpression(child, names);
          }
        });
      } else if (value && typeof value.type === "string") {
        visitExpression(value, names);
      }
    }
  }

  const topNames = [];

  for (const statement of ast.body) {
    if (statement.type === "VariableDeclaration") {
      statement.declarations.forEach((declaration) => {
        patternNames(declaration.id, topNames);
      });
    }

    if (statement.type === "FunctionDeclaration" && statement.id) {
      topNames.push(statement.id.name);
    }
  }

  topNames.push(...collectHoistedNames(ast, []));

  for (const statement of ast.body) {
    visitStatement(statement, topNames);
  }

  insertions.sort((a, b) => b.position - a.position);

  let result = code;

  for (const insertion of insertions) {
    result =
      result.slice(0, insertion.position) +
      insertion.text +
      result.slice(insertion.position);
  }

  return result;
}

function runTrace(payload) {
  const { code, input = "" } = payload;

  if (typeof code !== "string" || !code.trim()) {
    throw new Error("Code must be a non-empty string.");
  }

  if (code.length > MAX_CODE_LENGTH) {
    throw new Error("Code exceeds the 50,000 character limit.");
  }

  if (typeof input !== "string") {
    throw new Error("Input must be a string.");
  }

  if (input.length > MAX_INPUT_LENGTH) {
    throw new Error("Input exceeds the 20,000 character limit.");
  }

  const events = [];
  const callStack = [];

  let nextCallId = 1;
  let output = "";
  let errorOutput = "";
  let truncated = false;
  let executionError = null;

  const sourceLines = code.split(/\r?\n/);

  function addOutput(target, value) {
    const text = String(value);
    const remaining = MAX_OUTPUT_CHARS - target.length;

    if (remaining <= 0) {
      truncated = true;
      return target;
    }

    if (text.length > remaining) {
      truncated = true;
      return target + text.slice(0, remaining);
    }

    return target + text;
  }

  function addEvent(event) {
    if (events.length >= MAX_EVENTS) {
      truncated = true;
      return;
    }

    events.push({
      step: events.length + 1,
      ...event,
    });
  }

  function getSnapshot(snapshotFn) {
    try {
      return serialize(snapshotFn());
    } catch {
      return {};
    }
  }

  function trace(line, type = "line", snapshotFn = () => ({})) {
    const currentCall = callStack[callStack.length - 1];

    addEvent({
      type,
      line,
      function: currentCall?.functionName || "<script>",
      callId: currentCall?.callId ?? null,
      parentCallId: currentCall?.parentCallId ?? null,
      source: sourceLines[line - 1]?.trim() || "",
      variables: getSnapshot(snapshotFn),
    });
  }

  function enterFunction(functionName, line, snapshotFn) {
    const parent = callStack[callStack.length - 1];
    const callId = nextCallId++;

    const variables = getSnapshot(snapshotFn);

    const call = {
      callId,
      parentCallId: parent?.callId ?? null,
      functionName,
    };

    callStack.push(call);

    addEvent({
      type: "call",
      line,
      function: functionName,
      callId,
      parentCallId: call.parentCallId,
      source: sourceLines[line - 1]?.trim() || "",
      arguments: variables,
      variables,
    });
  }

  function returnFunction(value, line, snapshotFn) {
    const currentCall = callStack[callStack.length - 1];

    if (currentCall) {
      addEvent({
        type: "return",
        line,
        function: currentCall.functionName,
        callId: currentCall.callId,
        parentCallId: currentCall.parentCallId,
        source: sourceLines[line - 1]?.trim() || "",
        variables: getSnapshot(snapshotFn),
        returnValue: serialize(value),
      });

      callStack.pop();
    }

    return value;
  }

  const context = vm.createContext({
    console: {
      log: (...args) => {
        output = addOutput(output, args.map(String).join(" ") + "\n");
      },

      info: (...args) => {
        output = addOutput(output, args.map(String).join(" ") + "\n");
      },

      warn: (...args) => {
        output = addOutput(output, args.map(String).join(" ") + "\n");
      },

      error: (...args) => {
        errorOutput = addOutput(errorOutput, args.map(String).join(" ") + "\n");
      },
    },

    prompt: () => input,
    __trace: trace,
    __enterFunction: enterFunction,
    __returnFunction: returnFunction,
  });

  try {
    const instrumentedCode = instrumentCode(code);

    const script = new vm.Script(instrumentedCode, {
      filename: "user_code.js",
    });

    script.runInContext(context, {
      timeout: EXECUTION_TIMEOUT,
      displayErrors: true,
    });
  } catch (error) {
    executionError = makeError(error.name || "RuntimeError", error.message);
  }

  return {
    status: executionError ? "error" : "success",
    events,
    eventCount: events.length,
    truncated,
    output,
    errorOutput,
    outputTruncated: truncated,
    error: executionError,
  };
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

let request = "";

rl.on("line", (line) => {
  request += line;
});

rl.on("close", () => {
  try {
    const result = runTrace(JSON.parse(request));

    process.stdout.write(JSON.stringify(result));
  } catch (error) {
    process.stdout.write(
      JSON.stringify({
        status: "error",
        events: [],
        eventCount: 0,
        truncated: false,
        output: "",
        errorOutput: "",
        outputTruncated: false,
        error: makeError(error.name || "Error", error.message),
      }),
    );
  }
});
