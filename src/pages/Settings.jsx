import React, { useState, useEffect } from 'react';
import { settingsAPI } from '../api';
import { formatRupiah } from '../utils';
import toast from 'react-hot-toast';
import { Store, Save } from 'lucide-react';
import QrisSettings from '../components/QrisSettings';

export default function Settings() {
  const [storeName, setStoreName] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    settingsAPI.get().then(s => { if (s) setStoreName(s.store_name || ''); }).catch(() => {});
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!storeName.trim()) return toast.error('Nama toko tidak boleh kosong');
    setLoading(true);
    try {
      await settingsAPI.updateStoreName(storeName);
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
        <p className="text-gray-500 text-sm">Konfigurasi nama toko dan QRIS pembayaran</p>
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

      {/* QRIS */}
      <div className="mb-6">
        <h3 className="font-bold text-gray-800 mb-4">Pengaturan QRIS Pembayaran</h3>
        <QrisSettings />
      </div>
    </div>
  );
}
