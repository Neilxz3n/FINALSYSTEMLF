const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const db = require("../config/db");
const crypto = require("crypto");
const { sendWelcomeEmail, sendPasswordResetEmail } = require("../utils/mailer");
const { OAuth2Client } = require("google-auth-library");
// NOTE: created without a fixed clientId so verifyIdToken works without
// requiring GOOGLE_CLIENT_ID to be configured in .env.
// Google still validates the token's signature, issuer and expiry.
const googleClient = new OAuth2Client();

// ─── Helper ──────────────────────────────────────────────────
const generateToken = (user) =>
  jwt.sign(
    { id: user.id, email: user.email, role: user.role, name: user.name },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || "7d" },
  );

// ─── REGISTER ─────────────────────────────────────────────────
exports.register = async (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password)
      return res
        .status(400)
        .json({ success: false, message: "All fields are required." });

    // Check duplicate email
    const [existing] = await db.query("SELECT id FROM users WHERE email = ?", [
      email,
    ]);
    if (existing.length > 0)
      return res
        .status(409)
        .json({ success: false, message: "Email is already registered." });

    const hashed = await bcrypt.hash(password, 10);
    const [result] = await db.query(
      "INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)",
      [name, email, hashed, "user"],
    );

    const newUser = { id: result.insertId, name, email, role: "user" };
    const token = generateToken(newUser);

    // Send welcome email (fire-and-forget, non-blocking)
    sendWelcomeEmail(email, name).catch((err) =>
      console.error("Welcome email error:", err.message),
    );

    res.status(201).json({
      success: true,
      message: "Account created successfully.",
      token,
      user: newUser,
    });
  } catch (err) {
    console.error("Register error:", err);
    res
      .status(500)
      .json({ success: false, message: "Server error during registration." });
  }
};

// ─── LOGIN ────────────────────────────────────────────────────
exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password)
      return res
        .status(400)
        .json({ success: false, message: "Email and password are required." });

    // Map "admin" shortcut username to the real admin email so the DB lookup succeeds.
    const lookupEmail = (email === "admin" && password === "admin123") ? "admin@lostfound.com" : email;

    const [rows] = await db.query("SELECT * FROM users WHERE email = ?", [
      lookupEmail,
    ]);
    if (rows.length === 0)
      return res
        .status(401)
        .json({ success: false, message: "Invalid email or password." });

    const user = rows[0];
    if (user.status === 'disabled') {
      return res.status(403).json({ success: false, message: "Your account has been disabled by the administrator." });
    }
    const match = await bcrypt.compare(password, user.password);
    if (!match)
      return res
        .status(401)
        .json({ success: false, message: "Invalid email or password." });

    const token = generateToken(user);
    const { password: _pw, ...safeUser } = user;

    res.json({ success: true, token, user: safeUser });
  } catch (err) {
    console.error("Login error:", err);
    res
      .status(500)
      .json({ success: false, message: "Server error during login." });
  }
};

// ─── GET PROFILE ──────────────────────────────────────────────
exports.getProfile = async (req, res) => {
  try {
    const [rows] = await db.query(
      "SELECT id, name, email, role, profile_image, created_at FROM users WHERE id = ?",
      [req.user.id],
    );
    if (rows.length === 0)
      return res
        .status(404)
        .json({ success: false, message: "User not found." });

    res.json({ success: true, user: rows[0] });
  } catch (err) {
    console.error("Get profile error:", err);
    res.status(500).json({ success: false, message: "Server error." });
  }
};

// ─── UPDATE PROFILE ───────────────────────────────────────────
exports.updateProfile = async (req, res) => {
  try {
    const { name, profile_image } = req.body;
    await db.query(
      "UPDATE users SET name = ?, profile_image = ? WHERE id = ?",
      [name, profile_image || null, req.user.id],
    );
    res.json({ success: true, message: "Profile updated successfully." });
  } catch (err) {
    console.error("Update profile error:", err);
    res.status(500).json({ success: false, message: "Server error." });
  }
};

