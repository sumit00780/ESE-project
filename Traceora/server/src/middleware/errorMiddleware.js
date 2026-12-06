function errorMiddleware(error, req, res, next) {
    if (res.headersSent) {
        return next(error);
    }

    if (error.code === "ECONNABORTED") {
        return res.status(504).json({ error: "Piston request timed out." });
    }

    if (error.response) {
        const message =
            error.response.data?.message || `Piston returned HTTP ${error.response.status}.`;
        return res.status(502).json({ error: message });
    }

    if (error.status) {
        return res.status(error.status).json({ error: error.message });
    }

    console.error("Piston request failed:", error.message);
    return res.status(502).json({
        error: "Could not connect to Piston. Check PISTON_BASE_URL and confirm Piston is running.",
    });
}

module.exports = errorMiddleware;