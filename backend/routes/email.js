const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/emailController');

/**
 * POST /api/email/claim-status
 * Sends an approval/rejection email to a claimant.
 * No auth required — called server-side by the admin frontend.
 */
router.post('/claim-status', ctrl.sendClaimNotification);

module.exports = router;
