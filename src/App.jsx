import React, { useState, useEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ScannerProvider } from './contexts/ScannerContext';
import { SettingsProvider } from './contexts/SettingsContext';
import Login from './pages/Login';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import Products from './pages/Products';
import Transactions from './pages/Transactions';
import Reports from './pages/Reports';
import Settings from './pages/Settings';
import Users from './pages/Users';
import DbStatus from './pages/DbStatus';
import MobileScanner from './pages/MobileScanner';
import { healthAPI } from './api';

function AppRoutes() {
  const { user, loading } = useAuth();
  const [dbOk, setDbOk] = useState(null);
  const location = useLocation();
  const isScannerRoute = location.pathname === '/scanner' || location.pathname === '/scanner/';

  useEffect(() => {
    // Check DB on mount
    healthAPI.check()
      .then(r => setDbOk(r.db === 'connected'))
      .catch(() => setDbOk(false));
  }, []);

  if (dbOk === null || (!isScannerRoute && loading)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-blue-700">
        <div className="text-white text-center">
          <div className="animate-spin w-12 h-12 border-4 border-white border-t-transparent rounded-full mx-auto mb-4"></div>
          <p className="text-lg font-semibold">Memuat Aplikasi Kasir...</p>
        </div>
      </div>
    );
  }

  if (!dbOk) return <DbStatus onRetry={() => {
    setDbOk(null);
    healthAPI.check().then(r => setDbOk(r.db === 'connected')).catch(() => setDbOk(false));
  }} />;

  // Mobile companion route (/scanner) uses pairing PIN verification instead of desktop session login
  if (isScannerRoute) {
    return (
      <Routes>
        <Route path="/scanner" element={<MobileScanner />} />
        <Route path="/scanner/*" element={<MobileScanner />} />
      </Routes>
    );
  }

  if (!user) return <Login />;

  return (
    <ScannerProvider>
      <SettingsProvider>
        <Layout>
          <Routes>
            <Route path="/" element={<Navigate to="/kasir" replace />} />
            <Route path="/kasir" element={<Dashboard />} />
            <Route path="/transaksi" element={<Transactions />} />
            {user.role === 'admin' && (
              <>
                <Route path="/produk" element={<Products />} />
                <Route path="/laporan" element={<Reports />} />
                <Route path="/pengaturan" element={<Settings />} />
                <Route path="/pengguna" element={<Users />} />
              </>
            )}
            <Route path="*" element={<Navigate to="/kasir" replace />} />
          </Routes>
        </Layout>
      </SettingsProvider>
    </ScannerProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Toaster
        position="top-right"
        toastOptions={{
          duration: 3000,
          style: { fontFamily: 'Segoe UI, sans-serif' },
          success: { style: { background: '#16a34a', color: '#fff' } },
          error: { style: { background: '#dc2626', color: '#fff' } },
        }}
      />
      <AppRoutes />
    </AuthProvider>
  );
}
