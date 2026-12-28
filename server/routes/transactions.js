const router = require('express').Router();
const { query, queryOne, getPool } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { calculateItemPricing } = require('../pricing');

function parseBreakdown(raw) {
  if (!raw) return null;
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

function hydrateTxItems(items) {
  return (Array.isArray(items) ? items : []).map((i) => ({
    ...i,
    quantity: Number(i.quantity),
    unit_price: Number(i.unit_price),
    subtotal: Number(i.subtotal),
    discount_amount: Number(i.discount_amount || 0),
    pricing_breakdown: parseBreakdown(i.pricing_breakdown),
  }));
}

// Generate invoice number
function generateInvoice() {
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `INV${now.getFullYear()}${pad(now.getMonth()+1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

// POST /api/transactions  (Create new transaction - server recomputes 3-tier pricing)
router.post('/', requireAuth, async (req, res) => {
  const { items, payment_method, cash_received } = req.body;
  const cashier_id = req.session.user.id;

  if (!items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ message: 'Keranjang kosong' });
  }

  const conn = await (await getPool()).getConnection();

  try {
    await conn.beginTransaction();

    // Load authoritative product prices, box settings & package tiers from DB
    const computedItems = [];
    for (const item of items) {
      const qty = Math.max(1, parseInt(item.quantity, 10) || 1);
      const productId = item.product_id ? parseInt(item.product_id, 10) : null;

      if (productId) {
        const [prodRows] = await conn.execute('SELECT * FROM products WHERE id = ?', [productId]);
        const dbProduct = prodRows[0];

        if (dbProduct) {
          const [tierRows] = await conn.execute(
            'SELECT id, tier_label, min_qty, bundle_price FROM product_price_tiers WHERE product_id = ? ORDER BY min_qty DESC',
            [productId]
          );
          const pricing = calculateItemPricing(qty, {
            ...dbProduct,
            price_tiers: tierRows,
          });
          computedItems.push({
            product_id: dbProduct.id,
            product_name: dbProduct.name,
            quantity: qty,
            unit_price: Number(dbProduct.selling_price),
            subtotal: pricing.finalSubtotal,
            discount_amount: pricing.discountAmount,
            pricing_note: pricing.pricingNote || null,
            pricing_breakdown: pricing.breakdown,
          });
          continue;
        }
      }

      // Fallback for non-DB custom/legacy items
      const unitPrice = Math.max(0, Number(item.unit_price) || 0);
      const subtotal = Math.round(qty * unitPrice * 100) / 100;
      computedItems.push({
        product_id: null,
        product_name: String(item.product_name || 'Item'),
        quantity: qty,
        unit_price: unitPrice,
        subtotal,
        discount_amount: 0,
        pricing_note: `${qty}x Satuan`,
        pricing_breakdown: [
          {
            label: 'Satuan',
            count: qty,
            unitQty: 1,
            price: unitPrice,
            lineTotal: subtotal,
            isBox: false,
            isUnit: true,
          },
        ],
      });
    }

    // Accounting rule: transactions.total_amount strictly equals SUM(transaction_items.subtotal)
    const total_amount = Math.round(computedItems.reduce((sum, i) => sum + i.subtotal, 0) * 100) / 100;
    const pm = payment_method || 'tunai';
    const received = pm === 'qris' ? total_amount : parseFloat(cash_received || 0);
    const change = pm === 'qris' ? 0 : Math.round((received - total_amount) * 100) / 100;

    if (pm === 'tunai' && received < total_amount) {
      await conn.rollback();
      return res.status(400).json({ message: 'Uang tidak cukup' });
    }

    const invoice = generateInvoice() + Math.floor(Math.random() * 100);

    const [txResult] = await conn.execute(
      'INSERT INTO transactions (invoice_number, cashier_id, payment_method, total_amount, cash_received, change_amount) VALUES (?,?,?,?,?,?)',
      [invoice, cashier_id, pm, total_amount, received, change]
    );
    const txId = txResult.insertId;

    for (const item of computedItems) {
      await conn.execute(
        `INSERT INTO transaction_items
          (transaction_id, product_id, product_name, quantity, unit_price, subtotal, discount_amount, pricing_note, pricing_breakdown)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [
          txId,
          item.product_id,
          item.product_name,
          item.quantity,
          item.unit_price,
          item.subtotal,
          item.discount_amount,
          item.pricing_note,
          JSON.stringify(item.pricing_breakdown),
        ]
      );
      // Deduct stock in base units (pcs)
      if (item.product_id) {
        await conn.execute('UPDATE products SET stock = stock - ? WHERE id = ?', [item.quantity, item.product_id]);
      }
    }

    await conn.commit();

    const tx = await queryOne('SELECT t.*, u.name as cashier_name FROM transactions t JOIN users u ON t.cashier_id=u.id WHERE t.id=?', [txId]);
    const txItems = hydrateTxItems(await query('SELECT * FROM transaction_items WHERE transaction_id=?', [txId]));

    res.status(201).json({ ...tx, items: txItems });
  } catch (e) {
    await conn.rollback();
    res.status(500).json({ message: e.message });
  } finally {
    conn.release();
  }
});

