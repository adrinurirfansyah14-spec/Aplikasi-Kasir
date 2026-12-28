import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useScanner } from '../contexts/ScannerContext';
import { useSettings } from '../contexts/SettingsContext';
import ScannerPairingModal from './ScannerPairingModal';
import {
  ShoppingCart, Package, FileText, BarChart2, Settings,
  Users, LogOut, Store, Smartphone
} from 'lucide-react';
import toast from 'react-hot-toast';

const navItems = [
  { to: '/kasir', label: 'Kasir', icon: ShoppingCart, roles: ['admin', 'kasir'] },
  { to: '/transaksi', label: 'Transaksi', icon: FileText, roles: ['admin', 'kasir'] },
  { to: '/produk', label: 'Produk', icon: Package, roles: ['admin'] },
  { to: '/laporan', label: 'Laporan', icon: BarChart2, roles: ['admin'] },
  { to: '/pengguna', label: 'Pengguna', icon: Users, roles: ['admin'] },
  { to: '/pengaturan', label: 'Pengaturan', icon: Settings, roles: ['admin'] },
];

export default function Layout({ children }) {
  const { user, logout } = useAuth();
  const { scannerConnected, scannerCount } = useScanner();
  const { settings } = useSettings();
  const [pairingOpen, setPairingOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = async () => {
    await logout();
    toast.success('Berhasil keluar');
    navigate('/');
  };

  const visibleNav = navItems.filter(n => n.roles.includes(user?.role));
  const currentNav = navItems.find(n => location.pathname.startsWith(n.to));

  return (
    <div className="flex h-screen bg-gray-50">
      {/* Sidebar */}
      <aside className="w-56 bg-blue-800 flex flex-col text-white shrink-0">
        {/* Logo */}
        <div className="p-4 border-b border-blue-700">
          <div className="flex items-center gap-2">
            <Store size={22} />
            <div>
              <p className="font-bold text-sm leading-tight truncate max-w-[140px]">
                {settings?.store_name || 'Aplikasi Kasir'}
              </p>
              <p className="text-blue-300 text-xs">POS System</p>
            </div>
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 py-3 overflow-y-auto">
          {visibleNav.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex items-center gap-3 px-4 py-2.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-blue-900 text-white border-r-4 border-white'
                    : 'text-blue-200 hover:bg-blue-700 hover:text-white'
                }`
              }
            >
              <Icon size={18} />
              {label}
            </NavLink>
          ))}
        </nav>

        {/* User info */}
        <div className="p-4 border-t border-blue-700">
          <div className="mb-3">
            <p className="text-xs text-blue-300">Login sebagai</p>
            <p className="text-sm font-semibold truncate">{user?.name}</p>
            <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
              user?.role === 'admin' ? 'bg-yellow-500 text-yellow-900' : 'bg-blue-500 text-white'
            }`}>
              {user?.role === 'admin' ? 'Admin' : 'Kasir'}
            </span>
          </div>
          <button
            onClick={handleLogout}
            className="flex items-center gap-2 text-sm text-blue-300 hover:text-white transition-colors w-full"
          >
            <LogOut size={16} />
            Keluar
          </button>
        </div>
      </aside>

      {/* Main area with Top Navigation Bar */}
      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="h-14 bg-white border-b border-gray-200 px-6 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-gray-700">
              {currentNav ? currentNav.label : 'Aplikasi Kasir'}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => setPairingOpen(true)}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-xs font-semibold transition-all shadow-sm ${
                scannerConnected
                  ? 'bg-green-50 border-green-300 text-green-800 hover:bg-green-100'
                  : 'bg-gray-50 border-gray-300 text-gray-700 hover:bg-gray-100'
              }`}
              title="Klik untuk menghubungkan HP sebagai QR/Barcode Scanner"
            >
              <Smartphone size={15} className={scannerConnected ? 'text-green-600' : 'text-gray-500'} />
              <span className={`w-2 h-2 rounded-full ${scannerConnected ? 'bg-green-500 animate-pulse' : 'bg-red-500'}`} />
              <span>
                HP Scanner: {scannerConnected ? `Terhubung${scannerCount > 1 ? ` (${scannerCount})` : ''}` : 'Terputus'}
              </span>
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto">
          {children}
        </main>
      </div>

      {pairingOpen && (
        <ScannerPairingModal onClose={() => setPairingOpen(false)} />
      )}
    </div>
  );
}
