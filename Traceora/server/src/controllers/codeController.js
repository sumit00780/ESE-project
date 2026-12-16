
const {
    executeCode: executeWithPiston,
} = require("../services/pistonService");

async function executeCode(req, res) {
    const { code, language, input = "" } = req.body ?? {};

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

    if (typeof language !== "string" || !language.trim()) {
        return res.status(400).json({
            error: "A language is required.",
        });
    }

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

    const result = await executeWithPiston({
        code,
        language: language.trim().toLowerCase(),
        input,
    });

    return res.json(result);
}

module.exports = { executeCode };
