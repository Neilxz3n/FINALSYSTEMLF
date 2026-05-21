const nodemailer = require("nodemailer");
require("dotenv").config();

/**
 * Nodemailer transporter configured for Gmail.
 *
 * SETUP STEPS:
 * 1. Enable 2-Step Verification on your Google account.
 * 2. Go to: Google Account → Security → App Passwords
 * 3. Generate a 16-character App Password for "Mail".
 * 4. Set MAIL_USER and MAIL_PASS in your backend/.env file.
 *
 * Using explicit SMTP settings instead of service:'gmail' for reliability.
 */
const transporter = nodemailer.createTransport({
  host: "smtp.gmail.com",
  port: 587,
  secure: false, // STARTTLS on port 587
  requireTLS: true,
  auth: {
    user: process.env.MAIL_USER,
    pass: process.env.MAIL_PASS,
  },
  tls: {
    rejectUnauthorized: false, // allow self-signed certs in dev
  },
});

// Verify credentials once at startup so misconfiguration is obvious immediately
if (process.env.MAIL_USER && process.env.MAIL_PASS) {
  transporter.verify((err) => {
    if (err) {
      console.error("❌  Gmail SMTP auth failed:", err.message);
      console.error("    → Check MAIL_USER and MAIL_PASS in backend/.env");
      console.error(
        "    → MAIL_PASS must be a 16-char Gmail App Password, not your regular password",
      );
    } else {
      console.log("✅  Gmail SMTP ready — emails will be delivered");
    }
  });
} else {
  console.warn(
    "⚠️   MAIL_USER / MAIL_PASS not set — email sending is disabled",
  );
}

/**
 * Send a notification email.
 *
 * @param {object} options
 * @param {string} options.to        - Recipient email address
 * @param {string} options.subject   - Email subject
 * @param {string} options.html      - HTML body
 * @param {string} [options.text]    - Plain-text fallback
 */
const sendMail = async ({ to, subject, html, text }) => {
  const mailOptions = {
    from: `"Lost & Found System" <${process.env.MAIL_USER}>`,
    to,
    subject,
    html,
    text: text || html.replace(/<[^>]+>/g, ""), // strip HTML as fallback
  };

  const info = await transporter.sendMail(mailOptions);
  console.log(`📧  Email sent to ${to} — MessageId: ${info.messageId}`);
  return info;
};

// ─── Email Template Helpers ──────────────────────────────────

/**
 * Welcome email sent after successful registration.
 */
const sendWelcomeEmail = (to, name) =>
  sendMail({
    to,
    subject: "🎉 Welcome to Lost & Found System!",
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:24px;border:1px solid #e0e0e0;border-radius:8px;">
        <h2 style="color:#2563eb;">Welcome, ${name}!</h2>
        <p>Your account has been successfully created in the <strong>Lost &amp; Found Management System</strong>.</p>
        <p>You can now report lost items, found items, and submit claim requests.</p>
        <a href="${process.env.CLIENT_URL || "http://localhost:4200"}/login"
           style="display:inline-block;margin-top:16px;padding:12px 24px;background:#2563eb;color:#fff;border-radius:6px;text-decoration:none;">
          Go to Dashboard
        </a>
        <p style="margin-top:24px;color:#6b7280;font-size:12px;">If you did not create this account, please ignore this email.</p>
      </div>
    `,
  });

/**
 * Claim approval / rejection email.
 *
 * @param {string} to
 * @param {string} claimantName
 * @param {string} itemName
 * @param {'approved'|'rejected'|'claimed'} status
 * @param {string} [note]
 */
const sendClaimStatusEmail = (
  to,
  claimantName,
  itemName,
  status,
  note = "",
  itemType = "claim",
) => {
  const isReport = itemType === "report";
  const label = isReport ? "Report" : "Claim";

  const statusMap = {
    approved: {
      label: "APPROVED ✅",
      color: "#16a34a",
      message: isReport
        ? "Great news! Your report has been approved and verified by the admin."
        : "Great news! Your claim has been approved. Please visit the office to collect your item.",
    },
    rejected: {
      label: "REJECTED ❌",
      color: "#dc2626",
      message: isReport
        ? "Unfortunately, your report has been rejected. Please provide more accurate information and re-submit."
        : "Unfortunately, your claim has been rejected. Please provide additional proof and try again.",
    },
    claimed: {
      label: "COMPLETED 📦",
      color: "#2563eb",
      message: isReport
        ? "The item in your report has been successfully claimed by its owner. Transaction complete!"
        : "Your item has been successfully claimed and handed over. Transaction complete!",
    },
  };

  const info = statusMap[status] || {
    label: status.toUpperCase(),
    color: "#6b7280",
    message: "",
  };

  return sendMail({
    to,
    subject: `${label} Status Update: ${itemName} – ${info.label}`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:24px;border:1px solid #e0e0e0;border-radius:8px;">
        <h2 style="color:${info.color};">${label} ${info.label}</h2>
        <p>Hello <strong>${claimantName}</strong>,</p>
        <p>Your ${label.toLowerCase()} for the item <strong>"${itemName}"</strong> has been <strong style="color:${info.color};">${status.toUpperCase()}</strong>.</p>
        <p>${info.message}</p>
        ${note ? `<p style="background:#f3f4f6;padding:12px;border-radius:4px;"><strong>Admin Note:</strong> ${note}</p>` : ""}
        <a href="${process.env.CLIENT_URL || "http://localhost:4200"}/notifications"
           style="display:inline-block;margin-top:16px;padding:12px 24px;background:${info.color};color:#fff;border-radius:6px;text-decoration:none;">
          View Notifications
        </a>
        <p style="margin-top:24px;color:#6b7280;font-size:12px;">Lost &amp; Found Management System</p>
      </div>
    `,
  });
};

