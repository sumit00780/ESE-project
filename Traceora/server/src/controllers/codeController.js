const { executeCode: executeWithPiston } = require("../services/pistonService");

async function executeCode(req, res) {
    const { code, language, input = "" } = req.body ?? {};

    if (typeof code !== "string" || !code.trim()) {
        return res.status(400).json({ error: "Code must be a non-empty string." });
    }

    if (typeof language !== "string" || !language) {
        return res.status(400).json({ error: "A language is required." });
    }

    if (typeof input !== "string") {
        return res.status(400).json({ error: "Input must be a string." });
    }

    const result = await executeWithPiston({ code, language, input });
    return res.json(result);
}

module.exports = { executeCode };