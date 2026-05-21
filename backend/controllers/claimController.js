const db = require('../config/db');
const {
  sendClaimStatusEmail,
  sendNewClaimNotificationToAdmin,
} = require('../utils/mailer');

// ─── GET ALL CLAIMS ────────────────────────────────────────────────────────────
// Admin sees ALL claims. User sees only their own.
exports.getAll = async (req, res) => {
  try {
    const { status, search } = req.query;

    let sql = `
      SELECT
        c.*,
        COALESCE(NULLIF(c.location, ''), r.location)        AS location,
        COALESCE(NULLIF(c.description, ''), r.description)  AS description,
        COALESCE(NULLIF(c.category, ''), r.category)        AS category,
        r.photo            AS report_photo,
        r.name             AS report_item_name,
        r.status           AS report_status,
        r.reported_by      AS report_reported_by,
        u.name             AS reporter_name,
        u.email            AS reporter_email
      FROM claim_requests c
      LEFT JOIN (
        SELECT id, name, category, location, description, photo, status, reported_by, 'found' AS source
          FROM found_items
        UNION ALL
        SELECT id, name, category, location, description, photo, status, reported_by, 'lost' AS source
          FROM lost_items
      ) r ON r.id = c.report_id
      JOIN users u ON c.reported_by = u.id
      WHERE 1=1
    `;
    const params = [];

    if (req.user.role !== 'admin') {
      sql += ' AND c.reported_by = ?';
      params.push(req.user.id);
    }
    if (status) {
      sql += ' AND c.status = ?';
      params.push(status);
    }
    if (search) {
      sql += ' AND (c.item_name LIKE ? OR c.claimant_name LIKE ? OR c.claimant_email LIKE ?)';
      const like = `%${search}%`;
      params.push(like, like, like);
    }

    sql += ' ORDER BY c.created_at DESC';

    const [rows] = await db.query(sql, params);
    res.json({ success: true, data: rows });
  } catch (err) {
    console.error('Get claims error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── GET ONE CLAIM ─────────────────────────────────────────────────────────────
exports.getOne = async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT
         c.*,
         COALESCE(NULLIF(c.location, ''), r.location)       AS location,
         COALESCE(NULLIF(c.description, ''), r.description) AS description,
         COALESCE(NULLIF(c.category, ''), r.category)       AS category,
         r.photo            AS report_photo,
         r.name             AS report_item_name,
         r.status           AS report_status,
         u.name             AS reporter_name,
         u.email            AS reporter_email
       FROM claim_requests c
       LEFT JOIN (
         SELECT id, name, category, location, description, photo, status, reported_by, 'found' AS source FROM found_items
         UNION ALL
         SELECT id, name, category, location, description, photo, status, reported_by, 'lost' AS source FROM lost_items
       ) r ON r.id = c.report_id
       JOIN users u ON c.reported_by = u.id
       WHERE c.id = ?`,
      [req.params.id]
    );
    if (rows.length === 0)
      return res.status(404).json({ success: false, message: 'Claim not found.' });

    if (req.user.role !== 'admin' && rows[0].reported_by !== req.user.id)
      return res.status(403).json({ success: false, message: 'Access denied.' });

    res.json({ success: true, data: rows[0] });
  } catch (err) {
    console.error('Get one claim error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── CREATE CLAIM ──────────────────────────────────────────────────────────────
// Called from the inline modal. Requires: report_id, item_name, item_type,
// proof_description (description), contact_number, proof_image (optional)
exports.create = async (req, res) => {
  const conn = await db.getConnection();
  try {
    const {
      report_id,
      item_name,
      item_type,
      category,
      proof_description,
      description,
      contact_number,
      location,
      claim_date,
    } = req.body;

    const finalDescription = proof_description || description || '';
    const finalReportId    = report_id ? Number(report_id) : null;

    if (!item_name || !finalDescription) {
      return res.status(400).json({
        success: false,
        message: 'Item name and proof description are required.',
      });
    }
    if (!finalReportId) {
      return res.status(400).json({
        success: false,
        message: 'report_id is required to link the claim to a report.',
      });
    }

    await conn.beginTransaction();

    // ── Verify the report exists and is claimable ──────────────────────────
    const [foundItem] = await conn.query(
      `SELECT id, name, status, 'found' AS type FROM found_items WHERE id = ?`,
      [finalReportId]
    );
    const [lostItem] = await conn.query(
      `SELECT id, name, status, 'lost' AS type FROM lost_items WHERE id = ?`,
      [finalReportId]
    );
    const linkedItem = foundItem[0] || lostItem[0] || null;

    if (!linkedItem) {
      await conn.rollback();
      return res.status(404).json({ success: false, message: 'Linked report item not found.' });
    }
    if (linkedItem.status === 'claimed') {
      await conn.rollback();
      return res.status(400).json({ success: false, message: 'This item has already been claimed.' });
    }
    if (linkedItem.status === 'pending') {
      await conn.rollback();
      return res.status(400).json({ success: false, message: 'This item is not yet approved for claiming.' });
    }

    // ── Prevent duplicate pending/approved claims from same user ──────────
    const [existing] = await conn.query(
      `SELECT id FROM claim_requests
       WHERE (report_id = ? OR found_item_id = ? OR lost_item_id = ?)
         AND reported_by = ?
         AND status IN ('pending','approved')`,
      [finalReportId, finalReportId, finalReportId, req.user.id]
    );
    if (existing.length > 0) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        message: 'You already have a pending or approved claim for this item.',
      });
    }

    // ── Determine which FK column to populate based on item type ──────────
    const isFounded = linkedItem.type === 'found';
    const foundItemId = isFounded ? finalReportId : null;
    const lostItemId  = !isFounded ? finalReportId : null;
    const resolvedType = item_type || linkedItem.type || 'found';

    // ── Handle single uploaded image ────────────────────────────────────
    let proofImagePath = null;
    if (req.file) {
      proofImagePath = '/uploads/' + req.file.filename;
    }

    // ── Insert claim ───────────────────────────────────────────────────────
    const [result] = await conn.query(
      `INSERT INTO claim_requests
         (report_id, item_name, item_type, category,
          claimant_name, claimant_email, claimant_user_id,
          contact_number, location, claim_date,
          description, proof_image, status, reported_by,
          found_item_id, lost_item_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
      [
        finalReportId,
        item_name,
        resolvedType,
        category || linkedItem.category || null,
        req.user.name || req.user.email,
        req.user.email,
        req.user.id,
        contact_number || null,
        location || linkedItem.location || null,
        claim_date || null,
        finalDescription,
        proofImagePath,
        req.user.id,
        foundItemId,
        lostItemId,
      ]
    );

    // ── Notification for admin ─────────────────────────────────────────────
    const adminEmail = process.env.MAIL_USER;
    await conn.query(
      `INSERT INTO notifications (message, status, type, recipient_email)
       VALUES (?, 'pending', 'claims', ?)`,
      [
        `New claim request for "${item_name}" by ${req.user.email}`,
        adminEmail || null,
      ]
    );

    await conn.commit();

    // Fire-and-forget email
    if (adminEmail) {
      sendNewClaimNotificationToAdmin(adminEmail, req.user.email, item_name)
        .catch(err => console.error('Claim email notify error:', err.message));
    }

    res.status(201).json({
      success: true,
      message: 'Claim submitted successfully. Admin will review your request.',
      id: result.insertId,
    });
  } catch (err) {
    try { await conn.rollback(); } catch (_) {}
    console.error('Create claim error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  } finally {
    conn.release();
  }
};

// ─── UPDATE CLAIM STATUS (admin) ───────────────────────────────────────────────
// The KEY function: when status = 'claimed', ATOMICALLY update BOTH the claim
// AND the linked report item in a single transaction — NO rollback issues.
exports.updateStatus = async (req, res) => {
  const conn = await db.getConnection();
  try {
    const { id } = req.params;
    const { status, note } = req.body;

    const allowed = ['pending', 'approved', 'rejected', 'claimed'];
    if (!allowed.includes(status))
      return res.status(400).json({ success: false, message: 'Invalid status value.' });

    // ── Fetch full claim details ───────────────────────────────────────────
    const [rows] = await conn.query(
      `SELECT c.*, u.email AS user_email, u.name AS user_name
       FROM claim_requests c
       JOIN users u ON c.reported_by = u.id
       WHERE c.id = ?`,
      [id]
    );
    if (rows.length === 0)
      return res.status(404).json({ success: false, message: 'Claim not found.' });

    const claim = rows[0];
    const reportId = claim.report_id || claim.found_item_id || claim.lost_item_id;

    await conn.beginTransaction();

    // ── 1. Update claim status ─────────────────────────────────────────────
    if (status === 'claimed') {
      await conn.query(
        `UPDATE claim_requests
         SET status = 'claimed', claimed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [id]
      );
    } else {
      await conn.query(
        `UPDATE claim_requests SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [status, id]
      );
    }

    // ── 2. Sync linked report status ───────────────────────────────────────
    let reportTable = null;
    let updatedReport = null;

    if (reportId) {
      // Determine which table holds this report
      const [fRows] = await conn.query('SELECT id FROM found_items WHERE id = ?', [reportId]);
      if (fRows.length > 0) reportTable = 'found_items';
      else {
        const [lRows] = await conn.query('SELECT id FROM lost_items WHERE id = ?', [reportId]);
        if (lRows.length > 0) reportTable = 'lost_items';
      }

      if (reportTable) {
        if (status === 'claimed') {
          // FINAL STATE: both claim and report become 'claimed'
          await conn.query(
            `UPDATE ${reportTable} SET status = 'claimed', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
            [reportId]
          );
          console.log(`[CLAIM] Report #${reportId} (${reportTable}) → 'claimed'`);
        } else if (status === 'rejected') {
          // Revert report to 'unclaimed' so others can claim it
          await conn.query(
            `UPDATE ${reportTable} SET status = 'unclaimed', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
            [reportId]
          );
          console.log(`[CLAIM] Report #${reportId} (${reportTable}) → 'unclaimed' (claim rejected)`);
        }
        // 'approved' and 'pending': report stays 'unclaimed' — no change needed

        const [rRows] = await conn.query(`SELECT *, '${reportTable === 'found_items' ? 'found' : 'lost'}' AS type FROM ${reportTable} WHERE id = ?`, [reportId]);
        updatedReport = rRows[0] || null;
      } else {
        console.warn(`[CLAIM] report_id ${reportId} not found in either table`);
      }
    } else {
      console.warn(`[CLAIM] Claim #${id} has no report_id — cannot sync report status`);
    }

    // ── 3. Create in-app notification for claimant ─────────────────────────
    const statusMessages = {
      approved: `✅ Your claim for "${claim.item_name}" has been APPROVED. Wait for admin to mark it as claimed.`,
      claimed:  `✅ Your claim for "${claim.item_name}" has been marked as CLAIMED. Please collect your item.`,
      rejected: `❌ Your claim for "${claim.item_name}" has been REJECTED. Please provide additional proof if needed.`,
    };
    if (statusMessages[status]) {
      await conn.query(
        `INSERT INTO notifications (message, status, type, recipient_email)
         VALUES (?, ?, 'claims', ?)`,
        [
          statusMessages[status],
          status === 'rejected' ? 'rejected' : 'success',
          claim.user_email,
        ]
      );
    }

    // ── 4. Fetch updated claim with full details ────────────────────────────
    const [updatedClaimRows] = await conn.query(
      `SELECT
         c.*,
         u.email AS user_email, u.name AS user_name,
         r.photo AS report_photo,
         r.name  AS report_item_name,
         r.status AS report_status
       FROM claim_requests c
       JOIN users u ON c.reported_by = u.id
       LEFT JOIN (
         SELECT id, name, photo, status FROM found_items
         UNION ALL
         SELECT id, name, photo, status FROM lost_items
       ) r ON r.id = c.report_id
       WHERE c.id = ?`,
      [id]
    );

    await conn.commit();

    console.log(`[CLAIM UPDATE] Claim #${id} → ${status.toUpperCase()}`);

    // Fire-and-forget email
    sendClaimStatusEmail(claim.user_email, claim.user_name, claim.item_name, status, note)
      .catch(err => console.error('Claim status email error:', err.message));

    res.json({
      success: true,
      message: `Claim status updated to "${status}".`,
      claim: updatedClaimRows[0] || null,
      report: updatedReport,
    });
  } catch (err) {
    try { await conn.rollback(); } catch (_) {}
    console.error('Update claim status error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  } finally {
    conn.release();
  }
};

// ─── DELETE CLAIM ──────────────────────────────────────────────────────────────
exports.remove = async (req, res) => {
  try {
    const { id } = req.params;

    if (req.user.role !== 'admin') {
      const [rows] = await db.query(
        'SELECT reported_by, status FROM claim_requests WHERE id = ?',
        [id]
      );
      if (rows.length === 0)
        return res.status(404).json({ success: false, message: 'Claim not found.' });
      if (rows[0].reported_by !== req.user.id)
        return res.status(403).json({ success: false, message: 'Not authorized.' });
      if (rows[0].status !== 'pending')
        return res.status(400).json({
          success: false,
          message: 'Only pending claims can be cancelled.',
        });
    }

    await db.query('DELETE FROM claim_requests WHERE id = ?', [id]);
    res.json({ success: true, message: 'Claim deleted successfully.' });
  } catch (err) {
    console.error('Delete claim error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};
