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

async function attachPriceTiers(products) {
  if (!Array.isArray(products) || products.length === 0) return [];
  const ids = products.map((p) => p.id).filter((id) => id != null);
  if (ids.length === 0) return products.map((p) => ({ ...p, price_tiers: [] }));

  const placeholders = ids.map(() => '?').join(',');
  const tiers = await query(
    `SELECT id, product_id, tier_label, min_qty, bundle_price FROM product_price_tiers WHERE product_id IN (${placeholders}) ORDER BY min_qty DESC`,
    ids
  );

  const map = new Map();
  for (const t of tiers) {
    const arr = map.get(t.product_id) || [];
    arr.push({
      id: t.id,
      product_id: t.product_id,
      tier_label: t.tier_label,
      min_qty: Number(t.min_qty),
      bundle_price: Number(t.bundle_price),
    });
    map.set(t.product_id, arr);
  }

  return products.map((p) => ({
    ...p,
    pcs_per_box: p.pcs_per_box != null ? Number(p.pcs_per_box) : null,
    box_price: p.box_price != null ? Number(p.box_price) : null,
    price_tiers: map.get(p.id) || [],
  }));
}

async function getProductWithTiers(id) {
  const product = await queryOne('SELECT * FROM products WHERE id = ?', [id]);
  if (!product) return null;
  const [enriched] = await attachPriceTiers([product]);
  return enriched;
}

function normalizeBoxInput(pcsPerBoxRaw, boxPriceRaw) {
  const hasPcs = pcsPerBoxRaw !== undefined && pcsPerBoxRaw !== null && String(pcsPerBoxRaw).trim() !== '';
  const hasPrice = boxPriceRaw !== undefined && boxPriceRaw !== null && String(boxPriceRaw).trim() !== '';

  if (!hasPcs && !hasPrice) {
    return { ok: true, pcsPerBox: null, boxPrice: null };
  }
  if (hasPcs !== hasPrice) {
    return { ok: false, message: 'Isi 1 Dus (pcs) dan Harga Jual 1 Dus harus diisi keduanya atau dikosongkan keduanya' };
  }

  const pcsPerBox = parseInt(pcsPerBoxRaw, 10);
  const boxPrice = Number(boxPriceRaw);

  if (!Number.isInteger(pcsPerBox) || pcsPerBox < 2) {
    return { ok: false, message: 'Isi 1 Dus minimal 2 pcs' };
  }
  if (!Number.isFinite(boxPrice) || boxPrice <= 0) {
    return { ok: false, message: 'Harga jual 1 Dus harus lebih dari 0' };
  }

  return { ok: true, pcsPerBox, boxPrice };
}

function normalizeTiersInput(rawTiers) {
  if (rawTiers === undefined) return { ok: true, shouldUpdate: false, tiers: [] };
  if (rawTiers === null) return { ok: true, shouldUpdate: true, tiers: [] };
  if (!Array.isArray(rawTiers)) {
    return { ok: false, message: 'Format daftar paket tidak valid' };
  }

  const seen = new Set();
  const normalized = [];

  for (let i = 0; i < rawTiers.length; i++) {
    const row = rawTiers[i] || {};
    const minQtyRaw = row.min_qty;
    const priceRaw = row.bundle_price;
    const labelRaw = row.tier_label != null ? String(row.tier_label).trim() : '';

    // Skip completely empty rows
    const emptyQty = minQtyRaw === undefined || minQtyRaw === null || String(minQtyRaw).trim() === '';
    const emptyPrice = priceRaw === undefined || priceRaw === null || String(priceRaw).trim() === '';
    if (emptyQty && emptyPrice && !labelRaw) continue;

    const minQty = parseInt(minQtyRaw, 10);
    const bundlePrice = Number(priceRaw);

    if (!Number.isInteger(minQty) || minQty < 2) {
      return { ok: false, message: `Paket baris #${i + 1}: isi/kelipatan minimal 2 pcs` };
    }
    if (!Number.isFinite(bundlePrice) || bundlePrice <= 0) {
      return { ok: false, message: `Paket baris #${i + 1}: harga total paket harus lebih dari 0` };
    }
    if (seen.has(minQty)) {
      return { ok: false, message: `Duplikat kelipatan paket: ${minQty} pcs tidak boleh sama` };
    }
    seen.add(minQty);

    normalized.push({
      tier_label: (labelRaw || `Paket ${minQty}`).slice(0, 100),
      min_qty: minQty,
      bundle_price: bundlePrice,
    });
  }

  normalized.sort((a, b) => b.min_qty - a.min_qty);
  return { ok: true, shouldUpdate: true, tiers: normalized };
}

