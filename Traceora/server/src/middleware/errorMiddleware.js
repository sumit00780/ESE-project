function errorMiddleware(error, req, res, next) {
    if (res.headersSent) {
        return next(error);
    }

    if (error.type === "entity.too.large") {
        return res.status(413).json({ error: "Request payload exceeds size limit." });
    }

    if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
        return res.status(400).json({ error: "Invalid JSON request body." });
    }

    if (error.code === "ECONNABORTED") {
        return res.status(504).json({ error: "Execution service timed out." });
    }

    if (error.response) {
        const message =
            error.response.data?.message || `Piston returned HTTP ${error.response.status}.`;
        return res.status(502).json({ error: message });
    }

    if (error.name === "ValidationError") {
        const firstMsg = Object.values(error.errors || {})[0]?.message || "Validation failed.";
        return res.status(400).json({ error: firstMsg });
    }

    if (error.code === 11000) {
        return res.status(409).json({ error: "A record with that identifier already exists." });
    }

    if (error.name === "CastError") {
        return res.status(400).json({ error: "Invalid resource identifier." });
    }

    if (error.status) {
        return res.status(error.status).json({ error: error.message });
    }

    console.error("Server error:", error.message);
    return res.status(500).json({
        error: "An unexpected server error occurred.",
    });
}

module.exports = errorMiddleware;