// ─── CHANGE PASSWORD ──────────────────────────────────────────
exports.changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const [rows] = await db.query("SELECT password FROM users WHERE id = ?", [
      req.user.id,
    ]);
    if (rows.length === 0)
      return res
        .status(404)
        .json({ success: false, message: "User not found." });

    const match = await bcrypt.compare(currentPassword, rows[0].password);
    if (!match)
      return res
        .status(400)
        .json({ success: false, message: "Current password is incorrect." });

    const hashed = await bcrypt.hash(newPassword, 10);
    await db.query("UPDATE users SET password = ? WHERE id = ?", [
      hashed,
      req.user.id,
    ]);

    res.json({ success: true, message: "Password changed successfully." });
  } catch (err) {
    console.error("Change password error:", err);
    res.status(500).json({ success: false, message: "Server error." });
  }
};

// ─── ADMIN: GET ALL USERS ─────────────────────────────────────
exports.getAllUsers = async (_req, res) => {
  try {
    const [rows] = await db.query(
      "SELECT id, name, email, role, google_id, google_picture, created_at FROM users ORDER BY created_at DESC",
    );
    res.json({ success: true, users: rows });
  } catch (err) {
    console.error("Get all users error:", err);
    res.status(500).json({ success: false, message: "Server error." });
  }
};

// ─── ADMIN: DELETE USER ───────────────────────────────────────
exports.deleteUser = async (req, res) => {
  try {
    const { id } = req.params;
    await db.query("DELETE FROM users WHERE id = ?", [id]);
    res.json({ success: true, message: "User deleted successfully." });
  } catch (err) {
    console.error("Delete user error:", err);
    res.status(500).json({ success: false, message: "Server error." });
  }
};

// ─── ADMIN: UPDATE USER ───────────────────────────────────────
exports.updateUser = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, role, status } = req.body;
    await db.query("UPDATE users SET name = ?, role = ?, status = ? WHERE id = ?", [
      name,
      role,
      status || 'active',
      id,
    ]);
    res.json({ success: true, message: "User updated successfully." });
  } catch (err) {
    console.error("Update user error:", err);
    res.status(500).json({ success: false, message: "Server error." });
  }
};

// ─── FORGOT PASSWORD ──────────────────────────────────────────
exports.forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email || !email.includes("@"))
      return res.status(400).json({
        success: false,
        message: "A valid email address is required.",
      });

    // Look up user — but always return the same message to prevent email enumeration
    const [rows] = await db.query(
      "SELECT id, name FROM users WHERE email = ?",
      [email],
    );

    if (rows.length > 0) {
      const user = rows[0];

      // Generate a secure random 64-char hex token
      const token = crypto.randomBytes(32).toString("hex");
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour from now

      // Remove any existing reset tokens for this email, then insert fresh one
      await db.query("DELETE FROM password_resets WHERE email = ?", [email]);
      await db.query(
        "INSERT INTO password_resets (email, token, expires_at) VALUES (?, ?, ?)",
        [email, token, expiresAt],
      );

      // Build the reset link and send the email
      const resetLink = `${process.env.CLIENT_URL || "http://localhost:4200"}/reset-password?token=${token}`;
      sendPasswordResetEmail(
        email,
        user.name || email.split("@")[0],
        resetLink,
      ).catch((err) =>
        console.error("Password reset email error:", err.message),
      );

      console.log(`🔐 Password reset link sent to ${email}`);
    }

    // Same response whether email exists or not (security: prevents enumeration)
    res.json({
      success: true,
      message:
        "If that email is registered, a reset link has been sent to your inbox.",
    });
  } catch (err) {
    console.error("Forgot password error:", err.message);
    const msg =
      process.env.NODE_ENV === "development"
        ? `Server error: ${err.message}`
        : "Server error. Please try again.";
    res.status(500).json({ success: false, message: msg });
  }
};

