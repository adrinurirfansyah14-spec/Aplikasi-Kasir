import React, { useState, useEffect } from 'react';
import { reportsAPI, expensesAPI, backupAPI } from '../api';
import { formatRupiah, formatDateInput, downloadBlob } from '../utils';
import toast from 'react-hot-toast';
import { Download, TrendingUp, TrendingDown, DollarSign, Calendar, FileText } from 'lucide-react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

const PERIODS = [
  { value: 'daily', label: 'Harian' },
  { value: 'weekly', label: 'Mingguan' },
  { value: 'monthly', label: 'Bulanan' },
];

function ExpenseForm({ onAdd }) {
  const [form, setForm] = useState({ description: '', amount: '', expense_date: formatDateInput() });
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.description || !form.amount) return toast.error('Semua field wajib diisi');
    setLoading(true);
    try {
      await expensesAPI.create(form);
      toast.success('Pengeluaran dicatat');
      setForm({ description: '', amount: '', expense_date: formatDateInput() });
      onAdd();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="card mb-4">
      <h3 className="font-bold text-gray-800 mb-3 flex items-center gap-2">
        <TrendingDown size={18} className="text-red-500" /> Input Pengeluaran
      </h3>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <input className="input-field col-span-2" placeholder="Deskripsi pengeluaran" value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} required />
        <input className="input-field" type="number" min="0" placeholder="Jumlah (Rp)" value={form.amount} onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} required />
        <input className="input-field" type="date" value={form.expense_date} onChange={e => setForm(f => ({ ...f, expense_date: e.target.value }))} required />
      </div>
      <button type="submit" disabled={loading} className="btn-danger mt-3 flex items-center gap-2">
        <TrendingDown size={16} /> {loading ? 'Menyimpan...' : 'Catat Pengeluaran'}
      </button>
    </form>
  );
}

