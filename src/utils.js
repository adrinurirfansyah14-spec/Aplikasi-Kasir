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

// Generate receipt HTML for thermal printing
export function generateReceiptHtml({ storeName, invoice, cashierName, items, paymentMethod, totalAmount, cashReceived, changeAmount, createdAt }) {
  const rows = items.map(i => `
    <tr>
      <td style="padding:2px 0;font-size:11px;">${i.product_name}</td>
      <td style="padding:2px 0;font-size:11px;text-align:right;">${i.quantity}x</td>
      <td style="padding:2px 0;font-size:11px;text-align:right;">${formatRupiah(i.unit_price)}</td>
      <td style="padding:2px 0;font-size:11px;text-align:right;">${formatRupiah(i.subtotal)}</td>
    </tr>
  `).join('');

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family:'Courier New',monospace; width:72mm; padding:4mm; font-size:12px; }
  .center { text-align:center; }
  .bold { font-weight:bold; }
  .divider { border-top:1px dashed #000; margin:4px 0; }
  table { width:100%; border-collapse:collapse; }
  .total-row td { font-weight:bold; padding-top:4px; }
</style>
</head>
<body>
  <div class="center bold" style="font-size:14px;">${storeName || 'TOKO'}</div>
  <div class="center" style="font-size:10px;">Struk Pembayaran</div>
  <div class="divider"></div>
  <div style="font-size:10px;">No: ${invoice}</div>
  <div style="font-size:10px;">Kasir: ${cashierName}</div>
  <div style="font-size:10px;">Waktu: ${formatDateTime(createdAt)}</div>
  <div style="font-size:10px;">Bayar: ${paymentMethod === 'qris' ? 'QRIS' : 'Tunai'}</div>
  <div class="divider"></div>
  <table>
    <thead>
      <tr>
        <th style="text-align:left;font-size:10px;">Item</th>
        <th style="text-align:right;font-size:10px;">Qty</th>
        <th style="text-align:right;font-size:10px;">Harga</th>
        <th style="text-align:right;font-size:10px;">Sub</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="divider"></div>
  <table>
    <tr class="total-row">
      <td>TOTAL</td>
      <td style="text-align:right;">${formatRupiah(totalAmount)}</td>
    </tr>
    ${paymentMethod === 'tunai' ? `
    <tr><td style="font-size:11px;">Bayar</td><td style="text-align:right;font-size:11px;">${formatRupiah(cashReceived)}</td></tr>
    <tr><td style="font-size:11px;">Kembalian</td><td style="text-align:right;font-size:11px;">${formatRupiah(changeAmount)}</td></tr>
    ` : ''}
  </table>
  <div class="divider"></div>
  <div class="center" style="font-size:10px;margin-top:4px;">Terima kasih atas kunjungan Anda!</div>
</body>
</html>`;
}
