const db = require('../config/db');
const { sendNewItemReportEmail } = require('../utils/mailer');

// ─── GET ALL FOUND ITEMS ───────────────────────────────────────────────────────
exports.getAll = async (req, res) => {
  try {
    const { status, category, search } = req.query;
    const isAdmin = req.user && req.user.role === 'admin';

    let sql = `
      SELECT fi.*, u.name AS reporter_name, u.email AS reporter_email,
        (SELECT COUNT(*) FROM claim_requests c
         WHERE c.report_id = fi.id OR c.found_item_id = fi.id) AS claim_count,
        (SELECT c2.status FROM claim_requests c2
         WHERE c2.report_id = fi.id OR c2.found_item_id = fi.id
         ORDER BY c2.created_at DESC LIMIT 1) AS latest_claim_status
      FROM found_items fi
      JOIN users u ON fi.reported_by = u.id
      WHERE 1=1
    `;
    const params = [];

    // Public users only see approved (unclaimed) and claimed items
    if (!isAdmin) {
      sql += ` AND fi.status IN ('unclaimed','claimed')`;
    }

    if (status)   { sql += ' AND fi.status = ?';           params.push(status); }
    if (category) { sql += ' AND fi.category = ?';         params.push(category); }
    if (search) {
      sql += ' AND (fi.name LIKE ? OR fi.description LIKE ? OR fi.location LIKE ?)';
      const like = `%${search}%`;
      params.push(like, like, like);
    }

    sql += ' ORDER BY fi.created_at DESC';

    const [rows] = await db.query(sql, params);
    res.json({ success: true, data: rows });
  } catch (err) {
    console.error('Get found items error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── GET ONE FOUND ITEM ────────────────────────────────────────────────────────
exports.getOne = async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT fi.*, u.name AS reporter_name, u.email AS reporter_email
       FROM found_items fi
       JOIN users u ON fi.reported_by = u.id
       WHERE fi.id = ?`,
      [req.params.id]
    );
    if (rows.length === 0)
      return res.status(404).json({ success: false, message: 'Found item not found.' });
    res.json({ success: true, data: rows[0] });
  } catch (err) {
    console.error('Get one found item error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── CREATE FOUND ITEM ─────────────────────────────────────────────────────────
exports.create = async (req, res) => {
  try {
    const { name, category, location, date, description, photo } = req.body;

    if (!name || !category || !location || !date)
      return res.status(400).json({
        success: false,
        message: 'Name, category, location, and date are required.',
      });

    const [result] = await db.query(
      `INSERT INTO found_items (name, category, location, date, description, photo, status, reported_by)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
      [name, category, location, date, description || null, photo || null, req.user.id]
    );

    // Notify admin (fire-and-forget)
    const adminEmail = process.env.MAIL_USER;
    if (adminEmail) {
      sendNewItemReportEmail(adminEmail, req.user.email, name, 'found')
        .catch(err => console.error('Email notify error:', err.message));
    }

    res.status(201).json({
      success: true,
      message: 'Found item reported successfully. Pending admin approval.',
      id: result.insertId,
    });
  } catch (err) {
    console.error('Create found item error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── UPDATE FOUND ITEM ─────────────────────────────────────────────────────────
exports.update = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, category, location, date, description, photo } = req.body;

    if (req.user.role !== 'admin') {
      const [rows] = await db.query('SELECT reported_by FROM found_items WHERE id = ?', [id]);
      if (rows.length === 0) return res.status(404).json({ success: false, message: 'Item not found.' });
      if (rows[0].reported_by !== req.user.id)
        return res.status(403).json({ success: false, message: 'Not authorized to edit this item.' });
    }

    await db.query(
      `UPDATE found_items SET name=?, category=?, location=?, date=?, description=?, photo=?,
       updated_at=CURRENT_TIMESTAMP WHERE id=?`,
      [name, category, location, date, description || null, photo || null, id]
    );

    res.json({ success: true, message: 'Found item updated successfully.' });
  } catch (err) {
    console.error('Update found item error:', err);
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
      'UPDATE found_items SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [status, id]
    );

    const [updated] = await db.query(
      'SELECT * FROM found_items WHERE id = ?', [id]
    );

    res.json({
      success: true,
      message: `Found item status updated to "${status}".`,
      report: { ...updated[0], type: 'found' }
    });
  } catch (err) {
    console.error('Update status error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── DELETE FOUND ITEM ─────────────────────────────────────────────────────────
exports.remove = async (req, res) => {
  const conn = await db.getConnection();
  try {
    const { id } = req.params;
    await conn.beginTransaction();

    if (req.user.role !== 'admin') {
      const [rows] = await conn.query('SELECT reported_by FROM found_items WHERE id = ?', [id]);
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
      'UPDATE claim_requests SET found_item_id = NULL, report_id = NULL WHERE found_item_id = ?',
      [id]
    );

    await conn.query('DELETE FROM found_items WHERE id = ?', [id]);
    await conn.commit();

    res.json({ success: true, message: 'Found item deleted successfully.' });
  } catch (err) {
    try { await conn.rollback(); } catch (_) {}
    console.error('Delete found item error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  } finally {
    conn.release();
  }
};

// ─── GET CLAIMS LINKED TO A FOUND ITEM (admin) ────────────────────────────────
exports.getLinkedClaims = async (req, res) => {
  try {
    const { id } = req.params;
    const [rows] = await db.query(
      `SELECT c.*, u.name AS reporter_name, u.email AS reporter_email
       FROM claim_requests c
       JOIN users u ON c.reported_by = u.id
       WHERE c.report_id = ? OR c.found_item_id = ?
       ORDER BY c.created_at DESC`,
      [id, id]
    );
    res.json({ success: true, data: rows });
  } catch (err) {
    console.error('Get linked claims error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};
