const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/reportController');
const { verifyToken, requireAdmin } = require('../middleware/auth');

// GET  /api/reports          – list all reports (admin = all statuses, else unclaimed+claimed)
router.get('/',                  verifyToken, ctrl.getAll);

// PUT  /api/reports/:id/approve  – admin approves → status = 'unclaimed' (publicly visible)
router.put('/:id/approve',       verifyToken, requireAdmin, ctrl.approve);

// PUT  /api/reports/:id/reject   – admin rejects → status = 'rejected'
router.put('/:id/reject',        verifyToken, requireAdmin, ctrl.reject);

// PUT  /api/reports/:id/claimed  – admin marks as claimed → report + linked claims = 'claimed'
router.put('/:id/claimed',       verifyToken, requireAdmin, ctrl.markAsClaimed);

// PATCH /api/reports/:id/claim  – legacy alias (kept for backward compat)
router.patch('/:id/claim',       verifyToken, requireAdmin, ctrl.markAsClaimed);

// DELETE /api/reports/:id    – admin deletes report
router.delete('/:id',            verifyToken, requireAdmin, ctrl.remove);

module.exports = router;
