import React, { useState, useEffect } from 'react';
import { settingsAPI } from '../api';
import { Upload, Image, CheckCircle } from 'lucide-react';
import toast from 'react-hot-toast';

export default function QrisSettings() {
  const [settings, setSettings] = useState(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = React.useRef();

  useEffect(() => { settingsAPI.get().then(setSettings).catch(() => {}); }, []);

  const handleUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setUploading(true);
    try {
      const updated = await settingsAPI.uploadQris(file);
      setSettings(updated);
      toast.success('Gambar QRIS berhasil diperbarui');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  return (
    <div className="card border-2 border-dashed border-blue-200 bg-blue-50">
      <div className="flex items-start gap-4">
        <div className="shrink-0">
          {settings?.qris_image_path ? (
            <div className="relative">
              <img
                src={`http://127.0.0.1:5000${settings.qris_image_path}`}
                alt="QRIS"
                className="w-24 h-24 object-contain rounded-xl border-2 border-green-400 bg-white"
              />
              <CheckCircle size={18} className="absolute -top-2 -right-2 text-green-500 bg-white rounded-full" />
            </div>
          ) : (
            <div className="w-24 h-24 flex items-center justify-center bg-gray-100 rounded-xl border-2 border-dashed border-gray-300">
              <Image size={32} className="text-gray-400" />
            </div>
          )}
        </div>
        <div className="flex-1">
          <h3 className="font-bold text-gray-800 mb-1 flex items-center gap-2">
            Gambar QRIS Toko
            {settings?.qris_image_path && (
              <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-medium">✓ Aktif</span>
            )}
          </h3>
          <p className="text-sm text-gray-600 mb-3">
            {settings?.qris_image_path
              ? 'Gambar QRIS sudah dikonfigurasi. Klik "Ganti" untuk memperbarui.'
              : 'Upload gambar QRIS toko Anda. Akan ditampilkan saat pelanggan memilih metode QRIS.'}
          </p>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={handleUpload} className="hidden" />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="btn-primary flex items-center gap-2 text-sm py-2"
          >
            <Upload size={16} />
            {uploading ? 'Mengupload...' : settings?.qris_image_path ? 'Ganti Gambar QRIS' : 'Upload Gambar QRIS'}
          </button>
        </div>
      </div>
    </div>
  );
}
