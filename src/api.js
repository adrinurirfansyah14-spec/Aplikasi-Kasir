// API base URL - auto-detected based on environment
export const getBaseUrl = () => {
  if (window.electronAPI) return 'http://127.0.0.1:5000';
  return '';  // Vite proxy handles /api in dev, same-origin in production/mobile
};

const BASE = getBaseUrl();

async function request(method, path, body = null, isFormData = false, extraHeaders = {}) {
  const opts = {
    method,
    credentials: 'include',
    headers: isFormData
      ? { ...extraHeaders }
      : { 'Content-Type': 'application/json', ...extraHeaders },
  };
  if (body) opts.body = isFormData ? body : JSON.stringify(body);
  const res = await fetch(`${BASE}${path}`, opts);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    const error = new Error(err.message || 'Terjadi kesalahan');
    error.status = res.status;
    throw error;
  }
  // Check if response is a file download
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/sql') || contentType.includes('application/octet-stream')) {
    return res.blob();
  }
  return res.json();
}

// Auth
export const authAPI = {
  login: (data) => request('POST', '/api/auth/login', data),
  logout: () => request('POST', '/api/auth/logout'),
  me: () => request('GET', '/api/auth/me'),
  verifyPin: (pin) => request('POST', '/api/auth/verify-pin', { pin }),
};

// Products
export const productsAPI = {
  list: (search = '') => request('GET', `/api/products${search ? `?search=${encodeURIComponent(search)}` : ''}`),
  byQr: (qrCode) => request('GET', `/api/products/by-qr/${encodeURIComponent(qrCode)}`),
  byQrWithPin: (qrCode, pin) => request('GET', `/api/products/qr/${encodeURIComponent(qrCode)}`, null, false, { 'x-scanner-pin': pin }),
  lookupBarcode: (code) => request('GET', `/api/products/lookup/${encodeURIComponent(code)}`),
  lookupBarcodeWithPin: (code, pin) => request('GET', `/api/products/lookup/${encodeURIComponent(code)}`, null, false, { 'x-scanner-pin': pin }),
  create: (data) => request('POST', '/api/products', data),
  createWithPin: (data, pin) => request('POST', '/api/products', data, false, { 'x-scanner-pin': pin }),
  update: (id, data) => request('PUT', `/api/products/${id}`, data),
  updateWithPin: (id, data, pin) => request('PUT', `/api/products/${id}`, data, false, { 'x-scanner-pin': pin }),
  delete: (id) => request('DELETE', `/api/products/${id}`),
};

// Scanner pairing
export const scannerAPI = {
  pairingInfo: () => request('GET', '/api/scanner/pairing-info'),
  regeneratePin: () => request('POST', '/api/scanner/regenerate-pin'),
  verifyPin: (pin) => request('POST', '/api/scanner/verify-pin', { pin }),
};

// Transactions
export const transactionsAPI = {
  create: (data) => request('POST', '/api/transactions', data),
  list: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return request('GET', `/api/transactions${q ? `?${q}` : ''}`);
  },
  get: (id) => request('GET', `/api/transactions/${id}`),
  void: (id, data) => request('POST', `/api/transactions/${id}/void`, data),
  closeShift: (data) => request('POST', '/api/transactions/close-shift', data),
};

// Expenses
export const expensesAPI = {
  list: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return request('GET', `/api/expenses${q ? `?${q}` : ''}`);
  },
  create: (data) => request('POST', '/api/expenses', data),
  delete: (id) => request('DELETE', `/api/expenses/${id}`),
};

// Reports
export const reportsAPI = {
  summary: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return request('GET', `/api/reports/summary${q ? `?${q}` : ''}`);
  },
};

// Settings
export const settingsAPI = {
  get: () => request('GET', '/api/settings'),
  updateStoreName: (store_name) => request('PUT', '/api/settings/store-name', { store_name }),
  uploadQris: (file) => {
    const fd = new FormData();
    fd.append('qris_image', file);
    return request('POST', '/api/settings/qris-image', fd, true);
  },
};

// Users
export const usersAPI = {
  list: () => request('GET', '/api/users'),
  create: (data) => request('POST', '/api/users', data),
  update: (id, data) => request('PUT', `/api/users/${id}`, data),
  delete: (id) => request('DELETE', `/api/users/${id}`),
};

// Backup
export const backupAPI = {
  downloadSql: async () => {
    const res = await fetch(`${BASE}/api/backup/sql`, { credentials: 'include' });
    if (!res.ok) throw new Error('Gagal membuat backup');
    return res.blob();
  },
};

// Health
export const healthAPI = {
  check: () => request('GET', '/api/health'),
};
