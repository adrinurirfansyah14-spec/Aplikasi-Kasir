import React, { useState, useEffect, useRef, useCallback } from 'react';
import { productsAPI, transactionsAPI, getBaseUrl } from '../api';
import { useAuth } from '../contexts/AuthContext';
import { useScanner } from '../contexts/ScannerContext';
import { useSettings } from '../contexts/SettingsContext';
import {
  formatRupiah,
  formatDateInput,
  generateReceiptHtml,
  getSavedPrinterName,
  calculateItemPricing,
  hasBoxPricing,
} from '../utils';
import toast from 'react-hot-toast';
import {
  Scan, Search, Trash2, Plus, Minus, ShoppingCart, Pause, Play,
  CreditCard, Banknote, CheckCircle, XCircle, Printer, SkipForward,
  LogOut, AlertTriangle
} from 'lucide-react';

// --- Sub-components ---

function QuantityModal({ product, onConfirm, onClose }) {
  const boxAvailable = hasBoxPricing(product);
  const pcsPerBox = boxAvailable ? Math.floor(Number(product.pcs_per_box)) : 0;
  const boxPrice = boxAvailable ? Number(product.box_price) : 0;
  const tiers = Array.isArray(product?.price_tiers) ? product.price_tiers : [];

  const initialPcs = Math.max(1, parseInt(product?.initialQty, 10) || 1);
  const startInBoxMode =
    boxAvailable && Boolean(product?.initialAsBox) && initialPcs % pcsPerBox === 0;

  const [useBoxMode, setUseBoxMode] = useState(startInBoxMode);
  const [qty, setQty] = useState(
    startInBoxMode ? String(initialPcs / pcsPerBox) : String(initialPcs)
  );
  const inputRef = useRef();
  const mountedAtRef = useRef(Date.now());

  useEffect(() => {
    mountedAtRef.current = Date.now();
    const timer = setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 10);
    return () => clearTimeout(timer);
  }, []);

  const parsedInputQty = Math.max(0, parseInt(qty, 10) || 0);
  const effectiveQtyPcs = useBoxMode ? parsedInputQty * pcsPerBox : parsedInputQty;
  const pricingPreview = calculateItemPricing(effectiveQtyPcs, product);

  const toggleBoxMode = useCallback(() => {
    if (!boxAvailable) return;
    setUseBoxMode((prev) => {
      const next = !prev;
      setQty((currStr) => {
        const curr = Math.max(1, parseInt(currStr, 10) || 1);
        if (next) {
          // Toggling ON: if exact multiple of pcs_per_box, divide; otherwise default to 1 dus
          return curr % pcsPerBox === 0 ? String(curr / pcsPerBox) : '1';
        }
        // Toggling OFF: multiply back by pcs_per_box
        return String(curr * pcsPerBox);
      });
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 10);
      return next;
    });
  }, [boxAvailable, pcsPerBox]);

  const submit = useCallback(() => {
    const n = parseInt(qty, 10);
    if (!n || n < 1) {
      toast.error('Jumlah minimal 1');
      inputRef.current?.focus();
      inputRef.current?.select();
      return;
    }
    const finalPcs = useBoxMode ? n * pcsPerBox : n;
    onConfirm(product, finalPcs, { enteredAsBox: useBoxMode });
  }, [qty, useBoxMode, pcsPerBox, product, onConfirm]);

  const adjustQty = useCallback((delta) => {
    setQty((prev) => {
      const current = parseInt(prev, 10);
      const base = isNaN(current) || current < 1 ? 1 : current;
      return String(Math.max(1, base + delta));
    });
  }, []);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        adjustQty(1);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        adjustQty(-1);
      } else if ((e.key === 'd' || e.key === 'D') && boxAvailable && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        toggleBoxMode();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat || Date.now() - mountedAtRef.current < 150) return;
        submit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [adjustQty, submit, onClose, boxAvailable, toggleBoxMode]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box max-w-md" onClick={e => e.stopPropagation()}>
        <h3 className="text-lg font-bold mb-1">Jumlah Barang</h3>
        <p className="text-gray-700 font-medium text-sm mb-2 truncate">{product.name}</p>

        {/* Unit & Tier Info Pills */}
        <div className="flex flex-wrap gap-1.5 mb-3">
          <span className="text-xs px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-700 font-semibold">
            Satuan: {formatRupiah(product.selling_price)}
          </span>
          {tiers.map((t) => (
            <span
              key={t.min_qty}
              className="text-xs px-2 py-0.5 rounded-full bg-purple-50 border border-purple-200 text-purple-700 font-semibold"
            >
              {t.tier_label || `Pkt ${t.min_qty}`}: {formatRupiah(t.bundle_price)}
            </span>
          ))}
          {boxAvailable && (
            <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 font-semibold">
              Dus ({pcsPerBox}): {formatRupiah(boxPrice)}
            </span>
          )}
        </div>

        {/* Optional Harga Per Dus checkbox */}
        {boxAvailable && (
          <label className="flex items-center gap-2 p-2.5 mb-3 rounded-xl border border-emerald-200 bg-emerald-50 cursor-pointer select-none">
            <input
              type="checkbox"
              className="w-4 h-4 accent-emerald-600"
              checked={useBoxMode}
              onChange={toggleBoxMode}
            />
            <span className="text-xs font-semibold text-emerald-900">
              Harga Per Dus (1 Dus = {pcsPerBox} pcs • {formatRupiah(boxPrice)})
            </span>
            <span className="ml-auto text-[10px] font-mono px-1.5 py-0.5 bg-white border border-emerald-300 rounded text-emerald-700">
              D
            </span>
          </label>
        )}

        <div className="mb-2">
          <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide block text-center mb-1">
            {useBoxMode ? `Jumlah Dus (1 Dus = ${pcsPerBox} pcs)` : 'Jumlah Satuan (pcs)'}
          </label>
          <input
            ref={inputRef}
            type="number"
            min="1"
            className="input-field text-2xl text-center font-bold"
            value={qty}
            onChange={e => setQty(e.target.value)}
          />
        </div>

        {/* Live auto-conversion badge when inputting pcs >= pcs_per_box */}
        {!useBoxMode && boxAvailable && effectiveQtyPcs >= pcsPerBox && (
          <div className="mb-2 text-center">
            <span className="inline-block text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
              Otomatis: {pricingPreview.pricingNote} ({effectiveQtyPcs} pcs)
            </span>
          </div>
        )}

        {/* Live pricing breakdown preview */}
        {effectiveQtyPcs > 0 && (
          <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 mb-3 text-xs space-y-1">
            <div className="flex justify-between items-center">
              <span className="text-gray-600 font-medium">
                {pricingPreview.pricingNote}
                {useBoxMode && <span className="text-gray-400"> ({effectiveQtyPcs} pcs)</span>}
              </span>
              <span className="text-base font-bold text-blue-700">
                {formatRupiah(pricingPreview.finalSubtotal)}
              </span>
            </div>
            {pricingPreview.discountAmount > 0 && (
              <p className="text-emerald-700 font-semibold">
                Hemat {formatRupiah(pricingPreview.discountAmount)} (harga normal {formatRupiah(pricingPreview.normalTotal)})
              </p>
            )}
          </div>
        )}

        <p className="text-[11px] text-gray-400 text-center mb-4">
          ↑/→ (+1) · ↓/← (-1){boxAvailable ? ' · D (Mode Dus)' : ''} · Enter (Simpan) · Esc (Batal)
        </p>
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className="btn-secondary flex-1">
            Batal (Esc)
          </button>
          <button type="button" onClick={submit} className="btn-primary flex-1">
            Simpan (Enter)
          </button>
        </div>
      </div>
    </div>
  );
}

