import React, { useEffect, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import toast from 'react-hot-toast';
import {
  X, Smartphone, Wifi, ShieldAlert, Copy, Check, RefreshCw, KeyRound
} from 'lucide-react';
import { scannerAPI } from '../api';
import { useScanner } from '../contexts/ScannerContext';

export default function ScannerPairingModal({ onClose }) {
  const { scannerConnected, scannerCount } = useScanner();
  const [info, setInfo] = useState(null);
  const [selectedIp, setSelectedIp] = useState('');
  const [loading, setLoading] = useState(true);
  const [regenerating, setRegenerating] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadInfo = async () => {
    setLoading(true);
    try {
      const data = await scannerAPI.pairingInfo();
      setInfo(data);
      setSelectedIp(data.primaryIp || '127.0.0.1');
    } catch (err) {
      toast.error(err.message || 'Gagal memuat info pairing');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInfo();
  }, []);

  const handleRegeneratePin = async () => {
    setRegenerating(true);
    try {
      const data = await scannerAPI.regeneratePin();
      setInfo(data);
      if (data.primaryIp) setSelectedIp(data.primaryIp);
      toast.success('PIN pairing baru dibuat');
    } catch (err) {
      toast.error(err.message || 'Gagal mengganti PIN');
    } finally {
      setRegenerating(false);
    }
  };

  const scannerUrl = info
    ? `https://${selectedIp || info.primaryIp}:${info.httpsPort}/scanner?pin=${info.pin}`
    : '';

  const handleCopy = async () => {
    if (!scannerUrl) return;
    try {
      await navigator.clipboard.writeText(scannerUrl);
      setCopied(true);
      toast.success('URL disalin');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Gagal menyalin URL');
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6 max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center">
              <Smartphone size={22} />
            </div>
            <div>
              <h3 className="text-lg font-bold text-gray-900">Hubungkan HP Scanner</h3>
              <p className="text-xs text-gray-500">Gunakan kamera HP sebagai scanner QR &amp; Barcode nirkabel</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100"
            aria-label="Tutup"
          >
            <X size={20} />
          </button>
        </div>

        {/* Live Status Banner */}
        <div
          className={`flex items-center justify-between px-4 py-2.5 rounded-xl border mb-4 ${
            scannerConnected
              ? 'bg-green-50 border-green-200 text-green-800'
              : 'bg-gray-50 border-gray-200 text-gray-700'
          }`}
        >
          <div className="flex items-center gap-2 text-sm font-semibold">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                scannerConnected ? 'bg-green-500 animate-pulse' : 'bg-red-500'
              }`}
            />
            <span>
              Status: {scannerConnected ? `Terhubung (${scannerCount} HP)` : 'Terputus'}
            </span>
          </div>
          <button
            onClick={loadInfo}
            disabled={loading}
            className="text-xs flex items-center gap-1 text-blue-600 hover:text-blue-800 font-medium"
            title="Refresh IP Jaringan"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            Refresh IP
          </button>
        </div>

        {loading && !info ? (
          <div className="py-12 text-center text-gray-500 text-sm">
            Mendeteksi alamat IP jaringan lokal...
          </div>
        ) : info ? (
          <div className="space-y-4">
            {/* Network Interface Selector (if multiple LAN IPs detected) */}
            {info.lanIps && info.lanIps.length > 1 && (
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1 block">
                  Pilih Adapter Jaringan Wi-Fi / LAN
                </label>
                <select
                  className="input-field text-sm"
                  value={selectedIp}
                  onChange={(e) => setSelectedIp(e.target.value)}
                >
                  {info.lanIps.map((iface) => (
                    <option key={`${iface.name}-${iface.address}`} value={iface.address}>
                      {iface.address} ({iface.name})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* QR Code + PIN Card */}
            <div className="bg-gray-50 border border-gray-200 rounded-2xl p-4 flex flex-col sm:flex-row items-center gap-5">
              <div className="bg-white p-3 rounded-xl border border-gray-200 shadow-sm shrink-0">
                <QRCodeCanvas value={scannerUrl} size={164} level="M" includeMargin />
              </div>

              <div className="flex-1 w-full text-center sm:text-left space-y-3">
                <div>
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                    1. Scan QR Code dengan Kamera HP
                  </p>
                  <p className="text-xs text-gray-600 mt-0.5">
                    Atau buka link di bawah melalui Chrome (Android) / Safari (iPhone).
                  </p>
                </div>

                {/* Pairing PIN */}
                <div className="bg-white border border-blue-200 rounded-xl p-3">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-semibold text-gray-500 flex items-center gap-1">
                      <KeyRound size={13} className="text-blue-600" />
                      PIN Pairing (4 Digit)
                    </span>
                    <button
                      onClick={handleRegeneratePin}
                      disabled={regenerating}
                      className="text-xs text-blue-600 hover:underline font-medium"
                    >
                      {regenerating ? 'Membuat...' : 'Ganti PIN'}
                    </button>
                  </div>
                  <p className="text-2xl font-mono font-bold tracking-[0.35em] text-blue-700">
                    {info.pin}
                  </p>
                </div>
              </div>
            </div>

            {/* Manual URL */}
            <div>
              <label className="text-xs font-semibold text-gray-600 mb-1 block">
                URL Scanner Manual
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  readOnly
                  value={scannerUrl}
                  onClick={(e) => e.target.select()}
                  className="input-field font-mono text-xs bg-gray-50 text-gray-800"
                />
                <button
                  onClick={handleCopy}
                  className="btn-secondary px-3 flex items-center gap-1.5 text-xs shrink-0"
                >
                  {copied ? <Check size={15} className="text-green-600" /> : <Copy size={15} />}
                  {copied ? 'Disalin' : 'Salin'}
                </button>
              </div>
            </div>

            {/* Instructions Note (Indonesian) */}
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 space-y-2 text-xs text-amber-900">
              <div className="flex items-start gap-2">
                <Wifi size={16} className="text-amber-700 shrink-0 mt-0.5" />
                <p>
                  <strong>Jaringan Sama:</strong> Pastikan HP dan laptop terhubung ke jaringan{' '}
                  <strong>Wi-Fi atau Hotspot yang sama</strong> (IP laptop terdeteksi:{' '}
                  <span className="font-mono font-semibold">{selectedIp}</span>).
                </p>
              </div>
              <div className="flex items-start gap-2">
                <ShieldAlert size={16} className="text-amber-700 shrink-0 mt-0.5" />
                <p>
                  <strong>Sertifikat Keamanan (HTTPS):</strong> Saat pertama kali dibuka di HP, jika muncul peringatan koneksi tidak aman (self-signed SSL), ketuk{' '}
                  <strong>Lanjutan (Advanced) → Lanjutkan ke situs (Proceed)</strong> agar browser HP mengizinkan akses kamera.
                </p>
              </div>
            </div>
          </div>
        ) : null}

        <div className="mt-5 flex justify-end">
          <button onClick={onClose} className="btn-primary px-6">
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
