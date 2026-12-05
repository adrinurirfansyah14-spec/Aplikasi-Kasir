const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { query, queryOne } = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');

// GET /api/users (Admin only)
router.get('/', requireAdmin, async (req, res) => {
  try {
    const users = await query('SELECT id, name, username, role, pin_code, created_at FROM users ORDER BY role, name');
    res.json(users);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

// POST /api/users (Admin only)
router.post('/', requireAdmin, async (req, res) => {
  const { name, username, password, pin_code, role } = req.body;
  if (!name || !username || !password || !pin_code || !role) return res.status(400).json({ message: 'Semua field wajib diisi' });
  try {
    const hash = await bcrypt.hash(password, 10);
    const result = await query(
      'INSERT INTO users (name, username, password_hash, pin_code, role) VALUES (?,?,?,?,?)',
      [name, username, hash, pin_code, role]
    );
    const user = await queryOne('SELECT id, name, username, role, pin_code, created_at FROM users WHERE id=?', [result.insertId]);
    res.status(201).json(user);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'Username sudah digunakan' });
    res.status(500).json({ message: e.message });
  }
});

// PUT /api/users/:id (Admin only)
router.put('/:id', requireAdmin, async (req, res) => {
  const { name, username, password, pin_code, role } = req.body;
  try {
    if (password) {
      const hash = await bcrypt.hash(password, 10);
      await query('UPDATE users SET name=?, username=?, password_hash=?, pin_code=?, role=? WHERE id=?', [name, username, hash, pin_code, role, req.params.id]);
    } else {
      await query('UPDATE users SET name=?, username=?, pin_code=?, role=? WHERE id=?', [name, username, pin_code, role, req.params.id]);
    }
    const user = await queryOne('SELECT id, name, username, role, pin_code, created_at FROM users WHERE id=?', [req.params.id]);
    res.json(user);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'Username sudah digunakan' });
    res.status(500).json({ message: e.message });
  }
});

// DELETE /api/users/:id (Admin only)
router.delete('/:id', requireAdmin, async (req, res) => {
  if (parseInt(req.params.id) === req.session.user.id) return res.status(400).json({ message: 'Tidak dapat menghapus akun sendiri' });
  try {
    await query('DELETE FROM users WHERE id=?', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

module.exports = router;
