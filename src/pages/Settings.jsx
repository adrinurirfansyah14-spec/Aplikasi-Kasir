import React, { useState, useEffect, useCallback } from 'react';
import { useSettings } from '../contexts/SettingsContext';
import {
  generateTestReceiptHtml,
  getSavedPrinterName,
  setSavedPrinterName,
  isVirtualPrinter,
} from '../utils';
import toast from 'react-hot-toast';
import { Store, Save, Printer, RefreshCw } from 'lucide-react';
import QrisSettings from '../components/QrisSettings';

export default function Settings() {
  const { settings, saveStoreName, refreshSettings } = useSettings();
  const [storeName, setStoreName] = useState(settings?.store_name || '');
  const [loading, setLoading] = useState(false);
  const [printers, setPrinters] = useState([]);
  const [selectedPrinter, setSelectedPrinter] = useState(() => getSavedPrinterName());
  const [loadingPrinters, setLoadingPrinters] = useState(false);
  const [testingPrint, setTestingPrint] = useState(false);

  const loadPrinters = useCallback(async () => {
    if (!window.electronAPI) return;
    setLoadingPrinters(true);
    try {
      const list = window.electronAPI.getPhysicalPrinters
        ? await window.electronAPI.getPhysicalPrinters()
        : (await window.electronAPI.getPrinters()).filter(
            (p) => !isVirtualPrinter(p.name) && !isVirtualPrinter(p.displayName)
          );
      setPrinters(Array.isArray(list) ? list : []);

      if (window.electronAPI.getPrinterConfig) {
        const cfg = await window.electronAPI.getPrinterConfig();
        const saved = cfg?.printerName || '';
        setSelectedPrinter(saved);
        setSavedPrinterName(saved);
      }
    } catch {
      toast.error('Gagal memuat daftar printer');
    } finally {
      setLoadingPrinters(false);
    }
  }, []);

  useEffect(() => {
    refreshSettings().then(s => { if (s?.store_name) setStoreName(s.store_name); }).catch(() => {});
    loadPrinters();
  }, [loadPrinters, refreshSettings]);

  useEffect(() => {
    if (settings?.store_name) {
      setStoreName(settings.store_name);
    }
  }, [settings?.store_name]);

  const handlePrinterChange = async (e) => {
    const val = e.target.value;
    setSelectedPrinter(val);
    setSavedPrinterName(val);
    try {
      if (window.electronAPI?.setPrinterConfig) {
        await window.electronAPI.setPrinterConfig(val);
      }
      toast.success(
        val
          ? `Printer disimpan ke config.json: ${val}`
          : 'Printer diatur ke deteksi otomatis (RONGTA / RPP02 / POS-58)'
      );
    } catch (err) {
      toast.error(`Gagal menyimpan printer: ${err?.message || 'Kesalahan'}`);
    }
  };

  const handleTestPrint = async () => {
    if (window.electronAPI?.printTestReceiptRaw) {
      setTestingPrint(true);
      try {
        const res = await window.electronAPI.printTestReceiptRaw({
          storeName: storeName || '',
          deviceName: selectedPrinter || undefined,
        });
        if (res?.success) {
          toast.success(`Tes cetak RAW dikirim ke ${res.printerName || 'printer'}`);
        } else {
          toast.error(`Gagal mencetak struk: ${res?.failureReason || 'Alasan tidak diketahui'}`);
        }
      } catch (err) {
        toast.error(`Gagal mencetak struk: ${err?.message || 'Kesalahan komunikasi printer'}`);
      } finally {
        setTestingPrint(false);
      }
      return;
    }

    const html = generateTestReceiptHtml(storeName || 'TOKO');
    if (window.electronAPI?.printReceiptSilent) {
      setTestingPrint(true);
      try {
        const res = await window.electronAPI.printReceiptSilent({
          html,
          deviceName: selectedPrinter || undefined,
        });
        if (res?.success) {
          toast.success(`Tes cetak dikirim ke ${res.printerName || 'printer'}`);
        } else {
          toast.error(`Gagal mencetak struk: ${res?.failureReason || 'Alasan tidak diketahui'}`);
        }
      } catch (err) {
        toast.error(`Gagal mencetak struk: ${err?.message || 'Kesalahan komunikasi printer'}`);
      } finally {
        setTestingPrint(false);
      }
    } else {
      toast.error('Fitur cetak thermal langsung hanya tersedia di aplikasi desktop');
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!storeName.trim()) return toast.error('Nama toko tidak boleh kosong');
    setLoading(true);
    try {
      const updated = await saveStoreName(storeName.trim());
      if (updated?.store_name) setStoreName(updated.store_name);
      toast.success('Nama toko berhasil diperbarui');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-6 max-w-2xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Pengaturan Toko</h1>
        <p className="text-gray-500 text-sm">Konfigurasi nama toko, printer thermal, dan QRIS pembayaran</p>
      </div>

      {/* Store name */}
      <form onSubmit={handleSave} className="card mb-6">
        <h3 className="font-bold text-gray-800 mb-4 flex items-center gap-2">
          <Store size={20} className="text-blue-600" /> Informasi Toko
        </h3>
        <div className="mb-4">
          <label className="text-sm font-medium text-gray-700 mb-1 block">Nama Toko</label>
          <input
            type="text"
            className="input-field"
            placeholder="Masukkan nama toko..."
            value={storeName}
            onChange={e => setStoreName(e.target.value)}
          />
          <p className="text-xs text-gray-500 mt-1">Nama ini akan muncul di struk pembayaran</p>
        </div>
        <button type="submit" disabled={loading} className="btn-primary flex items-center gap-2">
          <Save size={16} /> {loading ? 'Menyimpan...' : 'Simpan Nama Toko'}
        </button>
      </form>

      {/* Thermal Printer */}
      <div className="card mb-6">
        <h3 className="font-bold text-gray-800 mb-4 flex items-center gap-2">
          <Printer size={20} className="text-blue-600" /> Pengaturan Printer Thermal (58mm)
        </h3>
        <div className="mb-4">
          <label className="text-sm font-medium text-gray-700 mb-1 block">Pilih Printer Struk</label>
          <div className="flex gap-2">
            <select
              className="input-field flex-1"
              value={selectedPrinter}
              onChange={handlePrinterChange}
              disabled={!window.electronAPI?.getPrinters && !window.electronAPI?.getPhysicalPrinters}
            >
              <option value="">Otomatis (RONGTA / RPP02 / POS-58)</option>
              {printers.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.displayName || p.name}{p.isDefault ? ' (Default)' : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={loadPrinters}
              disabled={loadingPrinters || (!window.electronAPI?.getPrinters && !window.electronAPI?.getPhysicalPrinters)}
              className="btn-secondary flex items-center justify-center px-3"
              title="Muat ulang daftar printer"
            >
              <RefreshCw size={16} className={loadingPrinters ? 'animate-spin' : ''} />
            </button>
          </div>
          <p className="text-xs text-gray-500 mt-1">
            Mode cetak: RAW ESC/POS langsung ke Windows Spooler (disimpan di <code>config.json</code>). Printer virtual (PDF/XPS/OneNote/Fax) dikecualikan.
            {selectedPrinter && printers.length > 0 && !printers.some(p => p.name === selectedPrinter)
              ? ' Printer tersimpan sedang tidak terdeteksi.'
              : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={handleTestPrint}
          disabled={testingPrint}
          className="btn-primary flex items-center gap-2"
        >
          <Printer size={16} /> {testingPrint ? 'Mencetak...' : 'Tes Cetak Struk'}
        </button>
      </div>

      {/* QRIS */}
      <div className="mb-6">
        <h3 className="font-bold text-gray-800 mb-4">Pengaturan QRIS Pembayaran</h3>
        <QrisSettings />
      </div>
    </div>
  );
}
