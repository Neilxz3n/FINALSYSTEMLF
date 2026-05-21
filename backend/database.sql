-- ================================================================
--  Lost & Found Management System  –  MySQL Schema
-- ================================================================

CREATE DATABASE IF NOT EXISTS lost_found_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE lost_found_db;

-- ─── Users ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id            INT          PRIMARY KEY AUTO_INCREMENT,
  name          VARCHAR(100) NOT NULL,
  email         VARCHAR(150) UNIQUE NOT NULL,
  password      VARCHAR(255) NOT NULL,
  role          ENUM('user','admin') DEFAULT 'user',
  profile_image  LONGTEXT     DEFAULT NULL,
  google_id      VARCHAR(255) DEFAULT NULL,
  google_picture VARCHAR(500) DEFAULT NULL,
  created_at     TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP    DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ─── Google OAuth columns (add if upgrading existing DB) ─────
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id      VARCHAR(255) DEFAULT NULL AFTER profile_image;
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_picture VARCHAR(500) DEFAULT NULL AFTER google_id;

-- ─── Lost Items ─────────────────────────────────────────────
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
  INDEX idx_lost_status      (status),
  INDEX idx_lost_reported_by (reported_by),
  INDEX idx_lost_date        (date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ─── Found Items ─────────────────────────────────────────────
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
  INDEX idx_found_status      (status),
  INDEX idx_found_reported_by (reported_by),
  INDEX idx_found_date        (date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ─── Claims ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS claims (
  id               INT          PRIMARY KEY AUTO_INCREMENT,
  report_id        INT          DEFAULT NULL,
  item_name        VARCHAR(150) NOT NULL,
  item_type        ENUM('lost','found') NOT NULL DEFAULT 'found',
  category         VARCHAR(80)  DEFAULT NULL,
  lost_item_id     INT          DEFAULT NULL,
  found_item_id    INT          DEFAULT NULL,
  claimant_name    VARCHAR(100) NOT NULL,
  claimant_email   VARCHAR(150) NOT NULL,
  contact_number   VARCHAR(20)  DEFAULT NULL,
  location         VARCHAR(150) DEFAULT NULL,
  claim_date       DATE         DEFAULT NULL,
  lost_date        DATE         DEFAULT NULL,
  description      TEXT,
  additional_notes TEXT         DEFAULT NULL,
  proof_image      LONGTEXT     DEFAULT NULL,
  status           ENUM('pending','approved','rejected','claimed') DEFAULT 'pending',
  reported_by      INT          NOT NULL,
  created_at       TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP    DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (reported_by)   REFERENCES users(id)       ON DELETE CASCADE,
  FOREIGN KEY (lost_item_id)  REFERENCES lost_items(id)  ON DELETE SET NULL,
  FOREIGN KEY (found_item_id) REFERENCES found_items(id) ON DELETE SET NULL,
  INDEX idx_claims_status      (status),
  INDEX idx_claims_reported_by (reported_by),
  INDEX idx_claims_email       (claimant_email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ─── Notifications ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS notifications (
  id               INT          PRIMARY KEY AUTO_INCREMENT,
  message          TEXT         NOT NULL,
  status           ENUM('pending','success','rejected') DEFAULT 'pending',
  type             VARCHAR(60)  DEFAULT 'general',
  recipient_email  VARCHAR(150) DEFAULT NULL,
  is_read          TINYINT(1)   DEFAULT 0,
  created_at       TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_notif_recipient (recipient_email),
  INDEX idx_notif_read      (is_read)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ─── Password Resets ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS password_resets (
  id         INT          PRIMARY KEY AUTO_INCREMENT,
  email      VARCHAR(150) NOT NULL,
  token      VARCHAR(64)  UNIQUE NOT NULL,
  expires_at TIMESTAMP    NOT NULL,
  created_at TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_pr_token (token),
  INDEX idx_pr_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ─── Default Admin Account ────────────────────────────────────
--  Password stored as bcrypt hash of 'admin123'
INSERT IGNORE INTO users (name, email, password, role)
VALUES (
  'Administrator',
  'admin@lostfound.com',
  '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lFDW',
  'admin'
);

INSERT IGNORE INTO users (name, email, password, role)
VALUES (
  'Juan Dela Cruz',
  'user@gmail.com',
  '$2a$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi',
  'user'
);
