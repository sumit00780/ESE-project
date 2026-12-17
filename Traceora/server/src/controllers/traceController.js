
const {
    executePythonTrace,
} = require("../services/pythonTraceService");

const {
    executeJavaScriptTrace,
} = require("../services/javascriptTraceService");

const {
    executeJavaTrace,
} = require("../services/javaTraceService");

const {
    executeCppTrace,
} = require("../services/cppTraceService");
const { validateWorkspaceFile } = require("../config/languageSupport");

async function traceCode(req, res) {
    const { code, language: rawLanguage, input = "", fileName = null } = req.body ?? {};
    const language = typeof rawLanguage === "string" ? rawLanguage.trim().toLowerCase() : "";

    // Validate code
    if (typeof code !== "string" || !code.trim()) {
        return res.status(400).json({
            error: "Code must be a non-empty string.",
        });
    }

    if (code.length > 50000) {
        return res.status(413).json({
            error: "Code exceeds the 50,000 character limit.",
        });
    }

    // Validate language
    const supportedLanguages = [
        "python",
        "javascript",
        "java",
        "cpp",
    ];

    if (!supportedLanguages.includes(language)) {
        return res.status(400).json({
            error: "Tracing currently supports Python, JavaScript, Java and C++.",
        });
    }

    if (fileName !== null && fileName !== undefined) {
        const validation = validateWorkspaceFile({
            fileName: String(fileName),
            sourceCode: code,
            declaredLanguage: language,
            requireExecutable: true,
        });
        if (!validation.ok) {
            return res.status(validation.status).json({ error: validation.error });
        }
    }

    // Validate input
    if (typeof input !== "string") {
        return res.status(400).json({
            error: "Input must be a string.",
        });
    }

    if (input.length > 20000) {
        return res.status(413).json({
            error: "Input exceeds the 20,000 character limit.",
        });
    }

    try {
        let result;

        if (language === "python") {
            result = await executePythonTrace({ code, input });
        } else if (language === "javascript") {
            result = await executeJavaScriptTrace({ code, input });
        } else if (language === "java") {
            result = await executeJavaTrace({ code, input });
        } else if (language === "cpp") {
            result = await executeCppTrace({ code, input });
        }

        return res.json(result);

    } catch (error) {
        console.error("Trace execution error:", error);

        const statusCode = error.status || 500;
        const errorType =
            statusCode === 504
                ? "TimeoutError"
                : statusCode === 503
                    ? "ServiceUnavailable"
                    : "ExecutionError";

        return res.status(statusCode).json({
            status: "error",
            events: [],
            eventCount: 0,
            truncated: false,
            output: "",
            errorOutput: "",
            outputTruncated: false,
            error: {
                type: errorType,
                message: error.message || "Code tracing failed.",
            },
        });
    }
}

module.exports = { traceCode };
