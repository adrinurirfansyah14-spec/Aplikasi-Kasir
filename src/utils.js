import { calculateItemPricing, hasBoxPricing, getOrderedTiers } from '../server/pricing.js';

export { calculateItemPricing, hasBoxPricing, getOrderedTiers };

// Format currency to Rupiah
export function formatRupiah(amount) {
  if (amount == null || isNaN(amount)) return 'Rp 0';
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

// Format date to Indonesian format
export function formatDate(dateStr) {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' });
}

export function formatDateTime(dateStr) {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  return d.toLocaleDateString('id-ID', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

export function formatDateInput(date = new Date()) {
  const d = new Date(date);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
}

// Download blob as file
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// Generate invoice number
export function generateInvoiceDisplay(id) {
  return id ? `#${String(id).padStart(6, '0')}` : '-';
}

// Parse number safely
export function parseNum(val) {
  const n = parseFloat(String(val).replace(/[^0-9.]/g, ''));
  return isNaN(n) ? 0 : n;
}

// Parse scanned QR/Barcode payload (supports plain barcode/QR or structured JSON / pipe format)
export function parseScannedPayload(raw) {
  const text = String(raw || '').trim();
  if (!text) return { code: '', name: '', selling_price: '', stock: '' };

  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const obj = JSON.parse(text);
      const code = obj.qr_code || obj.code || obj.barcode || obj.qr || '';
      const name = obj.name || obj.nama || obj.product_name || '';
      const price = obj.selling_price ?? obj.price ?? obj.harga ?? '';
      const stock = obj.stock ?? obj.stok ?? '';
      if (code) {
        return {
          code: String(code).trim(),
          name: name ? String(name).trim() : '',
          selling_price: price !== '' && price != null ? String(price) : '',
          stock: stock !== '' && stock != null ? String(stock) : '',
        };
      }
    } catch {}
  }

  if (text.includes('|')) {
    const parts = text.split('|').map((s) => s.trim());
    if (parts.length >= 2 && parts[0]) {
      const maybePrice = parts[2] && !isNaN(Number(parts[2])) ? String(Number(parts[2])) : '';
      const maybeStock = parts[3] && !isNaN(parseInt(parts[3], 10)) ? String(parseInt(parts[3], 10)) : '';
      return {
        code: parts[0],
        name: parts[1] || '',
        selling_price: maybePrice,
        stock: maybeStock,
      };
    }
  }

  return { code: text, name: '', selling_price: '', stock: '' };
}

const PRINTER_STORAGE_KEY = 'pos_selected_printer';

const VIRTUAL_PRINTER_PATTERNS = [
  'microsoft print to pdf',
  'microsoft xps document writer',
  'onenote',
  'fax',
  'adobe pdf',
  'foxit',
  'cutepdf',
  'pdf24',
  'nitro pdf',
];

export function isVirtualPrinter(name = '') {
  const lower = String(name).toLowerCase();
  return VIRTUAL_PRINTER_PATTERNS.some((pattern) => lower.includes(pattern));
}

export function getSavedPrinterName() {
  try {
    return localStorage.getItem(PRINTER_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setSavedPrinterName(name) {
  try {
    if (name) {
      localStorage.setItem(PRINTER_STORAGE_KEY, name);
    } else {
      localStorage.removeItem(PRINTER_STORAGE_KEY);
    }
  } catch {}
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Generate 58mm thermal receipt HTML (pure monochrome black on white)
export function generateReceiptHtml({ storeName, invoice, cashierName, items, paymentMethod, totalAmount, cashReceived, changeAmount, createdAt }) {
  const safeItems = Array.isArray(items) ? items : [];
  const rows = safeItems.map(i => `
    <div class="item">
      <div class="item-name">${escapeHtml(i.product_name)}</div>
      <table>
        <tr>
          <td class="left">${escapeHtml(i.quantity)} x ${escapeHtml(formatRupiah(i.unit_price))}</td>
          <td class="right">${escapeHtml(formatRupiah(i.subtotal))}</td>
        </tr>
      </table>
    </div>
  `).join('');

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<style>
  @page { size: 58mm auto; margin: 0; }
  *, *::before, *::after {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
    color: #000000 !important;
    border-color: #000000 !important;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  html, body {
    width: 48mm;
    max-width: 48mm;
    margin: 0;
    padding: 1mm 1mm 4mm 1mm;
    background: #ffffff !important;
    color: #000000 !important;
    font-family: 'Courier New', monospace;
    font-size: 11px;
    font-weight: 700;
    line-height: 1.3;
    overflow-wrap: break-word;
    word-break: break-word;
  }
  .store-name {
    text-align: center;
    font-size: 14px;
    font-weight: 700;
    margin-bottom: 2px;
  }
  .subtitle {
    text-align: center;
    font-size: 10px;
    font-weight: 700;
  }
  .divider {
    border-top: 1px dashed #000000;
    margin: 4px 0;
  }
  .meta-line {
    font-size: 10px;
    font-weight: 700;
    margin: 1px 0;
  }
  .item {
    margin: 3px 0;
  }
  .item-name {
    font-size: 11px;
    font-weight: 700;
    word-break: break-word;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
  }
  td {
    font-size: 11px;
    font-weight: 700;
    padding: 1px 0;
    vertical-align: top;
  }
  td.left {
    text-align: left;
  }
  td.right {
    text-align: right;
    white-space: nowrap;
  }
  .total-row td {
    font-size: 12px;
    font-weight: 700;
    padding-top: 2px;
  }
  .footer {
    text-align: center;
    font-size: 10px;
    font-weight: 700;
    margin-top: 4px;
  }
</style>
</head>
<body>
  <div class="store-name">${escapeHtml(storeName || 'TOKO')}</div>
  <div class="subtitle">Struk Pembayaran</div>
  <div class="divider"></div>
  <div class="meta-line">No: ${escapeHtml(invoice || '-')}</div>
  <div class="meta-line">Kasir: ${escapeHtml(cashierName || '-')}</div>
  <div class="meta-line">Waktu: ${escapeHtml(formatDateTime(createdAt))}</div>
  <div class="meta-line">Bayar: ${paymentMethod === 'qris' ? 'QRIS' : 'Tunai'}</div>
  <div class="divider"></div>
  ${rows}
  <div class="divider"></div>
  <table>
    <tr class="total-row">
      <td class="left">TOTAL</td>
      <td class="right">${escapeHtml(formatRupiah(totalAmount))}</td>
    </tr>
    ${paymentMethod === 'tunai' ? `
    <tr>
      <td class="left">Bayar</td>
      <td class="right">${escapeHtml(formatRupiah(cashReceived))}</td>
    </tr>
    <tr>
      <td class="left">Kembalian</td>
      <td class="right">${escapeHtml(formatRupiah(changeAmount))}</td>
    </tr>
    ` : ''}
  </table>
  <div class="divider"></div>
  <div class="footer">Terima kasih atas kunjungan Anda!</div>
</body>
</html>`;
}

export function generateTestReceiptHtml(storeName) {
  return generateReceiptHtml({
    storeName: storeName || 'TOKO',
    invoice: 'TES-CETAK-001',
    cashierName: 'Pengaturan',
    items: [
      { product_name: 'Tes Printer Thermal 58mm', quantity: 1, unit_price: 1000, subtotal: 1000 },
      { product_name: 'RONGTA RPP02 Series', quantity: 1, unit_price: 0, subtotal: 0 },
    ],
    paymentMethod: 'tunai',
    totalAmount: 1000,
    cashReceived: 1000,
    changeAmount: 0,
    createdAt: new Date().toISOString(),
  });
}