/**
 * New claim request email sent to the admin.
 */
const sendNewClaimNotificationToAdmin = (adminEmail, claimantEmail, itemName) =>
  sendMail({
    to: adminEmail,
    subject: `📋 New Claim Request: "${itemName}"`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:24px;border:1px solid #e0e0e0;border-radius:8px;">
        <h2 style="color:#d97706;">New Claim Request</h2>
        <p>A new claim request has been submitted and requires your review.</p>
        <table style="width:100%;border-collapse:collapse;margin-top:12px;">
          <tr><td style="padding:8px;font-weight:bold;">Item:</td><td>${itemName}</td></tr>
          <tr><td style="padding:8px;font-weight:bold;">Claimant:</td><td>${claimantEmail}</td></tr>
        </table>
        <a href="${process.env.CLIENT_URL || "http://localhost:4200"}/admin"
           style="display:inline-block;margin-top:16px;padding:12px 24px;background:#d97706;color:#fff;border-radius:6px;text-decoration:none;">
          Review in Admin Panel
        </a>
      </div>
    `,
  });

/**
 * New found / lost item report — notify admin.
 */
const sendNewItemReportEmail = (
  adminEmail,
  reporterEmail,
  itemName,
  itemType,
) =>
  sendMail({
    to: adminEmail,
    subject: `📝 New ${itemType === "lost" ? "Lost" : "Found"} Item Report: "${itemName}"`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:24px;border:1px solid #e0e0e0;border-radius:8px;">
        <h2 style="color:#4f46e5;">New ${itemType === "lost" ? "Lost" : "Found"} Item Reported</h2>
        <table style="width:100%;border-collapse:collapse;margin-top:12px;">
          <tr><td style="padding:8px;font-weight:bold;">Item:</td><td>${itemName}</td></tr>
          <tr><td style="padding:8px;font-weight:bold;">Type:</td><td>${itemType}</td></tr>
          <tr><td style="padding:8px;font-weight:bold;">Reported By:</td><td>${reporterEmail}</td></tr>
        </table>
        <a href="${process.env.CLIENT_URL || "http://localhost:4200"}/admin"
           style="display:inline-block;margin-top:16px;padding:12px 24px;background:#4f46e5;color:#fff;border-radius:6px;text-decoration:none;">
          View in Admin Panel
        </a>
      </div>
    `,
  });

/**
 * Password reset email.
 * @param {string} to         - User email
 * @param {string} name       - User name
 * @param {string} resetLink  - Full reset URL with token
 */
const sendPasswordResetEmail = (to, name, resetLink) =>
  sendMail({
    to,
    subject: "🔐 Reset Your Password — Lost & Found System",
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:24px;border:1px solid #e0e0e0;border-radius:8px;">
        <h2 style="color:#1d3557;">Password Reset Request</h2>
        <p>Hello <strong>${name}</strong>,</p>
        <p>We received a request to reset your password for your Lost &amp; Found System account.</p>
        <p>Click the button below to set a new password. This link is valid for <strong>1 hour</strong>.</p>
        <div style="text-align:center;margin:28px 0;">
          <a href="${resetLink}"
             style="display:inline-block;padding:14px 32px;background:#3b5edb;color:#fff;border-radius:8px;text-decoration:none;font-weight:600;font-size:15px;">
            Reset My Password
          </a>
        </div>
        <p style="color:#6b7280;font-size:13px;">Or copy this link into your browser:</p>
        <p style="background:#f3f4f6;padding:10px;border-radius:4px;font-size:12px;word-break:break-all;">${resetLink}</p>
        <hr style="margin:24px 0;border:none;border-top:1px solid #e5e7eb;">
        <p style="color:#9ca3af;font-size:12px;">If you did not request a password reset, you can safely ignore this email. Your password will not change.</p>
        <p style="color:#9ca3af;font-size:12px;">Lost &amp; Found Management System</p>
      </div>
    `,
  });

module.exports = {
  sendMail,
  sendWelcomeEmail,
  sendClaimStatusEmail,
  sendNewClaimNotificationToAdmin,
  sendNewItemReportEmail,
  sendPasswordResetEmail,
};