async function replaceProductTiers(productId, tiers) {
  await query('DELETE FROM product_price_tiers WHERE product_id = ?', [productId]);
  for (const t of tiers) {
    await query(
      'INSERT INTO product_price_tiers (product_id, tier_label, min_qty, bundle_price) VALUES (?, ?, ?, ?)',
      [productId, t.tier_label, t.min_qty, t.bundle_price]
    );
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
    const enriched = await attachPriceTiers(products);
    res.json(enriched);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

// Shared handler for QR / barcode lookup
async function getProductByQr(req, res) {
  try {
    const product = await queryOne('SELECT * FROM products WHERE qr_code = ?', [req.params.qrCode]);
    if (!product) return res.status(404).json({ message: 'Produk tidak ditemukan' });
    const [enriched] = await attachPriceTiers([product]);
    res.json(enriched);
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
// Optional box/tier fields are only modified when explicitly provided in the payload.
router.post('/', requireAdminOrScannerPin, async (req, res) => {
  const {
    qr_code,
    name,
    selling_price,
    stock,
    stock_mode,
    pcs_per_box,
    box_price,
    price_tiers,
  } = req.body;
  const cleanQr = qr_code != null ? String(qr_code).trim() : '';
  const cleanName = name != null ? String(name).trim() : '';

  if (!cleanQr || selling_price == null || selling_price === '') {
    return res.status(400).json({ message: 'QR Code dan harga jual wajib diisi' });
  }

  const parsedPrice = Number(selling_price);
  if (isNaN(parsedPrice) || parsedPrice < 0) {
    return res.status(400).json({ message: 'Harga jual tidak valid' });
  }

  const hasBoxPayload =
    Object.prototype.hasOwnProperty.call(req.body, 'pcs_per_box') ||
    Object.prototype.hasOwnProperty.call(req.body, 'box_price');

  let boxNorm = { ok: true, pcsPerBox: null, boxPrice: null };
  if (hasBoxPayload) {
    boxNorm = normalizeBoxInput(pcs_per_box, box_price);
    if (!boxNorm.ok) return res.status(400).json({ message: boxNorm.message });
  }

  const tierNorm = normalizeTiersInput(price_tiers);
  if (!tierNorm.ok) return res.status(400).json({ message: tierNorm.message });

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

      const nextPcsPerBox = hasBoxPayload ? boxNorm.pcsPerBox : existing.pcs_per_box;
      const nextBoxPrice = hasBoxPayload ? boxNorm.boxPrice : existing.box_price;

      await query(
        'UPDATE products SET name=?, selling_price=?, stock=?, pcs_per_box=?, box_price=? WHERE id=?',
        [nextName, parsedPrice, nextStock, nextPcsPerBox, nextBoxPrice, existing.id]
      );
      if (tierNorm.shouldUpdate) {
        await replaceProductTiers(existing.id, tierNorm.tiers);
      }
      const updated = await getProductWithTiers(existing.id);
      emitProductsUpdated(req, 'update', updated);
      return res.status(200).json({ ...updated, replaced: true });
    }

    if (!cleanName) {
      return res.status(400).json({ message: 'Nama produk wajib diisi untuk barang baru' });
    }

    const parsedStock = parseInt(stock || 0, 10);
    const result = await query(
      'INSERT INTO products (qr_code, name, selling_price, stock, pcs_per_box, box_price) VALUES (?, ?, ?, ?, ?, ?)',
      [
        cleanQr,
        cleanName,
        parsedPrice,
        isNaN(parsedStock) || parsedStock < 0 ? 0 : parsedStock,
        hasBoxPayload ? boxNorm.pcsPerBox : null,
        hasBoxPayload ? boxNorm.boxPrice : null,
      ]
    );
    if (tierNorm.shouldUpdate && tierNorm.tiers.length > 0) {
      await replaceProductTiers(result.insertId, tierNorm.tiers);
    }
    const product = await getProductWithTiers(result.insertId);
    emitProductsUpdated(req, 'create', product);
    res.status(201).json(product);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Duplikat QR Code atau kelipatan paket' });
    }
    res.status(500).json({ message: e.message });
  }
});

// PUT /api/products/:id (Admin or paired HP Scanner)
router.put('/:id', requireAdminOrScannerPin, async (req, res) => {
  try {
    const existing = await queryOne('SELECT * FROM products WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ message: 'Produk tidak ditemukan' });

    const { qr_code, name, selling_price, stock, pcs_per_box, box_price, price_tiers } = req.body;
    const nextQr = qr_code != null ? String(qr_code).trim() : existing.qr_code;
    const nextName = name != null ? String(name).trim() : existing.name;
    const nextPrice = selling_price != null && selling_price !== '' ? Number(selling_price) : existing.selling_price;
    const nextStock = stock != null && stock !== '' ? parseInt(stock, 10) : existing.stock;

    const hasBoxPayload =
      Object.prototype.hasOwnProperty.call(req.body, 'pcs_per_box') ||
      Object.prototype.hasOwnProperty.call(req.body, 'box_price');

    let nextPcsPerBox = existing.pcs_per_box;
    let nextBoxPrice = existing.box_price;
    if (hasBoxPayload) {
      const boxNorm = normalizeBoxInput(pcs_per_box, box_price);
      if (!boxNorm.ok) return res.status(400).json({ message: boxNorm.message });
      nextPcsPerBox = boxNorm.pcsPerBox;
      nextBoxPrice = boxNorm.boxPrice;
    }

    const tierNorm = normalizeTiersInput(price_tiers);
    if (!tierNorm.ok) return res.status(400).json({ message: tierNorm.message });

    await query(
      'UPDATE products SET qr_code=?, name=?, selling_price=?, stock=?, pcs_per_box=?, box_price=? WHERE id=?',
      [nextQr, nextName, nextPrice, isNaN(nextStock) ? existing.stock : nextStock, nextPcsPerBox, nextBoxPrice, req.params.id]
    );
    if (tierNorm.shouldUpdate) {
      await replaceProductTiers(req.params.id, tierNorm.tiers);
    }
    const product = await getProductWithTiers(req.params.id);
    emitProductsUpdated(req, 'update', product);
    res.json(product);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'QR Code atau kelipatan paket sudah digunakan' });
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
