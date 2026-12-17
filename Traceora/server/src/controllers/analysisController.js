const { analyzeCode } = require("../services/analysisService");

async function analyze(req, res) {
    const { code, language: rawLanguage, traceResult = null } = req.body ?? {};
    const language = typeof rawLanguage === "string" ? rawLanguage.trim().toLowerCase() : "";

    if (typeof code !== "string" || !code.trim()) {
        return res.status(400).json({ error: "Code must be a non-empty string." });
    }
    if (code.length > 50000) {
        return res.status(413).json({ error: "Code exceeds the 50,000 character limit." });
    }

    const supported = ["python", "javascript", "java", "cpp"];
    if (!supported.includes(language)) {
        return res.status(400).json({
            error: "Analysis supports Python, JavaScript, Java and C++.",
        });
    }

    const analysis = analyzeCode({ code, language, traceResult });
    return res.json(analysis);
}

module.exports = { analyze };
