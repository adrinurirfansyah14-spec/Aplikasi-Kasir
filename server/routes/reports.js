const router = require('express').Router();
const { query, queryOne } = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');

// GET /api/reports/summary?period=daily|weekly|monthly&date=YYYY-MM-DD
router.get('/summary', requireAdmin, async (req, res) => {
  try {
    const { period = 'daily', date_from, date_to } = req.query;

    let groupBy, dateExpr;
    if (period === 'monthly') {
      groupBy = "DATE_FORMAT(t.created_at, '%Y-%m')";
      dateExpr = "DATE_FORMAT(t.created_at, '%Y-%m')";
    } else if (period === 'weekly') {
      groupBy = "YEARWEEK(t.created_at, 1)";
      dateExpr = "CONCAT(YEAR(t.created_at), '-W', LPAD(WEEK(t.created_at,1),2,'0'))";
    } else {
      groupBy = "DATE(t.created_at)";
      dateExpr = "DATE(t.created_at)";
    }

    let txSql = `
      SELECT 
        ${dateExpr} as periode,
        COALESCE(SUM(CASE WHEN payment_method='tunai' AND status='completed' THEN total_amount ELSE 0 END), 0) as total_tunai,
        COALESCE(SUM(CASE WHEN payment_method='qris' AND status='completed' THEN total_amount ELSE 0 END), 0) as total_qris,
        COALESCE(SUM(CASE WHEN status='completed' THEN total_amount ELSE 0 END), 0) as total_pemasukan
      FROM transactions t
      WHERE 1=1
    `;
    const txParams = [];
    if (date_from) { txSql += ' AND DATE(t.created_at) >= ?'; txParams.push(date_from); }
    if (date_to) { txSql += ' AND DATE(t.created_at) <= ?'; txParams.push(date_to); }
    txSql += ` GROUP BY ${groupBy} ORDER BY ${groupBy} DESC`;

    const txRows = await query(txSql, txParams);

    // Expenses per period
    let expDateExpr;
    if (period === 'monthly') expDateExpr = "DATE_FORMAT(expense_date, '%Y-%m')";
    else if (period === 'weekly') expDateExpr = "CONCAT(YEAR(expense_date), '-W', LPAD(WEEK(expense_date,1),2,'0'))";
    else expDateExpr = "expense_date";

    let expSql = `SELECT ${expDateExpr} as periode, COALESCE(SUM(amount),0) as total_pengeluaran FROM expenses WHERE 1=1`;
    const expParams = [];
    if (date_from) { expSql += ' AND expense_date >= ?'; expParams.push(date_from); }
    if (date_to) { expSql += ' AND expense_date <= ?'; expParams.push(date_to); }
    expSql += ` GROUP BY ${expDateExpr}`;
    const expRows = await query(expSql, expParams);

    // Merge
    const expMap = {};
    for (const e of expRows) expMap[e.periode] = parseFloat(e.total_pengeluaran);

    const result = txRows.map(r => {
      const pengeluaran = expMap[r.periode] || 0;
      return {
        periode: r.periode,
        total_tunai: parseFloat(r.total_tunai),
        total_qris: parseFloat(r.total_qris),
        total_pemasukan: parseFloat(r.total_pemasukan),
        total_pengeluaran: pengeluaran,
        keuntungan: parseFloat(r.total_pemasukan) - pengeluaran,
      };
    });

    // Totals
    const grand = result.reduce((acc, r) => ({
      total_tunai: acc.total_tunai + r.total_tunai,
      total_qris: acc.total_qris + r.total_qris,
      total_pemasukan: acc.total_pemasukan + r.total_pemasukan,
      total_pengeluaran: acc.total_pengeluaran + r.total_pengeluaran,
      keuntungan: acc.keuntungan + r.keuntungan,
    }), { total_tunai: 0, total_qris: 0, total_pemasukan: 0, total_pengeluaran: 0, keuntungan: 0 });

    res.json({ data: result, grand_total: grand });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

module.exports = router;
