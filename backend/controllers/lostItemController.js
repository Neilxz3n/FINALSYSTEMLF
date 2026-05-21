const db = require('../config/db');
const { sendNewItemReportEmail } = require('../utils/mailer');

// ─── GET ALL LOST ITEMS ────────────────────────────────────────────────────────
exports.getAll = async (req, res) => {
  try {
    const { status, category, search } = req.query;
    const isAdmin = req.user && req.user.role === 'admin';

    let sql = `
      SELECT li.*, u.name AS reporter_name, u.email AS reporter_email,
        (SELECT COUNT(*) FROM claim_requests c
         WHERE c.report_id = li.id OR c.lost_item_id = li.id) AS claim_count,
        (SELECT c2.status FROM claim_requests c2
         WHERE c2.report_id = li.id OR c2.lost_item_id = li.id
         ORDER BY c2.created_at DESC LIMIT 1) AS latest_claim_status
      FROM lost_items li
      JOIN users u ON li.reported_by = u.id
      WHERE 1=1
    `;
    const params = [];

    // Public users only see approved (unclaimed) and claimed items
    if (!isAdmin) {
      sql += ` AND li.status IN ('unclaimed','claimed')`;
    }

    if (status)   { sql += ' AND li.status = ?';           params.push(status); }
    if (category) { sql += ' AND li.category = ?';         params.push(category); }
    if (search) {
      sql += ' AND (li.name LIKE ? OR li.description LIKE ? OR li.location LIKE ?)';
      const like = `%${search}%`;
      params.push(like, like, like);
    }

    sql += ' ORDER BY li.created_at DESC';

    const [rows] = await db.query(sql, params);
    res.json({ success: true, data: rows });
  } catch (err) {
    console.error('Get lost items error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── GET ONE LOST ITEM ─────────────────────────────────────────────────────────
exports.getOne = async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT li.*, u.name AS reporter_name, u.email AS reporter_email
       FROM lost_items li
       JOIN users u ON li.reported_by = u.id
       WHERE li.id = ?`,
      [req.params.id]
    );
    if (rows.length === 0)
      return res.status(404).json({ success: false, message: 'Lost item not found.' });
    res.json({ success: true, data: rows[0] });
  } catch (err) {
    console.error('Get one lost item error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── CREATE LOST ITEM ──────────────────────────────────────────────────────────
exports.create = async (req, res) => {
  try {
    const { name, category, location, date, description, photo } = req.body;

    if (!name || !category || !location || !date)
      return res.status(400).json({
        success: false,
        message: 'Name, category, location, and date are required.',
      });

    const [result] = await db.query(
      `INSERT INTO lost_items (name, category, location, date, description, photo, status, reported_by)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
      [name, category, location, date, description || null, photo || null, req.user.id]
    );

    // Notify admin (fire-and-forget)
    const adminEmail = process.env.MAIL_USER;
    if (adminEmail) {
      sendNewItemReportEmail(adminEmail, req.user.email, name, 'lost')
        .catch(err => console.error('Email notify error:', err.message));
    }

    res.status(201).json({
      success: true,
      message: 'Lost item reported successfully. Pending admin approval.',
      id: result.insertId,
    });
  } catch (err) {
    console.error('Create lost item error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── UPDATE LOST ITEM ──────────────────────────────────────────────────────────
exports.update = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, category, location, date, description, photo } = req.body;

    if (req.user.role !== 'admin') {
      const [rows] = await db.query('SELECT reported_by FROM lost_items WHERE id = ?', [id]);
      if (rows.length === 0) return res.status(404).json({ success: false, message: 'Item not found.' });
      if (rows[0].reported_by !== req.user.id)
        return res.status(403).json({ success: false, message: 'Not authorized to edit this item.' });
    }

    await db.query(
      `UPDATE lost_items SET name=?, category=?, location=?, date=?, description=?, photo=?,
       updated_at=CURRENT_TIMESTAMP WHERE id=?`,
      [name, category, location, date, description || null, photo || null, id]
    );

    res.json({ success: true, message: 'Lost item updated successfully.' });
  } catch (err) {
    console.error('Update lost item error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── UPDATE STATUS ONLY (admin) ────────────────────────────────────────────────
exports.updateStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const allowed = ['pending', 'unclaimed', 'claimed', 'rejected'];
    if (!allowed.includes(status))
      return res.status(400).json({ success: false, message: 'Invalid status value.' });

    await db.query(
      'UPDATE lost_items SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [status, id]
    );

    const [updated] = await db.query(
      'SELECT * FROM lost_items WHERE id = ?', [id]
    );

    res.json({
      success: true,
      message: `Lost item status updated to "${status}".`,
      report: { ...updated[0], type: 'lost' }
    });
  } catch (err) {
    console.error('Update status error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── DELETE LOST ITEM ──────────────────────────────────────────────────────────
exports.remove = async (req, res) => {
  const conn = await db.getConnection();
  try {
    const { id } = req.params;
    await conn.beginTransaction();

    if (req.user.role !== 'admin') {
      const [rows] = await conn.query('SELECT reported_by FROM lost_items WHERE id = ?', [id]);
      if (rows.length === 0) {
        await conn.rollback();
        return res.status(404).json({ success: false, message: 'Item not found.' });
      }
      if (rows[0].reported_by !== req.user.id) {
        await conn.rollback();
        return res.status(403).json({ success: false, message: 'Not authorized to delete this item.' });
      }
    }

    // Unlink claims first
    await conn.query(
      'UPDATE claim_requests SET lost_item_id = NULL, report_id = NULL WHERE lost_item_id = ?',
      [id]
    );

    await conn.query('DELETE FROM lost_items WHERE id = ?', [id]);
    await conn.commit();

    res.json({ success: true, message: 'Lost item deleted successfully.' });
  } catch (err) {
    try { await conn.rollback(); } catch (_) {}
    console.error('Delete lost item error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  } finally {
    conn.release();
  }
};
