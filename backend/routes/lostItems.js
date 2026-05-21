const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/lostItemController');
const { verifyToken, requireAdmin } = require('../middleware/auth');

// Optional auth middleware — attaches req.user if token provided, but does NOT block if missing
const optionalAuth = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    req.user = null;
    return next();
  }
  const jwt = require('jsonwebtoken');
  try {
    req.user = jwt.verify(authHeader.split(' ')[1], process.env.JWT_SECRET);
  } catch {
    req.user = null;
  }
  next();
};

// GET  /api/lost-items          – list (admin sees all statuses, public sees unclaimed+claimed)
router.get('/',           optionalAuth, ctrl.getAll);
// GET  /api/lost-items/:id      – single item (public)
router.get('/:id',        ctrl.getOne);
// POST /api/lost-items          – create (any logged-in user)
router.post('/',          verifyToken, ctrl.create);
// PUT  /api/lost-items/:id      – update (owner or admin)
router.put('/:id',        verifyToken, ctrl.update);
// PATCH /api/lost-items/:id/status – admin status update
router.patch('/:id/status', verifyToken, requireAdmin, ctrl.updateStatus);
// DELETE /api/lost-items/:id    – delete (owner or admin)
router.delete('/:id',     verifyToken, ctrl.remove);

module.exports = router;
