import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import toast from 'react-hot-toast';
import {
  Camera, Flashlight, RefreshCw, ShoppingCart, PackagePlus,
  CheckCircle2, AlertCircle, Wifi, WifiOff, KeyRound, Plus, X, Volume2, VolumeX, Keyboard
} from 'lucide-react';
import { productsAPI, scannerAPI } from '../api';
import { formatRupiah, parseScannedPayload } from '../utils';

const SUPPORTED_FORMATS = [
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.CODE_128,
];

const SCANNER_ELEMENT_ID = 'mobile-qr-barcode-reader';

export default function MobileScanner() {
  const [searchParams, setSearchParams] = useSearchParams();

  // Pairing & Socket state
  const [pinInput, setPinInput] = useState(() => searchParams.get('pin') || sessionStorage.getItem('scanner_pin') || '');
  const [verifiedPin, setVerifiedPin] = useState('');
  const [verifying, setVerifying] = useState(Boolean(searchParams.get('pin') || sessionStorage.getItem('scanner_pin')));
  const [pinError, setPinError] = useState('');
  const [socketConnected, setSocketConnected] = useState(false);
  const socketRef = useRef(null);

  // Mode Tabs: 'checkout' | 'inventory'
  const [activeTab, setActiveTab] = useState('checkout');
  const activeTabRef = useRef('checkout');
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  // Camera state
  const html5QrRef = useRef(null);
  const [cameras, setCameras] = useState([]);
  const [cameraIndex, setCameraIndex] = useState(0);
  const [facingMode, setFacingMode] = useState('environment');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const soundEnabledRef = useRef(true);
  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  // AudioContext for beep feedback
  const audioCtxRef = useRef(null);
  const unlockAudio = useCallback(() => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
    } catch {}
  }, []);

  const playBeep = useCallback((type = 'success') => {
    if (navigator.vibrate) {
      navigator.vibrate(type === 'success' ? 80 : [60, 50, 60]);
    }
    if (!soundEnabledRef.current) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      if (type === 'success') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1760, ctx.currentTime);
        gain.gain.setValueAtTime(0.18, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.11);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.12);
      } else {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(340, ctx.currentTime);
        osc.frequency.setValueAtTime(260, ctx.currentTime + 0.1);
        gain.gain.setValueAtTime(0.2, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.23);
      }
    } catch {}
  }, []);

  // Tab 1 (Checkout) state
  const [lastCheckoutFeedback, setLastCheckoutFeedback] = useState(null);
  const [scanHistory, setScanHistory] = useState([]);

  // Tab 2 (Inventory) state
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const [inventoryModal, setInventoryModal] = useState(null); // null | { mode: 'create'|'edit', qr_code, product?, name, selling_price, stock, addStock }
  const [savingInventory, setSavingInventory] = useState(false);
  const [manualCodeInput, setManualCodeInput] = useState('');
  const [showManualEntry, setShowManualEntry] = useState(false);

  const inventoryOpenRef = useRef(false);
  useEffect(() => {
    inventoryOpenRef.current = Boolean(inventoryModal) || inventoryLoading;
  }, [inventoryModal, inventoryLoading]);

  // Cooldown tracking to prevent duplicate rapid triggers from continuous video frames
  const lastScanRef = useRef({ code: '', time: 0 });
  const processingScanRef = useRef(false);

  // Verify PIN helper
  const verifyPinCode = useCallback(async (pinToVerify) => {
    const clean = String(pinToVerify || '').trim();
    if (!clean) {
      setVerifying(false);
      return;
    }
    setVerifying(true);
    setPinError('');
    try {
      await scannerAPI.verifyPin(clean);
      sessionStorage.setItem('scanner_pin', clean);
      setVerifiedPin(clean);
      setSearchParams({ pin: clean }, { replace: true });
    } catch (err) {
      sessionStorage.removeItem('scanner_pin');
      setVerifiedPin('');
      setPinError(err.message || 'PIN pairing tidak valid');
    } finally {
      setVerifying(false);
    }
  }, [setSearchParams]);

  // Auto-verify PIN from URL or sessionStorage on mount
  useEffect(() => {
    const initialPin = searchParams.get('pin') || sessionStorage.getItem('scanner_pin');
    if (initialPin) {
      verifyPinCode(initialPin);
    } else {
      setVerifying(false);
    }
  }, []); // run once on mount

  // Connect Socket.io once PIN is verified
  useEffect(() => {
    if (!verifiedPin) return;

    const sock = io(window.location.origin, {
      auth: { role: 'mobile', pin: verifiedPin },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1500,
    });

    sock.on('connect', () => setSocketConnected(true));
    sock.on('disconnect', () => setSocketConnected(false));
    sock.on('connect_error', () => setSocketConnected(false));
    sock.on('auth-error', (err) => {
      setSocketConnected(false);
      sessionStorage.removeItem('scanner_pin');
      setVerifiedPin('');
      setPinError(err?.message || 'PIN pairing tidak valid atau sudah diperbarui');
      toast.error(err?.message || 'Koneksi ditolak');
    });

    socketRef.current = sock;
    return () => {
      sock.disconnect();
      socketRef.current = null;
      setSocketConnected(false);
    };
  }, [verifiedPin]);

  // Pause / resume camera helper
  const pauseCamera = useCallback(() => {
    const qr = html5QrRef.current;
    if (qr && qr.isScanning) {
      try { qr.pause(true); } catch {}
    }
  }, []);

  const resumeCamera = useCallback(() => {
    const qr = html5QrRef.current;
    if (qr) {
      try { qr.resume(); } catch {}
    }
  }, []);

  // Open Tab 2 inventory form for a scanned/entered code
  const openInventoryForCode = useCallback(async (rawCode) => {
    const parsed = parseScannedPayload(rawCode);
    const cleanCode = parsed.code;
    if (!cleanCode) return;

    setInventoryLoading(true);
    pauseCamera();
    try {
      const product = await productsAPI.byQrWithPin(cleanCode, verifiedPin);
      playBeep('success');
      setInventoryModal({
        mode: 'edit',
        product,
        qr_code: product.qr_code,
        name: product.name,
        selling_price: String(parseFloat(product.selling_price) || 0),
        currentStock: Number(product.stock || 0),
        addStock: '0',
      });
    } catch (err) {
      if (err.status === 404) {
        playBeep('success');
        let autoName = parsed.name || '';
        let autoSource = autoName ? 'Data QR Code' : '';

        // Auto-lookup product name from global barcode catalog when available
        if (!autoName && /^\d{8,14}$/.test(cleanCode)) {
          try {
            const lookup = await productsAPI.lookupBarcodeWithPin(cleanCode, verifiedPin);
            if (lookup?.found && lookup.name) {
              autoName = lookup.name;
              autoSource = lookup.source || 'Katalog Barcode';
            }
          } catch {}
        }

        setInventoryModal({
          mode: 'create',
          qr_code: cleanCode,
          name: autoName,
          selling_price: parsed.selling_price || '',
          stock: parsed.stock || '0',
          autoSource,
        });
      } else if (err.status === 401) {
        playBeep('error');
        toast.error('PIN pairing kadaluarsa, silakan masukkan ulang PIN');
        sessionStorage.removeItem('scanner_pin');
        setVerifiedPin('');
      } else {
        playBeep('error');
        toast.error(err.message || 'Gagal memeriksa produk');
        resumeCamera();
      }
    } finally {
      setInventoryLoading(false);
    }
  }, [verifiedPin, pauseCamera, resumeCamera, playBeep]);

  // Handle decoded QR / Barcode
  const handleCodeDetected = useCallback(async (decodedText) => {
    const raw = String(decodedText || '').trim();
    if (!raw) return;
    const parsed = parseScannedPayload(raw);
    const code = parsed.code;
    if (!code) return;

    // Ignore frames while Tab 2 form is open
    if (activeTabRef.current === 'inventory' && inventoryOpenRef.current) {
      return;
    }

    const now = Date.now();
    const isSameCode = lastScanRef.current.code === code;
    const elapsed = now - lastScanRef.current.time;

    if (processingScanRef.current) return;
    if ((isSameCode && elapsed < 1600) || (!isSameCode && elapsed < 900)) {
      return;
    }

    lastScanRef.current = { code, time: now };

    if (activeTabRef.current === 'checkout') {
      const sock = socketRef.current;
      if (!sock || !sock.connected) {
        playBeep('error');
        toast.error('Tidak terhubung ke Kasir Desktop');
        return;
      }

      processingScanRef.current = true;
      sock.emit('mobile-scan-checkout', { code }, (res) => {
        processingScanRef.current = false;
        if (res?.ok && res.product) {
          playBeep('success');
          const entry = {
            id: `${Date.now()}-${Math.random()}`,
            ok: true,
            code,
            name: res.product.name,
            price: res.product.selling_price,
            stock: res.product.stock,
            time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          };
          setLastCheckoutFeedback(entry);
          setScanHistory((prev) => [entry, ...prev].slice(0, 8));
        } else {
          playBeep('error');
          const msg = res?.message || `Produk belum terdaftar: ${code}`;
          toast.error(msg, { duration: 2500 });
          const entry = {
            id: `${Date.now()}-${Math.random()}`,
            ok: false,
            code,
            rawCode: raw,
            message: msg,
            time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          };
          setLastCheckoutFeedback(entry);
          setScanHistory((prev) => [entry, ...prev].slice(0, 8));
        }
      });
    } else {
      await openInventoryForCode(raw);
    }
  }, [playBeep, openInventoryForCode]);

  const handleCodeDetectedRef = useRef(handleCodeDetected);
  useEffect(() => {
    handleCodeDetectedRef.current = handleCodeDetected;
  }, [handleCodeDetected]);

  // Start / restart camera
  const startCamera = useCallback(async (overrideCamIndex = null, overrideFacing = null) => {
    setCameraError('');
    setTorchSupported(false);
    setTorchOn(false);

    // Stop any existing instance first
    if (html5QrRef.current) {
      try {
        if (html5QrRef.current.isScanning) {
          await html5QrRef.current.stop();
        }
        html5QrRef.current.clear();
      } catch {}
      html5QrRef.current = null;
      setCameraActive(false);
    }

    const container = document.getElementById(SCANNER_ELEMENT_ID);
    if (!container) return;

    const qr = new Html5Qrcode(SCANNER_ELEMENT_ID, {
      formatsToSupport: SUPPORTED_FORMATS,
      useBarCodeDetectorIfSupported: true,
      verbose: false,
    });
    html5QrRef.current = qr;

    const scanConfig = {
      fps: 12,
      qrbox: (viewfinderWidth, viewfinderHeight) => {
        const w = Math.min(Math.floor(viewfinderWidth * 0.85), 340);
        const h = Math.min(Math.floor(viewfinderHeight * 0.58), 210);
        return { width: Math.max(w, 200), height: Math.max(h, 130) };
      },
      aspectRatio: 1.333,
      disableFlip: false,
    };

    try {
      let cameraList = cameras;
      if (cameraList.length === 0) {
        try {
          cameraList = await Html5Qrcode.getCameras();
          if (cameraList && cameraList.length > 0) {
            setCameras(cameraList);
          }
        } catch {
          cameraList = [];
        }
      }

      let targetConfig;
      if (overrideCamIndex !== null && cameraList[overrideCamIndex]) {
        targetConfig = cameraList[overrideCamIndex].id;
      } else if (overrideFacing) {
        targetConfig = { facingMode: overrideFacing };
      } else if (cameraList.length > 0) {
        // Prefer rear camera on first start
        const backIdx = cameraList.findIndex((c) => /back|rear|belakang|environment/i.test(c.label));
        const idx = backIdx >= 0 ? backIdx : cameraList.length - 1;
        setCameraIndex(idx);
        targetConfig = cameraList[idx].id;
      } else {
        targetConfig = { facingMode: facingMode };
      }

      await qr.start(
        targetConfig,
        scanConfig,
        (decodedText) => handleCodeDetectedRef.current(decodedText),
        () => {}
      );

      setCameraActive(true);

      // Check torch / flashlight support
      try {
        const caps = qr.getRunningTrackCameraCapabilities();
        const torch = caps?.torchFeature?.();
        if (torch && torch.isSupported()) {
          setTorchSupported(true);
        }
      } catch {}
    } catch (err) {
      setCameraActive(false);
      const msg = String(err?.message || err || '');
      if (/NotAllowedError|Permission/i.test(msg)) {
        setCameraError('Izin kamera ditolak. Izinkan akses kamera di pengaturan browser lalu ketuk Aktifkan Kamera.');
      } else if (/NotFoundError|Requested device not found/i.test(msg)) {
        setCameraError('Kamera tidak ditemukan pada perangkat ini.');
      } else if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost') {
        setCameraError('Browser membutuhkan koneksi HTTPS untuk mengakses kamera. Buka URL https:// dari modal pairing.');
      } else {
        setCameraError(`Gagal membuka kamera: ${msg || 'Pastikan tidak dipakai aplikasi lain'}`);
      }
    }
  }, [cameras, facingMode]);

  // Mount camera after PIN is verified
  useEffect(() => {
    if (!verifiedPin) return;
    let cancelled = false;

    const timer = setTimeout(() => {
      if (!cancelled) startCamera();
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      const qr = html5QrRef.current;
      if (qr) {
        const stopFn = async () => {
          try {
            if (qr.isScanning) await qr.stop();
            qr.clear();
          } catch {}
        };
        stopFn();
        html5QrRef.current = null;
      }
      setCameraActive(false);
    };
  }, [verifiedPin]); // eslint-disable-line react-hooks/exhaustive-deps

  // Switch between back / front cameras
  const handleSwitchCamera = async () => {
    unlockAudio();
    if (cameras.length > 1) {
      const nextIdx = (cameraIndex + 1) % cameras.length;
      setCameraIndex(nextIdx);
      await startCamera(nextIdx, null);
    } else {
      const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
      setFacingMode(nextFacing);
      await startCamera(null, nextFacing);
    }
  };

  // Toggle flashlight / torch
  const handleToggleTorch = async () => {
    unlockAudio();
    const qr = html5QrRef.current;
    if (!qr || !qr.isScanning) return;
    try {
      const caps = qr.getRunningTrackCameraCapabilities();
      const torch = caps?.torchFeature?.();
      if (torch && torch.isSupported()) {
        const next = !torchOn;
        await torch.apply(next);
        setTorchOn(next);
      }
    } catch {
      toast.error('Flashlight tidak didukung kamera ini');
    }
  };

  // Save Inventory Form (Tab 2)
  const handleSaveInventory = async (e) => {
    e.preventDefault();
    if (!inventoryModal) return;

    const cleanName = String(inventoryModal.name || '').trim();
    const price = Number(inventoryModal.selling_price);
    if (!cleanName || isNaN(price) || price < 0) {
      return toast.error('Nama barang dan harga jual wajib diisi dengan benar');
    }

    setSavingInventory(true);
    try {
      if (inventoryModal.mode === 'create') {
        const initialStock = parseInt(inventoryModal.stock || '0', 10);
        await productsAPI.createWithPin(
          {
            qr_code: inventoryModal.qr_code,
            name: cleanName,
            selling_price: price,
            stock: isNaN(initialStock) || initialStock < 0 ? 0 : initialStock,
          },
          verifiedPin
        );
        toast.success(`"${cleanName}" disimpan ke database`);
      } else {
        const added = parseInt(inventoryModal.addStock || '0', 10);
        const newStock = Math.max(0, inventoryModal.currentStock + (isNaN(added) ? 0 : added));
        await productsAPI.updateWithPin(
          inventoryModal.product.id,
          {
            qr_code: inventoryModal.qr_code,
            name: cleanName,
            selling_price: price,
            stock: newStock,
          },
          verifiedPin
        );
        toast.success(`"${cleanName}" diperbarui (Stok: ${newStock})`);
      }

      playBeep('success');
      setInventoryModal(null);
      resumeCamera();
    } catch (err) {
      playBeep('error');
      toast.error(err.message || 'Gagal menyimpan produk');
    } finally {
      setSavingInventory(false);
    }
  };

  const handleCloseInventoryModal = () => {
    setInventoryModal(null);
    resumeCamera();
  };

  const handleSwitchToRegisterCode = (code) => {
    unlockAudio();
    setActiveTab('inventory');
    openInventoryForCode(code);
  };

  // ---------------------------------------------------------------------------
  // PIN Verification Screen (before pairing succeeds)
  // ---------------------------------------------------------------------------
  if (!verifiedPin) {
    return (
      <div
        className="min-h-screen bg-gradient-to-b from-blue-900 to-blue-700 flex items-center justify-center p-4"
        onClick={unlockAudio}
      >
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6">
          <div className="w-12 h-12 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center mx-auto mb-3">
            <KeyRound size={26} />
          </div>
          <h1 className="text-xl font-bold text-center text-gray-900">HP Scanner Kasir</h1>
          <p className="text-xs text-gray-500 text-center mt-1 mb-5">
            Masukkan 4-digit PIN Pairing yang tampil di layar laptop (Menu HP Scanner)
          </p>

          {verifying ? (
            <div className="py-6 text-center text-sm text-gray-600">Memverifikasi PIN...</div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                unlockAudio();
                verifyPinCode(pinInput);
              }}
              className="space-y-4"
            >
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="0000"
                className="input-field text-center text-3xl font-mono font-bold tracking-[0.4em] py-3"
                autoFocus
              />
              {pinError && (
                <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-center">
                  {pinError}
                </p>
              )}
              <button
                type="submit"
                disabled={pinInput.length < 4}
                className="btn-primary w-full py-3 text-base"
              >
                Hubungkan Scanner
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Main Mobile Companion UI
  // ---------------------------------------------------------------------------
  return (
    <div
      className="min-h-screen bg-slate-950 text-white flex flex-col max-w-md mx-auto"
      onClick={unlockAudio}
    >
      {/* Top Status Bar */}
      <header className="px-4 py-3 bg-slate-900 border-b border-slate-800 flex items-center justify-between sticky top-0 z-20">
        <div>
          <h1 className="text-sm font-bold leading-tight">HP Scanner POS</h1>
          <div className="flex items-center gap-1.5 mt-0.5">
            {socketConnected ? (
              <>
                <Wifi size={12} className="text-emerald-400" />
                <span className="text-[11px] text-emerald-400 font-medium">Terhubung ke Desktop</span>
              </>
            ) : (
              <>
                <WifiOff size={12} className="text-rose-400" />
                <span className="text-[11px] text-rose-400 font-medium">Menghubungkan...</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setSoundEnabled((v) => !v)}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
            title={soundEnabled ? 'Matikan Suara Beep' : 'Nyalakan Suara Beep'}
          >
            {soundEnabled ? <Volume2 size={17} /> : <VolumeX size={17} className="text-slate-400" />}
          </button>
          {torchSupported && (
            <button
              onClick={handleToggleTorch}
              className={`p-2 rounded-lg transition-colors ${
                torchOn ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
              }`}
              title="Lampu Flash"
            >
              <Flashlight size={17} />
            </button>
          )}
          <button
            onClick={handleSwitchCamera}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1 text-xs"
            title="Ganti Kamera Depan/Belakang"
          >
            <RefreshCw size={16} />
          </button>
        </div>
      </header>

      {/* Mode Tabs */}
      <div className="p-3 bg-slate-900/60 border-b border-slate-800">
        <div className="grid grid-cols-2 gap-2 bg-slate-900 p-1 rounded-xl border border-slate-800">
          <button
            onClick={() => {
              setActiveTab('checkout');
              if (inventoryModal) handleCloseInventoryModal();
            }}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-bold transition-all ${
              activeTab === 'checkout'
                ? 'bg-blue-600 text-white shadow'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <ShoppingCart size={15} />
            Scan ke Kasir
          </button>
          <button
            onClick={() => setActiveTab('inventory')}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-bold transition-all ${
              activeTab === 'inventory'
                ? 'bg-emerald-600 text-white shadow'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <PackagePlus size={15} />
            Input Barang &amp; Stok
          </button>
        </div>
      </div>

      {/* Camera Viewfinder */}
      <div className="p-3">
        <div className="relative rounded-2xl overflow-hidden bg-black border border-slate-800 shadow-lg">
          <div id={SCANNER_ELEMENT_ID} className="w-full min-h-[240px]" />

          {!cameraActive && !cameraError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/90 text-slate-300 p-4 text-center">
              <Camera size={32} className="mb-2 opacity-70 animate-pulse" />
              <p className="text-xs">Membuka kamera...</p>
            </div>
          )}

          {cameraError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/95 text-center p-5">
              <AlertCircle size={32} className="text-rose-400 mb-2" />
              <p className="text-xs text-rose-200 mb-3">{cameraError}</p>
              <button
                onClick={() => startCamera()}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-bold text-white"
              >
                Aktifkan Kamera
              </button>
            </div>
          )}

          {cameraActive && (
            <div className="px-3 py-1.5 bg-slate-900/80 text-[11px] text-slate-300 flex items-center justify-between border-t border-slate-800">
              <span>
                {activeTab === 'checkout'
                  ? 'Arahkan ke QR / Barcode untuk masuk keranjang kasir'
                  : 'Arahkan ke QR / Barcode untuk cek atau tambah barang'}
              </span>
              <span className="text-emerald-400 font-mono text-[10px]">QR + 1D</span>
            </div>
          )}
        </div>
      </div>

      {/* Tab Content */}
      <div className="flex-1 px-3 pb-6 space-y-3 overflow-y-auto">
        {activeTab === 'checkout' ? (
          <>
            {/* Live Checkout Confirmation Card */}
            {lastCheckoutFeedback ? (
              <div
                className={`rounded-2xl p-4 border ${
                  lastCheckoutFeedback.ok
                    ? 'bg-emerald-950/70 border-emerald-700 text-emerald-100'
                    : 'bg-rose-950/70 border-rose-700 text-rose-100'
                }`}
              >
                {lastCheckoutFeedback.ok ? (
                  <div className="flex items-start gap-3">
                    <CheckCircle2 size={24} className="text-emerald-400 shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0">
                      <p className="text-[11px] uppercase tracking-wider text-emerald-300 font-semibold">
                        Berhasil Dikirim ke Kasir
                      </p>
                      <p className="font-bold text-base truncate">{lastCheckoutFeedback.name}</p>
                      <div className="flex items-center justify-between mt-1">
                        <span className="text-lg font-bold text-emerald-300">
                          {formatRupiah(lastCheckoutFeedback.price)}
                        </span>
                        <span className="text-xs text-emerald-300/80">
                          Stok: {lastCheckoutFeedback.stock}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex items-start gap-3">
                      <AlertCircle size={22} className="text-rose-400 shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-sm">Barang Belum Terdaftar</p>
                        <p className="text-xs text-rose-200 font-mono truncate">
                          Kode: {lastCheckoutFeedback.code}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => handleSwitchToRegisterCode(lastCheckoutFeedback.rawCode || lastCheckoutFeedback.code)}
                      className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                    >
                      + Daftarkan Barang Ini ke Database
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-2xl p-4 bg-slate-900 border border-slate-800 text-center text-slate-400 text-xs">
                Belum ada scan pada sesi ini. Arahkan kamera ke barcode/QR produk.
              </div>
            )}

            {/* Recent Scan History */}
            {scanHistory.length > 0 && (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
                <p className="text-xs font-semibold text-slate-400 mb-2">Riwayat Scan Terakhir</p>
                <div className="space-y-1.5">
                  {scanHistory.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between text-xs py-1.5 px-2.5 rounded-lg bg-slate-950/70"
                    >
                      <div className="min-w-0 flex-1 pr-2">
                        <p className={`font-medium truncate ${item.ok ? 'text-white' : 'text-rose-300'}`}>
                          {item.ok ? item.name : `Tidak terdaftar (${item.code})`}
                        </p>
                        <p className="text-[10px] text-slate-500">{item.time}</p>
                      </div>
                      {item.ok && (
                        <span className="font-semibold text-emerald-400 shrink-0">
                          {formatRupiah(item.price)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          /* Tab 2: Input Barang Baru & Stok */
          <div className="space-y-3">
            {inventoryLoading && (
              <div className="rounded-2xl p-5 bg-slate-900 border border-slate-800 text-center text-sm text-slate-300">
                Memeriksa kode di database...
              </div>
            )}

            {!inventoryModal && !inventoryLoading && (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                <p className="text-xs text-slate-300">
                  Scan QR/Barcode produk untuk <strong>mendaftarkan barang baru</strong> atau{' '}
                  <strong>menambah stok &amp; update harga</strong> langsung ke MySQL.
                </p>

                <button
                  type="button"
                  onClick={() => setShowManualEntry((v) => !v)}
                  className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 flex items-center justify-center gap-2"
                >
                  <Keyboard size={15} />
                  {showManualEntry ? 'Tutup Input Kode Manual' : 'Atau Ketik Kode Barcode Manual'}
                </button>

                {showManualEntry && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!manualCodeInput.trim()) return;
                      openInventoryForCode(manualCodeInput.trim());
                      setManualCodeInput('');
                      setShowManualEntry(false);
                    }}
                    className="flex gap-2"
                  >
                    <input
                      type="text"
                      value={manualCodeInput}
                      onChange={(e) => setManualCodeInput(e.target.value)}
                      placeholder="Masukkan kode QR / barcode..."
                      className="flex-1 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-bold text-white"
                    >
                      Cek
                    </button>
                  </form>
                )}
              </div>
            )}

            {inventoryModal && (
              <form
                onSubmit={handleSaveInventory}
                className="bg-white text-gray-900 rounded-2xl p-4 shadow-xl space-y-3.5"
              >
                <div className="flex items-center justify-between border-b border-gray-100 pb-2.5">
                  <div>
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                        inventoryModal.mode === 'create'
                          ? 'bg-blue-100 text-blue-700'
                          : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      {inventoryModal.mode === 'create' ? 'Barang Baru' : 'Barang Terdaftar'}
                    </span>
                    <h2 className="font-bold text-base mt-1">
                      {inventoryModal.mode === 'create' ? 'Tambah ke Database' : 'Update Harga & Stok'}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={handleCloseInventoryModal}
                    className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                  >
                    <X size={20} />
                  </button>
                </div>

                <div>
                  <label className="text-xs font-semibold text-gray-600 block mb-1">
                    QR Code / Barcode
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={inventoryModal.qr_code}
                    className="input-field bg-gray-100 font-mono text-sm text-gray-700"
                  />
                </div>

                {inventoryModal.mode === 'edit' && (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex justify-between items-center text-xs">
                    <div>
                      <p className="text-emerald-700">Harga Saat Ini</p>
                      <p className="font-bold text-sm text-emerald-900">
                        {formatRupiah(inventoryModal.product.selling_price)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-emerald-700">Stok Saat Ini</p>
                      <p className="font-bold text-sm text-emerald-900">
                        {inventoryModal.currentStock} pcs
                      </p>
                    </div>
                  </div>
                )}

                {inventoryModal.mode === 'create' && inventoryModal.autoSource && (
                  <div className="bg-blue-50 border border-blue-200 rounded-xl p-2.5 text-xs text-blue-800">
                    Nama produk otomatis terisi dari <strong>{inventoryModal.autoSource}</strong>. Silakan periksa nama &amp; masukkan harga jual.
                  </div>
                )}

                <div>
                  <label className="text-xs font-semibold text-gray-600 block mb-1">
                    Nama Barang
                  </label>
                  <input
                    type="text"
                    required
                    value={inventoryModal.name}
                    onChange={(e) =>
                      setInventoryModal((m) => ({ ...m, name: e.target.value }))
                    }
                    placeholder="Contoh: Indomie Goreng 85g"
                    className="input-field text-sm"
                    autoFocus={inventoryModal.mode === 'create' && !inventoryModal.name}
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-gray-600 block mb-1">
                    {inventoryModal.mode === 'edit' ? 'Harga Jual Baru (Rp)' : 'Harga Jual (Rp)'}
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    required
                    value={inventoryModal.selling_price}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) =>
                      setInventoryModal((m) => ({ ...m, selling_price: e.target.value }))
                    }
                    placeholder="0"
                    className="input-field text-base font-bold"
                    autoFocus={inventoryModal.mode === 'create' && Boolean(inventoryModal.name)}
                  />
                </div>

                {inventoryModal.mode === 'create' ? (
                  <div>
                    <label className="text-xs font-semibold text-gray-600 block mb-1">
                      Stok Awal
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      value={inventoryModal.stock}
                      onChange={(e) =>
                        setInventoryModal((m) => ({ ...m, stock: e.target.value }))
                      }
                      placeholder="0"
                      className="input-field text-base font-bold"
                    />
                  </div>
                ) : (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-gray-600">
                        Tambah Stok Masuk
                      </label>
                      <span className="text-xs font-bold text-blue-700">
                        Stok Akhir:{' '}
                        {inventoryModal.currentStock + (parseInt(inventoryModal.addStock || '0', 10) || 0)}
                      </span>
                    </div>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      value={inventoryModal.addStock}
                      onChange={(e) =>
                        setInventoryModal((m) => ({ ...m, addStock: e.target.value }))
                      }
                      placeholder="0"
                      className="input-field text-base font-bold mb-2"
                    />
                    <div className="flex gap-1.5">
                      {[1, 5, 10, 20].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() =>
                            setInventoryModal((m) => ({
                              ...m,
                              addStock: String((parseInt(m.addStock || '0', 10) || 0) + n),
                            }))
                          }
                          className="flex-1 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 flex items-center justify-center gap-0.5"
                        >
                          <Plus size={12} /> {n}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={handleCloseInventoryModal}
                    className="btn-secondary flex-1 text-sm py-2.5"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingInventory}
                    className="btn-success flex-1 text-sm py-2.5"
                  >
                    {savingInventory
                      ? 'Menyimpan...'
                      : inventoryModal.mode === 'create'
                      ? 'Simpan ke Database'
                      : 'Simpan Perubahan'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
