# Toko Agen Sembako H. Mulyono — WMS (`v1.0.3`)

![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)
![Version](https://img.shields.io/badge/Version-v1.0.3-1E3A5F.svg)
![Stack](https://img.shields.io/badge/Stack-React%2018%20%7C%20Express%204%20%7C%20MySQL%20%2F%20TiDB-334155.svg)

Sistem Manajemen Barang Masuk & Keluar Gudang berbasis web (**Warehouse Management System / WMS**) untuk operasional harian **Toko Agen Sembako H. Mulyono**. Dibangun menggunakan **React 18 + Vite 6**, **Express.js REST API**, dan **MySQL 8 / TiDB Cloud Serverless**, serta ter-deploy secara daring di Vercel.

- **Aplikasi Live:** https://toko-sembako-one.vercel.app
- **Repositori:** https://github.com/Bayu543/Toko_Sembako

---

## Fitur Utama

- **Portal Login Multi-Peran (`ADMIN` & `STAF_GUDANG`):** Pemisahan tab portal **Admin** dan **Pegawai**, hashing kata sandi `scrypt`, token sesi HMAC-SHA256, *rate limiter* brute-force (5x gagal / 5 menit &rarr; kunci 3 menit), serta pencabutan token saat logout.
- **Pemisahan Hak Akses Ketat (`NFR-03`):** `harga_beli`, omzet penjualan, nilai modal persediaan, tren bulanan, laporan laba kotor, log aktivitas, pembatalan (*void*) transaksi, akun pegawai, dan hapus notifikasi hanya dapat diakses oleh **Admin**.
- **Master Barang, Kategori, & Barcode:** CRUD katalog dengan dukungan `foto_kemasan` terkompresi (JPG/PNG/WebP), 8 satuan sembako (`Karung`, `Dus/Karton`, `Kilogram`, `Pcs`, `Renceng`, `Sak`, `Peti Kayu`, `Bal`), auto-lookup barcode baru, proteksi duplikat barcode/kategori (`409`), peringatan harga jual di bawah modal, serta cetak label barcode **SVG Code-128**.
- **Scan Barang & Jembatan Kamera HP:** Pemindaian kamera laptop/HP di browser (`zxing-wasm` & `Quagga2`), unggah foto kemasan, *Phone Bridge* HTTPS/SSE dengan *pairing code* 6 karakter, dan pencarian manual barang curah.
- **Transaksi Atomik & Peringatan Stok:** Barang masuk/keluar memakai penguncian baris SQL `SELECT ... FOR UPDATE`, penolakan stok minus/nol/over-stock (`400`), proteksi hapus barang beriwayat transaksi (`409`), notifikasi otomatis stok menipis (tautan pesan WhatsApp `wa.me` ke pemasok), serta paginasi riwayat transaksi.
- **Dashboard, Supplier, Laporan & Panduan:** Endpoint bootstrap 1-request (`/api/bootstrap`), manajemen pemasok, laporan stok sisa, penjualan harian/bulanan, estimasi laba kotor, ekspor CSV aman (*formula-injection safe*), **menu Panduan**, dan video tutorial terpisah untuk Admin & Pegawai.

---

## Arsitektur & Dokumentasi (`docs/`)

Seluruh dokumen analisis, spesifikasi kebutuhan (**SRS**), rancangan **UML** (15 diagram PNG: Use Case, 6 Activity, 6 Sequence, Class, dan Deployment), laporan pengujian, dan finalisasi proyek tersimpan rapi di folder [`docs/`](docs/):

- **Arsitektur Sistem:** [`docs/Deployment_Diagram_Toko_Sembako.png`](docs/Deployment_Diagram_Toko_Sembako.png)
- **Use Case Ringkas (6 UC):** [`docs/Use_Case_Diagram_Toko_Sembako.png`](docs/Use_Case_Diagram_Toko_Sembako.png)
- **Activity & Sequence Diagram (`UC-01..UC-06`):** tersedia di [`docs/`](docs/)
- **Class Diagram (10 Kelas Domain):** [`docs/Class_Diagram_Toko_Sembako.png`](docs/Class_Diagram_Toko_Sembako.png)
- **Laporan Finalisasi & Presentasi PSI (TIF708):** [`docs/Finalisasi_dan_Presentasi_Hasil_Proyek_PSI_TIF708_Revisi.pdf`](docs/Finalisasi_dan_Presentasi_Hasil_Proyek_PSI_TIF708_Revisi.pdf)

---

## Prasyarat

- **Node.js** `18+` (disarankan `22/24 LTS`) dan `npm`
- **MySQL 8.x** (lokal, mis. Laragon/XAMPP) **atau** **TiDB Cloud Serverless** (SSL `TLSv1.2`)

---

## Instalasi & Menjalankan Secara Lokal

```bash
git clone https://github.com/Bayu543/Toko_Sembako.git
cd Toko_Sembako
cp .env.example .env      # isi DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME, DB_SSL, AUTH_SECRET
npm install
npm run build
```

Impor skema awal basis data dari [`toko_sembako.sql`](toko_sembako.sql) ke MySQL lokal Anda, lalu jalankan:

```bash
# Mode Pengembangan (Frontend Vite http://localhost:5173 + API Express http://localhost:3001)
npm run dev

# Mode Produksi (dist/ dilayani langsung oleh Express di http://localhost:3001)
npm start
```

Server API lokal juga menyediakan jembatan kamera HTTPS di `https://<IP_LAN>:3443` untuk akses kamera smartphone melalui Wi-Fi lokal.

> **Catatan keamanan:** Jangan pernah menyimpan kata sandi, `AUTH_SECRET`, atau kredensial cloud ke repositori Git. Seluruh file `.env` dan sertifikat lokal sudah dikecualikan melalui `.gitignore`.

---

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

---

## Deployment Produksi

- **Live URL:** https://toko-sembako-one.vercel.app
- **Konfigurasi:** `vercel.json` dipin ke region **`sin1` (Singapura)** agar berdekatan dengan cluster TiDB Cloud `ap-southeast-1`, dengan entry point serverless di `api/index.js`.
- **Health Check:** `GET /api/health` mengembalikan `{ "status": "ok", "database": "connected" }`.

---

## Akun Operasional

- Akun **Admin** awal (`mulyono`) dan akun **Staf Gudang** (dibuat oleh Admin melalui menu **Akun Pegawai**, tab login **Pegawai**) memiliki kata sandi yang diserahkan terpisah melalui jalur aman. Wajib segera mengganti kata sandi bawaan (minimal 8 karakter) melalui menu profil di pojok kiri bawah sidebar.

---

## Struktur Direktori

```text
├── api/index.js                  # Entry point Vercel Serverless (/api/*)
├── server/index.js               # REST API Express, RBAC, MySQL/TiDB pool, Barcode SVG engine
├── public/tutorial/              # Video tutorial Admin & Pegawai beserta chapter JSON
├── src/
│   ├── main.jsx                  # Entry point React + AppErrorBoundary
│   ├── App.jsx                   # Dashboard, Data Barang, Scan, Pegawai, Supplier, Riwayat, Laporan
│   ├── BarcodeCameraScanner.jsx  # Pemindai kamera ZXing WASM + Quagga2
│   ├── components/               # LoginView, MulyonoSackLogo, PanduanView, PhoneBridgeView, SystemModals
│   └── utils/                    # authSession.js & formatters.js
├── docs/                         # Dokumentasi final PSI (PDF laporan, SRS, 15 diagram UML PNG)
├── toko_sembako.sql              # Skema & seed awal basis data (bersih)
├── vercel.json                   # Konfigurasi region & rewrite API Vercel
├── .env.example                  # Template variabel lingkungan
└── LICENSE                       # Lisensi MIT & Hak Cipta
```

---

## Tim Pengembang (Proyek Sistem Informasi — TIF708)

Program Studi Teknik Informatika, Fakultas Teknik, **Universitas Pelita Bangsa** (2026)  
Dosen Pengampu: **Andri Firmansyah, S.Kom., M.Kom.**

| Nama Lengkap | NIM | Peran |
| :--- | :---: | :--- |
| **Carlos Louis Fernando** | `312310458` | Ketua Tim |
| **Bayu Aji Yuwono** | `312310492` | UI/UX Desain Web & Frontend |
| **Afrya Dhinar Restu Panggih** | `312310467` | Penyedia Tempat & Penyusun Laporan (Awal s.d. UML) |
| **Muhammad Arif Mulyanto** | `312310359` | Frontend, Backend & Keamanan |

---

## Hak Cipta & Lisensi

&copy; 2026 **Tim Pengembang PSI (TIF708) — Universitas Pelita Bangsa** (`Carlos Louis Fernando`, `Bayu Aji Yuwono`, `Afrya Dhinar Restu Panggih`, `Muhammad Arif Mulyanto`) bersama mitra **Toko Agen Sembako H. Mulyono**.

Proyek ini dirilis di bawah **Lisensi MIT (MIT License)**. Anda bebas menggunakan, menyalin, memodifikasi, dan mendistribusikan perangkat lunak ini dengan tetap menyertakan pemberitahuan hak cipta dan izin lisensi asli sebagaimana tercantum pada berkas [`LICENSE`](LICENSE).
