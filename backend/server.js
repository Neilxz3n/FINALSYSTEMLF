require("dotenv").config();
const express = require("express");
const cors = require("cors");
const path = require("path");

const db = require("./config/db");
const fs = require("fs");

// Ensure uploads directory exists
const uploadsDir = path.join(__dirname, "uploads");
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir);
  console.log("📁 Created uploads directory");
}

// Route Imports
const authRoutes = require("./routes/auth");
const lostItemRoutes = require("./routes/lostItems");
const foundItemRoutes = require("./routes/foundItems");
const claimRoutes = require("./routes/claims");
const notificationRoutes = require("./routes/notifications");
const emailRoutes = require("./routes/email");
const reportRoutes = require("./routes/reports");

const app = express();

// ─── Middleware ───────────────────────────────────────────────
app.use(
  cors({
    origin: process.env.CLIENT_URL || "http://localhost:4200",
    credentials: true,
  }),
);
app.use(express.json({ limit: "20mb" })); // allow base64 images
app.use(express.urlencoded({ extended: true, limit: "20mb" }));

// Static uploads folder (if you switch to disk storage later)
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

// ─── Routes ──────────────────────────────────────────────────
app.use("/api/auth", authRoutes);
app.use("/api/lost-items", lostItemRoutes);
app.use("/api/found-items", foundItemRoutes);
app.use("/api/claims", claimRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/email", emailRoutes);

// ─── Health check ─────────────────────────────────────────────
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", message: "Lost & Found API is running" });
});

// ─── 404 handler ──────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ success: false, message: "Route not found" });
});

// ─── Global error handler ─────────────────────────────────────
app.use((err, _req, res, _next) => {
  console.error("Unhandled error:", err);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || "Internal server error",
  });
});

