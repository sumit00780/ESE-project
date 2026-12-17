const { rateLimit } = require("express-rate-limit");

function getAllowedOrigins() {
  const raw =
    process.env.CLIENT_ORIGIN ||
    "http://localhost:5173,http://127.0.0.1:5173";
  return raw
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
}

function buildCorsOptions() {
  const allowed = getAllowedOrigins();
  return {
    origin(origin, callback) {
      // Non-browser / server-to-server requests omit Origin header
      if (!origin) return callback(null, true);
      if (allowed.includes(origin)) return callback(null, true);
      const err = new Error("CORS origin not allowed.");
      err.status = 403;
      return callback(err);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "X-CSRF-Token"],
  };
}

const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.LOGIN_RATE_LIMIT_MAX || 10),
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many failed login attempts. Please wait 15 minutes and try again." },
});

const authGeneralRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_LIMIT_MAX || 40),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many authentication requests. Please slow down." },
});

const executionRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.EXEC_RATE_LIMIT_MAX || 60),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Execution rate limit exceeded. Please wait before running again." },
});

function sanitizeRegexInput(input = "") {
  return String(input).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

module.exports = {
  buildCorsOptions,
  loginRateLimiter,
  authGeneralRateLimiter,
  executionRateLimiter,
  sanitizeRegexInput,
};
