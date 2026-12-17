const express = require("express");
const { traceCode } = require("../controllers/traceController");
const { optionalAuth } = require("../middleware/authMiddleware");
const { executionRateLimiter } = require("../middleware/securityMiddleware");

const router = express.Router();

router.post("/", executionRateLimiter, optionalAuth, traceCode);

module.exports = router;