// GET /api/transactions
router.get('/', requireAuth, async (req, res) => {
  try {
    const { date_from, date_to, search, limit = 100, offset = 0 } = req.query;
    let sql = `SELECT t.*, u.name as cashier_name 
               FROM transactions t 
               JOIN users u ON t.cashier_id = u.id 
               WHERE 1=1`;
    const params = [];
    if (date_from) { sql += ' AND DATE(t.created_at) >= ?'; params.push(date_from); }
    if (date_to) { sql += ' AND DATE(t.created_at) <= ?'; params.push(date_to); }
    if (search) { sql += ' AND (t.invoice_number LIKE ? OR u.name LIKE ?)'; params.push(`%${search}%`, `%${search}%`); }
    sql += ' ORDER BY t.created_at DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), parseInt(offset));

    const transactions = await query(sql, params);
    res.json(transactions);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

// GET /api/transactions/:id
router.get('/:id', requireAuth, async (req, res) => {
  try {
    const tx = await queryOne(
      'SELECT t.*, u.name as cashier_name FROM transactions t JOIN users u ON t.cashier_id=u.id WHERE t.id=?',
      [req.params.id]
    );
    if (!tx) return res.status(404).json({ message: 'Transaksi tidak ditemukan' });
    const items = hydrateTxItems(await query('SELECT * FROM transaction_items WHERE transaction_id=?', [req.params.id]));
    res.json({ ...tx, items });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

// POST /api/transactions/:id/void  (Void transaction - requires admin PIN verified before)
router.post('/:id/void', requireAuth, async (req, res) => {
  const { void_reason, admin_id } = req.body;
  if (!void_reason) return res.status(400).json({ message: 'Alasan pembatalan wajib diisi' });
  if (!admin_id) return res.status(400).json({ message: 'Verifikasi Admin diperlukan' });

  const conn = await (await getPool()).getConnection();
  try {
    await conn.beginTransaction();

    const [txRows] = await conn.execute('SELECT * FROM transactions WHERE id=?', [req.params.id]);
    const tx = txRows[0];
    if (!tx) { await conn.rollback(); return res.status(404).json({ message: 'Transaksi tidak ditemukan' }); }
    if (tx.status === 'voided') { await conn.rollback(); return res.status(400).json({ message: 'Transaksi sudah dibatalkan' }); }

    // Restore stock in base units (pcs)
    const [items] = await conn.execute('SELECT * FROM transaction_items WHERE transaction_id=?', [req.params.id]);
    for (const item of items) {
      if (item.product_id) {
        await conn.execute('UPDATE products SET stock = stock + ? WHERE id = ?', [item.quantity, item.product_id]);
      }
    }

    await conn.execute(
      'UPDATE transactions SET status=?, void_reason=?, voided_by=? WHERE id=?',
      ['voided', void_reason, admin_id, req.params.id]
    );

    await conn.commit();
    const updated = await queryOne('SELECT * FROM transactions WHERE id=?', [req.params.id]);
    res.json(updated);
  } catch (e) {
    await conn.rollback();
    res.status(500).json({ message: e.message });
  } finally {
    conn.release();
  }
});

// POST /api/transactions/close-shift
router.post('/close-shift', requireAuth, async (req, res) => {
  const { closing_date } = req.body;
  const user_id = req.session.user.id;
  const date = closing_date || new Date().toISOString().split('T')[0];

  try {
    const cashStat = await queryOne(
      `SELECT COALESCE(SUM(total_amount),0) as total FROM transactions WHERE DATE(created_at)=? AND payment_method='tunai' AND status='completed'`,
      [date]
    );
    const qrisStat = await queryOne(
      `SELECT COALESCE(SUM(total_amount),0) as total FROM transactions WHERE DATE(created_at)=? AND payment_method='qris' AND status='completed'`,
      [date]
    );
    const expStat = await queryOne(
      `SELECT COALESCE(SUM(amount),0) as total FROM expenses WHERE expense_date=?`,
      [date]
    );

    const totalCash = parseFloat(cashStat.total);
    const totalQris = parseFloat(qrisStat.total);
    const totalIncome = totalCash + totalQris;
    const totalExpense = parseFloat(expStat.total);
    const netProfit = totalIncome - totalExpense;

    await query(
      `INSERT INTO daily_closings (closed_by, closing_date, total_cash_income, total_qris_income, total_income, total_expense, net_profit) VALUES (?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE total_cash_income=VALUES(total_cash_income), total_qris_income=VALUES(total_qris_income), total_income=VALUES(total_income), total_expense=VALUES(total_expense), net_profit=VALUES(net_profit), closed_at=NOW()`,
      [user_id, date, totalCash, totalQris, totalIncome, totalExpense, netProfit]
    );

    res.json({ closing_date: date, totalCash, totalQris, totalIncome, totalExpense, netProfit });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

module.exports = router;
