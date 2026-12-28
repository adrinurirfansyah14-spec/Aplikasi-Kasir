const LINE_WIDTH = 32;

// Standard ESC/POS command bytes
const CMD_INIT = [0x1b, 0x40]; // Initialize printer
const CMD_ALIGN_LEFT = [0x1b, 0x61, 0x00]; // Align left
const CMD_ALIGN_CENTER = [0x1b, 0x61, 0x01]; // Align center
const CMD_BOLD_ON = [0x1b, 0x45, 0x01]; // Emphasized (bold) on
const CMD_BOLD_OFF = [0x1b, 0x45, 0x00]; // Emphasized (bold) off

const DIVIDER = '-'.repeat(LINE_WIDTH);

/**
 * Convert text to printable ASCII (0x20 - 0x7E) safe for 58mm ESC/POS printers.
 */
function toAscii(input) {
  let str = String(input ?? '');
  // Normalize common Unicode punctuation/spaces before stripping
  str = str
    .replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000]/g, ' ')
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00D7/g, 'x')
    .replace(/\u2022/g, '*');

  // Decompose accented Latin letters and strip combining marks
  if (typeof str.normalize === 'function') {
    str = str.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  }

  // Strip everything outside printable ASCII
  return str.replace(/[^\x20-\x7E]/g, '').trim();
}

/**
 * Format numeric amount without "Rp" prefix (e.g. "120.000").
 */
