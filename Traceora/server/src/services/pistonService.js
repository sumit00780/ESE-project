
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

async function executeCode({ code, language, input = "" }) {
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

    // Execute code with resource limits
    const { data } = await pistonClient.post("/execute", {
        language: runtime.language,
        version: runtime.version,

        files: [
            {
                name: config.filename,
                content: code,
            },
        ],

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
