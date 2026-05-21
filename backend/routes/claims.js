const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/claimController');
const { verifyToken, requireAdmin } = require('../middleware/auth');
const multer  = require('multer');
const path    = require('path');

// Configure multer storage
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, 'uploads/');
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});
const upload = multer({ 
  storage: storage,
  limits: { fileSize: 5 * 1024 * 1024 } // 5MB limit
});

// GET  /api/claims          – list (auth required — admin sees all, user sees own)
router.get('/',              verifyToken, ctrl.getAll);
// GET  /api/claims/:id      – single claim (auth required — admin or owner)
router.get('/:id',           verifyToken, ctrl.getOne);
// POST /api/claims          – submit claim (any logged-in user)
router.post('/',             verifyToken, upload.single('proofImage'), ctrl.create);
// PATCH /api/claims/:id/status – admin approve/reject/claimed
router.patch('/:id/status',  verifyToken, requireAdmin, ctrl.updateStatus);
// DELETE /api/claims/:id    – delete (admin or owner if pending)
router.delete('/:id',        verifyToken, ctrl.remove);

module.exports = router;
