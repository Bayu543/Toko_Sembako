# Toko Agen Sembako H. Mulyono — WMS

Sistem Manajemen Barang Masuk & Keluar Gudang berbasis web (React + Vite, Express.js, MySQL / TiDB Cloud Serverless) untuk operasional **Toko Agen Sembako H. Mulyono**.

## Fitur Utama

- **Portal Login Multi-Peran (`ADMIN` & `STAF_GUDANG`):** Hashing kata sandi `scrypt`, token sesi HMAC-SHA256, *rate limiter* brute-force (5x gagal / 5 menit → kunci 3 menit), dan pencabutan token saat logout.
- **Pemisahan Hak Akses Ketat (`NFR-03`):** `harga_beli`, omzet penjualan, nilai modal persediaan, tren bulanan, laporan laba rugi, log aktivitas, batal (*void*) transaksi, dan hapus notifikasi hanya dapat diakses oleh **Admin**.
- **Master Barang, Kategori, & Barcode:** CRUD katalog dengan dukungan `foto_kemasan` terkompresi (JPG/PNG/WebP), satuan lengkap (`Karung`, `Dus/Karton`, `Kilogram`, `Pcs`, `Renceng`, `Sak`, `Peti Kayu`, `Bal`), proteksi duplikat barcode/kategori, peringatan harga jual di bawah modal, serta cetak label barcode SVG Code-128.
- **Scan Barang & Jembatan Kamera HP:** Pemindaian kamera laptop/HP (`zxing-wasm` & `Quagga2`), *Phone Bridge* HTTPS/SSE dengan *pairing code* 6 karakter, dan pencarian manual barang curah.
- **Transaksi Atomik & Peringatan Stok:** Barang masuk/keluar memakai `FOR UPDATE` row lock, penolakan stok minus/nol/over-stock, proteksi *stale stock* saat edit barang bersamaan, notifikasi otomatis stok menipis (tautan pesan WhatsApp), dan paginasi `Muat lebih lama` (>500 transaksi).
- **Dashboard, Supplier, & Laporan:** Endpoint bootstrap 1-request (`/api/bootstrap`), laporan stok sisa, penjualan harian/bulanan, estimasi laba rugi, dan ekspor CSV aman (*formula-injection safe*).

## Prasyarat

- **Node.js** `18+` (disarankan `22/24 LTS`) dan `npm`
- **MySQL 8.x** (lokal, mis. Laragon/XAMPP) **atau** **TiDB Cloud Serverless** (SSL `TLSv1.2`)

## Instalasi (4 Langkah)

```bash
git clone https://github.com/Bayu543/Toko_Sembako.git
cd Toko_Sembako
cp .env.example .env      # isi DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME, DB_SSL, AUTH_SECRET
npm install
npm run build
```

> **Catatan keamanan:** Jangan pernah menyimpan kata sandi, `AUTH_SECRET`, atau kredensial cloud ke repositori Git. Seluruh file `.env` dan laporan PDF sudah dikecualikan melalui `.gitignore`.

## Menjalankan Aplikasi

```bash
# Mode Pengembangan (Frontend Vite http://localhost:5173 + API Express http://localhost:3001)
npm run dev

# Mode Produksi (dist/ dilayani langsung oleh Express)
npm start
```

Server API lokal juga menyediakan jembatan kamera HTTPS di `https://<IP_LAN>:3443` untuk akses kamera smartphone melalui Wi-Fi lokal.

## Variabel Lingkungan (`.env` / Vercel)

| Variabel | Keterangan | Contoh |
| :--- | :--- | :--- |
| `PORT` | Port server backend lokal | `3001` |
| `DB_HOST` | Host MySQL / TiDB Cloud | `127.0.0.1` |
| `DB_PORT` | Port database | `3306` (lokal) / `4000` (TiDB) |
| `DB_USER` | Username database | `root` |
| `DB_PASSWORD` | Kata sandi database | *(rahasia)* |
| `DB_NAME` | Nama database | `db_toko_sembako` |
| `DB_SSL` | Aktifkan TLS `TLSv1.2` | `false` (lokal) / `true` (cloud) |
| `AUTH_SECRET` | Kunci rahasia token sesi (wajib di produksi) | *(string acak panjang)* |
| `CORS_ORIGINS` | Opsional: daftar origin tambahan (pisah koma) | `https://domain-anda.app` |

## Deployment Produksi

- **Live URL:** `https://toko-sembako-one.vercel.app`
- **Konfigurasi:** `vercel.json` dipin ke region **`sin1` (Singapura)** agar berdekatan dengan cluster TiDB Cloud `ap-southeast-1`, dengan entry point serverless di `api/index.js`.
- **Health Check:** `GET /api/health` mengembalikan `{ "status": "ok", "database": "connected" }`.

## Akun Operasional

- Akun **Admin** awal (`mulyono`) dan akun **Staf Gudang** (dibuat oleh Admin melalui menu **Akun Pegawai**, tab login **Pegawai**) memiliki kata sandi yang diserahkan terpisah melalui jalur aman. Wajib segera mengganti kata sandi bawaan (minimal 8 karakter) melalui menu profil di pojok kiri bawah sidebar.

## Struktur Direktori

```text
├── api/index.js                  # Entry point Vercel Serverless (/api/*)
├── server/index.js               # REST API Express, RBAC, MySQL/TiDB pool, Barcode SVG engine
├── src/
│   ├── main.jsx                  # Entry point React + AppErrorBoundary
│   ├── App.jsx                   # Dashboard, Data Barang, Scan, Pegawai, Supplier, Riwayat, Laporan
│   ├── BarcodeCameraScanner.jsx  # Pemindai kamera ZXing WASM + Quagga2
│   ├── components/               # LoginView, MulyonoSackLogo, PhoneBridgeView, SystemModals
│   └── utils/                    # authSession.js & formatters.js
├── sqa-tools/                    # Postman Collection v2.1, Environments, & CLI test runner
├── toko_sembako.sql              # Skema & seed awal basis data
├── vercel.json                   # Konfigurasi region & rewrite API Vercel
└── .env.example                  # Template variabel lingkungan
```

## Pengujian Otomatis

```bash
node sqa-tools/run_sqa_suite.mjs
```

Skrip ini menjalankan 18 test case (positif, negatif, boundary, error handling, RBAC, dan performa `NFR-01`) di lingkungan lokal terkontrol dengan *auto-cleanup* data uji dan menyimpan laporan ke `sqa-tools/reports/`.

## Lisensi & Penggunaan

Penggunaan internal **Toko Agen Sembako H. Mulyono**.