// ─── Auto-create database + all tables on startup ──────────────────────
async function initDatabase() {
  const mysql = require("mysql2/promise");
  const dbName = process.env.DB_NAME || "lost_found_db";
  let tempConn;

  try {
    // Step 1: Connect WITHOUT specifying the database so we can create it
    tempConn = await mysql.createConnection({
      host: process.env.DB_HOST || "localhost",
      port: parseInt(process.env.DB_PORT || "3306"),
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASSWORD || "",
    });
    
    // Increase max_allowed_packet for large images/base64
    await tempConn.query("SET GLOBAL max_allowed_packet = 67108864;");

    await tempConn.query(
      `CREATE DATABASE IF NOT EXISTS \`${dbName}\`
       CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
    await tempConn.query(`USE \`${dbName}\``);
    console.log(`\u2705  Database \`${dbName}\` ready`);

    // Step 2: Create all tables in dependency order
    // ── users (no FK deps) ──────────────────────────────────────
    await tempConn.query(`
      CREATE TABLE IF NOT EXISTS users (
        id             INT          PRIMARY KEY AUTO_INCREMENT,
        name           VARCHAR(100) NOT NULL,
        email          VARCHAR(150) UNIQUE NOT NULL,
        password       VARCHAR(255) NOT NULL,
        role           ENUM('user','admin') DEFAULT 'user',
        profile_image  LONGTEXT     DEFAULT NULL,
        google_id      VARCHAR(255) DEFAULT NULL,
        google_picture VARCHAR(500) DEFAULT NULL,
        created_at     TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
        updated_at     TIMESTAMP    DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // ── lost_items (FK: users) ──────────────────────────────────
    await tempConn.query(`
      CREATE TABLE IF NOT EXISTS lost_items (
        id          INT          PRIMARY KEY AUTO_INCREMENT,
        name        VARCHAR(150) NOT NULL,
        category    VARCHAR(80)  NOT NULL,
        location    VARCHAR(150) NOT NULL,
        date        DATE         NOT NULL,
        description TEXT,
        photo       LONGTEXT     DEFAULT NULL,
        status      ENUM('pending','unclaimed','claimed','rejected') DEFAULT 'pending',
        reported_by INT          NOT NULL,
        created_at  TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
        updated_at  TIMESTAMP    DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (reported_by) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_lost_status (status),
        INDEX idx_lost_reported_by (reported_by)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // ── found_items (FK: users) ─────────────────────────────────
    await tempConn.query(`
      CREATE TABLE IF NOT EXISTS found_items (
        id          INT          PRIMARY KEY AUTO_INCREMENT,
        name        VARCHAR(150) NOT NULL,
        category    VARCHAR(80)  NOT NULL,
        location    VARCHAR(150) NOT NULL,
        date        DATE         NOT NULL,
        description TEXT,
        photo       LONGTEXT     DEFAULT NULL,
        status      ENUM('pending','unclaimed','claimed','rejected') DEFAULT 'pending',
        reported_by INT          NOT NULL,
        created_at  TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
        updated_at  TIMESTAMP    DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (reported_by) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_found_status (status),
        INDEX idx_found_reported_by (reported_by)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // ── claim_requests (FK: users, lost_items, found_items) ─────────────
    await tempConn.query(`
      CREATE TABLE IF NOT EXISTS claim_requests (
        id             INT          PRIMARY KEY AUTO_INCREMENT,
        report_id      INT          DEFAULT NULL,
        item_name      VARCHAR(150) NOT NULL,
        item_type      ENUM('lost','found') NOT NULL DEFAULT 'found',
        category       VARCHAR(80)  DEFAULT NULL,
        lost_item_id   INT          DEFAULT NULL,
        found_item_id  INT          DEFAULT NULL,
        claimant_name  VARCHAR(100) NOT NULL,
        claimant_email VARCHAR(150) NOT NULL,
        contact_number VARCHAR(20)  DEFAULT NULL,
        location       VARCHAR(150) DEFAULT NULL,
        claim_date     DATE         DEFAULT NULL,
        lost_date      DATE         DEFAULT NULL,
        description    TEXT,
        additional_notes TEXT       DEFAULT NULL,
        proof_image    LONGTEXT     DEFAULT NULL,
        status         ENUM('pending','approved','claimed','rejected') DEFAULT 'pending',
        reported_by    INT          NOT NULL,
        created_at     TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
        updated_at     TIMESTAMP    DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (reported_by)   REFERENCES users(id)       ON DELETE CASCADE,
        FOREIGN KEY (lost_item_id)  REFERENCES lost_items(id)  ON DELETE SET NULL,
        FOREIGN KEY (found_item_id) REFERENCES found_items(id) ON DELETE SET NULL,
        INDEX idx_claims_status (status),
        INDEX idx_claims_reported_by (reported_by)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await tempConn.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'active';").catch(() => {});

    // ── claim_requests: ensure all required columns exist ─────────────────
    await tempConn.query("ALTER TABLE claim_requests ADD COLUMN IF NOT EXISTS report_id INT DEFAULT NULL AFTER id;").catch(() => {});
    await tempConn.query("ALTER TABLE claim_requests ADD COLUMN IF NOT EXISTS category VARCHAR(80) DEFAULT NULL AFTER item_type;").catch(() => {});
    await tempConn.query("ALTER TABLE claim_requests ADD COLUMN IF NOT EXISTS lost_date DATE DEFAULT NULL AFTER claim_date;").catch(() => {});
    await tempConn.query("ALTER TABLE claim_requests ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMP NULL DEFAULT NULL AFTER status;").catch(() => {});
    // claimant_user_id: foreign key to users — single source of truth for who submitted the claim
    await tempConn.query("ALTER TABLE claim_requests ADD COLUMN IF NOT EXISTS claimant_user_id INT DEFAULT NULL;").catch(() => {});
    // proof_description: friendly alias stored alongside description
    await tempConn.query("ALTER TABLE claim_requests ADD COLUMN IF NOT EXISTS proof_description TEXT DEFAULT NULL;").catch(() => {});

    // ── Add index on report_id for fast joins ──────────────────────────────
    await tempConn.query("ALTER TABLE claim_requests ADD INDEX IF NOT EXISTS idx_claim_report_id (report_id);").catch(() => {});

    // ── Backfill report_id from found_item_id / lost_item_id ──────────────
    await tempConn.query(
      `UPDATE claim_requests SET report_id = COALESCE(found_item_id, lost_item_id)
       WHERE report_id IS NULL AND (found_item_id IS NOT NULL OR lost_item_id IS NOT NULL)`
    ).catch(e => console.log('report_id backfill:', e.message));

    // ── Backfill claimant_user_id from reported_by ─────────────────────────
    await tempConn.query(
      `UPDATE claim_requests SET claimant_user_id = reported_by WHERE claimant_user_id IS NULL AND reported_by IS NOT NULL`
    ).catch(e => console.log('claimant_user_id backfill:', e.message));

    // ── Expand ENUM columns safely ─────────────────────────────────────────
    await tempConn.query(`
      ALTER TABLE lost_items MODIFY COLUMN status
        ENUM('pending','unclaimed','claimed','rejected') DEFAULT 'pending'
    `).catch(() => {});
    await tempConn.query(`
      ALTER TABLE found_items MODIFY COLUMN status
        ENUM('pending','unclaimed','claimed','rejected') DEFAULT 'pending'
    `).catch(() => {});
    await tempConn.query(`
      ALTER TABLE claim_requests MODIFY COLUMN status
        ENUM('pending','approved','claimed','rejected') DEFAULT 'pending'
    `).catch(() => {});

    // ── Ensure updated_at triggers are set ────────────────────────────────
    await tempConn.query(`ALTER TABLE claim_requests MODIFY COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`).catch(() => {});
    await tempConn.query(`ALTER TABLE lost_items MODIFY COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`).catch(() => {});
    await tempConn.query(`ALTER TABLE found_items MODIFY COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`).catch(() => {});

    // ── notifications (no FK deps) ──────────────────────────────
    await tempConn.query(`
      CREATE TABLE IF NOT EXISTS notifications (
        id              INT          PRIMARY KEY AUTO_INCREMENT,
        message         TEXT         NOT NULL,
        status          ENUM('pending','success','rejected') DEFAULT 'pending',
        type            VARCHAR(60)  DEFAULT 'general',
        recipient_email VARCHAR(150) DEFAULT NULL,
        is_read         TINYINT(1)   DEFAULT 0,
        created_at      TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_notif_recipient (recipient_email),
        INDEX idx_notif_read (is_read)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // ── password_resets (no FK deps) ────────────────────────────
    await tempConn.query(`
      CREATE TABLE IF NOT EXISTS password_resets (
        id         INT          PRIMARY KEY AUTO_INCREMENT,
        email      VARCHAR(150) NOT NULL,
        token      VARCHAR(64)  UNIQUE NOT NULL,
        expires_at TIMESTAMP    NOT NULL,
        created_at TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_pr_token (token),
        INDEX idx_pr_email (email)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    console.log("✅  All tables ready");

    // Step 3: Seed default admin — always generate a fresh bcrypt hash at runtime
    // so we never rely on a potentially corrupted hardcoded hash string.
    const bcrypt = require('bcryptjs');
    const adminPassword = process.env.ADMIN_PASSWORD || 'admin123';
    const adminHash = await bcrypt.hash(adminPassword, 10);

    // Insert the admin if not present (INSERT IGNORE skips if email already exists)
    await tempConn.query(`
      INSERT IGNORE INTO users (name, email, password, role) VALUES
      ('Administrator', 'admin@lostfound.com', ?, 'admin')
    `, [adminHash]);

    // If the admin row already existed (INSERT IGNORE skipped), verify the stored
    // password still works.  If it doesn't (corrupted hash), reset it automatically.
    const [adminRows] = await tempConn.query(
      "SELECT password FROM users WHERE email = 'admin@lostfound.com'"
    );
    if (adminRows.length > 0) {
      const storedHash = adminRows[0].password;
      const isValid = storedHash ? await bcrypt.compare(adminPassword, storedHash).catch(() => false) : false;
      if (!isValid) {
        console.log('⚠️  Admin password hash was invalid — resetting automatically...');
        const freshHash = await bcrypt.hash(adminPassword, 10);
        await tempConn.query(
          "UPDATE users SET password = ? WHERE email = 'admin@lostfound.com'",
          [freshHash]
        );
        console.log('✅  Admin password reset to default.');
      }
    }

    console.log("✅  MySQL connected successfully");
    await tempConn.end();
  } catch (err) {
    console.error("❌  MySQL init failed:", err.message);
    console.error("   Possible causes:");
    console.error(
      "   1. MySQL is not running — start it via XAMPP, MySQL Workbench, or Services",
    );
    console.error("   2. Wrong DB_USER / DB_PASSWORD in backend/.env");
    console.error("   3. Wrong DB_HOST or DB_PORT in backend/.env");
    if (tempConn) {
      try {
        await tempConn.end();
      } catch (_) {}
    }
  }
}

// ─── Start Server ─────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, async () => {
  console.log(`\n🚀  Lost & Found API running at http://localhost:${PORT}`);
  await initDatabase();
});
