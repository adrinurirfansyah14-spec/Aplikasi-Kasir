import React, { useState, useEffect } from 'react';
import { transactionsAPI, authAPI } from '../api';
import { formatRupiah, formatDateTime, generateReceiptHtml, getSavedPrinterName } from '../utils';
import { useAuth } from '../contexts/AuthContext';
import { useSettings } from '../contexts/SettingsContext';
import toast from 'react-hot-toast';
import {
  Search, Calendar, Eye, Printer, XCircle, CheckCircle,
  Filter, FileText, ChevronDown, AlertTriangle, X
} from 'lucide-react';

function TransactionDetailModal({ txId, settings, onClose }) {
  const { user } = useAuth();
  const [tx, setTx] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showVoid, setShowVoid] = useState(false);
  const [pin, setPin] = useState('');
  const [voidReason, setVoidReason] = useState('');
  const [voidLoading, setVoidLoading] = useState(false);
  const [adminId, setAdminId] = useState(null);
  const [pinVerified, setPinVerified] = useState(false);

  useEffect(() => {
    transactionsAPI.get(txId).then(d => { setTx(d); setLoading(false); }).catch(() => setLoading(false));
  }, [txId]);

  const handlePrint = async () => {
    if (!tx) return;
    const receiptData = {
      storeName: settings?.store_name,
      invoice: tx.invoice_number,
      cashierName: tx.cashier_name,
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
  };

  const verifyPin = async () => {
    try {
      const res = await authAPI.verifyPin(pin);
      setAdminId(res.adminId);
      setPinVerified(true);
      toast.success(`PIN Admin "${res.adminName}" terverifikasi`);
    } catch (e) {
      toast.error(e.message);
    }
  };

  const handleVoid = async () => {
    if (!voidReason.trim()) return toast.error('Alasan pembatalan wajib diisi');
    setVoidLoading(true);
    try {
      await transactionsAPI.void(txId, { void_reason: voidReason, admin_id: adminId });
      toast.success('Transaksi berhasil dibatalkan');
      setTx(prev => ({ ...prev, status: 'voided', void_reason: voidReason }));
      setShowVoid(false);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setVoidLoading(false);
    }
  };

  if (loading) return (
    <div className="modal-overlay">
      <div className="modal-box text-center py-12 text-gray-500">Memuat detail...</div>
    </div>
  );

  return (
    <div className="modal-overlay">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6">
        <div className="flex justify-between items-start mb-4">
          <div>
            <h3 className="text-lg font-bold">{tx?.invoice_number}</h3>
            <p className="text-sm text-gray-500">{formatDateTime(tx?.created_at)}</p>
          </div>
          <button onClick={onClose}><X size={20} /></button>
        </div>

        {/* Status badge */}
        <div className="mb-4">
          {tx?.status === 'completed' ? (
            <span className="bg-green-100 text-green-700 px-3 py-1 rounded-full text-sm font-medium flex items-center gap-1 w-fit">
              <CheckCircle size={14} /> Selesai
            </span>
          ) : (
            <span className="bg-red-100 text-red-700 px-3 py-1 rounded-full text-sm font-medium flex items-center gap-1 w-fit">
              <XCircle size={14} /> Dibatalkan
            </span>
          )}
        </div>

        {/* Info */}
        <div className="grid grid-cols-2 gap-2 text-sm mb-4">
          <div><span className="text-gray-500">Kasir:</span> <strong>{tx?.cashier_name}</strong></div>
          <div><span className="text-gray-500">Metode:</span> <strong className={tx?.payment_method === 'qris' ? 'text-green-700' : 'text-blue-700'}>{tx?.payment_method?.toUpperCase()}</strong></div>
        </div>

        {/* Items */}
        <div className="border border-gray-200 rounded-xl overflow-hidden mb-4">
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-3 py-2 text-left font-semibold">Item</th>
                <th className="px-3 py-2 text-right font-semibold">Qty</th>
                <th className="px-3 py-2 text-right font-semibold">Harga</th>
                <th className="px-3 py-2 text-right font-semibold">Sub</th>
              </tr>
            </thead>
            <tbody>
              {(tx?.items || []).map((item, i) => (
                <tr key={i} className="border-t border-gray-100">
                  <td className="px-3 py-2">
                    <div>{item.product_name}</div>
                    {item.pricing_note && Number(item.discount_amount || 0) > 0 && (
                      <div className="text-[11px] text-emerald-700 font-medium">
                        {item.pricing_note} (Hemat {formatRupiah(item.discount_amount)})
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">{item.quantity}</td>
                  <td className="px-3 py-2 text-right">{formatRupiah(item.unit_price)}</td>
                  <td className="px-3 py-2 text-right font-semibold">{formatRupiah(item.subtotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Totals */}
        <div className="space-y-1 text-sm mb-4">
          <div className="flex justify-between font-bold text-base"><span>Total:</span><span className="text-blue-700">{formatRupiah(tx?.total_amount)}</span></div>
          {tx?.payment_method === 'tunai' && (
            <>
              <div className="flex justify-between text-gray-600"><span>Bayar:</span><span>{formatRupiah(tx?.cash_received)}</span></div>
              <div className="flex justify-between text-gray-600"><span>Kembalian:</span><span>{formatRupiah(tx?.change_amount)}</span></div>
            </>
          )}
        </div>

        {tx?.void_reason && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-3 mb-4 text-sm">
            <p className="font-semibold text-red-700">Alasan Pembatalan:</p>
            <p className="text-red-600">{tx.void_reason}</p>
          </div>
        )}

        {/* Void section */}
        {tx?.status === 'completed' && showVoid && (
          <div className="border-2 border-red-200 rounded-xl p-4 mb-4 bg-red-50">
            <p className="font-semibold text-red-700 mb-3 flex items-center gap-2"><AlertTriangle size={18} /> Batalkan Transaksi</p>
            {!pinVerified ? (
              <div className="space-y-2">
                <label className="text-sm font-medium">PIN Admin</label>
                <div className="flex gap-2">
                  <input type="password" maxLength={6} className="input-field flex-1" placeholder="Masukkan PIN Admin" value={pin} onChange={e => setPin(e.target.value)} />
                  <button onClick={verifyPin} className="btn-primary px-4">Verifikasi</button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <label className="text-sm font-medium">Alasan Pembatalan <span className="text-red-600">*</span></label>
                <textarea className="input-field resize-none" rows={3} placeholder="Wajib diisi..." value={voidReason} onChange={e => setVoidReason(e.target.value)} />
                <div className="flex gap-2">
                  <button onClick={() => setShowVoid(false)} className="btn-secondary flex-1">Batal</button>
                  <button onClick={handleVoid} disabled={voidLoading} className="btn-danger flex-1">{voidLoading ? 'Memproses...' : 'Konfirmasi Void'}</button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Actions */}
        <div className="flex gap-3">
          <button onClick={handlePrint} className="btn-secondary flex-1 flex items-center justify-center gap-2">
            <Printer size={16} /> Cetak Ulang
          </button>
          {tx?.status === 'completed' && !showVoid && (
            <button onClick={() => setShowVoid(true)} className="btn-danger flex-1 flex items-center justify-center gap-2">
              <XCircle size={16} /> Void
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function Transactions() {
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const { settings, refreshSettings } = useSettings();

  useEffect(() => { refreshSettings(); }, [refreshSettings]);

  const load = async () => {
    setLoading(true);
    try {
      const params = {};
      if (search) params.search = search;
      if (dateFrom) params.date_from = dateFrom;
      if (dateTo) params.date_to = dateTo;
      const data = await transactionsAPI.list(params);
      setTransactions(data);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [search, dateFrom, dateTo]);

  const statusBadge = (status) =>
    status === 'completed'
      ? <span className="bg-green-100 text-green-700 px-2 py-0.5 rounded-full text-xs font-medium">Selesai</span>
      : <span className="bg-red-100 text-red-700 px-2 py-0.5 rounded-full text-xs font-medium">Dibatalkan</span>;

  const methodBadge = (m) =>
    m === 'qris'
      ? <span className="bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full text-xs font-medium">QRIS</span>
      : <span className="bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full text-xs font-medium">Tunai</span>;

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Riwayat Transaksi</h1>
        <p className="text-gray-500 text-sm">{transactions.length} transaksi ditemukan</p>
      </div>

      {/* Filters */}
      <div className="card mb-4">
        <div className="flex flex-wrap gap-3">
          <div className="relative flex-1 min-w-48">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input className="input-field pl-9 text-sm" placeholder="Cari invoice atau kasir..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <div className="flex items-center gap-2">
            <Calendar size={16} className="text-gray-400" />
            <input type="date" className="input-field text-sm" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
            <span className="text-gray-400">s/d</span>
            <input type="date" className="input-field text-sm" value={dateTo} onChange={e => setDateTo(e.target.value)} />
          </div>
          {(dateFrom || dateTo || search) && (
            <button onClick={() => { setSearch(''); setDateFrom(''); setDateTo(''); }} className="btn-secondary text-sm py-2">
              Reset Filter
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="card overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Invoice</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Waktu</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Kasir</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Metode</th>
                <th className="px-4 py-3 text-right font-semibold text-gray-600">Total</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Status</th>
                <th className="px-4 py-3 text-center font-semibold text-gray-600">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="text-center py-12 text-gray-400">Memuat data...</td></tr>
              ) : transactions.length === 0 ? (
                <tr><td colSpan={7} className="text-center py-12 text-gray-400">
                  <FileText size={40} className="mx-auto mb-2 opacity-30" />
                  <p>Belum ada transaksi</p>
                </td></tr>
              ) : (
                transactions.map(tx => (
                  <tr key={tx.id} className={`border-b border-gray-100 hover:bg-gray-50 ${tx.status === 'voided' ? 'opacity-60' : ''}`}>
                    <td className="px-4 py-3 font-mono text-xs font-semibold">{tx.invoice_number}</td>
                    <td className="px-4 py-3 text-gray-600 text-xs">{formatDateTime(tx.created_at)}</td>
                    <td className="px-4 py-3">{tx.cashier_name}</td>
                    <td className="px-4 py-3">{methodBadge(tx.payment_method)}</td>
                    <td className="px-4 py-3 text-right font-semibold">{formatRupiah(tx.total_amount)}</td>
                    <td className="px-4 py-3">{statusBadge(tx.status)}</td>
                    <td className="px-4 py-3 text-center">
                      <button onClick={() => setSelectedId(tx.id)} className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg">
                        <Eye size={16} />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedId && (
        <TransactionDetailModal
          txId={selectedId}
          settings={settings}
          onClose={() => { setSelectedId(null); load(); }}
        />
      )}
    </div>
  );
}
