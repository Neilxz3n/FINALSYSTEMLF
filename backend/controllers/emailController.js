const { sendClaimStatusEmail } = require("../utils/mailer");

/**
 * POST /api/email/claim-status
 *
 * Body: { to, name, itemName, status, note? }
 *
 * Sends an approval / rejection / completion email to the claimant.
 * This endpoint is called directly from the Angular admin panel,
 * which uses localStorage and not the backend DB for claim management.
 */
exports.sendClaimNotification = async (req, res) => {
  try {
    const { to, name, itemName, status, note, itemType } = req.body;

    // ── Validate required fields ───────────────────────────────
    if (!to || !itemName || !status) {
      return res.status(400).json({
        success: false,
        message: "Missing required fields: to, itemName, status",
      });
    }

    if (!to.includes("@")) {
      return res.status(400).json({
        success: false,
        message: "Invalid recipient email address.",
      });
    }

    const validStatuses = ["approved", "rejected", "claimed"];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status "${status}". Must be approved, rejected, or claimed.`,
      });
    }

    // ── Guard: warn clearly if mailer is not configured ─────────────────
    if (!process.env.MAIL_USER || !process.env.MAIL_PASS) {
      console.warn(
        "⚠️  Email skipped: MAIL_USER / MAIL_PASS not configured in .env",
      );
      return res.status(503).json({
        success: false,
        message:
          "Email service not configured. Set MAIL_USER and MAIL_PASS in backend/.env",
      });
    }

    // ── Send the email ─────────────────────────────────────────
    await sendClaimStatusEmail(
      to,
      name || to.split("@")[0],
      itemName,
      status,
      note || "",
      itemType || "claim",
    );

    console.log(
      `📧  ${itemType === "report" ? "Report" : "Claim"} [${status.toUpperCase()}] email sent to ${to} for "${itemName}"`,
    );

    res.json({
      success: true,
      message: `Notification email sent to ${to}`,
    });
  } catch (err) {
    console.error("Claim notification email error:", err.message);

    // Surface the real SMTP error so the frontend can show it
    let userMessage = "Failed to send email notification.";
    if (
      err.message.includes("Invalid login") ||
      err.message.includes("Username and Password")
    ) {
      userMessage =
        "Gmail authentication failed. Make sure MAIL_PASS is a 16-character App Password (not your regular Gmail password).";
    } else if (
      err.message.includes("ECONNREFUSED") ||
      err.message.includes("ETIMEDOUT")
    ) {
      userMessage =
        "Could not connect to Gmail SMTP. Check your internet connection and firewall.";
    } else if (
      err.message.includes("self signed") ||
      err.message.includes("certificate")
    ) {
      userMessage = "SSL certificate error connecting to Gmail SMTP.";
    }

    res.status(500).json({
      success: false,
      message: userMessage,
      detail: err.message, // raw error for debugging
    });
  }
};
