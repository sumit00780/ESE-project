const express = require("express");
const { executeCode } = require("../controllers/codeController");
const { optionalAuth } = require("../middleware/authMiddleware");
const { executionRateLimiter } = require("../middleware/securityMiddleware");

const router = express.Router();

router.post("/execute", executionRateLimiter, optionalAuth, executeCode);

module.exports = router;