const router = require('express').Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { query, queryOne } = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');

const uploadDir = process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => cb(null, `qris_${Date.now()}${path.extname(file.originalname)}`),
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (/image\/(jpeg|png|webp)/.test(file.mimetype)) cb(null, true);
    else cb(new Error('Hanya JPG, PNG, WEBP yang diizinkan'));
  },
});

// GET /api/settings/public (Loopback-only store_name lookup for Electron main RAW printer)
router.get('/public', async (req, res) => {
  const remoteIp = req.ip || req.connection?.remoteAddress || '';
  const isLoopback =
    remoteIp === '127.0.0.1' ||
    remoteIp === '::1' ||
    remoteIp === '::ffff:127.0.0.1';
  if (!isLoopback) {
    return res.status(403).json({ message: 'Forbidden' });
  }
  try {
    const settings = await queryOne('SELECT id, store_name FROM store_settings WHERE id = 1');
    res.json({
      id: 1,
      store_name: settings?.store_name ? String(settings.store_name).trim() : '',
    });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

// GET /api/settings
router.get('/', requireAuth, async (req, res) => {
  try {
    const settings = await queryOne('SELECT * FROM store_settings WHERE id=1');
    res.json(settings || { id: 1, store_name: 'Toko Saya', qris_image_path: null });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

async function handleUpdateStoreName(req, res) {
  const cleanName = typeof req.body?.store_name === 'string' ? req.body.store_name.trim() : '';
  if (!cleanName) return res.status(400).json({ message: 'Nama toko wajib diisi' });
  if (cleanName.length > 100) return res.status(400).json({ message: 'Nama toko maksimal 100 karakter' });
  try {
    await query(
      'INSERT INTO store_settings (id, store_name) VALUES (1, ?) ON DUPLICATE KEY UPDATE store_name = VALUES(store_name)',
      [cleanName]
    );
    const s = await queryOne('SELECT * FROM store_settings WHERE id = 1');
    const io = req.app.get('io');
    if (io && s) {
      io.emit('settings-updated', s);
    }
    res.json(s);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
}

// PUT /api/settings & PUT /api/settings/store-name (Admin only)
router.put('/', requireAdmin, handleUpdateStoreName);
router.put('/store-name', requireAdmin, handleUpdateStoreName);

// POST /api/settings/qris-image (Admin only)
router.post('/qris-image', requireAdmin, upload.single('qris_image'), async (req, res) => {
  try {
    const imagePath = `/uploads/${req.file.filename}`;
    await query(
      'INSERT INTO store_settings (id, qris_image_path) VALUES (1, ?) ON DUPLICATE KEY UPDATE qris_image_path = VALUES(qris_image_path)',
      [imagePath]
    );
    const s = await queryOne('SELECT * FROM store_settings WHERE id = 1');
    const io = req.app.get('io');
    if (io && s) {
      io.emit('settings-updated', s);
    }
    res.json(s);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

module.exports = router;