function HoldDrawer({ held, onRestore, onDelete, onClose }) {
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6" onClick={e => e.stopPropagation()}>
        <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
          <Pause size={20} className="text-yellow-600" />
          Keranjang Tertahan ({held.length})
        </h3>
        {held.length === 0 ? (
          <p className="text-gray-500 text-center py-8">Tidak ada keranjang yang ditahan</p>
        ) : (
          <div className="space-y-3 max-h-80 overflow-y-auto">
            {held.map((cart, idx) => (
              <div key={idx} className="border border-gray-200 rounded-xl p-3">
                <div className="flex justify-between items-start mb-2">
                  <div>
                    <p className="font-semibold text-sm">{cart.label || `Pembeli ${idx + 1}`}</p>
                    <p className="text-xs text-gray-500">{cart.items.length} item · {formatRupiah(cart.total)}</p>
                  </div>
                  <button onClick={() => onDelete(idx)} className="text-red-400 hover:text-red-600 p-1">
                    <XCircle size={18} />
                  </button>
                </div>
                <button onClick={() => { onRestore(idx); onClose(); }} className="btn-primary w-full py-1.5 text-sm">
                  <Play size={14} className="inline mr-1" /> Lanjutkan
                </button>
              </div>
            ))}
          </div>
        )}
        <button onClick={onClose} className="btn-secondary w-full mt-4">Tutup (Esc)</button>
      </div>
    </div>
  );
}