export default function Reports() {
  const [period, setPeriod] = useState('daily');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [expenses, setExpenses] = useState([]);
  const [backupLoading, setBackupLoading] = useState(false);

  const loadReport = async () => {
    setLoading(true);
    try {
      const params = { period };
      if (dateFrom) params.date_from = dateFrom;
      if (dateTo) params.date_to = dateTo;
      const data = await reportsAPI.summary(params);
      setReport(data);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  const loadExpenses = async () => {
    try {
      const params = {};
      if (dateFrom) params.date_from = dateFrom;
      if (dateTo) params.date_to = dateTo;
      const data = await expensesAPI.list(params);
      setExpenses(data);
    } catch {}
  };

  useEffect(() => { loadReport(); loadExpenses(); }, [period, dateFrom, dateTo]);

  const handleBackup = async () => {
    setBackupLoading(true);
    try {
      const blob = await backupAPI.downloadSql();
      const now = new Date();
      const pad = n => String(n).padStart(2, '0');
      const filename = `backup_pos_${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}.sql`;
      downloadBlob(blob, filename);
      toast.success('Backup berhasil diunduh');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBackupLoading(false);
    }
  };

  const exportExcel = () => {
    if (!report) return;
    const rows = report.data.map(r => ({
      'Tanggal / Periode': r.periode,
      'Total Pemasukan (Rp)': r.total_pemasukan,
      'Pemasukan Tunai (Rp)': r.total_tunai,
      'Pemasukan QRIS (Rp)': r.total_qris,
      'Total Pengeluaran (Rp)': r.total_pengeluaran,
      'Keuntungan (Rp)': r.keuntungan,
    }));
    const gt = report.grand_total;
    rows.push({
      'Tanggal / Periode': 'TOTAL KESELURUHAN',
      'Total Pemasukan (Rp)': gt.total_pemasukan,
      'Pemasukan Tunai (Rp)': gt.total_tunai,
      'Pemasukan QRIS (Rp)': gt.total_qris,
      'Total Pengeluaran (Rp)': gt.total_pengeluaran,
      'Keuntungan (Rp)': gt.keuntungan,
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Laporan');
    XLSX.writeFile(wb, `laporan_keuangan_${period}_${Date.now()}.xlsx`);
    toast.success('Export Excel berhasil');
  };

  const exportPdf = () => {
    if (!report) return;
    const doc = new jsPDF({ orientation: 'landscape' });
    doc.setFontSize(16);
    doc.text(`Laporan Keuangan - ${PERIODS.find(p => p.value === period)?.label}`, 14, 15);
    doc.setFontSize(10);
    doc.text(`Dicetak: ${new Date().toLocaleDateString('id-ID')}`, 14, 22);

    const gt = report.grand_total;
    const rows = report.data.map(r => [
      r.periode,
      formatRupiah(r.total_pemasukan),
      formatRupiah(r.total_tunai),
      formatRupiah(r.total_qris),
      formatRupiah(r.total_pengeluaran),
      formatRupiah(r.keuntungan),
    ]);
    rows.push([
      'TOTAL KESELURUHAN',
      formatRupiah(gt.total_pemasukan),
      formatRupiah(gt.total_tunai),
      formatRupiah(gt.total_qris),
      formatRupiah(gt.total_pengeluaran),
      formatRupiah(gt.keuntungan),
    ]);

    autoTable(doc, {
      startY: 28,
      head: [['Periode', 'Total Pemasukan', 'Tunai', 'QRIS', 'Pengeluaran', 'Keuntungan']],
      body: rows,
      styles: { fontSize: 9 },
      headStyles: { fillColor: [37, 99, 235] },
      footStyles: { fillColor: [240, 240, 240], fontStyle: 'bold' },
      didDrawRow: (data) => {
        if (data.row.index === rows.length - 1) {
          data.row.cells.forEach(cell => {
            cell.styles.fontStyle = 'bold';
            cell.styles.fillColor = [219, 234, 254];
          });
        }
      },
    });
    doc.save(`laporan_keuangan_${period}_${Date.now()}.pdf`);
    toast.success('Export PDF berhasil');
  };

  const gt = report?.grand_total;

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Laporan Keuangan</h1>
          <p className="text-gray-500 text-sm">Ringkasan pendapatan dan pengeluaran</p>
        </div>
        <button onClick={handleBackup} disabled={backupLoading} className="btn-secondary flex items-center gap-2">
          <Download size={18} /> {backupLoading ? 'Memproses...' : 'Download Backup DB (.sql)'}
        </button>
      </div>

      {/* Expense Input */}
      <ExpenseForm onAdd={loadExpenses} />

      {/* Summary cards */}
      {gt && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          {[
            { label: 'Total Pemasukan', value: gt.total_pemasukan, icon: TrendingUp, color: 'text-blue-600', bg: 'bg-blue-50' },
            { label: 'Pemasukan Tunai', value: gt.total_tunai, icon: DollarSign, color: 'text-blue-500', bg: 'bg-blue-50' },
            { label: 'Pemasukan QRIS', value: gt.total_qris, icon: DollarSign, color: 'text-purple-600', bg: 'bg-purple-50' },
            { label: 'Keuntungan Bersih', value: gt.keuntungan, icon: TrendingUp, color: gt.keuntungan >= 0 ? 'text-green-600' : 'text-red-600', bg: gt.keuntungan >= 0 ? 'bg-green-50' : 'bg-red-50' },
          ].map(({ label, value, icon: Icon, color, bg }) => (
            <div key={label} className={`card ${bg}`}>
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs text-gray-500 font-medium">{label}</p>
                  <p className={`text-xl font-bold ${color} mt-1`}>{formatRupiah(value)}</p>
                </div>
                <Icon size={24} className={color} />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Filters & Export */}
      <div className="card mb-4">
        <div className="flex flex-wrap gap-3 items-center justify-between">
          <div className="flex flex-wrap gap-3">
            <div className="flex gap-1 bg-gray-100 rounded-xl p-1">
              {PERIODS.map(p => (
                <button key={p.value} onClick={() => setPeriod(p.value)}
                  className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${period === p.value ? 'bg-white shadow-sm text-blue-700 font-semibold' : 'text-gray-600 hover:text-gray-800'}`}>
                  {p.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <Calendar size={16} className="text-gray-400" />
              <input type="date" className="input-field text-sm py-2" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
              <span className="text-gray-400">s/d</span>
              <input type="date" className="input-field text-sm py-2" value={dateTo} onChange={e => setDateTo(e.target.value)} />
            </div>
          </div>
          <div className="flex gap-2">
            <button onClick={exportExcel} disabled={!report} className="btn-success flex items-center gap-2 text-sm py-2">
              <FileText size={16} /> Export Excel
            </button>
            <button onClick={exportPdf} disabled={!report} className="btn-primary flex items-center gap-2 text-sm py-2">
              <FileText size={16} /> Export PDF
            </button>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="card overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-blue-700 text-white">
              <tr>
                <th className="px-4 py-3 text-left font-semibold">Periode</th>
                <th className="px-4 py-3 text-right font-semibold">Total Pemasukan</th>
                <th className="px-4 py-3 text-right font-semibold">Tunai</th>
                <th className="px-4 py-3 text-right font-semibold">QRIS</th>
                <th className="px-4 py-3 text-right font-semibold">Total Pengeluaran</th>
                <th className="px-4 py-3 text-right font-semibold">Keuntungan</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} className="text-center py-12 text-gray-400">Memuat data...</td></tr>
              ) : !report || report.data.length === 0 ? (
                <tr><td colSpan={6} className="text-center py-12 text-gray-400">Tidak ada data untuk periode ini</td></tr>
              ) : (
                <>
                  {report.data.map((r, i) => (
                    <tr key={i} className="border-b border-gray-100 hover:bg-gray-50">
                      <td className="px-4 py-3 font-medium">{r.periode}</td>
                      <td className="px-4 py-3 text-right font-semibold text-blue-700">{formatRupiah(r.total_pemasukan)}</td>
                      <td className="px-4 py-3 text-right text-gray-700">{formatRupiah(r.total_tunai)}</td>
                      <td className="px-4 py-3 text-right text-purple-700">{formatRupiah(r.total_qris)}</td>
                      <td className="px-4 py-3 text-right text-red-600">{formatRupiah(r.total_pengeluaran)}</td>
                      <td className={`px-4 py-3 text-right font-bold ${r.keuntungan >= 0 ? 'text-green-700' : 'text-red-700'}`}>{formatRupiah(r.keuntungan)}</td>
                    </tr>
                  ))}
                  {/* Grand total row */}
                  {gt && (
                    <tr className="bg-blue-50 border-t-2 border-blue-200 font-bold">
                      <td className="px-4 py-3 text-blue-800">TOTAL KESELURUHAN</td>
                      <td className="px-4 py-3 text-right text-blue-800">{formatRupiah(gt.total_pemasukan)}</td>
                      <td className="px-4 py-3 text-right text-blue-700">{formatRupiah(gt.total_tunai)}</td>
                      <td className="px-4 py-3 text-right text-purple-700">{formatRupiah(gt.total_qris)}</td>
                      <td className="px-4 py-3 text-right text-red-700">{formatRupiah(gt.total_pengeluaran)}</td>
                      <td className={`px-4 py-3 text-right ${gt.keuntungan >= 0 ? 'text-green-700' : 'text-red-700'}`}>{formatRupiah(gt.keuntungan)}</td>
                    </tr>
                  )}
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Expenses */}
      {expenses.length > 0 && (
        <div className="card mt-6">
          <h3 className="font-bold text-gray-800 mb-3 flex items-center gap-2">
            <TrendingDown size={18} className="text-red-500" /> Pengeluaran Terbaru
          </h3>
          <div className="space-y-2 max-h-48 overflow-y-auto">
            {expenses.slice(0, 20).map(e => (
              <div key={e.id} className="flex justify-between items-center py-2 border-b border-gray-100 last:border-0 text-sm">
                <div>
                  <p className="font-medium">{e.description}</p>
                  <p className="text-xs text-gray-500">{e.expense_date} · {e.user_name}</p>
                </div>
                <span className="font-semibold text-red-600">{formatRupiah(e.amount)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
