const router = require('express').Router();
const https = require('https');
const { query, queryOne } = require('../db');
const {
  requireAuth,
  requireAdmin,
  requireAuthOrScannerPin,
  requireAdminOrScannerPin,
} = require('../middleware/auth');

function fetchJsonWithTimeout(url, timeoutMs = 2600) {
  return new Promise((resolve) => {
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': 'AplikasiKasirPOS/1.0 (https://localhost)',
          Accept: 'application/json',
        },
      },
      (res) => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          return resolve(null);
        }
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          try { resolve(JSON.parse(body)); } catch { resolve(null); }
        });
      }
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve(null);
    });
    req.on('error', () => resolve(null));
  });
}

function formatOpenFactsName(product) {
  if (!product) return '';
  const baseName = String(product.product_name_id || product.product_name || '').trim();
  const brand = String(product.brands || '').split(',')[0].trim();
  const qty = String(product.quantity || '').trim();

  let full = baseName;
  if (!full && brand) full = brand;
  else if (full && brand && !full.toLowerCase().includes(brand.toLowerCase())) {
    full = `${brand} ${full}`;
  }
  if (full && qty && !full.toLowerCase().includes(qty.toLowerCase())) {
    full = `${full} ${qty}`;
  }
  return full.trim();
}

async function lookupExternalBarcode(code) {
  const clean = String(code || '').trim();
  if (!/^\d{8,14}$/.test(clean)) {
    return { found: false, name: '', source: '' };
  }

  const fields = 'product_name,product_name_id,brands,quantity';
  const [off, obf, opf, upc] = await Promise.all([
    fetchJsonWithTimeout(`https://world.openfoodfacts.org/api/v2/product/${clean}.json?fields=${fields}`),
    fetchJsonWithTimeout(`https://world.openbeautyfacts.org/api/v2/product/${clean}.json?fields=${fields}`),
    fetchJsonWithTimeout(`https://world.openproductsfacts.org/api/v2/product/${clean}.json?fields=${fields}`),
    fetchJsonWithTimeout(`https://api.upcitemdb.com/prod/trial/lookup?upc=${clean}`),
  ]);

  const offCandidates = [
    { data: off, source: 'Open Food Facts' },
    { data: obf, source: 'Open Beauty Facts' },
    { data: opf, source: 'Open Products Facts' },
  ];
  for (const cand of offCandidates) {
    if (cand.data && cand.data.status === 1 && cand.data.product) {
      const name = formatOpenFactsName(cand.data.product);
      if (name) return { found: true, name, source: cand.source };
    }
  }

  if (upc && Array.isArray(upc.items) && upc.items.length > 0) {
    const item = upc.items[0];
    const title = String(item.title || '').trim();
    if (title) return { found: true, name: title, source: 'UPCitemdb' };
  }

  return { found: false, name: '', source: '' };
}

function emitProductsUpdated(req, action, product) {
  const io = req.app.get('io');
  if (io) {
    io.emit('products-updated', { action, product, timestamp: Date.now() });
  }
}

