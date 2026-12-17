const express = require("express");
const authController = require("../controllers/authController");
const { requireAuth, requireCsrf } = require("../middleware/authMiddleware");
const { loginRateLimiter, authGeneralRateLimiter } = require("../middleware/securityMiddleware");

const router = express.Router();

router.post("/signup", authGeneralRateLimiter, authController.signup);
router.post("/login", loginRateLimiter, authController.login);
router.post("/forgot-password", authGeneralRateLimiter, authController.forgotPassword);
router.post("/reset-password", authGeneralRateLimiter, authController.resetPassword);

router.get("/me", requireAuth, authController.getMe);
router.post("/logout", requireAuth, requireCsrf, authController.logout);
router.post("/logout-all", requireAuth, requireCsrf, authController.logoutAll);
router.patch("/profile", requireAuth, requireCsrf, authController.updateProfile);
router.post("/change-password", requireAuth, requireCsrf, authController.changePassword);

module.exports = router;
