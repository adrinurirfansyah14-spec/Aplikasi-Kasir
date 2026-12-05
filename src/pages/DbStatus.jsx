import React from 'react';
import { ServerCrash, RefreshCw } from 'lucide-react';

export default function DbStatus({ onRetry }) {
  return (
    <div className="min-h-screen bg-gradient-to-br from-red-700 to-red-500 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-8 text-center">
        <div className="inline-flex items-center justify-center w-20 h-20 bg-red-100 rounded-full mb-6">
          <ServerCrash size={40} className="text-red-600" />
        </div>
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Koneksi Database Gagal</h1>
        <p className="text-gray-600 mb-2">
          Aplikasi tidak dapat terhubung ke database MySQL/MariaDB.
        </p>
        <div className="bg-gray-50 rounded-lg p-4 text-left mb-6 text-sm text-gray-600 space-y-1">
          <p className="font-semibold text-gray-700">Pastikan:</p>
          <p>✅ MySQL/MariaDB (Laragon) sudah berjalan</p>
          <p>✅ File <code className="bg-gray-200 px-1 rounded">config.json</code> sudah dikonfigurasi</p>
          <p>✅ Kredensial database benar (host, port, user, password)</p>
          <p>✅ Database <code className="bg-gray-200 px-1 rounded">pos_kasir</code> dapat diakses</p>
        </div>
        <button
          onClick={onRetry}
          className="btn-primary w-full flex items-center justify-center gap-2 py-3"
        >
          <RefreshCw size={18} />
          Coba Hubungkan Ulang
        </button>
      </div>
    </div>
  );
}
