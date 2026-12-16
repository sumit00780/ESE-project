
const inspector = require("inspector");
const vm = require("vm");
const readline = require("readline");

const MAX_EVENTS = 500;
const MAX_OUTPUT_CHARS = 10000;
const MAX_CODE_LENGTH = 50000;
const MAX_ARRAY_ITEMS = 100;
const MAX_OBJECT_PROPERTIES = 50;
const MAX_DEPTH = 4;
const EXECUTION_TIMEOUT = 3000;

function createDebugger(session) {
  return {
    post(method, params = {}) {
      return new Promise((resolve, reject) => {
        session.post(method, params, (error, result) => {
          if (error) reject(error);
          else resolve(result);
        });
      });
    },
  };
}

async function serializeRemote(remote, post, depth = 0) {
  if (!remote) return null;

  if (Object.prototype.hasOwnProperty.call(remote, "value")) {
    return typeof remote.value === "string"
      ? remote.value.slice(0, 200)
      : remote.value;
  }

  if (remote.unserializableValue) {
    return remote.unserializableValue;
  }

  if (remote.type === "undefined") return "undefined";
  if (remote.type === "function") return "<function>";
  if (remote.type === "symbol") return remote.description || "<symbol>";
  if (remote.subtype === "null") return null;

  if (remote.type !== "object" || !remote.objectId) {
    return remote.description || null;
  }

  if (depth >= MAX_DEPTH) return "<max depth>";

  try {
    const result = await post("Runtime.getProperties", {
      objectId: remote.objectId,
      ownProperties: true,
      generatePreview: false,
    });

    const properties = (result.result || []).filter(
      (property) => property.name && property.value
    );

    if (
      remote.subtype === "array" ||
      remote.className === "Array"
    ) {
      const length = Number(
        properties.find((property) => property.name === "length")
          ?.value?.value || 0
      );

      const array = [];

      for (
        let index = 0;
        index < Math.min(length, MAX_ARRAY_ITEMS);
        index++
      ) {
        const item = properties.find(
          (property) => property.name === String(index)
        );

        array.push(
          item
            ? await serializeRemote(item.value, post, depth + 1)
            : null
        );
      }

      if (length > MAX_ARRAY_ITEMS) {
        array.push("<truncated>");
      }

      return array;
    }

    const object = {};

    for (
      const property of properties.slice(0, MAX_OBJECT_PROPERTIES)
    ) {
      if (
        property.name === "__proto__" ||
        property.name === "constructor"
      ) {
        continue;
      }

      object[property.name] = await serializeRemote(
        property.value,
        post,
        depth + 1
      );
    }

    return object;
  } catch {
    return remote.description || "<unavailable>";
  }
}

async function captureVariables(frame, post) {
  const variables = {};

  for (const scope of frame.scopeChain || []) {
    if (
      !["local", "closure", "block", "script"].includes(scope.type)
    ) {
      continue;
    }

    if (!scope.object?.objectId) continue;

    try {
      const result = await post("Runtime.getProperties", {
        objectId: scope.object.objectId,
        ownProperties: true,
        generatePreview: false,
      });

      for (const property of result.result || []) {
        if (
          !property.name ||
          !property.value ||
          ["this", "arguments", "constructor"].includes(property.name)
        ) {
          continue;
        }

        if (
          Object.prototype.hasOwnProperty.call(
            variables,
            property.name
          )
        ) {
          continue;
        }

        variables[property.name] = await serializeRemote(
          property.value,
          post
        );
      }
    } catch {
      // Continue with the remaining scopes.
    }
  }

  return variables;
}

