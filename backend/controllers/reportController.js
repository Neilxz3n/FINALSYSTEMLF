const db = require('../config/db');

// ─── Helper: resolve which table an item lives in ─────────────────────────────
// Returns { table, row } or null
async function resolveReport(conn, id) {
  const [foundRows] = await conn.query('SELECT * FROM found_items WHERE id = ?', [id]);
  if (foundRows.length > 0) return { table: 'found_items', row: { ...foundRows[0], type: 'found' } };

  const [lostRows] = await conn.query('SELECT * FROM lost_items WHERE id = ?', [id]);
  if (lostRows.length > 0) return { table: 'lost_items', row: { ...lostRows[0], type: 'lost' } };

  return null;
}

// ─── GET ALL REPORTS (unified: found + lost) ──────────────────────────────────
// Admin sees ALL statuses. Public/user sees only unclaimed + claimed.
exports.getAll = async (req, res) => {
  try {
    const isAdmin = req.user && req.user.role === 'admin';
    const { status, type, category, search } = req.query;

    const buildQuery = (tableName, itemType) => {
      let sql = `
        SELECT
          t.id, t.name, t.category, t.location, t.date,
          t.description, t.photo, t.status,
          t.reported_by AS user_id,
          t.created_at, t.updated_at,
          u.name  AS reporter_name,
          u.email AS reporter_email,
          '${itemType}' AS type,
          (SELECT COUNT(*) FROM claim_requests c
           WHERE c.report_id = t.id OR c.found_item_id = t.id OR c.lost_item_id = t.id) AS claim_count,
          (SELECT c2.status FROM claim_requests c2
           WHERE c2.report_id = t.id OR c2.found_item_id = t.id OR c2.lost_item_id = t.id
           ORDER BY c2.created_at DESC LIMIT 1) AS latest_claim_status
        FROM ${tableName} t
        JOIN users u ON t.reported_by = u.id
        WHERE 1=1
      `;
      const params = [];

      if (!isAdmin) {
        sql += ` AND t.status IN ('unclaimed','claimed')`;
      }
      if (status) { sql += ` AND t.status = ?`; params.push(status); }
      if (category) { sql += ` AND t.category = ?`; params.push(category); }
      if (search) {
        sql += ` AND (t.name LIKE ? OR t.description LIKE ? OR t.location LIKE ?)`;
        const like = `%${search}%`;
        params.push(like, like, like);
      }
      return { sql, params };
    };

    let foundQuery = buildQuery('found_items', 'found');
    let lostQuery  = buildQuery('lost_items',  'lost');

    // type filter
    let rows = [];
    if (!type || type === 'found') {
      const [foundRows] = await db.query(foundQuery.sql + ' ORDER BY t.created_at DESC', foundQuery.params);
      rows = [...rows, ...foundRows];
    }
    if (!type || type === 'lost') {
      const [lostRows] = await db.query(lostQuery.sql + ' ORDER BY t.created_at DESC', lostQuery.params);
      rows = [...rows, ...lostRows];
    }

    rows.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    res.json({ success: true, data: rows });
  } catch (err) {
    console.error('Get all reports error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── APPROVE REPORT ───────────────────────────────────────────────────────────
// Sets status = 'unclaimed' → item becomes publicly visible
exports.approve = async (req, res) => {
  const conn = await db.getConnection();
  try {
    const { id } = req.params;
    await conn.beginTransaction();

    const resolved = await resolveReport(conn, id);
    if (!resolved) {
      await conn.rollback();
      return res.status(404).json({ success: false, message: 'Report not found.' });
    }

    await conn.query(
      `UPDATE ${resolved.table} SET status = 'unclaimed', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [id]
    );

    await conn.commit();

    const [updated] = await conn.query(`SELECT * FROM ${resolved.table} WHERE id = ?`, [id]);
    res.json({
      success: true,
      message: 'Report approved. Item is now publicly visible.',
      report: { ...updated[0], type: resolved.row.type }
    });
  } catch (err) {
    try { await conn.rollback(); } catch (_) {}
    console.error('Approve report error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  } finally {
    conn.release();
  }
};

// ─── REJECT REPORT ────────────────────────────────────────────────────────────
exports.reject = async (req, res) => {
  const conn = await db.getConnection();
  try {
    const { id } = req.params;
    await conn.beginTransaction();

    const resolved = await resolveReport(conn, id);
    if (!resolved) {
      await conn.rollback();
      return res.status(404).json({ success: false, message: 'Report not found.' });
    }

    await conn.query(
      `UPDATE ${resolved.table} SET status = 'rejected', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [id]
    );

    await conn.commit();

    const [updated] = await conn.query(`SELECT * FROM ${resolved.table} WHERE id = ?`, [id]);
    res.json({
      success: true,
      message: 'Report rejected.',
      report: { ...updated[0], type: resolved.row.type }
    });
  } catch (err) {
    try { await conn.rollback(); } catch (_) {}
    console.error('Reject report error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  } finally {
    conn.release();
  }
};

// ─── MARK REPORT AS CLAIMED (also syncs linked claims) ───────────────────────
// Atomically: report.status = 'claimed' AND linked claim_requests.status = 'claimed'
exports.markAsClaimed = async (req, res) => {
  const conn = await db.getConnection();
  try {
    const { id } = req.params;
    await conn.beginTransaction();

    const resolved = await resolveReport(conn, id);
    if (!resolved) {
      await conn.rollback();
      return res.status(404).json({ success: false, message: 'Report not found.' });
    }

    // 1. Update report status
    await conn.query(
      `UPDATE ${resolved.table} SET status = 'claimed', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [id]
    );

    // 2. Sync ALL linked claims to 'claimed'
    await conn.query(
      `UPDATE claim_requests
       SET status = 'claimed', updated_at = CURRENT_TIMESTAMP
       WHERE (report_id = ? OR found_item_id = ? OR lost_item_id = ?)
         AND status = 'approved'`,
      [id, id, id]
    );

    await conn.commit();

    const [updated] = await conn.query(`SELECT * FROM ${resolved.table} WHERE id = ?`, [id]);
    res.json({
      success: true,
      message: 'Report marked as claimed. All linked claims synchronized.',
      report: { ...updated[0], type: resolved.row.type }
    });
  } catch (err) {
    try { await conn.rollback(); } catch (_) {}
    console.error('Mark as claimed error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  } finally {
    conn.release();
  }
};

// ─── DELETE REPORT ────────────────────────────────────────────────────────────
exports.remove = async (req, res) => {
  const conn = await db.getConnection();
  try {
    const { id } = req.params;
    await conn.beginTransaction();

    const resolved = await resolveReport(conn, id);
    if (!resolved) {
      await conn.rollback();
      return res.status(404).json({ success: false, message: 'Report not found.' });
    }

    // Unlink claims first (avoid FK violations)
    await conn.query(
      `UPDATE claim_requests
       SET report_id = NULL, found_item_id = NULL, lost_item_id = NULL
       WHERE report_id = ? OR found_item_id = ? OR lost_item_id = ?`,
      [id, id, id]
    );

    await conn.query(`DELETE FROM ${resolved.table} WHERE id = ?`, [id]);

    await conn.commit();
    res.json({ success: true, message: 'Report deleted successfully.' });
  } catch (err) {
    try { await conn.rollback(); } catch (_) {}
    console.error('Delete report error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  } finally {
    conn.release();
  }
};
