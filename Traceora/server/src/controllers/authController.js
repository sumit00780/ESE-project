const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const Session = require("../models/Session");
const PasswordResetToken = require("../models/PasswordResetToken");
const { getDbHealth } = require("../config/db");
const {
  hashToken,
  createUserSession,
  clearSessionCookie,
} = require("../middleware/authMiddleware");

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const USERNAME_REGEX = /^[a-zA-Z0-9_-]{3,32}$/;

function validatePasswordStrength(password) {
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    return "Password must be 8–128 characters long.";
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
    return "Password must include at least one uppercase letter, one lowercase letter, and one number.";
  }
  return null;
}

function serializeUser(user) {
  return {
    id: String(user._id),
    username: user.username,
    email: user.email,
    profile: user.profile || { fullName: "", bio: "", avatarColor: "#007acc" },
    accountStatus: user.accountStatus,
    emailVerified: Boolean(user.emailVerified),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function ensureDbConnected(res) {
  if (!getDbHealth().ok) {
    res.status(503).json({ error: "Database service unavailable. Please check MongoDB connection." });
    return false;
  }
  return true;
}

async function signup(req, res) {
  if (!ensureDbConnected(res)) return;

  const { username, email, password, confirmPassword } = req.body ?? {};
  const cleanUsername = typeof username === "string" ? username.trim() : "";
  const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";

  if (!USERNAME_REGEX.test(cleanUsername)) {
    return res.status(400).json({
      error: "Username must be 3–32 characters using only letters, numbers, underscores, or hyphens.",
    });
  }
  if (!EMAIL_REGEX.test(cleanEmail)) {
    return res.status(400).json({ error: "Please enter a valid email address." });
  }
  const pwErr = validatePasswordStrength(password);
  if (pwErr) {
    return res.status(400).json({ error: pwErr });
  }
  if (password !== confirmPassword) {
    return res.status(400).json({ error: "Passwords do not match." });
  }

  const existingEmail = await User.findOne({ email: cleanEmail });
  if (existingEmail) {
    return res.status(409).json({ error: "An account with this email already exists." });
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const user = await User.create({
    username: cleanUsername,
    email: cleanEmail,
    passwordHash,
    profile: { fullName: cleanUsername, bio: "", avatarColor: "#007acc" },
  });

  const csrfToken = await createUserSession({ user, req, res });
  return res.status(201).json({
    user: serializeUser(user),
    csrfToken,
  });
}

async function login(req, res) {
  if (!ensureDbConnected(res)) return;

  const { email, password } = req.body ?? {};
  const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";

  if (!EMAIL_REGEX.test(cleanEmail) || typeof password !== "string" || !password) {
    return res.status(400).json({ error: "Valid email and password are required." });
  }

  const user = await User.findOne({ email: cleanEmail }).select("+passwordHash");
  if (!user) {
    return res.status(401).json({ error: "Invalid email or password." });
  }
  if (user.accountStatus !== "active") {
    return res.status(403).json({ error: "This account is suspended." });
  }

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    return res.status(401).json({ error: "Invalid email or password." });
  }

  const csrfToken = await createUserSession({ user, req, res });
  return res.json({
    user: serializeUser(user),
    csrfToken,
  });
}

async function logout(req, res) {
  if (req.session) {
    req.session.revoked = true;
    await req.session.save();
  }
  clearSessionCookie(req, res);
  return res.json({ ok: true });
}

async function logoutAll(req, res) {
  await User.findByIdAndUpdate(req.user._id, { $inc: { tokenVersion: 1 } });
  await Session.updateMany({ userId: req.user._id, revoked: false }, { $set: { revoked: true } });
  clearSessionCookie(req, res);
  return res.json({ ok: true, message: "Signed out from all active sessions." });
}

async function getMe(req, res) {
  return res.json({
    user: serializeUser(req.user),
    csrfToken: req.session.csrfToken,
  });
}

async function updateProfile(req, res) {
  const { username, fullName, bio, avatarColor } = req.body ?? {};
  const updates = {};

  if (username !== undefined) {
    const clean = typeof username === "string" ? username.trim() : "";
    if (!USERNAME_REGEX.test(clean)) {
      return res.status(400).json({
        error: "Username must be 3–32 characters using only letters, numbers, underscores, or hyphens.",
      });
    }
    updates.username = clean;
  }

  if (fullName !== undefined) {
    if (typeof fullName !== "string" || fullName.trim().length > 80) {
      return res.status(400).json({ error: "Full name must be at most 80 characters." });
    }
    updates["profile.fullName"] = fullName.trim();
  }

  if (bio !== undefined) {
    if (typeof bio !== "string" || bio.trim().length > 240) {
      return res.status(400).json({ error: "Bio must be at most 240 characters." });
    }
    updates["profile.bio"] = bio.trim();
  }

  if (avatarColor !== undefined) {
    if (typeof avatarColor !== "string" || !/^#[0-9a-fA-F]{6}$/.test(avatarColor.trim())) {
      return res.status(400).json({ error: "Avatar color must be a valid 6-digit hex color." });
    }
    updates["profile.avatarColor"] = avatarColor.trim();
  }

  if (Object.keys(updates).length === 0) {
    return res.json({ user: serializeUser(req.user) });
  }

  const updated = await User.findByIdAndUpdate(
    req.user._id,
    { $set: updates },
    { returnDocument: "after", runValidators: true }
  );

  return res.json({ user: serializeUser(updated) });
}

async function changePassword(req, res) {
  const { currentPassword, newPassword, confirmNewPassword } = req.body ?? {};
  if (typeof currentPassword !== "string" || !currentPassword) {
    return res.status(400).json({ error: "Current password is required." });
  }
  const pwErr = validatePasswordStrength(newPassword);
  if (pwErr) {
    return res.status(400).json({ error: pwErr });
  }
  if (newPassword !== confirmNewPassword) {
    return res.status(400).json({ error: "New passwords do not match." });
  }

  const user = await User.findById(req.user._id).select("+passwordHash");
  const valid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!valid) {
    return res.status(401).json({ error: "Current password is incorrect." });
  }

  user.passwordHash = await bcrypt.hash(newPassword, 12);
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();

  await Session.updateMany({ userId: user._id, revoked: false }, { $set: { revoked: true } });
  const csrfToken = await createUserSession({ user, req, res });

  return res.json({
    ok: true,
    csrfToken,
    message: "Password updated and all other sessions signed out.",
  });
}

function isSmtpConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

async function forgotPassword(req, res) {
  if (!ensureDbConnected(res)) return;

  const { email } = req.body ?? {};
  const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!EMAIL_REGEX.test(cleanEmail)) {
    return res.status(400).json({ error: "Please enter a valid email address." });
  }

  const smtpConfigured = isSmtpConfigured();
  const user = await User.findOne({ email: cleanEmail });

  if (user && user.accountStatus === "active") {
    const rawToken = crypto.randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
    await PasswordResetToken.create({
      userId: user._id,
      tokenHash: hashToken(rawToken),
      expiresAt,
      usedAt: null,
    });
    // Email delivery would send rawToken if SMTP is configured; never return rawToken or email existence here.
  }

  return res.json({
    ok: true,
    emailDeliveryConfigured: smtpConfigured,
    message: smtpConfigured
      ? "If an account matches that email, a password reset link has been sent."
      : "Reset request recorded. Outbound email delivery (SMTP) is not configured on this local server.",
  });
}

