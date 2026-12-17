const vm = require("vm");
const readline = require("readline");
const acorn = require("acorn");

const MAX_EVENTS = 1000;
const MAX_OUTPUT_CHARS = 10000;
const MAX_CODE_LENGTH = 50000;
const MAX_INPUT_LENGTH = 20000;
const MAX_ARRAY_ITEMS = 100;
const MAX_OBJECT_PROPERTIES = 50;
const EXECUTION_TIMEOUT = 3000;

function makeError(type, message, line = null) {
  return { type, message: String(message).slice(0, 500), line };
}

function detectType(value) {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (Array.isArray(value)) return "array";
  if (value instanceof Set) return "Set";
  if (value instanceof Map) return "Map";
  if (typeof value === "object") return value.constructor?.name && value.constructor.name !== "Object" ? value.constructor.name : "object";
  return typeof value;
}

const objectIds = new WeakMap();
let nextObjectId = 1;
function getObjectId(obj) {
  if (!objectIds.has(obj)) objectIds.set(obj, nextObjectId++);
  return objectIds.get(obj);
}

function serialize(value, depth = 0, seen = new WeakSet(), maxDepth = 6) {
  if (value === null || value === undefined) {
    return value === undefined ? "undefined" : null;
  }

  if (typeof value === "string") return value.slice(0, 500);
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString() + "n";
  if (typeof value === "function") return "<function>";
  if (typeof value === "symbol") return String(value);

  const isChainNode =
    typeof value === "object" &&
    !Array.isArray(value) &&
    ("next" in value || "left" in value || "right" in value || "children" in value);
  const effectiveMax = isChainNode ? Math.max(maxDepth, 30) : maxDepth;

  if (depth >= effectiveMax) return "<max depth>";
  if (seen.has(value)) return "<circular>";

  seen.add(value);
  let result;

  const objTag = Object.prototype.toString.call(value);
  if (Array.isArray(value)) {
    result = value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((item) => serialize(item, depth + 1, seen, effectiveMax));
    if (value.length > MAX_ARRAY_ITEMS) result.push("<truncated>");
  } else if (value instanceof Set || objTag === "[object Set]") {
    result = {
      __type__: "Set",
      values: [...value].slice(0, MAX_ARRAY_ITEMS).map((item) => serialize(item, depth + 1, seen, effectiveMax)),
    };
  } else if (value instanceof Map || objTag === "[object Map]") {
    const entries = {};
    let count = 0;
    for (const [k, v] of value.entries()) {
      if (count++ >= MAX_OBJECT_PROPERTIES) break;
      entries[String(k)] = serialize(v, depth + 1, seen, effectiveMax);
    }
    result = { __type__: "Map", entries };
  } else {
    result = {};
    const isCustomOrNode =
      (value.constructor?.name && value.constructor.name !== "Object") ||
      "next" in value ||
      "left" in value ||
      "right" in value ||
      "children" in value;
    if (value.constructor?.name && value.constructor.name !== "Object") {
      result.__class__ = value.constructor.name;
    }
    if (isCustomOrNode) {
      result.__id__ = getObjectId(value);
    }
    for (const key of Object.keys(value).slice(0, MAX_OBJECT_PROPERTIES)) {
      try {
        result[key] = serialize(value[key], depth + 1, seen, effectiveMax);
      } catch {
        result[key] = "<unavailable>";
      }
    }
  }

  seen.delete(value);
  return result;
}

/**
 * Pass 1: Normalize unbraced control-flow bodies and concise arrow functions
 * without shifting any original line numbers.
 */