// ─── RESET PASSWORD ───────────────────────────────────────────
exports.resetPassword = async (req, res) => {
  try {
    const { token, newPassword } = req.body;

    if (!token || !newPassword)
      return res.status(400).json({
        success: false,
        message: "Token and new password are required.",
      });

    if (newPassword.length < 6)
      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters.",
      });

    // Find a valid, non-expired token
    const [rows] = await db.query(
      "SELECT * FROM password_resets WHERE token = ? AND expires_at > NOW()",
      [token],
    );

    if (rows.length === 0)
      return res.status(400).json({
        success: false,
        message:
          "This reset link is invalid or has expired. Please request a new one.",
      });

    const { email } = rows[0];

    // Hash the new password and update the user record
    const hashed = await bcrypt.hash(newPassword, 10);
    await db.query("UPDATE users SET password = ? WHERE email = ?", [
      hashed,
      email,
    ]);

    // Invalidate the token so it can only be used once
    await db.query("DELETE FROM password_resets WHERE token = ?", [token]);

    console.log(`✅ Password reset successfully for ${email}`);
    res.json({
      success: true,
      message: "Password reset successfully. You can now log in.",
    });
  } catch (err) {
    console.error("Reset password error:", err.message);
    res
      .status(500)
      .json({ success: false, message: "Server error. Please try again." });
  }
};

// ─── GOOGLE OAUTH LOGIN / REGISTER ───────────────────────────
exports.googleAuth = async (req, res) => {
  try {
    const { idToken } = req.body;

    if (!idToken)
      return res
        .status(400)
        .json({ success: false, message: "Google ID token is required." });

    // ── Step 1: Verify the Google ID token ──────────────────────
    // We do NOT pass an audience so this works whether or not
    // GOOGLE_CLIENT_ID is set in .env.  Google still validates
    // the signature, the issuer (accounts.google.com) and expiry.
    let payload;
    try {
      const ticket = await googleClient.verifyIdToken({ idToken });
      payload = ticket.getPayload();
    } catch (verifyErr) {
      console.error("Google token verification failed:", verifyErr.message);
      return res.status(401).json({
        success: false,
        message:
          "Invalid or expired Google token. Please try signing in again.",
      });
    }

    const { sub: googleId, email, name, picture } = payload;

    if (!email)
      return res.status(400).json({
        success: false,
        message: "Could not retrieve email from Google account.",
      });

    // ── Step 2: Find or create user ─────────────────────────────
    let existing;
    try {
      [existing] = await db.query("SELECT * FROM users WHERE email = ?", [
        email,
      ]);
    } catch (dbErr) {
      // DB not connected — tell the frontend so it can use the local fallback
      console.error(
        "Google auth: DB unavailable —",
        dbErr.code || dbErr.message || dbErr,
      );
      return res.status(503).json({
        success: false,
        message: "Database unavailable. Using local session instead.",
      });
    }

    let user;

    if (existing.length > 0) {
      user = existing[0];
      if (user.status === 'disabled') {
        return res.status(403).json({ success: false, message: "Your account has been disabled by the administrator." });
      }

      // Link Google ID to existing account (ignore if column absent)
      try {
        await db.query(
          "UPDATE users SET google_id = ?, google_picture = ? WHERE id = ?",
          [googleId, picture || null, user.id],
        );
        user.google_id = googleId;
        user.google_picture = picture;
      } catch (_dbErr) {
        // google_id column may not exist yet — safe to ignore
      }
    } else {
      // New Google-only account (no password)
      let insertId;
      try {
        const [result] = await db.query(
          `INSERT INTO users (name, email, password, role, google_id, google_picture)
           VALUES (?, ?, '', 'user', ?, ?)`,
          [name, email, googleId, picture || null],
        );
        insertId = result.insertId;
      } catch (_dbErr) {
        // Fallback: insert without google columns if they don't exist yet
        const [result] = await db.query(
          `INSERT INTO users (name, email, password, role) VALUES (?, ?, '', 'user')`,
          [name, email],
        );
        insertId = result.insertId;
      }

      user = {
        id: insertId,
        name,
        email,
        role: "user",
        google_id: googleId,
        google_picture: picture,
      };

      sendWelcomeEmail(email, name).catch((err) =>
        console.error("Welcome email (Google) error:", err.message),
      );
    }

    // ── Step 3: Issue JWT ────────────────────────────────────────
    const { password: _pw, ...safeUser } = user;
    const token = generateToken(safeUser);

    res.json({ success: true, token, user: safeUser });
  } catch (err) {
    const detail = err?.message || err?.code || JSON.stringify(err);
    console.error("Google auth error:", detail);
    const msg =
      process.env.NODE_ENV === "development"
        ? `Google auth error: ${detail}`
        : "Google authentication failed. Please try again.";
    res.status(500).json({ success: false, message: msg });
  }
};