// GET /api/products
router.get('/', requireAuth, async (req, res) => {
  try {
    const { search } = req.query;
    let sql = 'SELECT * FROM products';
    let params = [];
    if (search) {
      sql += ' WHERE name LIKE ? OR qr_code LIKE ?';
      params = [`%${search}%`, `%${search}%`];
    }
    sql += ' ORDER BY name ASC';
    const products = await query(sql, params);
    res.json(products);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

// Shared handler for QR / barcode lookup
async function getProductByQr(req, res) {
  try {
    const product = await queryOne('SELECT * FROM products WHERE qr_code = ?', [req.params.qrCode]);
    if (!product) return res.status(404).json({ message: 'Produk tidak ditemukan' });
    res.json(product);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
}

// GET /api/products/qr/:qrCode & /api/products/by-qr/:qrCode
router.get('/qr/:qrCode', requireAuthOrScannerPin, getProductByQr);
router.get('/by-qr/:qrCode', requireAuthOrScannerPin, getProductByQr);

// GET /api/products/lookup/:code (Auto-lookup product name from public barcode catalogs)
router.get('/lookup/:code', requireAuthOrScannerPin, async (req, res) => {
  try {
    const result = await lookupExternalBarcode(req.params.code);
    res.json(result);
  } catch {
    res.json({ found: false, name: '', source: '' });
  }
});

// POST /api/products (Admin or paired HP Scanner)
// If qr_code already exists, updates the existing product and replaces its selling_price.
router.post('/', requireAdminOrScannerPin, async (req, res) => {
  const { qr_code, name, selling_price, stock, stock_mode } = req.body;
  const cleanQr = qr_code != null ? String(qr_code).trim() : '';
  const cleanName = name != null ? String(name).trim() : '';

  if (!cleanQr || selling_price == null || selling_price === '') {
    return res.status(400).json({ message: 'QR Code dan harga jual wajib diisi' });
  }

  const parsedPrice = Number(selling_price);
  if (isNaN(parsedPrice) || parsedPrice < 0) {
    return res.status(400).json({ message: 'Harga jual tidak valid' });
  }

  try {
    const existing = await queryOne('SELECT * FROM products WHERE qr_code = ?', [cleanQr]);

    if (existing) {
      const nextName = cleanName || existing.name;
      const hasStockInput = stock !== undefined && stock !== null && stock !== '';
      const parsedStock = hasStockInput ? parseInt(stock, 10) : 0;

      let nextStock = existing.stock;
      if (hasStockInput && !isNaN(parsedStock)) {
        if (stock_mode === 'set') {
          nextStock = Math.max(0, parsedStock);
        } else {
          // Default on duplicate QR input: keep existing stock and add any positive incoming stock
          nextStock = Math.max(0, Number(existing.stock || 0) + Math.max(0, parsedStock));
        }
      }

      await query(
        'UPDATE products SET name=?, selling_price=?, stock=? WHERE id=?',
        [nextName, parsedPrice, nextStock, existing.id]
      );
      const updated = await queryOne('SELECT * FROM products WHERE id = ?', [existing.id]);
      emitProductsUpdated(req, 'update', updated);
      return res.status(200).json({ ...updated, replaced: true });
    }

    if (!cleanName) {
      return res.status(400).json({ message: 'Nama produk wajib diisi untuk barang baru' });
    }

    const parsedStock = parseInt(stock || 0, 10);
    const result = await query(
      'INSERT INTO products (qr_code, name, selling_price, stock) VALUES (?, ?, ?, ?)',
      [cleanQr, cleanName, parsedPrice, isNaN(parsedStock) || parsedStock < 0 ? 0 : parsedStock]
    );
    const product = await queryOne('SELECT * FROM products WHERE id = ?', [result.insertId]);
    emitProductsUpdated(req, 'create', product);
    res.status(201).json(product);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

// PUT /api/products/:id (Admin or paired HP Scanner)
router.put('/:id', requireAdminOrScannerPin, async (req, res) => {
  try {
    const existing = await queryOne('SELECT * FROM products WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ message: 'Produk tidak ditemukan' });

    const { qr_code, name, selling_price, stock } = req.body;
    const nextQr = qr_code != null ? String(qr_code).trim() : existing.qr_code;
    const nextName = name != null ? String(name).trim() : existing.name;
    const nextPrice = selling_price != null && selling_price !== '' ? Number(selling_price) : existing.selling_price;
    const nextStock = stock != null && stock !== '' ? parseInt(stock, 10) : existing.stock;

    await query(
      'UPDATE products SET qr_code=?, name=?, selling_price=?, stock=? WHERE id=?',
      [nextQr, nextName, nextPrice, isNaN(nextStock) ? existing.stock : nextStock, req.params.id]
    );
    const product = await queryOne('SELECT * FROM products WHERE id = ?', [req.params.id]);
    emitProductsUpdated(req, 'update', product);
    res.json(product);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'QR Code sudah digunakan produk lain' });
    res.status(500).json({ message: e.message });
  }
});

// DELETE /api/products/:id (Admin only)
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    await query('DELETE FROM products WHERE id = ?', [req.params.id]);
    emitProductsUpdated(req, 'delete', { id: Number(req.params.id) });
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

module.exports = router;
