import React, { useState, useEffect, useRef } from 'react';
import { productsAPI } from '../api';
import { useScanner } from '../contexts/ScannerContext';
import { formatRupiah, parseScannedPayload } from '../utils';
import { QRCodeCanvas } from 'qrcode.react';
import toast from 'react-hot-toast';
import { Plus, Edit2, Trash2, QrCode, Search, Scan, Package, X, Printer } from 'lucide-react';
import QrisSettings from '../components/QrisSettings';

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
      ? { ...product }
      : {
          qr_code: qrPrefill || '',
          name: namePrefill || '',
          selling_price: pricePrefill || '',
          stock: stockPrefill !== '' ? stockPrefill : 0,
        }
  );
  const [matchedExisting, setMatchedExisting] = useState(null);
  const [stockMode, setStockMode] = useState('add'); // 'add' | 'set' when replacing existing QR
  const [lookupSource, setLookupSource] = useState(namePrefill ? 'Data QR Code' : '');
  const [lookingUp, setLookingUp] = useState(false);
  const [loading, setLoading] = useState(false);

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

    const localMatch = existingProducts.find((p) => p.qr_code === code);
    if (localMatch) {
      setMatchedExisting(localMatch);
      setLookupSource('');
      setForm((f) => (!f.name.trim() ? { ...f, name: localMatch.name } : f));
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const found = await productsAPI.byQr(code);
        if (!cancelled && found) {
          setMatchedExisting(found);
          setLookupSource('');
          setForm((f) => (!f.name.trim() ? { ...f, name: found.name } : f));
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

  const handleSubmit = async (e) => {
    e.preventDefault();
    const effectiveName = form.name?.trim() || matchedExisting?.name || '';
    if (!form.qr_code?.trim() || !effectiveName || form.selling_price === '' || form.selling_price == null) {
      return toast.error('QR Code, nama, dan harga jual wajib diisi');
    }
    setLoading(true);
    try {
      if (product) {
        await productsAPI.update(product.id, form);
        toast.success('Produk diperbarui');
      } else {
        const payload = {
          ...form,
          name: effectiveName,
          ...(matchedExisting ? { stock_mode: stockMode } : {}),
        };
        const saved = await productsAPI.create(payload);
        if (saved?.replaced) {
          toast.success(`Harga "${saved.name}" diperbarui menjadi ${formatRupiah(saved.selling_price)}`);
        } else {
          toast.success('Produk ditambahkan');
        }
      }
      onSave();
      onClose();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-box">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-lg font-bold">
            {product ? 'Edit Produk' : matchedExisting ? 'Update Harga & Stok Produk' : 'Tambah Produk'}
          </h3>
          <button onClick={onClose}><X size={20} /></button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="text-sm font-medium text-gray-700 mb-1 block">QR Code / Barcode</label>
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

          {matchedExisting && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 space-y-1">
              <p className="font-bold">Kode QR/Barcode sudah terdaftar di database</p>
              <p>
                Produk: <strong>{matchedExisting.name}</strong> · Harga lama:{' '}
                <strong>{formatRupiah(matchedExisting.selling_price)}</strong> · Stok saat ini:{' '}
                <strong>{matchedExisting.stock}</strong>
              </p>
              <p className="text-amber-800">
                Harga lama akan otomatis <strong>diganti (replace)</strong> dengan harga jual baru yang Anda masukkan.
              </p>
            </div>
          )}

          <div>
            <label className="text-sm font-medium text-gray-700 mb-1 block">Nama Produk</label>
            <input className="input-field" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="Nama produk" required autoFocus={!qrPrefill} />
          </div>
          <div>
            <label className="text-sm font-medium text-gray-700 mb-1 block">
              {matchedExisting ? 'Harga Jual Baru (Rp)' : 'Harga Jual (Rp)'}
            </label>
            <input className="input-field" type="number" min="0" value={form.selling_price} onChange={e => setForm(f => ({ ...f, selling_price: e.target.value }))} placeholder="0" required />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-sm font-medium text-gray-700">
                {matchedExisting ? (stockMode === 'add' ? 'Tambah Stok Masuk' : 'Set Total Stok Baru') : 'Stok'}
              </label>
              {matchedExisting && (
                <button
                  type="button"
                  onClick={() => setStockMode((m) => (m === 'add' ? 'set' : 'add'))}
                  className="text-xs text-blue-600 hover:underline font-medium"
                >
                  {stockMode === 'add' ? 'Ubah ke Set Total Stok' : 'Ubah ke Tambah Stok'}
                </button>
              )}
            </div>
            <input className="input-field" type="number" min="0" value={form.stock} onChange={e => setForm(f => ({ ...f, stock: e.target.value }))} placeholder="0" />
            {matchedExisting && (
              <p className="text-xs text-gray-500 mt-1">
                Stok akhir setelah simpan:{' '}
                <strong>
                  {stockMode === 'add'
                    ? Number(matchedExisting.stock || 0) + Math.max(0, parseInt(form.stock || 0, 10) || 0)
                    : Math.max(0, parseInt(form.stock || 0, 10) || 0)}
                </strong>
              </p>
            )}
          </div>
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose} className="btn-secondary flex-1">Batal</button>
            <button type="submit" disabled={loading} className="btn-primary flex-1">
              {loading ? 'Menyimpan...' : matchedExisting ? 'Replace Harga & Simpan' : 'Simpan'}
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
                    <td className="px-4 py-3 font-medium">{p.name}</td>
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
