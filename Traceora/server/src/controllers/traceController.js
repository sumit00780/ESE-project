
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

async function traceCode(req, res) {
    const { code, language, input = "" } = req.body ?? {};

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

        return res.status(500).json({
            status: "error",
            events: [],
            eventCount: 0,
            truncated: false,
            output: "",
            errorOutput: "",
            outputTruncated: false,
            error: {
                type: "ExecutionError",
                message: error.message || "Code tracing failed.",
            },
        });
    }
}

module.exports = { traceCode };
