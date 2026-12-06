const axios = require("axios");

const PISTON_BASE_URL =
    process.env.PISTON_BASE_URL || "http://127.0.0.1:2000/api/v2";

const LANGUAGE_CONFIG = {
    javascript: {
        aliases: ["javascript", "js", "nodejs", "node.js"],
        filename: "main.js",
    },
    python: { aliases: ["python", "py"], filename: "main.py" },
    java: { aliases: ["java"], filename: "Main.java" },
    cpp: { aliases: ["c++", "cpp", "cxx"], filename: "main.cpp" },
};

const pistonClient = axios.create({
    baseURL: PISTON_BASE_URL.replace(/\/+$/, ""),
    timeout: 30000,
});

async function executeCode({ code, language, input = "" }) {
    const config = LANGUAGE_CONFIG[language];
    if (!config) {
        const error = new Error(`Unsupported language: ${language}`);
        error.status = 400;
        throw error;
    }

    const { data: runtimes } = await pistonClient.get("/runtimes");
    const runtime = runtimes.find((candidate) => {
        const names = [candidate.language, ...(candidate.aliases || [])]
            .filter(Boolean)
            .map((name) => name.toLowerCase());
        return config.aliases.some((alias) => names.includes(alias));
    });

    if (!runtime) {
        const error = new Error(`Piston does not have a runtime for ${language}.`);
        error.status = 422;
        throw error;
    }

    const { data } = await pistonClient.post("/execute", {
        language: runtime.language,
        version: runtime.version,
        files: [{ name: config.filename, content: code }],
        stdin: input,
    });

    return data;
}

module.exports = { executeCode };