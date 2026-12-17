
const {
    executeCode: executeWithPiston,
} = require("../services/pistonService");
const { validateWorkspaceFile } = require("../config/languageSupport");

async function executeCode(req, res) {
    const { code, language, input = "", fileName = null, files = null } = req.body ?? {};
    const cleanLanguage = typeof language === "string" ? language.trim().toLowerCase() : "";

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

    if (!cleanLanguage) {
        return res.status(400).json({
            error: "A language is required.",
        });
    }

    if (fileName !== null && fileName !== undefined) {
        const validation = validateWorkspaceFile({
            fileName: String(fileName),
            sourceCode: code,
            declaredLanguage: cleanLanguage,
            requireExecutable: true,
        });
        if (!validation.ok) {
            return res.status(validation.status).json({ error: validation.error });
        }
    }

    let validatedFiles = null;
    if (Array.isArray(files) && files.length > 0) {
        if (files.length > 25) {
            return res.status(400).json({ error: "Too many project files for a single execution (max 25)." });
        }
        validatedFiles = [];
        for (const f of files) {
            const fname = String(f.fileName || f.name || "");
            const content = String(f.sourceCode ?? f.content ?? "");
            const v = validateWorkspaceFile({
                fileName: fname,
                sourceCode: content,
                declaredLanguage: cleanLanguage,
                requireExecutable: false,
            });
            if (!v.ok) {
                return res.status(v.status).json({ error: v.error });
            }
            if (v.category === "source") {
                validatedFiles.push({ fileName: fname, sourceCode: content });
            }
        }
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
        language: cleanLanguage,
        input,
        fileName: fileName ? String(fileName) : null,
        files: validatedFiles,
    });

    return res.json(result);
}

module.exports = { executeCode };
