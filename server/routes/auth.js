const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { query, queryOne } = require('../db');

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ message: 'Username dan password wajib diisi' });

  try {
    const user = await queryOne('SELECT * FROM users WHERE username = ?', [username]);
    if (!user) return res.status(401).json({ message: 'Username atau password salah' });

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ message: 'Username atau password salah' });

    req.session.user = { id: user.id, name: user.name, username: user.username, role: user.role };
    res.json({ success: true, user: req.session.user });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  req.session.destroy();
  res.json({ success: true });
});

// GET /api/auth/me
router.get('/me', (req, res) => {
  if (!req.session.user) return res.status(401).json({ message: 'Tidak terautentikasi' });
  res.json(req.session.user);
});

// POST /api/auth/verify-pin  (Admin PIN verification for void etc.)
router.post('/verify-pin', async (req, res) => {
  const { pin } = req.body;
  try {
    const admin = await queryOne('SELECT * FROM users WHERE role = ? AND pin_code = ?', ['admin', pin]);
    if (!admin) return res.status(401).json({ message: 'PIN Admin tidak valid' });
    res.json({ success: true, adminId: admin.id, adminName: admin.name });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

module.exports = router;