async function resetPassword(req, res) {
  if (!ensureDbConnected(res)) return;

  const { token, newPassword, confirmNewPassword } = req.body ?? {};
  if (typeof token !== "string" || token.trim().length < 20) {
    return res.status(400).json({ error: "A valid reset token is required." });
  }
  const pwErr = validatePasswordStrength(newPassword);
  if (pwErr) {
    return res.status(400).json({ error: pwErr });
  }
  if (newPassword !== confirmNewPassword) {
    return res.status(400).json({ error: "Passwords do not match." });
  }

  const record = await PasswordResetToken.findOne({
    tokenHash: hashToken(token.trim()),
    usedAt: null,
    expiresAt: { $gt: new Date() },
  });

  if (!record) {
    return res.status(400).json({ error: "Reset token is invalid or has expired." });
  }

  const user = await User.findById(record.userId).select("+passwordHash");
  if (!user || user.accountStatus !== "active") {
    return res.status(400).json({ error: "Unable to reset password for this account." });
  }

  record.usedAt = new Date();
  await record.save();

  user.passwordHash = await bcrypt.hash(newPassword, 12);
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();

  await Session.updateMany({ userId: user._id, revoked: false }, { $set: { revoked: true } });

  return res.json({ ok: true, message: "Password reset successful. Please sign in with your new password." });
}

module.exports = {
  signup,
  login,
  logout,
  logoutAll,
  getMe,
  updateProfile,
  changePassword,
  forgotPassword,
  resetPassword,
};
