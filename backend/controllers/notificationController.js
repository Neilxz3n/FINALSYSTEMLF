const db = require('../config/db');

// ─── GET NOTIFICATIONS ────────────────────────────────────────
exports.getAll = async (req, res) => {
  try {
    let sql, params = [];

    const isAdmin = req.user && req.user.role === 'admin';
    const recipientEmail = req.user ? req.user.email : req.query.email;

    if (isAdmin) {
      sql = 'SELECT * FROM notifications ORDER BY created_at DESC';
    } else if (req.user) {
      // Authenticated user sees their own notifications
      sql = `
        SELECT * FROM notifications
        WHERE recipient_email = ? OR recipient_email IS NULL
        ORDER BY created_at DESC
      `;
      params.push(req.user.email);
    } else if (recipientEmail) {
      // Public with ?email= param
      sql = `
        SELECT * FROM notifications
        WHERE recipient_email = ? OR recipient_email IS NULL
        ORDER BY created_at DESC
      `;
      params.push(recipientEmail);
    } else {
      sql = 'SELECT * FROM notifications WHERE recipient_email IS NULL ORDER BY created_at DESC';
    }

    const [rows] = await db.query(sql, params);
    res.json({ success: true, data: rows });
  } catch (err) {
    console.error('Get notifications error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── MARK ONE AS READ ─────────────────────────────────────────
exports.markRead = async (req, res) => {
  try {
    await db.query('UPDATE notifications SET is_read = 1 WHERE id = ?', [req.params.id]);
    res.json({ success: true, message: 'Notification marked as read.' });
  } catch (err) {
    console.error('Mark read error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── MARK ALL AS READ ─────────────────────────────────────────
exports.markAllRead = async (req, res) => {
  try {
    if (req.user && req.user.role === 'admin') {
      await db.query('UPDATE notifications SET is_read = 1');
    } else if (req.user) {
      await db.query(
        'UPDATE notifications SET is_read = 1 WHERE recipient_email = ?',
        [req.user.email]
      );
    } else {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }
    res.json({ success: true, message: 'All notifications marked as read.' });
  } catch (err) {
    console.error('Mark all read error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── GET UNREAD COUNT ─────────────────────────────────────────
exports.getUnreadCount = async (req, res) => {
  try {
    let sql, params = [];
    const isAdmin = req.user && req.user.role === 'admin';
    const recipientEmail = req.user ? req.user.email : req.query.email;

    if (isAdmin) {
      sql = 'SELECT COUNT(*) AS count FROM notifications WHERE is_read = 0';
    } else if (recipientEmail) {
      sql = `
        SELECT COUNT(*) AS count FROM notifications
        WHERE is_read = 0 AND (recipient_email = ? OR recipient_email IS NULL)
      `;
      params.push(recipientEmail);
    } else {
      sql = 'SELECT COUNT(*) AS count FROM notifications WHERE is_read = 0 AND recipient_email IS NULL';
    }

    const [rows] = await db.query(sql, params);
    res.json({ success: true, count: rows[0].count });
  } catch (err) {
    console.error('Get unread count error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── CREATE NOTIFICATION (admin / internal) ───────────────────
exports.create = async (req, res) => {
  try {
    const { message, status, type, recipient_email } = req.body;
    if (!message)
      return res.status(400).json({ success: false, message: 'Message is required.' });

    const [result] = await db.query(
      `INSERT INTO notifications (message, status, type, recipient_email)
       VALUES (?, ?, ?, ?)`,
      [message, status || 'pending', type || 'general', recipient_email || null]
    );

    res.status(201).json({ success: true, message: 'Notification created.', id: result.insertId });
  } catch (err) {
    console.error('Create notification error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── DELETE NOTIFICATION ──────────────────────────────────────
exports.remove = async (req, res) => {
  try {
    await db.query('DELETE FROM notifications WHERE id = ?', [req.params.id]);
    res.json({ success: true, message: 'Notification deleted.' });
  } catch (err) {
    console.error('Delete notification error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── DELETE ALL (admin) ────────────────────────────────────────
exports.removeAll = async (req, res) => {
  try {
    await db.query('DELETE FROM notifications');
    res.json({ success: true, message: 'All notifications cleared.' });
  } catch (err) {
    console.error('Delete all notifications error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};
