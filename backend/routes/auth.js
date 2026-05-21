const express = require("express");
const router = express.Router();
const ctrl = require("../controllers/authController");
const { verifyToken, requireAdmin } = require("../middleware/auth");

// Public routes
router.post("/register", ctrl.register);
router.post("/login", ctrl.login);
router.post("/google", ctrl.googleAuth);

// Forgot / reset password (public)
router.post("/forgot-password", ctrl.forgotPassword);
router.post("/reset-password", ctrl.resetPassword);

// Protected routes (any logged-in user)
router.get("/profile", verifyToken, ctrl.getProfile);
router.put("/profile", verifyToken, ctrl.updateProfile);
router.put("/change-password", verifyToken, ctrl.changePassword);

// Admin-only routes
router.get("/users", verifyToken, requireAdmin, ctrl.getAllUsers);
router.put("/users/:id", verifyToken, requireAdmin, ctrl.updateUser);
router.delete("/users/:id", verifyToken, requireAdmin, ctrl.deleteUser);

module.exports = router;
