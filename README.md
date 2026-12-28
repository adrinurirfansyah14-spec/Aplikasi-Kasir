# Aplikasi Kasir POS (Desktop Windows)

Aplikasi Point of Sale (POS) & Manajemen Toko desktop Windows siap pakai yang dibangun dengan **Electron + React + Node.js (Express) + MySQL**.

---

## ⬇️ Download Langsung (Siap Pakai untuk Windows)

> **Pengguna biasa cukup download file `.exe` di bawah ini — tidak perlu download ZIP source code.**

[![Download Aplikasi Kasir](https://img.shields.io/badge/Download-Windows%20.exe%20(Latest)-2563eb?style=for-the-badge&logo=windows)](https://github.com/adrinurirfansyah14-spec/Aplikasi-Kasir/releases/latest)

| Pilihan File | Nama File Release | Ukuran | Keterangan |
| :--- | :--- | :---: | :--- |
| **Installer `.exe` (Direkomendasikan)** | `Aplikasi Kasir Setup 1.0.0.exe` | ~91,7 MB | Instalasi lengkap dengan shortcut Desktop & Start Menu |
| **Portable `.exe`** | `Aplikasi Kasir 1.0.0.exe` | ~91,5 MB | Langsung jalankan tanpa perlu instalasi |

👉 **[Buka Halaman GitHub Releases Terbaru](https://github.com/adrinurirfansyah14-spec/Aplikasi-Kasir/releases/latest)** lalu unduh file `.exe` yang diinginkan pada bagian **Assets**.

*(Saat mengunduh, jika Windows SmartScreen menampilkan peringatan karena aplikasi belum bertanda tangan digital, klik **More info → Run anyway**.)*

---

## ✨ Fitur Utama

- **Checkout Cepat 100% Keyboard** — Navigasi penuh tanpa mouse: `↑↓←→` untuk navigasi produk & pilih metode bayar, `Enter` untuk konfirmasi/bayar/cetak/pelanggan berikutnya, `Esc` untuk batal/tahan keranjang, serta tombol `D` pada modal jumlah untuk beralih ke **Mode Dus**.
- **Sistem Harga 3 Tingkat (1 QR Code)** — Mendukung **Harga Satuan**, **Harga Paket / Kelipatan** (dinamis, otomatis terhitung dengan pembagian greedy terbesar ke terkecil), dan **Harga Per Dus** opsional. Stok tetap terlacak akurat dalam satuan dasar (`pcs`).
- **Pembayaran Tunai & QRIS Toko** — Mendukung uang pas/nominal cepat & hitung kembalian otomatis, serta upload/ganti gambar QRIS milik toko sendiri melalui halaman Pengaturan.
- **Companion HP Scanner Wireless** — Jadikan smartphone sebagai QR/Barcode scanner nirkabel via Wi-Fi / Hotspot lokal tanpa perlu membeli alat scanner fisik.
- **Cetak Struk Langsung Thermal 58mm (RAW ESC/POS)** — Mengirim byte ESC/POS mentah langsung ke Windows Spooler (`winspool.drv`) tanpa dialog PDF/browser, lengkap dengan nama toko dinamis dari database, rincian paket/dus, total hemat, dan auto-feed 4 baris untuk sobekan.
- **Hold Cart (Tahan Keranjang)** — Layani beberapa pembeli sekaligus tanpa membatalkan daftar belanja sementara.
- **Riwayat & Void Transaksi (PIN Admin)** — Filter transaksi, cetak ulang struk kapan saja, dan pembatalan (void) yang dilindungi verifikasi PIN Admin (stok dikembalikan otomatis).
- **Laporan Keuangan & Export** — Rekap Harian, Mingguan, dan Bulanan lengkap dengan pencatatan pengeluaran harian, Tutup Kasir per shift, serta export **Excel (`.xlsx`)** dan **PDF**.
- **Backup Database `.sql` 1-Klik** — Unduh salinan cadangan penuh database toko langsung dari aplikasi.
- **Manajemen Pengguna (Admin & Kasir)** — Pembatasan akses menu berdasarkan peran.

---

## 🚀 Cara Instal & Menjalankan (Singkat)

### 1. Siapkan MySQL / MariaDB
Pastikan layanan **MySQL/MariaDB** sudah aktif di komputer (disarankan menggunakan **[Laragon](https://laragon.org)** — cukup klik tombol **Start All**).

### 2. Download & Jalankan `.exe`
1. Unduh **`Aplikasi Kasir Setup 1.0.0.exe`** (direkomendasikan) atau **`Aplikasi Kasir 1.0.0.exe`** dari [GitHub Releases](https://github.com/adrinurirfansyah14-spec/Aplikasi-Kasir/releases/latest).
2. Jalankan file tersebut. Saat pertama kali dibuka, **database `pos_kasir` beserta seluruh tabelnya (termasuk 7 tabel utama dan tabel harga paket) dibuat secara otomatis** tanpa perlu impor SQL manual.
3. Jika kredensial MySQL Anda berbeda dari default Laragon (`root` tanpa password), salin `config.example.json` menjadi **`config.json`** di samping file `.exe` lalu sesuaikan nilainya:
   ```json
   {
     "DB_HOST": "127.0.0.1",
     "DB_PORT": 3306,
     "DB_USER": "root",
     "DB_PASSWORD": "",
     "DB_NAME": "pos_kasir",
     "PORT": 5000,
     "SESSION_SECRET": "ganti-dengan-string-rahasia-unik",
     "PRINTER_NAME": ""
   }
   ```

### 3. Login Pertama Kali
Saat database masih kosong, aplikasi akan membuat akun awal **Admin** dan **Kasir** bawaan. **Segera ubah password dan PIN default** di menu **Pengguna** setelah login pertama demi keamanan toko Anda.

### 4. Printer Thermal 58mm & HP Scanner
- **Printer Thermal 58mm (Bluetooth / USB):** Pastikan printer sudah terpasang/paired di Windows. Buka menu **Pengaturan → Pilih Printer Struk**, pilih printer Anda (disimpan otomatis ke `config.json`; otomatis mendeteksi nama `RONGTA`, `RPP02`, atau `POS-58`), lalu klik **Tes Cetak Struk**. Printer virtual seperti *Microsoft Print to PDF*, *XPS*, *OneNote*, dan *Fax* otomatis dikecualikan.
- **HP Scanner Wireless:** Pastikan HP dan laptop terhubung ke Wi-Fi/Hotspot yang sama, klik tombol **HP Scanner** di bilah atas aplikasi, lalu scan QR pairing atau buka tautan yang ditampilkan dari browser HP.

---

## 🛠️ Cara Build dari Source (Khusus Developer)

Prasyarat: **Node.js v18+**, **npm**, dan **MySQL/MariaDB** (mis. Laragon).

```bash
# 1. Clone repository
git clone https://github.com/adrinurirfansyah14-spec/Aplikasi-Kasir.git
cd Aplikasi-Kasir

# 2. Salin konfigurasi lokal
copy config.example.json config.json

# 3. Install dependensi
npm install

# 4. Jalankan mode development
npm run dev

# 5. Build installer & portable .exe Windows (output di dist-exe/)
npm run build:exe
```

---

## 📄 Lisensi

MIT License — Bebas digunakan dan dimodifikasi.
