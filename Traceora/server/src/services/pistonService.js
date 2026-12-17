
const axios = require("axios");
const { randomUUID } = require("crypto");

const PISTON_BASE_URL =
    process.env.PISTON_BASE_URL || "http://127.0.0.1:2000/api/v2";

const LANGUAGE_CONFIG = {
    javascript: {
        aliases: ["javascript", "js", "nodejs", "node.js"],
        filename: "main.js",
    },
    python: {
        aliases: ["python", "py"],
        filename: "main.py",
    },
    java: {
        aliases: ["java"],
        filename: "Main.java",
    },
    cpp: {
        aliases: ["c++", "cpp", "cxx"],
        filename: "main.cpp",
    },
};

const pistonClient = axios.create({
    baseURL: PISTON_BASE_URL.replace(/\/+$/, ""),
    timeout: 20000,
});

function bundleMultiFileSource({ language, code, fileName, files }) {
    if (!Array.isArray(files) || files.length <= 1) {
        return code;
    }

    if (language === "java") {
        const importSet = new Set();
        const helperBlocks = [];
        const entryLines = [];

        const processJavaSource = (src, isEntry) => {
            const out = [];
            for (const line of String(src).split(/\r?\n/)) {
                const trimmed = line.trim();
                if (/^package\s+[\w.]+;\s*$/.test(trimmed)) continue;
                if (/^import\s+[\w.*]+;\s*$/.test(trimmed)) {
                    importSet.add(trimmed);
                    continue;
                }
                if (!isEntry) {
                    out.push(line.replace(/^\s*public\s+(?=(?:abstract\s+|final\s+)?(?:class|interface|enum|record)\b)/, ""));
                } else {
                    out.push(line);
                }
            }
            return out.join("\n");
        };

        const entryText = processJavaSource(code, true);
        entryLines.push(entryText);

        for (const f of files) {
            const fname = String(f.fileName || f.name || "");
            if (!fname.toLowerCase().endsWith(".java")) continue;
            if (fileName && fname === fileName) continue;
            const raw = String(f.sourceCode ?? f.content ?? "");
            if (raw.trim() === code.trim()) continue;
            helperBlocks.push(processJavaSource(raw, false));
        }

        return [...importSet, "", ...entryLines, "", ...helperBlocks].join("\n");
    }

    if (language === "cpp") {
        const headerMap = new Map();
        const extraCpp = [];
        for (const f of files) {
            const fname = String(f.fileName || f.name || "");
            const lower = fname.toLowerCase();
            const content = String(f.sourceCode ?? f.content ?? "");
            if (/\.(h|hpp|hh|hxx)$/.test(lower)) {
                headerMap.set(fname, content);
                const base = fname.split(/[\\/]/).pop();
                if (!headerMap.has(base)) headerMap.set(base, content);
            } else if (/\.(cpp|cc|cxx)$/.test(lower) && (!fileName || fname !== fileName) && content.trim() !== code.trim()) {
                extraCpp.push({ fname, content });
            }
        }

        const included = new Set();
        const resolveIncludes = (src) =>
            String(src).replace(/^\s*#include\s+"([^"]+)"\s*$/gm, (match, incPath) => {
                const key = headerMap.has(incPath) ? incPath : incPath.split(/[\\/]/).pop();
                if (!headerMap.has(key)) return match;
                if (included.has(key)) return "";
                included.add(key);
                const cleaned = headerMap
                    .get(key)
                    .replace(/^\s*#pragma\s+once\s*$/gm, "");
                return resolveIncludes(cleaned);
            });

        const resolvedEntry = resolveIncludes(code);
        const resolvedExtras = extraCpp.map((x) => resolveIncludes(x.content));
        return [resolvedEntry, ...resolvedExtras].join("\n\n");
    }

    return code;
}

async function executeCode({ code, language, input = "", fileName = null, files = null }) {
    const config = LANGUAGE_CONFIG[language];

    if (!config) {
        const error = new Error(`Unsupported language: ${language}`);
        error.status = 400;
        throw error;
    }

    const executionId = randomUUID();
    const startedAt = new Date();
    const startTime = Date.now();

    // Find the installed runtime
    const { data: runtimes } = await pistonClient.get("/runtimes");

    const runtime = runtimes.find((candidate) => {
        const names = [
            candidate.language,
            ...(candidate.aliases || []),
        ]
            .filter(Boolean)
            .map((name) => name.toLowerCase());

        return config.aliases.some((alias) =>
            names.includes(alias)
        );
    });

    if (!runtime) {
        const error = new Error(
            `Piston does not have a runtime for ${language}.`
        );
        error.status = 422;
        throw error;
    }

    // Build execution payload (bundle multi-file Java/C++ project units cleanly when >1 source file)
    const effectiveCode = bundleMultiFileSource({ language, code, fileName, files });
    let entryName = config.filename;
    if (language === "java") {
        const match = effectiveCode.match(/\bpublic\s+class\s+([A-Za-z_]\w*)/);
        if (match) entryName = `${match[1]}.java`;
    }
    const payloadFiles = [
        {
            name: entryName,
            content: effectiveCode,
        },
    ];

    // Execute code with resource limits
    const { data } = await pistonClient.post("/execute", {
        language: runtime.language,
        version: runtime.version,

        files: payloadFiles,

        stdin: input,

        compile_timeout: 10000,
        run_timeout: 3000,

        compile_memory_limit: 256000000,
        run_memory_limit: 256000000,
    });

    const completedAt = new Date();
    const durationMs = Date.now() - startTime;

    let status = "success";

    if (data.compile && data.compile.code !== 0) {
        status = "compile_error";
    } else if (
        data.run &&
        (data.run.code !== 0 || data.run.signal)
    ) {
        status = "runtime_error";
    } else if (!data.run) {
        status = "error";
    }

    return {
        ...data,

        execution: {
            id: executionId,
            language,
            version: runtime.version,
            status,
            startedAt: startedAt.toISOString(),
            completedAt: completedAt.toISOString(),
            durationMs,
        },

        metrics: {
            cpuTimeMs: data.run?.cpu_time ?? null,
            wallTimeMs: data.run?.wall_time ?? null,
            memoryBytes: data.run?.memory ?? null,
        },
    };
}

module.exports = { executeCode };
