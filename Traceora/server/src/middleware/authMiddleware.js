const crypto = require("crypto");
const Session = require("../models/Session");
const User = require("../models/User");
const { getDbHealth } = require("../config/db");

const COOKIE_NAME = "traceora_sid";

function hashToken(rawToken = "") {
  return crypto.createHash("sha256").update(String(rawToken)).digest("hex");
}

function getCookieOptions(req) {
  const isProd = process.env.NODE_ENV === "production";
  const isSecure = isProd && (req?.secure || req?.headers?.["x-forwarded-proto"] === "https");
  const ttlDays = Math.max(1, Number(process.env.SESSION_TTL_DAYS || 7));
  return {
    httpOnly: true,
    sameSite: isProd ? "strict" : "lax",
    secure: Boolean(isSecure),
    path: "/",
    maxAge: ttlDays * 24 * 60 * 60 * 1000,
  };
}

async function createUserSession({ user, req, res }) {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const csrfToken = crypto.randomBytes(32).toString("hex");
  const ttlDays = Math.max(1, Number(process.env.SESSION_TTL_DAYS || 7));
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

  await Session.create({
    tokenHash: hashToken(rawToken),
    userId: user._id,
    csrfToken,
    userTokenVersion: user.tokenVersion || 0,
    userAgent: String(req.headers?.["user-agent"] || "").slice(0, 300),
    expiresAt,
    revoked: false,
  });

  res.cookie(COOKIE_NAME, rawToken, getCookieOptions(req));
  return csrfToken;
}

function clearSessionCookie(req, res) {
  const opts = getCookieOptions(req);
  delete opts.maxAge;
  res.clearCookie(COOKIE_NAME, opts);
}

async function resolveSession(req) {
  const rawToken = req.cookies?.[COOKIE_NAME];
  if (!rawToken || typeof rawToken !== "string") return null;

  const dbHealth = getDbHealth();
  if (!dbHealth.ok) {
    const err = new Error("Database service unavailable.");
    err.status = 503;
    throw err;
  }

  const session = await Session.findOne({
    tokenHash: hashToken(rawToken),
    revoked: false,
    expiresAt: { $gt: new Date() },
  });

  if (!session) return null;

  const user = await User.findById(session.userId);
  if (!user || user.accountStatus !== "active") {
    return null;
  }

  if ((session.userTokenVersion || 0) !== (user.tokenVersion || 0)) {
    return null;
  }

  return { session, user };
}

async function requireAuth(req, res, next) {
  try {
    const resolved = await resolveSession(req);
    if (!resolved) {
      return res.status(401).json({ error: "Authentication required." });
    }
    req.session = resolved.session;
    req.user = resolved.user;
    return next();
  } catch (err) {
    return next(err);
  }
}

async function optionalAuth(req, res, next) {
  try {
    const dbHealth = getDbHealth();
    if (!dbHealth.ok) return next();
    const resolved = await resolveSession(req);
    if (resolved) {
      req.session = resolved.session;
      req.user = resolved.user;
    }
    return next();
  } catch {
    return next();
  }
}

function requireCsrf(req, res, next) {
  const method = (req.method || "GET").toUpperCase();
  if (["GET", "HEAD", "OPTIONS"].includes(method)) {
    return next();
  }

  if (!req.session || !req.session.csrfToken) {
    return res.status(403).json({ error: "Invalid CSRF session context." });
  }

  const provided = req.headers?.["x-csrf-token"];
  if (typeof provided !== "string" || provided.length !== req.session.csrfToken.length) {
    return res.status(403).json({ error: "Missing or invalid CSRF token." });
  }

  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(req.session.csrfToken, "utf8");
  if (!crypto.timingSafeEqual(a, b)) {
    return res.status(403).json({ error: "CSRF token verification failed." });
  }

  return next();
}

module.exports = {
  COOKIE_NAME,
  hashToken,
  createUserSession,
  clearSessionCookie,
  requireAuth,
  optionalAuth,
  requireCsrf,
};
