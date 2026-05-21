const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/notificationController');
const { verifyToken, requireAdmin } = require('../middleware/auth');

// GET  /api/notifications           – list (public — pass ?email= to filter by recipient)
router.get('/',              ctrl.getAll);
// GET  /api/notifications/unread-count
router.get('/unread-count',  ctrl.getUnreadCount);
// POST /api/notifications           – create (admin only)
router.post('/',             verifyToken, requireAdmin, ctrl.create);
// PATCH /api/notifications/read-all – mark all as read (must be before :id route)
router.patch('/read-all',    verifyToken, ctrl.markAllRead);
// PATCH /api/notifications/:id/read – mark one as read
router.patch('/:id/read',    verifyToken, ctrl.markRead);
// DELETE /api/notifications/:id     – delete one (admin)
router.delete('/:id',        verifyToken, requireAdmin, ctrl.remove);
// DELETE /api/notifications         – clear all (admin)
router.delete('/',           verifyToken, requireAdmin, ctrl.removeAll);

module.exports = router;
