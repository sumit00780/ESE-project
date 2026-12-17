function stripCommentsAndStrings(code, language) {
    let cleaned = code.replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, '""');
    if (language === "python") {
        cleaned = cleaned.replace(/#.*$/gm, "");
    } else {
        cleaned = cleaned.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    }
    return cleaned;
}

function detectFunctionsAndRecursion(code, language) {
    const functions = [];
    const lines = code.split(/\r?\n/);

    const patterns = {
        python: /^\s*def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/,
        javascript: /^\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/,
        java: /^\s*(?:public|private|protected|static|\s)+\s*[\w<>\[\]]+\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*\{?/,
        cpp: /^\s*(?:[\w:*&<>]+\s+)+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*(?:const)?\s*\{?/,
    };

    const rx = patterns[language] || patterns.javascript;
    const ignored = new Set(["if", "for", "while", "switch", "catch", "main"]);

    lines.forEach((line, idx) => {
        const m = line.match(rx);
        if (m && m[1] && !ignored.has(m[1])) {
            functions.push({
                name: m[1],
                params: m[2].trim(),
                line: idx + 1,
            });
        }
    });

    // Check self-recursion by counting occurrences of fnName( in body
    const recursiveFunctions = [];
    for (const fn of functions) {
        const callRegex = new RegExp(`\\b${fn.name}\\s*\\(`, "g");
        const matches = code.match(callRegex) || [];
        // 1 definition + >= 1 call inside code, check if >= 2 calls (definition + self-call + external call or >=1 inside body)
        if (matches.length >= 2) {
            // Check body lines after definition
            const bodyAfterDef = lines.slice(fn.line).join("\n");
            const bodyCalls = bodyAfterDef.match(callRegex) || [];
            if (bodyCalls.length >= 1) {
                recursiveFunctions.push({
                    name: fn.name,
                    selfCallCountEstimate: bodyCalls.length,
                });
            }
        }
    }

    return { functions, recursiveFunctions };
}

function measureLoopNesting(code, language) {
    const lines = stripCommentsAndStrings(code, language).split(/\r?\n/);
    let maxDepth = 0;
    let totalLoops = 0;
    let hasLogStep = false;
    let hasUnboundedWhile = false;

    if (language === "python") {
        const loopStack = [];
        for (const raw of lines) {
            if (!raw.trim()) continue;
            const indent = raw.search(/\S/);
            while (loopStack.length && indent <= loopStack[loopStack.length - 1]) {
                loopStack.pop();
            }
            if (/^\s*(for|while)\b/.test(raw)) {
                totalLoops++;
                loopStack.push(indent);
                maxDepth = Math.max(maxDepth, loopStack.length);
                if (/^\s*while\s+True\b/.test(raw) && !/\bbreak\b/.test(code)) {
                    hasUnboundedWhile = true;
                }
            }
            if (/\*=\s*2|\/\/=\s*2|\/=\s*2/.test(raw)) {
                hasLogStep = true;
            }
        }
    } else {
        let braceDepth = 0;
        const loopBraceStack = [];
        for (const raw of lines) {
            const trimmed = raw.trim();
            if (!trimmed) continue;

            if (/^\b(for|while|do)\b/.test(trimmed) || /\b(for|while)\s*\(/.test(trimmed)) {
                totalLoops++;
                loopBraceStack.push(braceDepth);
                maxDepth = Math.max(maxDepth, loopBraceStack.length);
                if (/while\s*\(\s*(true|1)\s*\)/.test(trimmed) && !/\bbreak\b/.test(code)) {
                    hasUnboundedWhile = true;
                }
                if (/\*=\s*2|\/=\s*2|>>=\s*1|<<=\s*1/.test(trimmed)) {
                    hasLogStep = true;
                }
            }
            if (/\*=\s*2|\/=\s*2/.test(trimmed)) {
                hasLogStep = true;
            }

            for (const ch of trimmed) {
                if (ch === "{") braceDepth++;
                else if (ch === "}") {
                    braceDepth = Math.max(0, braceDepth - 1);
                    while (loopBraceStack.length && loopBraceStack[loopBraceStack.length - 1] >= braceDepth) {
                        loopBraceStack.pop();
                    }
                }
            }
        }
    }

    return { maxDepth, totalLoops, hasLogStep, hasUnboundedWhile };
}

function detectDataStructuresInCode(code, traceEvents = []) {
    const found = new Set();
    if (/\[.*\]|vector\s*<|ArrayList|new\s+\w+\[/.test(code)) found.add("Array / List");
    if (/\bstack\b|Stack\s*<|\.pop\s*\(/i.test(code)) found.add("Stack");
    if (/\bqueue\b|Queue\s*<|deque|ArrayDeque|popleft|shift\(/i.test(code)) found.add("Queue");
    if (/\.next\b|LinkedList|->next\b/.test(code)) found.add("Linked List");
    if (/\.left\b|\.right\b|TreeNode|->left\b/.test(code)) found.add("Tree");
    if (/\badj\b|\bgraph\b|neighbors|bfs|dfs/i.test(code)) found.add("Graph");

    for (const ev of traceEvents) {
        if (!ev?.variables) continue;
        for (const [name, val] of Object.entries(ev.variables)) {
            if (Array.isArray(val)) found.add(`Array (${name})`);
            else if (val && typeof val === "object") {
                if ("next" in val) found.add(`Linked List (${name})`);
                if ("left" in val || "right" in val) found.add(`Tree (${name})`);
            }
        }
    }

    return [...found];
}

function buildDiagnostics(code, language, traceResult) {
    const diagnostics = [];
    const cleaned = stripCommentsAndStrings(code, language);

    // Runtime / compile / trace errors first
    if (traceResult?.error) {
        const err = traceResult.error;
        let hint = "Check the highlighted line and variable values before the error.";
        if (/ZeroDivision|ArithmeticException/i.test(err.type + err.message)) {
            hint = "A division or modulo by zero occurred. Guard denominators with a non-zero check.";
        } else if (/IndexError|ArrayIndexOutOfBounds|RangeError/i.test(err.type + err.message)) {
            hint = "An index went outside collection bounds. Verify loop limits (< length, not <= length).";
        } else if (/NullPointer|NoneType|TypeError|Cannot read properties of null/i.test(err.type + err.message)) {
            hint = "A null/None/undefined reference was dereferenced. Check base cases and null checks.";
        } else if (/RecursionError|StackOverflow|Maximum call stack/i.test(err.type + err.message)) {
            hint = "Infinite recursion detected. Ensure your base case is reachable and arguments progress toward it.";
        } else if (/Timeout/i.test(err.type + err.message)) {
            hint = "Execution timed out—this usually indicates an infinite loop or exponential recursion on large input.";
        } else if (/CompilationError|SyntaxError/i.test(err.type)) {
            hint = "Fix the syntax or compilation error reported in the error output before tracing.";
        }

        diagnostics.push({
            severity: "error",
            title: `${err.type || "Error"}${err.line ? ` (Line ${err.line})` : ""}`,
            message: err.message,
            suggestion: hint,
        });
    }

    // Static checks
    const lines = cleaned.split(/\r?\n/);
    lines.forEach((line, idx) => {
        if (/\b(?:if|while)\s*\([^=<>!]*[^=!<>]=[^=][^)]*\)/.test(line)) {
            diagnostics.push({
                severity: "warning",
                title: `Possible assignment inside condition (Line ${idx + 1})`,
                message: "Found a single '=' inside an if/while condition.",
                suggestion: "Use '==' (or '===' in JavaScript) for equality comparison unless assignment is intentional.",
            });
        }
    });

    if (/while\s*\(\s*(true|1)\s*\)|while\s+True\s*:/.test(cleaned) && !/\bbreak\b|\breturn\b/.test(cleaned)) {
        diagnostics.push({
            severity: "warning",
            title: "Potential infinite loop",
            message: "Found an unconditional while loop with no visible break or return statement.",
            suggestion: "Add a termination condition or break/return statement inside the loop.",
        });
    }

    if (language === "python") {
        // Check missing colon on def/if/for/while
        code.split(/\r?\n/).forEach((line, idx) => {
            const t = line.trim();
            if (/^(def|if|elif|else|for|while)\b/.test(t) && !t.endsWith(":") && !t.includes("#")) {
                diagnostics.push({
                    severity: "warning",
                    title: `Missing colon (Line ${idx + 1})`,
                    message: `'${t}' does not end with ':'.`,
                    suggestion: "Python block headers must end with a colon ':'.",
                });
            }
        });
    }

    if ((language === "java" || language === "cpp") && !/\bmain\s*\(/.test(cleaned)) {
        diagnostics.push({
            severity: "warning",
            title: "Missing main entry point",
            message: `No 'main' method/function detected in ${language.toUpperCase()} code.`,
            suggestion: language === "java"
                ? "Add 'public static void main(String[] args)' inside your main class."
                : "Add 'int main()' as the program entry point.",
        });
    }

    if (traceResult?.truncated) {
        diagnostics.push({
            severity: "info",
            title: "Trace step limit reached",
            message: `Tracing stopped at ${traceResult.eventCount || 500} events to keep execution fast.`,
            suggestion: "Reduce loop bounds or input size to inspect the full trace.",
        });
    }

    if (diagnostics.length === 0) {
        diagnostics.push({
            severity: "ok",
            title: "No issues detected",
            message: "No syntax, infinite-loop, or common logical anti-patterns were found.",
            suggestion: "Step through the timeline to verify intermediate variable states match your intent.",
        });
    }

    return diagnostics;
}

function estimateComplexity(code, language, loopInfo, fnInfo, traceEvents = []) {
    const { maxDepth, totalLoops, hasLogStep, hasUnboundedWhile } = loopInfo;
    const { recursiveFunctions } = fnInfo;

    const callEvents = traceEvents.filter((e) => e.type === "call");
    const maxObservedDepth = callEvents.reduce((m, e) => Math.max(m, e.depth || 0), 0);

    // Unbounded loop -> indeterminate
    if (hasUnboundedWhile) {
        return {
            time: "Indeterminate",
            space: "Indeterminate",
            confidence: "low",
            explanation:
                "Contains an unbounded loop without a statically guaranteed exit condition, so complexity cannot be established reliably.",
            observed: {
                steps: traceEvents.length,
                calls: callEvents.length,
                maxCallDepth: maxObservedDepth,
            },
        };
    }

    // Recursion analysis (only when simple self-recursion is clear)
    if (recursiveFunctions.length > 0 && maxDepth === 0) {
        const primary = recursiveFunctions[0];
        if (primary.selfCallCountEstimate >= 2 && /fib|\+\s*.*\(/.test(code)) {
            return {
                time: "O(2^n) (approx. branching recursion)",
                space: "O(n) (call stack)",
                confidence: "medium",
                explanation: `Function '${primary.name}' makes multiple recursive calls per invocation without memoization, producing an exponential call tree with linear stack depth.`,
                observed: {
                    steps: traceEvents.length,
                    calls: callEvents.length,
                    maxCallDepth: maxObservedDepth,
                },
            };
        }
        return {
            time: "O(n) (linear recursion)",
            space: "O(n) (call stack)",
            confidence: "medium",
            explanation: `Function '${primary.name}' invokes itself recursively along a single call chain; time and stack space scale linearly with recursion depth (assuming O(1) work per frame).`,
            observed: {
                steps: traceEvents.length,
                calls: callEvents.length,
                maxCallDepth: maxObservedDepth,
            },
        };
    }

    // Loop + recursion mixed -> don't guess
    if (recursiveFunctions.length > 0 && maxDepth > 0) {
        return {
            time: "Indeterminate (combined loops and recursion)",
            space: "O(d) call stack (depth d)",
            confidence: "low",
            explanation:
                "Program combines recursion with iterative loops; exact asymptotic bounds depend on how loop bounds vary with recursive arguments.",
            observed: {
                steps: traceEvents.length,
                calls: callEvents.length,
                maxCallDepth: maxObservedDepth,
            },
        };
    }

    // Purely iterative
    if (maxDepth === 0) {
        const hasAlloc = /\[.*,.*\]|new\s+\w+\[|vector|ArrayList/.test(code);
        return {
            time: "O(1)",
            space: hasAlloc ? "O(k) (fixed collection)" : "O(1)",
            confidence: "high",
            explanation: "No loops or recursive calls detected; execution performs a constant number of statements.",
            observed: {
                steps: traceEvents.length,
                calls: callEvents.length,
                maxCallDepth: maxObservedDepth,
            },
        };
    }

    if (maxDepth === 1) {
        return {
            time: hasLogStep ? "O(log n)" : "O(n)",
            space: "O(1) auxiliary (unless growing a collection)",
            confidence: totalLoops === 1 ? "high" : "medium",
            explanation: hasLogStep
                ? "Single loop level with multiplicative/halving step updates suggests logarithmic iterations."
                : `Single loop nesting level (${totalLoops} loop(s)) scales linearly with the iteration bound.`,
            observed: {
                steps: traceEvents.length,
                calls: callEvents.length,
                maxCallDepth: maxObservedDepth,
            },
        };
    }

    if (maxDepth === 2) {
        return {
            time: hasLogStep ? "O(n log n)" : "O(n^2)",
            space: "O(1) auxiliary (unless storing 2D structures)",
            confidence: "medium",
            explanation: hasLogStep
                ? "Two-level nested loop with halving/doubling step behavior suggests O(n log n)."
                : "Two-level nested loop structure typically yields quadratic O(n^2) time in the input size.",
            observed: {
                steps: traceEvents.length,
                calls: callEvents.length,
                maxCallDepth: maxObservedDepth,
            },
        };
    }

    return {
        time: `O(n^${maxDepth})`,
        space: "Indeterminate",
        confidence: "low",
        explanation: `Detected ${maxDepth} levels of nested loops.`,
        observed: {
            steps: traceEvents.length,
            calls: callEvents.length,
            maxCallDepth: maxObservedDepth,
        },
    };
}

function analyzeCode({ code, language, traceResult = null }) {
    const traceEvents = Array.isArray(traceResult?.events) ? traceResult.events : [];
    const fnInfo = detectFunctionsAndRecursion(code, language);
    const loopInfo = measureLoopNesting(code, language);
    const dataStructures = detectDataStructuresInCode(code, traceEvents);
    const diagnostics = buildDiagnostics(code, language, traceResult);
    const complexity = estimateComplexity(code, language, loopInfo, fnInfo, traceEvents);

    // Build human-readable summary & walkthrough
    const constructs = [];
    if (fnInfo.functions.length > 0) {
        constructs.push(`${fnInfo.functions.length} function(s): ${fnInfo.functions.map((f) => f.name).join(", ")}`);
    }
    if (fnInfo.recursiveFunctions.length > 0) {
        constructs.push(`recursion in ${fnInfo.recursiveFunctions.map((r) => r.name).join(", ")}`);
    }
    if (loopInfo.totalLoops > 0) {
        constructs.push(`${loopInfo.totalLoops} loop(s) (max nesting ${loopInfo.maxDepth})`);
    }
    if (/\bif\b/.test(code)) {
        constructs.push("conditional branching");
    }
    if (dataStructures.length > 0) {
        constructs.push(`data structures: ${dataStructures.join(", ")}`);
    }

    const summary =
        constructs.length > 0
            ? `This ${language} program uses ${constructs.join("; ")}.`
            : `This ${language} program executes sequential statements without loops or custom functions.`;

    const walkthrough = [];
    if (fnInfo.functions.length > 0) {
        walkthrough.push(
            `Functions defined: ${fnInfo.functions.map((f) => `${f.name}(${f.params}) at line ${f.line}`).join(", ")}.`
        );
    }
    if (loopInfo.totalLoops > 0) {
        const loopEvents = traceEvents.filter((e) => e.metadata && e.metadata.loopLine);
        if (loopEvents.length > 0) {
            const maxIter = loopEvents.reduce((m, e) => Math.max(m, e.metadata.iteration || 0), 0);
            walkthrough.push(`Observed loop execution up to iteration ${maxIter} across ${loopEvents.length} loop step(s).`);
        } else {
            walkthrough.push(`Contains ${loopInfo.totalLoops} loop(s) with maximum nesting depth ${loopInfo.maxDepth}.`);
        }
    }
    if (traceEvents.length > 0) {
        const calls = traceEvents.filter((e) => e.type === "call");
        const returns = traceEvents.filter((e) => e.type === "return");
        if (calls.length > 0) {
            walkthrough.push(
                `Recorded ${calls.length} function call(s) and ${returns.length} return(s).`
            );
        }
        const lastVars = traceEvents[traceEvents.length - 1]?.variables;
        if (lastVars && Object.keys(lastVars).length > 0) {
            walkthrough.push(
                `Final traced variable snapshot: ${Object.entries(lastVars)
                    .slice(0, 6)
                    .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
                    .join(", ")}.`
            );
        }
    } else {
        walkthrough.push("Run 'Trace Code' to enrich this explanation with live step counts, variable snapshots, and call-tree depth.");
    }

    return {
        language,
        summary,
        walkthrough,
        constructs: {
            functions: fnInfo.functions,
            recursiveFunctions: fnInfo.recursiveFunctions,
            loops: loopInfo,
            dataStructures,
        },
        diagnostics,
        complexity,
    };
}

module.exports = { analyzeCode };