function PaymentModal({ cart, total, settings, onConfirm, onClose }) {
  const [method, setMethod] = useState('tunai');
  const [cashReceived, setCashReceived] = useState('');
  const cashInputRef = useRef();
  const mountedAtRef = useRef(Date.now());

  const change = Math.max(0, parseFloat(cashReceived || 0) - total);
  const cashOk = parseFloat(cashReceived || 0) >= total;
  const qrisOk = !!settings?.qris_image_path;
  const qrisSrc = settings?.qris_image_path
    ? `${getBaseUrl() || 'http://127.0.0.1:5000'}${settings.qris_image_path}`
    : '';

  const quickCash = [total, 20000, 50000, 100000, 200000];

  useEffect(() => {
    mountedAtRef.current = Date.now();
  }, []);

  useEffect(() => {
    if (method === 'tunai') {
      const timer = setTimeout(() => {
        cashInputRef.current?.focus();
      }, 20);
      return () => clearTimeout(timer);
    }
  }, [method]);

  const handleConfirm = useCallback(() => {
    if (method === 'tunai') {
      if (!cashOk) {
        toast.error('Uang yang diberikan kurang');
        cashInputRef.current?.focus();
        return;
      }
      onConfirm({ method: 'tunai', cashReceived: parseFloat(cashReceived), change });
    } else {
      if (!qrisOk) return toast.error('Gambar QRIS belum dikonfigurasi. Hubungi Admin.');
      onConfirm({ method: 'qris', cashReceived: total, change: 0 });
    }
  }, [method, cashOk, cashReceived, change, qrisOk, total, onConfirm]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        setMethod((prev) => (prev === 'tunai' ? 'qris' : 'tunai'));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat || Date.now() - mountedAtRef.current < 160) return;
        handleConfirm();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [handleConfirm, onClose]);

  return (
    <div className="modal-overlay">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-xl font-bold">Pembayaran</h3>
          <span className="text-xs text-gray-400">← / → Ganti Metode · Enter Proses</span>
        </div>

        {/* Total */}
        <div className="bg-blue-50 rounded-xl p-4 mb-4 text-center">
          <p className="text-sm text-gray-600">Total Belanja</p>
          <p className="text-3xl font-bold text-blue-700">{formatRupiah(total)}</p>
        </div>

        {/* Method toggle */}
        <div className="flex gap-2 mb-4">
          <button
            type="button"
            onClick={() => setMethod('tunai')}
            className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl font-semibold border-2 transition-all ${
              method === 'tunai'
                ? 'border-blue-600 bg-blue-50 text-blue-700 ring-2 ring-blue-200'
                : 'border-gray-200 text-gray-600 hover:border-gray-300'
            }`}
          >
            <Banknote size={20} /> Tunai
          </button>
          <button
            type="button"
            onClick={() => setMethod('qris')}
            className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl font-semibold border-2 transition-all ${
              method === 'qris'
                ? 'border-green-600 bg-green-50 text-green-700 ring-2 ring-green-200'
                : 'border-gray-200 text-gray-600 hover:border-gray-300'
            }`}
          >
            <CreditCard size={20} /> QRIS
          </button>
        </div>

        {/* Tunai flow */}
        {method === 'tunai' && (
          <div className="space-y-3">
            <div>
              <label className="text-sm font-medium text-gray-700 mb-1 block">Uang Diberikan (Rp)</label>
              <input
                ref={cashInputRef}
                type="number"
                className="input-field text-xl font-bold"
                placeholder="0"
                value={cashReceived}
                onChange={e => setCashReceived(e.target.value)}
                autoFocus
              />
            </div>
            {/* Quick cash */}
            <div className="flex flex-wrap gap-2">
              {quickCash.map(val => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    setCashReceived(String(val));
                    cashInputRef.current?.focus();
                  }}
                  className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 rounded-lg text-sm font-medium"
                >
                  {val === total ? 'Uang Pas' : formatRupiah(val)}
                </button>
              ))}
            </div>
            {cashReceived && (
              <div className={`flex justify-between p-3 rounded-xl font-bold text-lg ${cashOk ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>
                <span>Kembalian:</span>
                <span>{cashOk ? formatRupiah(change) : 'Kurang!'}</span>
              </div>
            )}
          </div>
        )}

        {/* QRIS flow */}
        {method === 'qris' && (
          <div className="text-center">
            {qrisOk ? (
              <div>
                <img
                  src={qrisSrc}
                  alt="QRIS"
                  className="max-h-56 mx-auto rounded-xl border-2 border-gray-200 object-contain mb-3"
                />
                <p className="text-sm text-gray-600 font-medium">Scan QRIS di atas lalu tekan Enter untuk konfirmasi</p>
                <p className="text-xl font-bold text-green-700 mt-1">{formatRupiah(total)}</p>
              </div>
            ) : (
              <div className="py-8 text-red-500">
                <AlertTriangle size={40} className="mx-auto mb-2" />
                <p className="font-semibold">QRIS belum dikonfigurasi</p>
                <p className="text-sm">Hubungi Admin untuk upload gambar QRIS</p>
              </div>
            )}
          </div>
        )}

        <div className="flex gap-3 mt-6">
          <button type="button" onClick={onClose} className="btn-secondary flex-1">Batal (Esc)</button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={method === 'tunai' ? !cashOk : !qrisOk}
            className={`flex-1 font-bold py-3 rounded-xl text-white transition-colors ${
              method === 'qris' ? 'bg-green-600 hover:bg-green-700 disabled:opacity-50' : 'bg-blue-600 hover:bg-blue-700 disabled:opacity-50'
            }`}
          >
            {method === 'qris' ? '✓ Konfirmasi QRIS Selesai' : '✓ Proses Pembayaran'}
          </button>
        </div>
      </div>
    </div>
  );
}

function ReceiptModal({ transaction, onPrint, onSkip, onNewCustomer }) {
  const [done, setDone] = useState(false);
  const nextBtnRef = useRef();
  const promptMountedAtRef = useRef(Date.now());
  const doneMountedAtRef = useRef(0);
  const requireFreshEnterRef = useRef(false);

  useEffect(() => {
    promptMountedAtRef.current = Date.now();
    requireFreshEnterRef.current = false;
  }, [transaction?.id]);

  useEffect(() => {
    if (!done) return;
    doneMountedAtRef.current = Date.now();
    const timer = setTimeout(() => {
      nextBtnRef.current?.focus();
    }, 30);
    return () => clearTimeout(timer);
  }, [done]);

  const triggerPrint = useCallback((fromKeyboard = false) => {
    if (fromKeyboard) requireFreshEnterRef.current = true;
    onPrint();
    setDone(true);
  }, [onPrint]);

  const triggerSkip = useCallback(() => {
    requireFreshEnterRef.current = false;
    onSkip();
    setDone(true);
  }, [onSkip]);

  useEffect(() => {
    const handleKeyUp = (e) => {
      if (e.key === 'Enter') {
        requireFreshEnterRef.current = false;
      }
    };

    const handleKeyDown = (e) => {
      if (!done) {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          if (e.repeat || Date.now() - promptMountedAtRef.current < 160) return;
          triggerPrint(true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          if (e.repeat || Date.now() - promptMountedAtRef.current < 120) return;
          triggerSkip();
        }
      } else {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          if (
            e.repeat ||
            requireFreshEnterRef.current ||
            Date.now() - doneMountedAtRef.current < 160
          ) {
            return;
          }
          onNewCustomer();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
    };
  }, [done, triggerPrint, triggerSkip, onNewCustomer]);

  if (done) {
    return (
      <div className="modal-overlay">
        <div className="modal-box text-center">
          <CheckCircle size={48} className="text-green-500 mx-auto mb-3" />
          <h3 className="text-xl font-bold mb-2">Menyiapkan Pelanggan Selanjutnya</h3>
          <p className="text-sm text-gray-500 mb-5">
            Buat dashboard belanjaan baru untuk kostumer berikutnya?
          </p>
          <button
            ref={nextBtnRef}
            type="button"
            onClick={onNewCustomer}
            className="btn-primary w-full py-3 text-base focus:ring-4 focus:ring-blue-300"
          >
            🛒 Lanjutkan / Pelanggan Berikutnya (Enter)
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-overlay">
      <div className="modal-box text-center">
        <CheckCircle size={48} className="text-green-500 mx-auto mb-3" />
        <h3 className="text-xl font-bold mb-1">Pembayaran Berhasil!</h3>
        <p className="text-gray-500 text-sm mb-2">{transaction.invoice_number}</p>
        <p className="text-2xl font-bold text-blue-700 mb-6">{formatRupiah(transaction.total_amount)}</p>
        <p className="text-gray-700 font-medium mb-4">Cetak struk?</p>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={triggerSkip}
            className="btn-secondary flex-1 flex items-center justify-center gap-2"
          >
            <SkipForward size={18} /> Tidak Print (Esc)
          </button>
          <button
            type="button"
            onClick={() => triggerPrint(false)}
            className="btn-primary flex-1 flex items-center justify-center gap-2"
          >
            <Printer size={18} /> Print Struk (Enter)
          </button>
        </div>
      </div>
    </div>
  );
}

function ShiftCloseModal({ onClose, onConfirm }) {
  const today = formatDateInput();
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const handleClose = async () => {
    setLoading(true);
    try {
      const r = await transactionsAPI.closeShift({ closing_date: today });
      setResult(r);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-box max-w-sm">
        {!result ? (
          <>
            <h3 className="text-lg font-bold mb-2 flex items-center gap-2">
              <LogOut size={20} className="text-orange-500" /> Tutup Kasir
            </h3>
            <p className="text-gray-600 text-sm mb-4">Tutup kasir untuk hari ini ({today})? Ringkasan pendapatan akan disimpan.</p>
            <div className="flex gap-3">
              <button onClick={onClose} className="btn-secondary flex-1">Batal</button>
              <button onClick={handleClose} disabled={loading} className="btn-warning flex-1">
                {loading ? 'Memproses...' : 'Ya, Tutup'}
              </button>
            </div>
          </>
        ) : (
          <>
            <h3 className="text-lg font-bold mb-4 text-green-700">✅ Kasir Ditutup</h3>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span>Pemasukan Tunai:</span><strong>{formatRupiah(result.totalCash)}</strong></div>
              <div className="flex justify-between"><span>Pemasukan QRIS:</span><strong>{formatRupiah(result.totalQris)}</strong></div>
              <div className="flex justify-between font-bold text-blue-700 border-t pt-2"><span>Total Pemasukan:</span><span>{formatRupiah(result.totalIncome)}</span></div>
              <div className="flex justify-between text-red-600"><span>Total Pengeluaran:</span><strong>{formatRupiah(result.totalExpense)}</strong></div>
              <div className="flex justify-between font-bold text-green-700 border-t pt-2"><span>Keuntungan Bersih:</span><span>{formatRupiah(result.netProfit)}</span></div>
            </div>
            <button onClick={() => { onConfirm(); onClose(); }} className="btn-primary w-full mt-4">Selesai</button>
          </>
        )}
      </div>
    </div>
  );
}

// ============================================================
// MAIN DASHBOARD COMPONENT
// ============================================================
export default function Dashboard() {
  const { user } = useAuth();
  const { socket } = useScanner();
  const [cartItems, setCartItems] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [showSearch, setShowSearch] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [heldCarts, setHeldCarts] = useState([]);
  const [showHeld, setShowHeld] = useState(false);
  const { settings, refreshSettings } = useSettings();

  // Modals
  const [qtyModal, setQtyModal] = useState(null);
  const [payModal, setPayModal] = useState(false);
  const [receiptModal, setReceiptModal] = useState(null);
  const [shiftModal, setShiftModal] = useState(false);

  const scanInputRef = useRef();
  const searchRef = useRef();
  const searchItemRefs = useRef([]);
  const [scanBuffer, setScanBuffer] = useState('');

  const anyModalOpen = Boolean(qtyModal || payModal || receiptModal || shiftModal || showHeld);

  // Refresh settings on mount
  useEffect(() => {
    refreshSettings();
  }, [refreshSettings]);

  // Auto-focus scan input
  const focusScan = useCallback(() => {
    setTimeout(() => scanInputRef.current?.focus(), 60);
  }, []);

  useEffect(() => { focusScan(); }, [focusScan]);

  // Search products
  useEffect(() => {
    if (!searchTerm.trim()) {
      setSearchResults([]);
      setShowSearch(false);
      setHighlightedIndex(0);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const products = await productsAPI.list(searchTerm);
        const sliced = products.slice(0, 10);
        setSearchResults(sliced);
        setHighlightedIndex(0);
        setShowSearch(sliced.length > 0);
      } catch {}
    }, 180);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    if (showSearch && searchResults.length > 0) {
      searchItemRefs.current[highlightedIndex]?.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIndex, showSearch, searchResults.length]);

  // Strict overwrite setter: replaces existing item quantity in base pcs (stores tier/box metadata)
  const setCartItemQuantity = useCallback((product, qty, options = {}) => {
    const cleanQty = Math.max(1, parseInt(qty, 10) || 1);
    const toastLabel = options.toastLabel || null;
    const enteredAsBox = Boolean(options.enteredAsBox);

    const boxValid = hasBoxPricing(product);
    const pcsPerBox = boxValid ? Math.floor(Number(product.pcs_per_box)) : null;
    const boxPrice = boxValid ? Number(product.box_price) : null;
    const priceTiers = Array.isArray(product.price_tiers) ? product.price_tiers : [];
    const sellingPrice = parseFloat(product.selling_price);

    const pricing = calculateItemPricing(cleanQty, {
      selling_price: sellingPrice,
      pcs_per_box: pcsPerBox,
      box_price: boxPrice,
      price_tiers: priceTiers,
    });

    setCartItems((prev) => {
      const idx = prev.findIndex((i) => i.product_id === product.id);
      const nextItem = {
        product_id: product.id,
        product_name: product.name,
        unit_price: sellingPrice,
        selling_price: sellingPrice,
        quantity: cleanQty,
        qr_code: product.qr_code,
        pcs_per_box: pcsPerBox,
        box_price: boxPrice,
        price_tiers: priceTiers,
        enteredAsBox: boxValid && enteredAsBox && cleanQty % pcsPerBox === 0,
        subtotal: pricing.finalSubtotal,
        discount_amount: pricing.discountAmount,
        pricing_note: pricing.pricingNote,
        pricing_breakdown: pricing.breakdown,
      };
      if (idx >= 0) {
        const updated = [...prev];
        updated[idx] = nextItem;
        return updated;
      }
      return [...prev, nextItem];
    });
    const label =
      toastLabel ||
      `${product.name} (${pricing.pricingNote || `${cleanQty}x`})`;
    toast.success(label, {
      duration: 1500,
      position: 'bottom-right',
    });
    focusScan();
  }, [focusScan]);

  // 1st scan adds quantity = 1; 2nd+ scan opens QuantityModal pre-filled with existing quantity (and box mode if entered as box)
  const processQrCode = async (code) => {
    if (payModal || receiptModal || shiftModal || showHeld || qtyModal) {
      return;
    }
    try {
      const product = await productsAPI.byQr(code);
      const existing = cartItems.find(i => i.product_id === product.id);

      if (existing) {
        const boxValid = hasBoxPricing(product);
        const pcsPerBox = boxValid ? Number(product.pcs_per_box) : 0;
        const shouldOpenAsBox =
          boxValid && Boolean(existing.enteredAsBox) && existing.quantity % pcsPerBox === 0;
        setQtyModal({
          ...product,
          initialQty: existing.quantity,
          initialAsBox: shouldOpenAsBox,
        });
      } else {
        setCartItemQuantity(product, 1, { toastLabel: `${product.name} +1` });
      }
    } catch (err) {
      toast.error(`Produk tidak ditemukan: ${code}`);
    }
  };

  // Refs to avoid stale closures for Socket.io listeners
  const processQrRef = useRef(processQrCode);
  processQrRef.current = processQrCode;
  const searchTermRef = useRef(searchTerm);
  searchTermRef.current = searchTerm;

  useEffect(() => {
    if (!socket) return;

    const handleMobileScan = (payload) => {
      const code = typeof payload === 'string' ? payload : payload?.code;
      if (code) {
        processQrRef.current(code);
      }
    };

    const handleProductsUpdated = async () => {
      const currentTerm = searchTermRef.current.trim();
      if (currentTerm) {
        try {
          const products = await productsAPI.list(currentTerm);
          setSearchResults(products.slice(0, 10));
        } catch {}
      }
    };

    socket.on('mobile-scan-checkout', handleMobileScan);
    socket.on('products-updated', handleProductsUpdated);
    return () => {
      socket.off('mobile-scan-checkout', handleMobileScan);
      socket.off('products-updated', handleProductsUpdated);
    };
  }, [socket]);

  // Handle QR scan (USB scanner sends as rapid keystrokes then Enter)
  const handleScanKeyDown = (e) => {
    if (e.key === 'Enter') {
      const code = scanBuffer.trim();
      setScanBuffer('');
      if (code) {
        e.preventDefault();
        e.stopPropagation();
        processQrCode(code);
        return;
      }
      // Empty scan bar + empty search + items in cart => Enter opens PaymentModal
      if (!searchTerm.trim() && cartItems.length > 0 && !anyModalOpen) {
        e.preventDefault();
        e.stopPropagation();
        setPayModal(true);
      }
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      setScanBuffer(prev => prev + e.key);
    }
  };

  // Select product from manual search (opens QuantityModal; pre-fills current cart qty if already present)
  const openProductFromSearch = useCallback((product) => {
    if (!product) return;
    const existing = cartItems.find((i) => i.product_id === product.id);
    setSearchTerm('');
    setSearchResults([]);
    setShowSearch(false);
    const boxValid = hasBoxPricing(product);
    const pcsPerBox = boxValid ? Number(product.pcs_per_box) : 0;
    const shouldOpenAsBox =
      Boolean(existing) && boxValid && Boolean(existing.enteredAsBox) && existing.quantity % pcsPerBox === 0;
    setQtyModal({
      ...product,
      initialQty: existing ? existing.quantity : 1,
      initialAsBox: shouldOpenAsBox,
    });
  }, [cartItems]);

  // Search input keyboard navigation (4-way arrow grid + Enter + Esc)
  const handleSearchKeyDown = (e) => {
    if (showSearch && searchResults.length > 0) {
      const len = searchResults.length;
      const cols = len > 1 ? 2 : 1;

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        setHighlightedIndex((prev) => Math.min(len - 1, prev + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        setHighlightedIndex((prev) => Math.max(0, prev - 1));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setHighlightedIndex((prev) => Math.min(len - 1, prev + cols));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setHighlightedIndex((prev) => Math.max(0, prev - cols));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        const selected = searchResults[highlightedIndex] || searchResults[0];
        openProductFromSearch(selected);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setShowSearch(false);
        setSearchTerm('');
        setSearchResults([]);
        focusScan();
      }
      return;
    }

    if (e.key === 'Enter' && !searchTerm.trim() && cartItems.length > 0 && !anyModalOpen) {
      e.preventDefault();
      e.stopPropagation();
      setPayModal(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (searchTerm.trim()) {
        setSearchTerm('');
        setShowSearch(false);
        focusScan();
      } else if (cartItems.length > 0 && !anyModalOpen) {
        holdCart();
      }
    }
  };

  const updateQty = (idx, delta) => {
    setCartItems(prev => {
      const updated = [...prev];
      const item = updated[idx];
      const newQty = item.quantity + delta;
      if (newQty <= 0) {
        updated.splice(idx, 1);
      } else {
        const pricing = calculateItemPricing(newQty, item);
        const boxValid = hasBoxPricing(item);
        const pcsPerBox = boxValid ? Number(item.pcs_per_box) : 0;
        updated[idx] = {
          ...item,
          quantity: newQty,
          enteredAsBox: boxValid && Boolean(item.enteredAsBox) && newQty % pcsPerBox === 0,
          subtotal: pricing.finalSubtotal,
          discount_amount: pricing.discountAmount,
          pricing_note: pricing.pricingNote,
          pricing_breakdown: pricing.breakdown,
        };
      }
      return updated;
    });
    focusScan();
  };

  const removeItem = (idx) => {
    setCartItems(prev => prev.filter((_, i) => i !== idx));
    focusScan();
  };

  const clearCart = useCallback(() => {
    setCartItems([]);
    setScanBuffer('');
    setSearchTerm('');
    setSearchResults([]);
    setShowSearch(false);
    focusScan();
  }, [focusScan]);

  const total = cartItems.reduce((s, i) => {
    const p = calculateItemPricing(i.quantity, i);
    return s + p.finalSubtotal;
  }, 0);
  const totalSavings = cartItems.reduce((s, i) => {
    const p = calculateItemPricing(i.quantity, i);
    return s + p.discountAmount;
  }, 0);

  // Hold cart
  const holdCart = useCallback(() => {
    if (cartItems.length === 0) return toast.error('Keranjang kosong');
    const label = `Pembeli ${heldCarts.length + 1}`;
    setHeldCarts(prev => [...prev, { items: cartItems, total, label }]);
    clearCart();
    toast.success(`Keranjang ditahan sebagai "${label}"`);
  }, [cartItems, heldCarts.length, total, clearCart]);

  const restoreCart = (idx) => {
    const held = heldCarts[idx];
    if (cartItems.length > 0) {
      toast.error('Simpan atau bersihkan keranjang aktif dulu');
      return;
    }
    setCartItems(held.items);
    setHeldCarts(prev => prev.filter((_, i) => i !== idx));
    focusScan();
  };

  const deleteHeld = (idx) => setHeldCarts(prev => prev.filter((_, i) => i !== idx));

  // Global idle-dashboard keyboard shortcuts (Enter = Bayar Sekarang, Esc = Tahan Keranjang)
  useEffect(() => {
    if (anyModalOpen) return;

    const handleGlobalKeyDown = (e) => {
      const activeEl = document.activeElement;
      const isScanInput = activeEl === scanInputRef.current;
      const isSearchInput = activeEl === searchRef.current;

      // Let search input handle its own keys when search dropdown/text is active
      if (isSearchInput) return;

      // Don't hijack typing in unrelated inputs or explicit navigation links/buttons
      if (
        activeEl &&
        !isScanInput &&
        (['INPUT', 'TEXTAREA', 'SELECT', 'A'].includes(activeEl.tagName) ||
          (activeEl.tagName === 'BUTTON' && activeEl.dataset.payTrigger !== 'true'))
      ) {
        return;
      }

      if (e.key === 'Escape') {
        if (showSearch || searchTerm.trim()) {
          e.preventDefault();
          setShowSearch(false);
          setSearchTerm('');
          focusScan();
        } else if (cartItems.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          holdCart();
        }
      } else if (e.key === 'Enter' && !e.repeat) {
        if (isScanInput) return; // handled by handleScanKeyDown
        if (!scanBuffer.trim() && !searchTerm.trim() && cartItems.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          setPayModal(true);
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [anyModalOpen, cartItems.length, holdCart, scanBuffer, searchTerm, showSearch, focusScan]);

  // Payment
  const handlePayment = async ({ method, cashReceived }) => {
    setPayModal(false);
    try {
      const tx = await transactionsAPI.create({
        items: cartItems,
        payment_method: method,
        cash_received: cashReceived,
      });
      setReceiptModal(tx);
      setCartItems([]);
    } catch (e) {
      toast.error(e.message);
      setPayModal(true);
    }
  };

  // Direct RAW ESC/POS thermal printing (bypasses Chromium HTML & 48x3276mm driver scaling)
  const handlePrint = useCallback(async (tx) => {
    if (!tx) return;
    const receiptData = {
      storeName: settings?.store_name || '',
      invoice: tx.invoice_number,
      cashierName: user?.name || '',
      items: tx.items || [],
      paymentMethod: tx.payment_method,
      totalAmount: tx.total_amount,
      cashReceived: tx.cash_received,
      changeAmount: tx.change_amount,
      createdAt: tx.created_at,
    };

    if (window.electronAPI?.printReceiptRaw) {
      try {
        const res = await window.electronAPI.printReceiptRaw({
          receipt: receiptData,
        });
        if (res?.success) {
          toast.success(`Struk dikirim ke ${res.printerName || 'printer'}`);
        } else {
          toast.error(`Gagal mencetak struk: ${res?.failureReason || 'Alasan tidak diketahui'}`);
        }
      } catch (err) {
        toast.error(`Gagal mencetak struk: ${err?.message || 'Kesalahan komunikasi printer'}`);
      }
      return;
    }

    const html = generateReceiptHtml(receiptData);

    if (window.electronAPI?.printReceiptSilent) {
      try {
        const res = await window.electronAPI.printReceiptSilent({
          html,
          deviceName: getSavedPrinterName() || undefined,
        });
        if (res?.success) {
          toast.success(`Struk dikirim ke ${res.printerName || 'printer'}`);
        } else {
          toast.error(`Gagal mencetak struk: ${res?.failureReason || 'Alasan tidak diketahui'}`);
        }
      } catch (err) {
        toast.error(`Gagal mencetak struk: ${err?.message || 'Kesalahan komunikasi printer'}`);
      }
    } else if (window.electronAPI?.printReceipt) {
      window.electronAPI.printReceipt(html);
      toast.success('Struk dikirim ke printer');
    } else {
      const w = window.open('', '_blank');
      if (w) {
        w.document.write(html);
        w.document.close();
        w.print();
      }
    }
  }, [settings?.store_name, user?.name]);

  const handleNewCustomer = useCallback(() => {
    setReceiptModal(null);
    setPayModal(false);
    setQtyModal(null);
    clearCart();
  }, [clearCart]);

  return (
    <div className="flex h-full bg-gray-100">
      {/* Left panel: Scanner + Cart */}
      <div className="flex-1 flex flex-col p-4 overflow-hidden">
        {/* Top bar */}
        <div className="flex items-center justify-between mb-4">
          <div>
            <h1 className="text-xl font-bold text-gray-800">Dashboard Kasir</h1>
            <p className="text-xs text-gray-500">Selamat datang, {user?.name}</p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => setShowHeld(true)} className="relative btn-warning flex items-center gap-2 text-sm py-2">
              <Pause size={16} />
              Tahan
              {heldCarts.length > 0 && (
                <span className="absolute -top-2 -right-2 bg-red-500 text-white text-xs w-5 h-5 rounded-full flex items-center justify-center">
                  {heldCarts.length}
                </span>
              )}
            </button>
            <button onClick={() => setShiftModal(true)} className="btn-secondary flex items-center gap-2 text-sm py-2">
              <LogOut size={16} /> Tutup Kasir
            </button>
          </div>
        </div>

        {/* Scanner input */}
        <div className="card mb-4 py-3">
          <label className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2 flex items-center gap-1">
            <Scan size={14} /> Scan QR / Barcode
          </label>
          <input
            ref={scanInputRef}
            type="text"
            className="input-field font-mono text-lg"
            placeholder="Arahkan scanner ke sini atau scan QR..."
            value={scanBuffer}
            onChange={e => setScanBuffer(e.target.value)}
            onKeyDown={handleScanKeyDown}
            autoComplete="off"
          />
        </div>

        {/* Manual search */}
        <div className="card mb-4 py-3 relative">
          <label className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1">
              <Search size={14} /> Cari Produk Manual
            </span>
            {showSearch && searchResults.length > 0 && (
              <span className="text-[11px] font-normal normal-case text-blue-600">
                Panah (↑↓←→) pilih · Enter tambah · Esc tutup
              </span>
            )}
          </label>
          <input
            ref={searchRef}
            type="text"
            className="input-field"
            placeholder="Ketik nama produk..."
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            onFocus={() => searchTerm && searchResults.length > 0 && setShowSearch(true)}
            onBlur={() => setTimeout(() => setShowSearch(false), 200)}
          />
          {showSearch && searchResults.length > 0 && (
            <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-xl z-30 overflow-y-auto max-h-64 p-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
              {searchResults.map((p, idx) => {
                const isSelected = idx === highlightedIndex;
                return (
                  <button
                    key={p.id}
                    ref={(el) => { searchItemRefs.current[idx] = el; }}
                    type="button"
                    className={`w-full px-3 py-2.5 text-left rounded-lg border flex justify-between items-center transition-all ${
                      isSelected
                        ? 'bg-blue-600 text-white border-blue-600 shadow-md ring-2 ring-blue-300'
                        : 'bg-gray-50 hover:bg-blue-50 text-gray-800 border-gray-200'
                    }`}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      openProductFromSearch(p);
                    }}
                  >
                    <div className="min-w-0 pr-2">
                      <p className="font-medium text-sm truncate">{p.name}</p>
                      <p className={`text-[11px] font-mono truncate ${isSelected ? 'text-blue-100' : 'text-gray-400'}`}>
                        Stok: {p.stock}
                        {hasBoxPricing(p) ? ` · Dus(${p.pcs_per_box}): ${formatRupiah(p.box_price)}` : ''}
                      </p>
                    </div>
                    <span className={`font-semibold text-sm shrink-0 ${isSelected ? 'text-white' : 'text-blue-600'}`}>
                      {formatRupiah(p.selling_price)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Cart items */}
        <div className="card flex-1 flex flex-col overflow-hidden">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-bold text-gray-800 flex items-center gap-2">
              <ShoppingCart size={18} /> Keranjang Belanja
              <span className="bg-blue-100 text-blue-700 text-xs px-2 py-0.5 rounded-full">{cartItems.length} item</span>
            </h2>
            {cartItems.length > 0 && (
              <button onClick={clearCart} className="text-red-500 hover:text-red-700 text-xs flex items-center gap-1">
                <Trash2 size={14} /> Kosongkan
              </button>
            )}
          </div>

          {cartItems.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-gray-400">
              <div className="text-center">
                <ShoppingCart size={48} className="mx-auto mb-2 opacity-30" />
                <p>Keranjang kosong</p>
                <p className="text-xs mt-1">Scan QR atau cari produk di atas</p>
              </div>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto space-y-2">
              {cartItems.map((item, idx) => {
                const linePricing = calculateItemPricing(item.quantity, item);
                const hasSavings = linePricing.discountAmount > 0;
                return (
                  <div key={item.product_id || idx} className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl hover:bg-gray-100">
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-sm truncate">{item.product_name}</p>
                      <p className="text-xs text-gray-500">
                        {formatRupiah(item.unit_price)} × {item.quantity} pcs
                      </p>
                      {(hasSavings || linePricing.boxCount > 0 || (Array.isArray(item.price_tiers) && item.price_tiers.length > 0 && linePricing.breakdown.some(b => !b.isUnit))) && (
                        <p className="text-[11px] text-emerald-700 font-semibold truncate">
                          {linePricing.pricingNote}
                          {hasSavings ? ` (Hemat ${formatRupiah(linePricing.discountAmount)})` : ''}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button onClick={() => updateQty(idx, -1)} className="w-7 h-7 rounded-full bg-white border border-gray-300 flex items-center justify-center hover:bg-red-50 hover:border-red-300">
                        <Minus size={14} />
                      </button>
                      <span className="w-8 text-center font-bold text-sm">{item.quantity}</span>
                      <button onClick={() => updateQty(idx, 1)} className="w-7 h-7 rounded-full bg-white border border-gray-300 flex items-center justify-center hover:bg-green-50 hover:border-green-300">
                        <Plus size={14} />
                      </button>
                    </div>
                    <div className="text-right min-w-20">
                      <p className="font-bold text-sm text-blue-700">{formatRupiah(linePricing.finalSubtotal)}</p>
                      {hasSavings && (
                        <p className="text-[10px] text-gray-400 line-through">{formatRupiah(linePricing.normalTotal)}</p>
                      )}
                      <button onClick={() => removeItem(idx)} className="text-red-400 hover:text-red-600">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right panel: Total & Payment */}
      <div className="w-72 bg-white border-l border-gray-200 flex flex-col p-4 shadow-lg">
        <h2 className="font-bold text-gray-700 mb-4 text-lg">Ringkasan</h2>

        <div className="flex-1" />

        <div className="space-y-3">
          <div className="bg-gray-50 rounded-xl p-4 space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">Jumlah Item:</span>
              <span className="font-semibold">{cartItems.reduce((s, i) => s + i.quantity, 0)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">Jenis Produk:</span>
              <span className="font-semibold">{cartItems.length}</span>
            </div>
          </div>

          <div className="bg-blue-700 rounded-xl p-4 text-white">
            <p className="text-sm opacity-80">Total Pembayaran</p>
            <p className="text-3xl font-bold">{formatRupiah(total)}</p>
            {totalSavings > 0 && (
              <p className="text-xs text-emerald-200 font-semibold mt-1">
                Hemat total: {formatRupiah(totalSavings)}
              </p>
            )}
          </div>

          <button
            onClick={holdCart}
            disabled={cartItems.length === 0}
            className="btn-warning w-full flex items-center justify-center gap-2 py-3"
          >
            <Pause size={18} /> Tahan Keranjang (Esc)
          </button>

          <button
            data-pay-trigger="true"
            onClick={() => { if (cartItems.length === 0) return toast.error('Keranjang kosong!'); setPayModal(true); }}
            disabled={cartItems.length === 0}
            className="btn-success w-full flex items-center justify-center gap-2 py-4 text-lg font-bold"
          >
            <CheckCircle size={22} /> Bayar Sekarang (Enter)
          </button>
        </div>
      </div>

      {/* Modals */}
      {qtyModal && (
        <QuantityModal
          product={qtyModal}
          onConfirm={(p, qty, opts) => { setCartItemQuantity(p, qty, opts); setQtyModal(null); }}
          onClose={() => { setQtyModal(null); focusScan(); }}
        />
      )}
      {showHeld && (
        <HoldDrawer
          held={heldCarts}
          onRestore={restoreCart}
          onDelete={deleteHeld}
          onClose={() => { setShowHeld(false); focusScan(); }}
        />
      )}
      {payModal && (
        <PaymentModal
          cart={cartItems}
          total={total}
          settings={settings}
          onConfirm={handlePayment}
          onClose={() => { setPayModal(false); focusScan(); }}
        />
      )}
      {receiptModal && (
        <ReceiptModal
          transaction={receiptModal}
          onPrint={() => handlePrint(receiptModal)}
          onSkip={() => {}}
          onNewCustomer={handleNewCustomer}
        />
      )}
      {shiftModal && (
        <ShiftCloseModal
          onClose={() => { setShiftModal(false); focusScan(); }}
          onConfirm={() => {}}
        />
      )}
    </div>
  );
}
