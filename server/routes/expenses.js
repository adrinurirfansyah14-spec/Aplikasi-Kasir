const router = require('express').Router();
const { query, queryOne } = require('../db');
const { requireAuth } = require('../middleware/auth');

// GET /api/expenses
router.get('/', requireAuth, async (req, res) => {
  try {
    const { date_from, date_to } = req.query;
    let sql = 'SELECT e.*, u.name as user_name FROM expenses e JOIN users u ON e.user_id=u.id WHERE 1=1';
    const params = [];
    if (date_from) { sql += ' AND e.expense_date >= ?'; params.push(date_from); }
    if (date_to) { sql += ' AND e.expense_date <= ?'; params.push(date_to); }
    sql += ' ORDER BY e.expense_date DESC, e.created_at DESC';
    const expenses = await query(sql, params);
    res.json(expenses);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

// POST /api/expenses
router.post('/', requireAuth, async (req, res) => {
  const { description, amount, expense_date } = req.body;
  if (!description || !amount || !expense_date) return res.status(400).json({ message: 'Deskripsi, jumlah, dan tanggal wajib diisi' });
  try {
    const result = await query(
      'INSERT INTO expenses (user_id, description, amount, expense_date) VALUES (?,?,?,?)',
      [req.session.user.id, description, amount, expense_date]
    );
    const expense = await queryOne('SELECT * FROM expenses WHERE id=?', [result.insertId]);
    res.status(201).json(expense);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

// DELETE /api/expenses/:id
router.delete('/:id', requireAuth, async (req, res) => {
  try {
    await query('DELETE FROM expenses WHERE id=?', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

module.exports = router;