async function runTrace(payload) {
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

  const events = [];
  const sourceLines = code.split(/\r?\n/);

  let output = "";
  let errorOutput = "";
  let executionError = null;
  let truncated = false;
  let executionFinished = false;
  let resolveExecution;

  const executionDone = new Promise((resolve) => {
    resolveExecution = resolve;
  });

  function addOutput(value) {
    const remaining = MAX_OUTPUT_CHARS - output.length;

    if (remaining <= 0) {
      truncated = true;
      return;
    }

    const text = String(value);
    output += text.slice(0, remaining);

    if (text.length > remaining) {
      truncated = true;
    }
  }

  const session = new inspector.Session();
  session.connect();

  const { post } = createDebugger(session);

  const context = vm.createContext({
    console: {
      log: (...args) => addOutput(args.join(" ") + "\n"),
      info: (...args) => addOutput(args.join(" ") + "\n"),
      warn: (...args) => addOutput(args.join(" ") + "\n"),
      error: (...args) => {
        const text = args.join(" ") + "\n";
        const remaining = MAX_OUTPUT_CHARS - errorOutput.length;

        if (remaining > 0) {
          errorOutput += text.slice(0, remaining);
        }
      },
    },
    prompt: () => input,
  });

  let pausedQueue = Promise.resolve();

  let timeoutHandle;

  try {
    await post("Debugger.enable");
    await post("Runtime.enable");

    session.on("Debugger.paused", (message) => {
      pausedQueue = pausedQueue.then(async () => {
        try {
          const frame = message.params.callFrames?.[0];

          if (frame?.location && events.length < MAX_EVENTS) {
            const line = frame.location.lineNumber + 1;

            const variables = await captureVariables(frame, post);

            events.push({
              step: events.length + 1,
              type: "line",
              line,
              function: frame.functionName || "<anonymous>",
              source: sourceLines[line - 1]?.trim() || "",
              variables,
            });
          } else if (events.length >= MAX_EVENTS) {
            truncated = true;
          }
        } catch (error) {
          executionError = {
            type: "TracingError",
            message: error.message,
          };
        } finally {
          try {
            await post("Debugger.resume");
          } catch {}
        }
      });
    });

    session.on("Debugger.scriptParsed", (message) => {
      const parsed = message.params;

      if (
        parsed.url !== "user_code.js" ||
        parsed.scriptId === undefined
      ) {
        return;
      }

      pausedQueue = pausedQueue.then(async () => {
        try {
          for (
            let line = 0;
            line < sourceLines.length;
            line++
          ) {
            if (!sourceLines[line].trim()) continue;

            await post("Debugger.setBreakpoint", {
              location: {
                scriptId: parsed.scriptId,
                lineNumber: line,
              },
            });
          }

          await post("Debugger.resume");
        } catch (error) {
          executionError = {
            type: "TracingError",
            message: error.message,
          };

          try {
            await post("Debugger.resume");
          } catch {}
        }
      });
    });

    const script = new vm.Script(code, {
      filename: "user_code.js",
    });

    // Start execution after debugger listeners are installed.
    await post("Debugger.pause");

    timeoutHandle = setTimeout(() => {
      if (executionFinished) return;

      executionError = {
        type: "TimeoutError",
        message: "JavaScript execution timed out.",
      };

      executionFinished = true;
      resolveExecution();
    }, EXECUTION_TIMEOUT + 1000);

    const executionPromise = (async () => {
      try {
        script.runInContext(context, {
          timeout: EXECUTION_TIMEOUT,
          displayErrors: true,
        });
      } catch (error) {
        executionError = {
          type: error.name || "Error",
          message: String(error.message).slice(0, 500),
        };
      } finally {
        executionFinished = true;
        resolveExecution();
      }
    })();

    await executionDone;
    await executionPromise;

    // Wait for all pending debugger snapshots.
    await pausedQueue;

  } finally {
    clearTimeout(timeoutHandle);

    try {
      await post("Debugger.disable");
    } catch {}

    session.disconnect();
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

rl.on("close", async () => {
  try {
    const result = await runTrace(JSON.parse(request));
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
        error: {
          type: error.name || "Error",
          message: error.message,
        },
      })
    );
  }
});
