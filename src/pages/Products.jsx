import React, { useState, useEffect, useRef } from 'react';
import { productsAPI } from '../api';
import { useScanner } from '../contexts/ScannerContext';
import { formatRupiah, parseScannedPayload } from '../utils';
import { QRCodeCanvas } from 'qrcode.react';
import toast from 'react-hot-toast';
import { Plus, Edit2, Trash2, QrCode, Search, Scan, Package, X, Printer, AlertTriangle, Box, Layers } from 'lucide-react';
import QrisSettings from '../components/QrisSettings';

function formatTierRowsFromProduct(product) {
  if (!product || !Array.isArray(product.price_tiers)) return [];
  return product.price_tiers.map((t) => ({
    tier_label: t.tier_label || '',
    min_qty: t.min_qty != null ? String(t.min_qty) : '',
    bundle_price: t.bundle_price != null ? String(t.bundle_price) : '',
  }));
}

function ProductModal({
  product,
  qrPrefill,
  namePrefill = '',
  pricePrefill = '',
  stockPrefill = '',
  existingProducts = [],
  onSave,
  onClose,
}) {
  const [form, setForm] = useState(
    product
      ? {
          ...product,
          pcs_per_box: product.pcs_per_box != null ? String(product.pcs_per_box) : '',
          box_price: product.box_price != null ? String(product.box_price) : '',
        }
      : {
          qr_code: qrPrefill || '',
          name: namePrefill || '',
          selling_price: pricePrefill || '',
          stock: stockPrefill !== '' ? stockPrefill : 0,
          pcs_per_box: '',
          box_price: '',
        }
  );
  const [priceTiers, setPriceTiers] = useState(() => formatTierRowsFromProduct(product));
  const [matchedExisting, setMatchedExisting] = useState(null);
  const [stockMode, setStockMode] = useState('add'); // 'add' | 'set' when replacing existing QR
  const [lookupSource, setLookupSource] = useState(namePrefill ? 'Data QR Code' : '');
  const [lookingUp, setLookingUp] = useState(false);
  const [loading, setLoading] = useState(false);

  const unitPriceNum = Number(form.selling_price) || 0;

  const runBarcodeLookup = async (code, force = false) => {
    const clean = String(code || '').trim();
    if (!/^\d{8,14}$/.test(clean)) return;
    setLookingUp(true);
    try {
      const res = await productsAPI.lookupBarcode(clean);
      if (res?.found && res.name) {
        setForm((f) => (force || !f.name.trim() ? { ...f, name: res.name } : f));
        setLookupSource(res.source || 'Katalog Barcode');
      } else if (force) {
        toast('Nama produk tidak ditemukan di katalog online', { icon: 'ℹ️' });
      }
    } catch {} finally {
      setLookingUp(false);
    }
  };

  // Detect if typed QR/barcode already exists in DB (or auto-lookup name for new barcodes)
  useEffect(() => {
    if (product) return;
    const code = String(form.qr_code || '').trim();
    if (!code) {
      setMatchedExisting(null);
      setLookupSource('');
      return;
    }

    const applyExisting = (found) => {
      setMatchedExisting(found);
      setLookupSource('');
      setForm((f) => ({
        ...f,
        name: !f.name.trim() ? found.name : f.name,
        pcs_per_box: f.pcs_per_box === '' && found.pcs_per_box != null ? String(found.pcs_per_box) : f.pcs_per_box,
        box_price: f.box_price === '' && found.box_price != null ? String(found.box_price) : f.box_price,
      }));
      setPriceTiers((prev) => (prev.length === 0 ? formatTierRowsFromProduct(found) : prev));
    };

    const localMatch = existingProducts.find((p) => p.qr_code === code);
    if (localMatch) {
      applyExisting(localMatch);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const found = await productsAPI.byQr(code);
        if (!cancelled && found) {
          applyExisting(found);
        }
      } catch {
        if (!cancelled) {
          setMatchedExisting(null);
          if (/^\d{8,14}$/.test(code) && !form.name.trim()) {
            runBarcodeLookup(code, false);
          }
        }
      }
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [form.qr_code, product, existingProducts]); // eslint-disable-line react-hooks/exhaustive-deps

  const addTierRow = () => {
    setPriceTiers((prev) => [...prev, { tier_label: '', min_qty: '', bundle_price: '' }]);
  };

  const updateTierRow = (idx, key, val) => {
    setPriceTiers((prev) => prev.map((row, i) => (i === idx ? { ...row, [key]: val } : row)));
  };

  const removeTierRow = (idx) => {
    setPriceTiers((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const effectiveName = form.name?.trim() || matchedExisting?.name || '';
    if (!form.qr_code?.trim() || !effectiveName || form.selling_price === '' || form.selling_price == null) {
      return toast.error('QR Code, nama, dan harga satuan wajib diisi');
    }

    // Validate optional box/dus fields
    const hasPcsBox = String(form.pcs_per_box ?? '').trim() !== '';
    const hasBoxPrice = String(form.box_price ?? '').trim() !== '';
    if (hasPcsBox !== hasBoxPrice) {
      return toast.error('Isi 1 Dus (pcs) dan Harga Jual 1 Dus harus diisi keduanya atau dikosongkan keduanya');
    }
    let pcsPerBoxPayload = null;
    let boxPricePayload = null;
    if (hasPcsBox && hasBoxPrice) {
      pcsPerBoxPayload = parseInt(form.pcs_per_box, 10);
      boxPricePayload = Number(form.box_price);
      if (!Number.isInteger(pcsPerBoxPayload) || pcsPerBoxPayload < 2) {
        return toast.error('Isi 1 Dus minimal 2 pcs');
      }
      if (!Number.isFinite(boxPricePayload) || boxPricePayload <= 0) {
        return toast.error('Harga jual 1 Dus harus lebih dari 0');
      }
    }

    // Validate optional package tiers
    const seenMinQty = new Set();
    const cleanedTiers = [];
    for (let i = 0; i < priceTiers.length; i++) {
      const row = priceTiers[i];
      const emptyQty = String(row.min_qty ?? '').trim() === '';
      const emptyPrice = String(row.bundle_price ?? '').trim() === '';
      const emptyLabel = String(row.tier_label ?? '').trim() === '';
      if (emptyQty && emptyPrice && emptyLabel) continue;

      const minQty = parseInt(row.min_qty, 10);
      const bundlePrice = Number(row.bundle_price);
      if (!Number.isInteger(minQty) || minQty < 2) {
        return toast.error(`Paket baris #${i + 1}: isi/kelipatan minimal 2 pcs`);
      }
      if (!Number.isFinite(bundlePrice) || bundlePrice <= 0) {
        return toast.error(`Paket baris #${i + 1}: harga total paket harus lebih dari 0`);
      }
      if (seenMinQty.has(minQty)) {
        return toast.error(`Duplikat kelipatan paket: ${minQty} pcs tidak boleh sama`);
      }
      seenMinQty.add(minQty);
      cleanedTiers.push({
        tier_label: (row.tier_label || '').trim() || `Paket ${minQty}`,
        min_qty: minQty,
        bundle_price: bundlePrice,
      });
    }

    const payload = {
      qr_code: form.qr_code.trim(),
      name: effectiveName,
      selling_price: Number(form.selling_price),
      stock: form.stock,
      pcs_per_box: pcsPerBoxPayload,
      box_price: boxPricePayload,
      price_tiers: cleanedTiers,
      ...(matchedExisting && !product ? { stock_mode: stockMode } : {}),
    };

    setLoading(true);
    try {
      if (product) {
        await productsAPI.update(product.id, payload);
        toast.success('Produk diperbarui');
      } else {
        const saved = await productsAPI.create(payload);
        if (saved?.replaced) {
          toast.success(`Harga "${saved.name}" diperbarui menjadi ${formatRupiah(saved.selling_price)}`);
        } else {
          toast.success('Produk ditambahkan');
        }
      }
      onSave();
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col p-6">
        <div className="flex justify-between items-center mb-4 shrink-0">
          <div>
            <h3 className="text-lg font-bold">
              {product ? 'Edit Produk' : matchedExisting ? 'Update Harga & Stok Produk' : 'Tambah Produk'}
            </h3>
            <p className="text-xs text-gray-500">Satu QR Code digunakan untuk harga satuan, paket kelipatan, dan per dus</p>
          </div>
          <button type="button" onClick={onClose} className="p-1 hover:bg-gray-100 rounded-lg"><X size={20} /></button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          <div className="overflow-y-auto pr-1 space-y-4 flex-1">
            {/* Shared Identity: QR Code + Product Name */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-gray-50 border border-gray-200 rounded-xl p-3">
              <div>
                <label className="text-sm font-medium text-gray-700 mb-1 block">QR Code / Barcode (Tunggal)</label>
                <div className="flex gap-2">
                  <input className="input-field font-mono flex-1" value={form.qr_code} onChange={e => setForm(f => ({ ...f, qr_code: e.target.value }))} placeholder="Kode unik produk" required />
                  {!product && !matchedExisting && /^\d{8,14}$/.test(String(form.qr_code || '').trim()) && (
                    <button
                      type="button"
                      onClick={() => runBarcodeLookup(form.qr_code, true)}
                      disabled={lookingUp}
                      className="btn-secondary text-xs px-3 shrink-0"
                    >
                      {lookingUp ? 'Mencari...' : 'Cari Nama'}
                    </button>
                  )}
                </div>
                {lookupSource && !matchedExisting && (
                  <p className="text-xs text-blue-600 mt-1">
                    Nama otomatis ditemukan dari <strong>{lookupSource}</strong>
                  </p>
                )}
              </div>

              <div>
                <label className="text-sm font-medium text-gray-700 mb-1 block">Nama Produk</label>
                <input className="input-field" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="Nama produk" required autoFocus={!qrPrefill} />
              </div>
            </div>

            {matchedExisting && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 space-y-1">
                <p className="font-bold">Kode QR/Barcode sudah terdaftar di database</p>
                <p>
                  Produk: <strong>{matchedExisting.name}</strong> · Harga lama:{' '}
                  <strong>{formatRupiah(matchedExisting.selling_price)}</strong> · Stok saat ini:{' '}
                  <strong>{matchedExisting.stock} pcs</strong>
                </p>
                <p className="text-amber-800">
                  Harga lama akan otomatis <strong>diganti (replace)</strong> dengan harga jual baru yang Anda masukkan.
                </p>
              </div>
            )}

            {/* 3 Pricing Columns */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Column 1: Harga Satuan (Wajib) */}
              <div className="border-2 border-blue-200 bg-blue-50/40 rounded-xl p-4 space-y-3">
                <div className="flex items-center gap-2 border-b border-blue-200 pb-2">
                  <Package size={16} className="text-blue-600" />
                  <h4 className="font-bold text-sm text-blue-900">1. Harga Satuan (Wajib)</h4>
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-700 mb-1 block">
                    {matchedExisting ? 'Harga Jual Baru / 1 pcs (Rp)' : 'Harga Normal / 1 pcs (Rp)'}
                  </label>
                  <input
                    className="input-field"
                    type="number"
                    min="0"
                    value={form.selling_price}
                    onChange={e => setForm(f => ({ ...f, selling_price: e.target.value }))}
                    placeholder="Contoh: 3500"
                    required
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-gray-700">
                      {matchedExisting ? (stockMode === 'add' ? 'Tambah Stok (pcs)' : 'Set Total Stok (pcs)') : 'Stok Awal (pcs)'}
                    </label>
                    {matchedExisting && (
                      <button
                        type="button"
                        onClick={() => setStockMode((m) => (m === 'add' ? 'set' : 'add'))}
                        className="text-[11px] text-blue-600 hover:underline font-medium"
                      >
                        {stockMode === 'add' ? 'Set Total' : 'Tambah'}
                      </button>
                    )}
                  </div>
                  <input
                    className="input-field"
                    type="number"
                    min="0"
                    value={form.stock}
                    onChange={e => setForm(f => ({ ...f, stock: e.target.value }))}
                    placeholder="0"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">
                    Stok selalu dicatat dalam satuan <strong>pcs</strong>.
                    {matchedExisting && (
                      <>
                        {' '}Akhir:{' '}
                        <strong>
                          {stockMode === 'add'
                            ? Number(matchedExisting.stock || 0) + Math.max(0, parseInt(form.stock || 0, 10) || 0)
                            : Math.max(0, parseInt(form.stock || 0, 10) || 0)}{' '}
                          pcs
                        </strong>
                      </>
                    )}
                  </p>
                </div>
              </div>

              {/* Column 2: Harga Paket / Kelipatan (Opsional) */}
              <div className="border border-purple-200 bg-purple-50/30 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-purple-200 pb-2">
                  <div className="flex items-center gap-2">
                    <Layers size={16} className="text-purple-600" />
                    <h4 className="font-bold text-sm text-purple-900">2. Harga Paket (Opsional)</h4>
                  </div>
                  <button
                    type="button"
                    onClick={addTierRow}
                    className="text-xs font-semibold text-purple-700 hover:bg-purple-100 px-2 py-1 rounded-lg flex items-center gap-1"
                  >
                    <Plus size={13} /> Tambah Paket
                  </button>
                </div>

                {priceTiers.length === 0 ? (
                  <p className="text-xs text-gray-500 py-4 text-center">
                    Belum ada paket kelipatan. Klik <strong>+ Tambah Paket</strong> untuk harga grosir (misal: Paket 3 = Rp10.000).
                  </p>
                ) : (
                  <div className="space-y-2.5 max-h-56 overflow-y-auto pr-0.5">
                    {priceTiers.map((row, idx) => {
                      const mq = parseInt(row.min_qty, 10);
                      const bp = Number(row.bundle_price);
                      const notCheaper =
                        unitPriceNum > 0 &&
                        Number.isInteger(mq) &&
                        mq >= 2 &&
                        Number.isFinite(bp) &&
                        bp > 0 &&
                        bp / mq >= unitPriceNum;
                      return (
                        <div key={idx} className="bg-white border border-purple-200 rounded-lg p-2.5 space-y-2">
                          <div className="flex items-center gap-2">
                            <input
                              className="input-field py-1.5 text-xs flex-1"
                              placeholder="Nama Paket (mis: Paket 3)"
                              value={row.tier_label}
                              onChange={e => updateTierRow(idx, 'tier_label', e.target.value)}
                            />
                            <button
                              type="button"
                              onClick={() => removeTierRow(idx)}
                              className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg shrink-0"
                              title="Hapus paket"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="text-[10px] text-gray-500 block">Isi (pcs)</label>
                              <input
                                className="input-field py-1.5 text-xs"
                                type="number"
                                min="2"
                                placeholder="3"
                                value={row.min_qty}
                                onChange={e => updateTierRow(idx, 'min_qty', e.target.value)}
                              />
                            </div>
                            <div>
                              <label className="text-[10px] text-gray-500 block">Total Paket (Rp)</label>
                              <input
                                className="input-field py-1.5 text-xs"
                                type="number"
                                min="1"
                                placeholder="10000"
                                value={row.bundle_price}
                                onChange={e => updateTierRow(idx, 'bundle_price', e.target.value)}
                              />
                            </div>
                          </div>
                          {notCheaper && (
                            <p className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1 flex items-center gap-1">
                              <AlertTriangle size={12} className="shrink-0" />
                              Per pcs ({formatRupiah(bp / mq)}) ≥ harga satuan ({formatRupiah(unitPriceNum)})
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Column 3: Harga Per Dus (Opsional) */}
              <div className="border border-emerald-200 bg-emerald-50/30 rounded-xl p-4 space-y-3">
                <div className="flex items-center gap-2 border-b border-emerald-200 pb-2">
                  <Box size={16} className="text-emerald-600" />
                  <h4 className="font-bold text-sm text-emerald-900">3. Harga Per Dus (Opsional)</h4>
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-700 mb-1 block">Isi 1 Dus (pcs)</label>
                  <input
                    className="input-field"
                    type="number"
                    min="2"
                    value={form.pcs_per_box}
                    onChange={e => setForm(f => ({ ...f, pcs_per_box: e.target.value }))}
                    placeholder="Contoh: 40"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-700 mb-1 block">Harga Jual 1 Dus (Rp)</label>
                  <input
                    className="input-field"
                    type="number"
                    min="1"
                    value={form.box_price}
                    onChange={e => setForm(f => ({ ...f, box_price: e.target.value }))}
                    placeholder="Contoh: 120000"
                  />
                </div>
                {Number(form.pcs_per_box) >= 2 && Number(form.box_price) > 0 && unitPriceNum > 0 && (
                  <div className="text-[11px] bg-white border border-emerald-200 rounded-lg p-2 text-emerald-800">
                    Setara <strong>{formatRupiah(Number(form.box_price) / Number(form.pcs_per_box))}</strong> / pcs
                    {Number(form.box_price) < unitPriceNum * Number(form.pcs_per_box) && (
                      <span className="block text-emerald-700 font-semibold mt-0.5">
                        Hemat {formatRupiah(unitPriceNum * Number(form.pcs_per_box) - Number(form.box_price))} / dus
                      </span>
                    )}
                  </div>
                )}
                <p className="text-[11px] text-gray-500">
                  Tidak wajib diisi. Jika diisi salah satu, harap lengkapi keduanya.
                </p>
              </div>
            </div>
          </div>

          <div className="flex gap-3 pt-4 mt-4 border-t border-gray-200 shrink-0">
            <button type="button" onClick={onClose} className="btn-secondary flex-1">Batal</button>
            <button type="submit" disabled={loading} className="btn-primary flex-1">
              {loading ? 'Menyimpan...' : matchedExisting && !product ? 'Replace Harga & Simpan' : 'Simpan Produk'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function QrPrintModal({ product, onClose }) {
  const printRef = useRef();

  const handlePrint = () => {
    const content = printRef.current.innerHTML;
    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8">
<style>
  body{margin:0;font-family:'Segoe UI',sans-serif;}
  .sticker{display:inline-block;border:2px dashed #ccc;border-radius:8px;padding:12px 16px;text-align:center;margin:4px;page-break-inside:avoid;}
  .product-name{font-size:11px;font-weight:bold;margin:6px 0 2px;max-width:120px;word-break:break-word;}
  .product-price{font-size:12px;color:#1d4ed8;font-weight:bold;}
  @media print{body{margin:5mm;} .no-print{display:none;}}
</style>
</head><body>${content}</body></html>`;
    if (window.electronAPI) {
      window.electronAPI.printReceipt(html);
    } else {
      const w = window.open('', '_blank');
      w.document.write(html);
      w.document.close();
      w.print();
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-box max-w-sm text-center">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-lg font-bold">Stiker QR Produk</h3>
          <button onClick={onClose}><X size={20} /></button>
        </div>
        <div ref={printRef}>
          <div className="sticker border-2 border-dashed border-gray-300 rounded-xl p-4 inline-block">
            <QRCodeCanvas value={product.qr_code} size={120} level="M" />
            <p className="product-name text-sm font-bold mt-2 max-w-32 mx-auto">{product.name}</p>
            <p className="product-price text-blue-700 font-bold">{formatRupiah(product.selling_price)}</p>
          </div>
        </div>
        <div className="flex gap-3 mt-4">
          <button onClick={onClose} className="btn-secondary flex-1">Tutup</button>
          <button onClick={handlePrint} className="btn-primary flex-1 flex items-center justify-center gap-2">
            <Printer size={16} /> Print Stiker
          </button>
        </div>
      </div>
    </div>
  );
}

export default function Products() {
  const { socket } = useScanner();
  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null); // null | 'add' | {product}
  const [qrPrint, setQrPrint] = useState(null);
  const [scanBuffer, setScanBuffer] = useState('');
  const [scanning, setScanning] = useState(false);
  const scanRef = useRef();
  const searchValRef = useRef('');
  searchValRef.current = search;

  const load = async (s = '') => {
    setLoading(true);
    try {
      const data = await productsAPI.list(s);
      setProducts(data);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    const timer = setTimeout(() => load(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  // Auto-refresh product table when phone scanner adds or updates products
  useEffect(() => {
    if (!socket) return;
    const handleProductsUpdated = () => {
      load(searchValRef.current);
    };
    socket.on('products-updated', handleProductsUpdated);
    return () => {
      socket.off('products-updated', handleProductsUpdated);
    };
  }, [socket]);

  const handleDelete = async (id, name) => {
    if (!confirm(`Hapus produk "${name}"?`)) return;
    try {
      await productsAPI.delete(id);
      toast.success('Produk dihapus');
      load(search);
    } catch (e) {
      toast.error(e.message);
    }
  };

  // Scan to find or register product
  const handleScanKey = async (e) => {
    if (e.key === 'Enter') {
      const raw = scanBuffer.trim();
      setScanBuffer('');
      setScanning(false);
      if (!raw) return;
      const parsed = parseScannedPayload(raw);
      const code = parsed.code;
      if (!code) return;
      try {
        const product = await productsAPI.byQr(code);
        setModal({ type: 'edit', product });
      } catch {
        setModal({
          type: 'add',
          qrPrefill: code,
          namePrefill: parsed.name,
          pricePrefill: parsed.selling_price,
          stockPrefill: parsed.stock,
        });
      }
    } else if (e.key.length === 1) {
      setScanBuffer(prev => prev + e.key);
    }
  };

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Manajemen Produk</h1>
          <p className="text-gray-500 text-sm">{products.length} produk terdaftar</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => { setScanning(true); setTimeout(() => scanRef.current?.focus(), 100); }}
            className="btn-warning flex items-center gap-2"
          >
            <Scan size={18} /> Scan QR Masuk
          </button>
          <button onClick={() => setModal({ type: 'add' })} className="btn-primary flex items-center gap-2">
            <Plus size={18} /> Tambah Produk
          </button>
        </div>
      </div>

      {/* QRIS Settings */}
      <div className="mb-6">
        <QrisSettings />
      </div>

      {/* Scanner input */}
      {scanning && (
        <div className="card mb-4 py-3">
          <label className="text-sm font-semibold text-gray-600 mb-1 flex items-center gap-1">
            <Scan size={16} className="text-blue-500" /> Scan QR Barang (tekan Esc untuk batal)
          </label>
          <input
            ref={scanRef}
            type="text"
            className="input-field font-mono"
            placeholder="Arahkan scanner..."
            value={scanBuffer}
            onChange={e => setScanBuffer(e.target.value)}
            onKeyDown={handleScanKey}
            onBlur={() => { setScanBuffer(''); setScanning(false); }}
            onKeyUp={e => { if (e.key === 'Escape') { setScanBuffer(''); setScanning(false); } }}
            autoFocus
          />
        </div>
      )}

      {/* Search */}
      <div className="card mb-4 py-3">
        <div className="relative">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            className="input-field pl-10"
            placeholder="Cari nama atau QR code..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
      </div>

      {/* Table */}
      <div className="card overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Produk</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">QR Code</th>
                <th className="px-4 py-3 text-right font-semibold text-gray-600">Harga Jual</th>
                <th className="px-4 py-3 text-right font-semibold text-gray-600">Stok</th>
                <th className="px-4 py-3 text-center font-semibold text-gray-600">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={5} className="text-center py-12 text-gray-400">Memuat data...</td></tr>
              ) : products.length === 0 ? (
                <tr><td colSpan={5} className="text-center py-12 text-gray-400">
                  <Package size={40} className="mx-auto mb-2 opacity-30" />
                  <p>Belum ada produk</p>
                </td></tr>
              ) : (
                products.map(p => (
                  <tr key={p.id} className="border-b border-gray-100 hover:bg-gray-50">
                    <td className="px-4 py-3 font-medium">
                      <div>{p.name}</div>
                      {((Array.isArray(p.price_tiers) && p.price_tiers.length > 0) || (Number(p.pcs_per_box) >= 2 && Number(p.box_price) > 0)) && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {(p.price_tiers || []).map((t) => (
                            <span
                              key={`${p.id}-${t.min_qty}`}
                              className="inline-flex items-center px-1.5 py-0.5 rounded bg-purple-50 border border-purple-200 text-purple-700 text-[10px] font-semibold"
                            >
                              {t.tier_label || `Pkt ${t.min_qty}`}: {formatRupiah(t.bundle_price)}
                            </span>
                          ))}
                          {Number(p.pcs_per_box) >= 2 && Number(p.box_price) > 0 && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-semibold">
                              Dus ({p.pcs_per_box}): {formatRupiah(p.box_price)}
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-gray-500">{p.qr_code}</td>
                    <td className="px-4 py-3 text-right font-semibold text-blue-700">{formatRupiah(p.selling_price)}</td>
                    <td className="px-4 py-3 text-right">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${p.stock > 0 ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                        {p.stock}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-center gap-2">
                        <button onClick={() => setQrPrint(p)} className="p-1.5 text-purple-600 hover:bg-purple-50 rounded-lg" title="Cetak QR">
                          <QrCode size={16} />
                        </button>
                        <button onClick={() => setModal({ type: 'edit', product: p })} className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg" title="Edit">
                          <Edit2 size={16} />
                        </button>
                        <button onClick={() => handleDelete(p.id, p.name)} className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg" title="Hapus">
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modals */}
      {modal?.type === 'add' && (
        <ProductModal
          qrPrefill={modal.qrPrefill}
          namePrefill={modal.namePrefill}
          pricePrefill={modal.pricePrefill}
          stockPrefill={modal.stockPrefill}
          existingProducts={products}
          onSave={() => load(search)}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'edit' && (
        <ProductModal product={modal.product} existingProducts={products} onSave={() => load(search)} onClose={() => setModal(null)} />
      )}
      {qrPrint && (
        <QrPrintModal product={qrPrint} onClose={() => setQrPrint(null)} />
      )}
    </div>
  );
}