function normalizeControlBodies(code) {
  const ast = acorn.parse(code, {
    ecmaVersion: "latest",
    sourceType: "script",
    locations: true,
    allowHashBang: true,
  });

  const edits = [];

  function wrapBlock(node) {
    if (!node || node.type === "BlockStatement") return;
    edits.push({ pos: node.start, text: "{ " });
    edits.push({ pos: node.end, text: " }" });
  }

  function walk(node) {
    if (!node || typeof node !== "object") return;

    if (node.type === "IfStatement") {
      wrapBlock(node.consequent);
      if (node.alternate && node.alternate.type !== "IfStatement") {
        wrapBlock(node.alternate);
      }
    } else if (
      node.type === "ForStatement" ||
      node.type === "WhileStatement" ||
      node.type === "DoWhileStatement" ||
      node.type === "ForInStatement" ||
      node.type === "ForOfStatement"
    ) {
      wrapBlock(node.body);
    } else if (node.type === "ArrowFunctionExpression" && node.expression && node.body) {
      edits.push({ pos: node.body.start, text: "{ return (" });
      edits.push({ pos: node.body.end, text: "); }" });
    }

    for (const key of Object.keys(node)) {
      if (key === "loc" || key === "start" || key === "end") continue;
      const val = node[key];
      if (Array.isArray(val)) {
        val.forEach((child) => {
          if (child && typeof child.type === "string") walk(child);
        });
      } else if (val && typeof val.type === "string") {
        walk(val);
      }
    }
  }

  walk(ast);

  // Apply from end to start; for equal positions keep insertion order stable
  edits.sort((a, b) => b.pos - a.pos);
  let normalized = code;
  for (const edit of edits) {
    normalized = normalized.slice(0, edit.pos) + edit.text + normalized.slice(edit.pos);
  }
  return normalized;
}

/**
 * Pass 2: Instrument AST for accurate line, condition, loop, call, and return tracing.
 */