function formatAmount(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return '0';
  const rounded = Math.round(num);
  const negative = rounded < 0 ? '-' : '';
  const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negative}${digits}`;
}

/**
 * Format numeric amount as ASCII-safe Indonesian Rupiah (e.g. "Rp 12.500").
 */
function formatRp(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return 'Rp 0';
  const rounded = Math.round(num);
  const negative = rounded < 0 ? '-' : '';
  return `${negative}Rp ${formatAmount(Math.abs(rounded))}`;
}

function parseBreakdown(raw) {
  if (!raw) return null;
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Format ISO/Date value as ASCII "DD/MM/YYYY HH:mm".
 */
function formatDateTimeAscii(dateStr) {
  const d = dateStr ? new Date(dateStr) : new Date();
  if (Number.isNaN(d.getTime())) return '-';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Word-wrap ASCII text into lines of at most `width` characters.
 */
function wrapText(text, width = LINE_WIDTH) {
  const clean = toAscii(text);
  if (!clean) return [''];
  const words = clean.split(/\s+/);
  const lines = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      if (word.length <= width) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += width) {
          lines.push(word.slice(i, i + width));
        }
      }
    } else if (current.length + 1 + word.length <= width) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      if (word.length <= width) {
        current = word;
      } else {
        current = '';
        for (let i = 0; i < word.length; i += width) {
          const chunk = word.slice(i, i + width);
          if (chunk.length === width && i + width < word.length) {
            lines.push(chunk);
          } else {
            current = chunk;
          }
        }
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

/**
 * Build a single 32-character line with left and right text.
 */
function formatLeftRight(leftText, rightText, width = LINE_WIDTH, indent = '') {
  const left = `${indent}${toAscii(leftText)}`;
  const right = toAscii(rightText);

  if (left.length + right.length + 1 <= width) {
    const spaces = width - left.length - right.length;
    return `${left}${' '.repeat(spaces)}${right}`;
  }

  // If right fits, truncate left with space separator
  if (right.length + 2 < width) {
    const maxLeft = width - right.length - 1;
    return `${left.slice(0, maxLeft)} ${right}`;
  }

  // Fallback: wrap onto two lines
  return `${left.slice(0, width)}\n${right.slice(0, width).padStart(width, ' ')}`;
}

function pushBytes(chunks, bytes) {
  chunks.push(Buffer.from(bytes));
}

function pushText(chunks, text) {
  chunks.push(Buffer.from(`${text}\n`, 'ascii'));
}

/**
 * Format receipt data into raw ESC/POS bytes for 58mm thermal printers (32 chars/line).
 * @param {object} data
 * @returns {Buffer}
 */
function formatReceiptEscPos(data = {}) {
  const {
    storeName,
    invoice = '-',
    cashierName = '-',
    items = [],
    paymentMethod = 'tunai',
    totalAmount = 0,
    cashReceived = 0,
    changeAmount = 0,
    createdAt,
  } = data;

  const resolvedStoreName = toAscii(storeName) || 'TOKO';
  const isQris = String(paymentMethod || '').toLowerCase() === 'qris';
  const methodLabel = isQris ? 'QRIS' : 'TUNAI';
  const safeItems = Array.isArray(items) ? items : [];
  const chunks = [];

  // Initialize printer
  pushBytes(chunks, CMD_INIT);

  // Centered bold store header (wraps cleanly onto multiple centered lines if > 32 chars)
  pushBytes(chunks, CMD_ALIGN_CENTER);
  pushBytes(chunks, CMD_BOLD_ON);
  for (const line of wrapText(resolvedStoreName, LINE_WIDTH)) {
    pushText(chunks, line.toUpperCase());
  }
  pushBytes(chunks, CMD_BOLD_OFF);
  pushText(chunks, 'Struk Pembayaran');

  // Left-aligned receipt metadata
  pushBytes(chunks, CMD_ALIGN_LEFT);
  pushText(chunks, DIVIDER);
  pushText(chunks, `No    : ${toAscii(invoice || '-').slice(0, 24)}`);
  pushText(chunks, `Waktu : ${formatDateTimeAscii(createdAt)}`);
  pushText(chunks, `Kasir : ${toAscii(cashierName || '-').slice(0, 24)}`);
  pushText(chunks, DIVIDER);

  // Itemized rows (strictly 32 chars wide)
  let totalDiscount = 0;
  if (safeItems.length === 0) {
    pushText(chunks, '(Tidak ada item)');
  } else {
    for (const item of safeItems) {
      const name = item.product_name || item.name || 'Item';
      const qty = Number(item.quantity) || 0;
      const unitPrice = Number(item.unit_price ?? item.price) || 0;
      const subtotal = Number(item.subtotal ?? qty * unitPrice) || 0;
      const discount = Math.max(0, Number(item.discount_amount) || 0);
      totalDiscount += discount;

      const breakdown = parseBreakdown(item.pricing_breakdown);
      const hasTierBreakdown =
        Array.isArray(breakdown) &&
        breakdown.length > 0 &&
        (discount > 0 || breakdown.some((b) => b && !b.isUnit && Number(b.unitQty) > 1));

      if (hasTierBreakdown) {
        for (const nameLine of wrapText(`${name} (${qty} pcs)`, LINE_WIDTH)) {
          pushText(chunks, nameLine);
        }
        for (const b of breakdown) {
          if (!b) continue;
          const count = Number(b.count) || 0;
          const linePrice = Number(b.price) || 0;
          const lineTotal = Number(b.lineTotal ?? count * linePrice) || 0;
          if (count <= 0) continue;

          const isUnit = Boolean(b.isUnit) || String(b.label || '').toLowerCase() === 'satuan';
          const leftLabel = isUnit
            ? `${count}x @${formatAmount(linePrice)}`
            : `${count}x ${toAscii(b.label || 'Paket')}`;
          const rightVal = formatAmount(lineTotal);
          pushText(chunks, formatLeftRight(leftLabel, rightVal, LINE_WIDTH, '  '));
        }
      } else {
        for (const nameLine of wrapText(name, LINE_WIDTH)) {
          pushText(chunks, nameLine);
        }
        const qtyPrice = `${qty} x ${formatRp(unitPrice)}`;
        const subText = formatRp(subtotal);
        pushText(chunks, formatLeftRight(qtyPrice, subText, LINE_WIDTH));
      }
    }
  }

  pushText(chunks, DIVIDER);

  // Bold Total
  pushBytes(chunks, CMD_BOLD_ON);
  pushText(chunks, formatLeftRight('TOTAL', formatRp(totalAmount), LINE_WIDTH));
  pushBytes(chunks, CMD_BOLD_OFF);

  if (totalDiscount > 0) {
    pushText(chunks, formatLeftRight('Anda Hemat', formatRp(totalDiscount), LINE_WIDTH));
  }

  // Payment details
  pushText(chunks, formatLeftRight('Metode', methodLabel, LINE_WIDTH));
  if (!isQris) {
    pushText(chunks, formatLeftRight('Uang Diberikan', formatRp(cashReceived), LINE_WIDTH));
    pushText(chunks, formatLeftRight('Kembalian', formatRp(changeAmount), LINE_WIDTH));
  }

  pushText(chunks, DIVIDER);

  // Centered thank-you footer
  pushBytes(chunks, CMD_ALIGN_CENTER);
  for (const line of wrapText('Terima kasih atas kunjungan Anda!', LINE_WIDTH)) {
    pushText(chunks, line);
  }

  // Feed 4 blank lines so the receipt advances past the tear bar
  pushBytes(chunks, CMD_ALIGN_LEFT);
  chunks.push(Buffer.from('\n\n\n\n', 'ascii'));

  return Buffer.concat(chunks);
}

/**
 * Format a short 58mm test receipt in raw ESC/POS bytes.
 * @param {string} storeName
 * @returns {Buffer}
 */
function formatTestReceiptEscPos(storeName) {
  return formatReceiptEscPos({
    storeName,
    invoice: 'TES-CETAK-001',
    cashierName: 'Pengaturan',
    items: [
      {
        product_name: 'Tes Printer Thermal 58mm',
        quantity: 4,
        unit_price: 3500,
        subtotal: 13500,
        discount_amount: 500,
        pricing_breakdown: [
          { label: 'Paket 3', count: 1, unitQty: 3, price: 10000, lineTotal: 10000, isBox: false, isUnit: false },
          { label: 'Satuan', count: 1, unitQty: 1, price: 3500, lineTotal: 3500, isBox: false, isUnit: true },
        ],
      },
    ],
    paymentMethod: 'tunai',
    totalAmount: 13500,
    cashReceived: 20000,
    changeAmount: 6500,
    createdAt: new Date().toISOString(),
  });
}

module.exports = {
  LINE_WIDTH,
  toAscii,
  formatAmount,
  formatRp,
  formatReceiptEscPos,
  formatTestReceiptEscPos,
};
