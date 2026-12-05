# Aplikasi Kasir POS 🏪

Sistem Point of Sale (POS) & Manajemen Toko desktop Windows berbasis Electron + React + Node.js (Express) + MySQL.

---

## 🚀 Fitur Utama
- **Dashboard Kasir** — Scan QR/barcode, tambah manual, hold cart, pembayaran Tunai & QRIS
- **Smart Duplicate Scan** — Scan produk ke-3x otomatis buka modal jumlah
- **Print Struk Langsung** — Silent print ke thermal printer 58/80mm tanpa dialog browser
- **Manajemen Produk** — CRUD produk, scan QR masuk, generator stiker QR
- **Riwayat Transaksi** — Filter, detail, cetak ulang, void dengan PIN Admin
- **Laporan Keuangan** — Harian/mingguan/bulanan, Export Excel & PDF, kartu ringkasan
- **Input Pengeluaran** — Catat pengeluaran harian
- **Backup Database** — 1-klik export `.sql`
- **Role-based Access** — Admin & Kasir dengan batasan akses
- **Tutup Kasir** — Ringkasan pendapatan otomatis per shift

---

## ⚙️ Prasyarat
1. **Node.js** v18+ — https://nodejs.org
2. **MySQL/MariaDB** — Disarankan via [Laragon](https://laragon.org) untuk Windows
3. **npm** (sudah termasuk dengan Node.js)

---

## 📋 Setup Awal

### 1. Konfigurasi Database

Pastikan MySQL/MariaDB sudah berjalan (Laragon: klik tombol Start All).

Salin `config.example.json` menjadi `config.json` dan sesuaikan:

```json
{
  "DB_HOST": "127.0.0.1",
  "DB_PORT": 3306,
  "DB_USER": "root",
  "DB_PASSWORD": "",
  "DB_NAME": "pos_kasir",
  "PORT": 5000,
  "SESSION_SECRET": "ubah-dengan-string-rahasia-unik"
}
```

> Database `pos_kasir` akan **dibuat otomatis** saat aplikasi pertama kali dijalankan.

### 2. Install Dependensi

```bash
npm install
```

### 3. Jalankan Mode Development

```bash
npm run dev
```

Ini akan menjalankan:
- Vite dev server (React frontend) di `http://localhost:5173`
- Express backend di `http://localhost:5000`
- Electron window

---

## 🔑 Akun Default

| Peran | Username | Password | PIN |
|-------|----------|----------|-----|
| **Admin** | `admin` | `admin123` | `123456` |
| **Kasir** | `kasir` | `kasir123` | `654321` |

> ⚠️ **Segera ganti password dan PIN setelah instalasi pertama!**

---

## 📦 Build .exe untuk Windows

```bash
npm run build:exe
```

Output akan berada di folder `dist-exe/`:
- `Aplikasi Kasir Setup 1.0.0.exe` — Installer NSIS
- `Aplikasi Kasir 1.0.0.exe` — Portable executable

### File yang perlu disiapkan di samping .exe:
```
dist-exe/
├── Aplikasi Kasir Setup 1.0.0.exe
└── config.json          ← WAJIB: konfigurasi database
```

---

## 📁 Struktur Proyek

```
aplikasi-kasir/
├── electron/
│   ├── main.js          ← Electron main process
│   └── preload.js       ← Context bridge API
├── server/
│   ├── index.js         ← Express server entry
│   ├── db.js            ← MySQL connection pool
│   ├── schema.sql       ← Database schema + seed
│   ├── middleware/
│   │   └── auth.js      ← Session auth middleware
│   └── routes/
│       ├── auth.js
│       ├── products.js
│       ├── transactions.js
│       ├── expenses.js
│       ├── reports.js
│       ├── settings.js
│       ├── users.js
│       └── backup.js
├── src/
│   ├── App.jsx
│   ├── main.jsx
│   ├── api.js           ← API client
│   ├── utils.js         ← Helpers (formatRupiah, generateReceiptHtml, dll)
│   ├── contexts/
│   │   └── AuthContext.jsx
│   ├── components/
│   │   ├── Layout.jsx
│   │   └── QrisSettings.jsx
│   └── pages/
│       ├── Login.jsx
│       ├── DbStatus.jsx
│       ├── Dashboard.jsx    ← Kasir utama
│       ├── Products.jsx     ← Manajemen produk
│       ├── Transactions.jsx ← Riwayat & void
│       ├── Reports.jsx      ← Laporan & export
│       ├── Settings.jsx     ← Pengaturan toko
│       └── Users.jsx        ← Manajemen pengguna
├── config.example.json
├── package.json
├── vite.config.js
├── tailwind.config.js
└── README.md
```

---

## 🖨️ Setup Printer Thermal

1. Pastikan printer thermal (58mm/80mm) terinstall di Windows sebagai printer default
2. Atau pilih printer di menu Pengaturan → Printer
3. Struk dicetak **tanpa dialog** (silent print) via Electron

---

## 💡 Tips Penggunaan

### Scanner QR/Barcode USB
- Colok scanner USB → langsung berfungsi
- Fokus otomatis ke input scanner di Dashboard Kasir
- Scanner mengirim karakter + Enter → otomatis diproses

### QRIS
1. Admin masuk ke **Pengaturan** → upload gambar QRIS toko
2. Kasir pilih metode **QRIS** saat checkout → gambar QRIS muncul otomatis

### Hold Cart (Tahan Keranjang)
- Klik **Tahan Keranjang** untuk menyimpan belanjaan sementara
- Layani pelanggan berikutnya, lanjutkan cart yang ditahan kapan saja

### Void Transaksi
- Buka detail transaksi → klik **Void**
- Masukkan PIN Admin untuk verifikasi
- Isi alasan pembatalan → stok produk akan dikembalikan otomatis

### Export Laporan
- Halaman **Laporan** → pilih periode → klik **Export Excel** atau **Export PDF**
- Format: ringkasan per periode (bukan per item)

---

## 🔧 Troubleshooting

**Layar "Koneksi Database Gagal":**
- Pastikan Laragon/MySQL sudah berjalan
- Cek `config.json` sudah benar
- Klik tombol **Coba Hubungkan Ulang**

**Print tidak berfungsi:**
- Pastikan printer thermal sudah terinstall di Windows
- Jalankan aplikasi sebagai Administrator jika perlu

**Port 5000 sudah dipakai:**
- Ubah `PORT` di `config.json` ke angka lain (misal: 5001)

---

## 📄 Lisensi
MIT License — Bebas digunakan dan dimodifikasi.