function instrumentCode(rawCode) {
  const code = normalizeControlBodies(rawCode);
  const ast = acorn.parse(code, {
    ecmaVersion: "latest",
    sourceType: "script",
    locations: true,
    allowHashBang: true,
  });

  const insertions = [];
  let nextLoopId = 1;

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
          if (item.type === "RestElement") patternNames(item.argument, names);
          else patternNames(item.value, names);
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

  const RESERVED_HELPERS = new Set([
    "__trace",
    "__enterFunction",
    "__returnFunction",
    "__checkCond",
    "__enterLoop",
    "__exitLoop",
    "__loopIter",
    "__loopUpdate",
    "__s",
    "__res",
  ]);

  function snapshot(localNames, globalNames, includeThis = false) {
    const uniqueLocal = [...new Set(localNames)].filter((n) => !RESERVED_HELPERS.has(n));
    const uniqueGlobal = [...new Set(globalNames)].filter(
      (n) => !RESERVED_HELPERS.has(n) && !uniqueLocal.includes(n)
    );

    if (!uniqueLocal.length && !uniqueGlobal.length && !includeThis) {
      return "() => ({ local: {}, global: {} })";
    }

    const buildObj = (varName, list) =>
      list
        .map((n) => `try{${varName}[${JSON.stringify(n)}]=${n};}catch{}`)
        .join("");

    const thisCapture = includeThis
      ? `try{if(typeof this!=="undefined"&&this!==null&&this!==globalThis)__l["this"]=this;}catch{}`
      : "";

    return `()=>{const __l={},__g={};${thisCapture}${buildObj("__l", uniqueLocal)}${buildObj("__g", uniqueGlobal)}return{local:__l,global:__g};}`;
  }

  function traceCall(line, type, localNames, globalNames, metaExpr = "{}", includeThis = false) {
    return `__trace(${line},${JSON.stringify(type)},${snapshot(localNames, globalNames, includeThis)},${metaExpr});`;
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

    if (node.type === "VariableDeclaration" && node.kind === "var") {
      for (const declaration of node.declarations) {
        patternNames(declaration.id, names);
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
          if (child && typeof child.type === "string") collectHoistedNames(child, names);
        });
      } else if (value && typeof value.type === "string") {
        collectHoistedNames(value, names);
      }
    }
    return names;
  }

  function wrapCondition(testNode, line, branchKind, localNames, globalNames, loopIdExpr = "null", includeThis = false) {
    if (!testNode) return;
    addInsertion(
      testNode.start,
      `__checkCond(${line},${JSON.stringify(branchKind)},${loopIdExpr},(`
    );
    addInsertion(
      testNode.end,
      `),${snapshot(localNames, globalNames, includeThis)})`
    );
  }

  function instrumentFunction(node, globalNames, functionName, isMethod = false) {
    if (!node.body || node.body.type !== "BlockStatement") return;

    const params = patternNamesList(node.params);
    const paramSnapshot = snapshot(params, globalNames, isMethod);
    const functionLine = node.loc.start.line;
    const localNames = [...params];

    addInsertion(
      node.body.start + 1,
      `\nconst __fnCallId = __enterFunction(${JSON.stringify(functionName)},${functionLine},${paramSnapshot});\ntry {\n`
    );

    const endLine = node.body.loc.end.line;
    addInsertion(
      node.body.end - 1,
      `\n__returnFunction(undefined,${endLine},${snapshot(localNames, globalNames, isMethod)});\n} finally { __exitFunction(__fnCallId); }\n`
    );

    visitBlock(node.body, localNames, globalNames, true, isMethod);
  }

  function instrumentReturn(node, localNames, globalNames, includeThis = false) {
    const line = node.loc.start.line;
    const callback = snapshot(localNames, globalNames, includeThis);

    if (node.argument) {
      addInsertion(node.argument.start, "__returnFunction((");
      addInsertion(node.argument.end, `),${line},${callback})`);
    } else {
      const returnKeywordEnd = node.start + "return".length;
      addInsertion(returnKeywordEnd, ` __returnFunction(undefined,${line},${callback})`);
    }
  }

  function instrumentClass(node, globalNames) {
    if (!node || !node.body || !Array.isArray(node.body.body)) return;
    const className = node.id?.name || "Class";
    for (const member of node.body.body) {
      if (member.type === "MethodDefinition" && member.value) {
        const keyName = member.key?.name || member.key?.value || "method";
        const label = member.kind === "constructor"
          ? `new ${className}`
          : `${className}.${keyName}`;
        instrumentFunction(member.value, globalNames, label, member.kind !== "static");
      }
    }
  }

  function visitStatement(node, inheritedLocals, globalNames, insideFunction, includeThis = false) {
    if (!node) return;

    const localNames = [...inheritedLocals];
    const targetList = insideFunction ? localNames : globalNames;

    if (node.type === "VariableDeclaration") {
      node.declarations.forEach((d) => patternNames(d.id, targetList));
      addInsertion(node.start, traceCall(node.loc.start.line, "line", localNames, globalNames, "{}", includeThis));
      node.declarations.forEach((d) => {
        if (d.init) visitExpression(d.init, localNames, globalNames, includeThis);
      });
      return;
    }

    if (node.type === "FunctionDeclaration") {
      if (node.id) targetList.push(node.id.name);
      instrumentFunction(node, globalNames, node.id ? node.id.name : "<anonymous>", false);
      return;
    }

    if (node.type === "ClassDeclaration") {
      if (node.id) targetList.push(node.id.name);
      instrumentClass(node, globalNames);
      return;
    }

    if (node.type === "BlockStatement") {
      visitBlock(node, localNames, globalNames, insideFunction, includeThis);
      return;
    }

    if (node.type === "ForStatement") {
      const loopId = nextLoopId++;
      const loopLine = node.loc.start.line;
      const loopLocals = [...localNames];
      const loopGlobals = [...globalNames];
      const loopTarget = insideFunction ? loopLocals : loopGlobals;

      if (node.init?.type === "VariableDeclaration") {
        node.init.declarations.forEach((d) => patternNames(d.id, loopTarget));
        node.init.declarations.forEach((d) => {
          if (d.init) visitExpression(d.init, loopLocals, loopGlobals, includeThis);
        });
      } else if (node.init) {
        visitExpression(node.init, localNames, globalNames, includeThis);
      }

      addInsertion(
        node.start,
        `__enterLoop(${loopId},${loopLine},"for",${snapshot(localNames, globalNames, includeThis)});try{`
      );

      if (node.test) {
        wrapCondition(node.test, loopLine, "for", loopLocals, loopGlobals, String(loopId), includeThis);
        visitExpression(node.test, loopLocals, loopGlobals, includeThis);
      }

      if (node.update) {
        addInsertion(node.update.start, `__loopUpdate(${loopLine},${loopId},()=>( `);
        addInsertion(node.update.end, ` ),${snapshot(loopLocals, loopGlobals, includeThis)})`);
        visitExpression(node.update, loopLocals, loopGlobals, includeThis);
      }

      if (node.body.type === "BlockStatement") {
        addInsertion(node.body.start + 1, `\n__loopIter(${loopId},${loopLine});\n`);
      }
      visitStatement(node.body, loopLocals, loopGlobals, insideFunction, includeThis);

      addInsertion(node.end, `}finally{__exitLoop(${loopId});}`);
      return;
    }

    if (node.type === "WhileStatement" || node.type === "DoWhileStatement") {
      const loopId = nextLoopId++;
      const loopLine = node.loc.start.line;
      const kind = node.type === "WhileStatement" ? "while" : "do-while";

      addInsertion(
        node.start,
        `__enterLoop(${loopId},${loopLine},${JSON.stringify(kind)},${snapshot(localNames, globalNames, includeThis)});try{`
      );

      if (node.test) {
        wrapCondition(node.test, node.test.loc?.start.line || loopLine, kind, localNames, globalNames, String(loopId), includeThis);
        visitExpression(node.test, localNames, globalNames, includeThis);
      }

      if (node.body.type === "BlockStatement") {
        addInsertion(node.body.start + 1, `\n__loopIter(${loopId},${loopLine});\n`);
      }
      visitStatement(node.body, localNames, globalNames, insideFunction, includeThis);

      addInsertion(node.end, `}finally{__exitLoop(${loopId});}`);
      return;
    }

    if (node.type === "ForInStatement" || node.type === "ForOfStatement") {
      const loopId = nextLoopId++;
      const loopLine = node.loc.start.line;
      const kind = node.type === "ForInStatement" ? "for-in" : "for-of";
      const loopLocals = [...localNames];
      const loopGlobals = [...globalNames];
      const loopTarget = insideFunction ? loopLocals : loopGlobals;

      if (node.left.type === "VariableDeclaration") {
        node.left.declarations.forEach((d) => patternNames(d.id, loopTarget));
      } else {
        visitExpression(node.left, localNames, globalNames, includeThis);
      }

      addInsertion(
        node.start,
        `__enterLoop(${loopId},${loopLine},${JSON.stringify(kind)},${snapshot(localNames, globalNames, includeThis)});try{`
      );

      visitExpression(node.right, localNames, globalNames, includeThis);
      if (node.body.type === "BlockStatement") {
        addInsertion(node.body.start + 1, `\n__loopIter(${loopId},${loopLine});\n`);
      }
      visitStatement(node.body, loopLocals, loopGlobals, insideFunction, includeThis);
      addInsertion(node.end, `}finally{__exitLoop(${loopId});}`);
      return;
    }

    if (node.type === "IfStatement") {
      addInsertion(node.start, traceCall(node.loc.start.line, "line", localNames, globalNames, "{}", includeThis));
      wrapCondition(node.test, node.loc.start.line, "if", localNames, globalNames, "null", includeThis);
      visitExpression(node.test, localNames, globalNames, includeThis);
      visitStatement(node.consequent, localNames, globalNames, insideFunction, includeThis);
      if (node.alternate) {
        visitStatement(node.alternate, localNames, globalNames, insideFunction, includeThis);
      }
      return;
    }

    if (node.type === "SwitchStatement") {
      addInsertion(node.start, traceCall(node.loc.start.line, "line", localNames, globalNames, '{"branch":"switch"}', includeThis));
      visitExpression(node.discriminant, localNames, globalNames, includeThis);
      node.cases.forEach((c) => {
        if (c.test) visitExpression(c.test, localNames, globalNames, includeThis);
        c.consequent.forEach((stmt) => visitStatement(stmt, localNames, globalNames, insideFunction, includeThis));
      });
      return;
    }

    addInsertion(node.start, traceCall(node.loc.start.line, "line", localNames, globalNames, "{}", includeThis));

    switch (node.type) {
      case "ExpressionStatement":
        visitExpression(node.expression, localNames, globalNames, includeThis);
        break;
      case "ReturnStatement":
        instrumentReturn(node, localNames, globalNames, includeThis);
        if (node.argument) visitExpression(node.argument, localNames, globalNames, includeThis);
        break;
      case "ThrowStatement":
        if (node.argument) visitExpression(node.argument, localNames, globalNames, includeThis);
        break;
      case "TryStatement":
        visitStatement(node.block, localNames, globalNames, insideFunction, includeThis);
        if (node.handler) {
          const catchLocals = [...localNames];
          if (node.handler.param) {
            patternNamesList([node.handler.param]).forEach((n) => catchLocals.push(n));
          }
          visitStatement(node.handler.body, catchLocals, globalNames, insideFunction, includeThis);
        }
        if (node.finalizer) {
          visitStatement(node.finalizer, localNames, globalNames, insideFunction, includeThis);
        }
        break;
      case "LabeledStatement":
        visitStatement(node.body, localNames, globalNames, insideFunction, includeThis);
        break;
      default:
        break;
    }
  }

  function visitBlock(block, inheritedLocals, globalNames, insideFunction, includeThis = false) {
    const localNames = [...inheritedLocals];
    const targetList = insideFunction ? localNames : globalNames;

    for (const statement of block.body) {
      if (statement.type === "VariableDeclaration" && statement.kind !== "var") {
        statement.declarations.forEach((d) => patternNames(d.id, targetList));
      }
      if (statement.type === "ClassDeclaration" && statement.id) {
        targetList.push(statement.id.name);
      }
    }

    const hoisted = collectHoistedNames(block, []);
    targetList.push(...hoisted);

    for (const statement of block.body) {
      visitStatement(statement, localNames, globalNames, insideFunction, includeThis);
    }
  }

  function visitExpression(node, localNames, globalNames, includeThis = false) {
    if (!node || typeof node !== "object") return;

    if (node.type === "FunctionExpression") {
      const fnName = node.id?.name || "<anonymous>";
      instrumentFunction(node, globalNames, fnName, false);
      return;
    }

    if (node.type === "ArrowFunctionExpression") {
      const fnName = node.id?.name || "<anonymous>";
      instrumentFunction(node, globalNames, fnName, includeThis);
      return;
    }

    if (node.type === "ClassExpression") {
      instrumentClass(node, globalNames);
      return;
    }

    for (const key of Object.keys(node)) {
      if (["loc", "start", "end"].includes(key)) continue;
      const value = node[key];
      if (Array.isArray(value)) {
        value.forEach((child) => {
          if (child && typeof child.type === "string") visitExpression(child, localNames, globalNames, includeThis);
        });
      } else if (value && typeof value.type === "string") {
        visitExpression(value, localNames, globalNames, includeThis);
      }
    }
  }

  const topGlobals = [];
  for (const statement of ast.body) {
    if (statement.type === "VariableDeclaration") {
      statement.declarations.forEach((d) => patternNames(d.id, topGlobals));
    }
    if (statement.type === "FunctionDeclaration" && statement.id) {
      topGlobals.push(statement.id.name);
    }
    if (statement.type === "ClassDeclaration" && statement.id) {
      topGlobals.push(statement.id.name);
    }
  }
  topGlobals.push(...collectHoistedNames(ast, []));

  for (const statement of ast.body) {
    visitStatement(statement, [], topGlobals, false);
  }

  insertions.sort((a, b) => b.position - a.position);

  let result = code;
  for (const insertion of insertions) {
    result = result.slice(0, insertion.position) + insertion.text + result.slice(insertion.position);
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
  const loopStack = [];
  const inputLines = input.length ? input.split(/\r?\n/) : [];
  let inputCursor = 0;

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
      const raw = snapshotFn();
      const rawLocal = raw?.local || {};
      const rawGlobal = raw?.global || {};
      const local = {};
      const global = {};
      const types = {};

      for (const [k, v] of Object.entries(rawGlobal)) {
        global[k] = serialize(v);
        types[k] = detectType(v);
      }
      for (const [k, v] of Object.entries(rawLocal)) {
        local[k] = serialize(v);
        types[k] = detectType(v);
      }
      const variables = { ...global, ...local };
      return { variables, scopes: { local, global }, types };
    } catch {
      return { variables: {}, scopes: { local: {}, global: {} }, types: {} };
    }
  }

  function currentLoopMeta() {
    if (!loopStack.length) return {};
    const top = loopStack[loopStack.length - 1];
    return {
      loopLine: top.line,
      loopKind: top.kind,
      iteration: top.iteration,
      phase: "body",
    };
  }

  function trace(line, type = "line", snapshotFn = () => ({}), extraMeta = {}) {
    const currentCall = callStack[callStack.length - 1];
    const snap = getSnapshot(snapshotFn);

    addEvent({
      type,
      line,
      source: sourceLines[line - 1]?.trim() || "",
      function: currentCall?.functionName || "main",
      callId: currentCall?.callId ?? null,
      parentCallId: currentCall?.parentCallId ?? null,
      depth: callStack.length,
      variables: snap.variables,
      scopes: snap.scopes,
      types: snap.types,
      metadata: { ...currentLoopMeta(), ...extraMeta },
    });
  }

  function checkCond(line, branchKind, loopId, result, snapshotFn) {
    const boolResult = Boolean(result);
    const currentCall = callStack[callStack.length - 1];
    const snap = getSnapshot(snapshotFn);
    const activeLoop = loopId != null ? loopStack.find((l) => l.id === loopId) : null;

    const meta = activeLoop
      ? {
          loopLine: activeLoop.line,
          loopKind: activeLoop.kind,
          iteration: activeLoop.iteration + (boolResult ? 1 : 0),
          phase: "condition",
          conditionResult: boolResult,
        }
      : {
          branch: branchKind,
          conditionResult: boolResult,
        };

    addEvent({
      type: "line",
      line,
      source: sourceLines[line - 1]?.trim() || "",
      function: currentCall?.functionName || "main",
      callId: currentCall?.callId ?? null,
      parentCallId: currentCall?.parentCallId ?? null,
      depth: callStack.length,
      variables: snap.variables,
      scopes: snap.scopes,
      types: snap.types,
      metadata: meta,
    });

    return result;
  }

  function enterLoop(id, line, kind, snapshotFn) {
    const currentCall = callStack[callStack.length - 1];
    const snap = getSnapshot(snapshotFn);
    loopStack.push({ id, line, kind, iteration: 0 });
    addEvent({
      type: "line",
      line,
      source: sourceLines[line - 1]?.trim() || "",
      function: currentCall?.functionName || "main",
      callId: currentCall?.callId ?? null,
      parentCallId: currentCall?.parentCallId ?? null,
      depth: callStack.length,
      variables: snap.variables,
      scopes: snap.scopes,
      types: snap.types,
      metadata: { loopLine: line, loopKind: kind, iteration: 0, phase: "init" },
    });
  }

  function loopIter(id) {
    const entry = loopStack.find((l) => l.id === id);
    if (entry) entry.iteration += 1;
  }

  function loopUpdate(line, loopId, updateFn, snapshotFn) {
    const val = updateFn();
    const currentCall = callStack[callStack.length - 1];
    const snap = getSnapshot(snapshotFn);
    const entry = loopStack.find((l) => l.id === loopId);
    addEvent({
      type: "line",
      line,
      source: sourceLines[line - 1]?.trim() || "",
      function: currentCall?.functionName || "main",
      callId: currentCall?.callId ?? null,
      parentCallId: currentCall?.parentCallId ?? null,
      depth: callStack.length,
      variables: snap.variables,
      scopes: snap.scopes,
      types: snap.types,
      metadata: entry
        ? { loopLine: entry.line, loopKind: entry.kind, iteration: entry.iteration, phase: "update" }
        : { phase: "update" },
    });
    return val;
  }

  function exitLoop(id) {
    const idx = loopStack.findIndex((l) => l.id === id);
    if (idx !== -1) loopStack.splice(idx, 1);
  }

  function enterFunction(functionName, line, snapshotFn) {
    const parent = callStack[callStack.length - 1];
    const callId = nextCallId++;
    const snap = getSnapshot(snapshotFn);

    const call = {
      callId,
      parentCallId: parent?.callId ?? null,
      functionName,
      returned: false,
    };

    callStack.push(call);

    addEvent({
      type: "call",
      line,
      source: sourceLines[line - 1]?.trim() || "",
      function: functionName,
      callId,
      parentCallId: call.parentCallId,
      depth: callStack.length,
      arguments: snap.scopes.local,
      variables: snap.variables,
      scopes: snap.scopes,
      types: snap.types,
      metadata: {},
    });

    return callId;
  }

  function returnFunction(value, line, snapshotFn) {
    const currentCall = callStack[callStack.length - 1];
    if (currentCall && !currentCall.returned) {
      currentCall.returned = true;
      const snap = getSnapshot(snapshotFn);
      addEvent({
        type: "return",
        line,
        source: sourceLines[line - 1]?.trim() || "",
        function: currentCall.functionName,
        callId: currentCall.callId,
        parentCallId: currentCall.parentCallId,
        depth: callStack.length,
        variables: snap.variables,
        scopes: snap.scopes,
        types: snap.types,
        returnValue: serialize(value),
        metadata: {},
      });
    }
    return value;
  }

  function exitFunction(callId) {
    while (callStack.length && callStack[callStack.length - 1].callId !== callId) {
      callStack.pop();
    }
    if (callStack.length && callStack[callStack.length - 1].callId === callId) {
      callStack.pop();
    }
  }

  const context = vm.createContext({
    console: {
      log: (...args) => { output = addOutput(output, args.map(String).join(" ") + "\n"); },
      info: (...args) => { output = addOutput(output, args.map(String).join(" ") + "\n"); },
      warn: (...args) => { output = addOutput(output, args.map(String).join(" ") + "\n"); },
      error: (...args) => { errorOutput = addOutput(errorOutput, args.map(String).join(" ") + "\n"); },
    },
    prompt: () => {
      if (inputCursor < inputLines.length) {
        return inputLines[inputCursor++];
      }
      return "";
    },
    __trace: trace,
    __checkCond: checkCond,
    __enterLoop: enterLoop,
    __loopIter: loopIter,
    __loopUpdate: loopUpdate,
    __exitLoop: exitLoop,
    __enterFunction: enterFunction,
    __returnFunction: returnFunction,
    __exitFunction: exitFunction,
  });

  try {
    const instrumentedCode = instrumentCode(code);
    const script = new vm.Script(instrumentedCode, { filename: "user_code.js" });
    script.runInContext(context, { timeout: EXECUTION_TIMEOUT, displayErrors: true });
  } catch (error) {
    const errorLine = error?.loc?.line ?? null;
    executionError = makeError(error.name || "RuntimeError", error.message, errorLine);
    const lastEvent = events[events.length - 1];
    addEvent({
      type: "error",
      line: errorLine || lastEvent?.line || 1,
      source: lastEvent?.source || "",
      function: lastEvent?.function || "main",
      callId: lastEvent?.callId ?? null,
      parentCallId: lastEvent?.parentCallId ?? null,
      depth: lastEvent?.depth ?? 0,
      variables: lastEvent?.variables || {},
      scopes: lastEvent?.scopes || { local: {}, global: {} },
      types: lastEvent?.types || {},
      metadata: {
        exception: executionError.type,
        message: executionError.message,
      },
    });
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
rl.on("line", (line) => { request += line; });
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
      })
    );
  }
});
