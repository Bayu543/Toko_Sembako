import React from 'react';
import {
  Home,
  Package,
  ScanBarcode,
  UserPlus,
  Building2,
  Clock,
  FileText,
  ArrowRight,
  ShieldCheck,
  Bell,
  User,
} from 'lucide-react';

export default function PanduanView({ isAdmin = false, onNavigate }) {
  const menuRows = [
    {
      key: 'dashboard',
      icon: Home,
      label: 'Dashboard',
      admin: 'Penuh (termasuk omzet & tren)',
      staff: 'Terbatas (tanpa omzet)',
      desc: 'Ringkasan jumlah barang, stok fisik, transaksi masuk/keluar, grafik kategori, dan daftar stok menipis.',
    },
    {
      key: 'barang',
      icon: Package,
      label: 'Data Barang',
      admin: 'Tambah, Edit & Hapus',
      staff: 'Lihat & Cetak Barcode',
      desc: 'Cari/filter barang, Export CSV, cetak label stiker barcode, ubah harga, foto kemasan, dan stok opname.',
    },
    {
      key: 'scan',
      icon: ScanBarcode,
      label: 'Scan Barang',
      admin: 'Penuh (modal & jual)',
      staff: 'Catat Masuk / Keluar',
      desc: 'Scan barcode lewat kamera, scanner USB, atau pilih dari daftar untuk mencatat barang masuk/keluar cepat.',
    },
    {
      key: 'pegawai',
      icon: UserPlus,
      label: 'Akun Pegawai',
      admin: 'Kelola Penuh',
      staff: 'Khusus Admin',
      desc: 'Buat akun staf baru, ubah jabatan, reset kata sandi, aktif/nonaktifkan, atau hapus akun pegawai.',
      adminOnly: true,
    },
    {
      key: 'supplier',
      icon: Building2,
      label: 'Supplier',
      admin: 'Tambah, Edit & Hapus',
      staff: 'Tambah, Edit & Hapus',
      desc: 'Kelola kontak pemasok, kota, tautan WhatsApp langsung, dan jumlah jenis barang yang dipasok.',
    },
    {
      key: 'transaksi',
      icon: Clock,
      label: 'Riwayat Transaksi',
      admin: 'Lihat, Bukti & Batalkan',
      staff: 'Catat & Lihat Bukti',
      desc: 'Catat transaksi banyak barang dalam 1 faktur, cetak bukti/faktur, serta pembatalan transaksi (khusus Admin).',
    },
    {
      key: 'laporan',
      icon: FileText,
      label: 'Laporan',
      admin: 'Akses Penuh',
      staff: 'Khusus Admin',
      desc: 'Laporan Penjualan, Laba Kotor, dan Sisa Stok dengan filter tanggal, Export CSV, dan Cetak Laporan.',
      adminOnly: true,
    },
  ];

  const workflows = [
    {
      title: '1. Menambah Barang Baru',
      role: 'Admin',
      target: 'barang',
      targetLabel: 'Buka Data Barang',
      show: isAdmin,
      steps: [
        'Buka menu Data Barang, lalu klik tombol Tambah Barang.',
        'Scan atau ketik barcode kemasan agar nama dan perkiraan harga terisi otomatis (tetap periksa kembali).',
        'Pilih Kategori, Satuan, Lokasi gudang, foto kemasan (opsional), lalu isi Harga Beli, Harga Jual, Stok Awal, dan Batas Minimum.',
        'Klik Simpan. Hindari memakai karakter /, \\, ?, #, atau % pada kode SKU manual.',
      ],
    },
    {
      title: isAdmin ? '2. Mencatat Barang Masuk / Keluar Cepat' : '1. Mencatat Barang Masuk / Keluar Cepat',
      role: 'Admin & Pegawai',
      target: 'scan',
      targetLabel: 'Buka Scan Barang',
      show: true,
      steps: [
        'Buka menu Scan Barang, lalu arahkan barcode ke kamera, pakai scanner USB, atau klik barang dari daftar sebelah kiri.',
        'Pilih tab Masuk (lalu pilih/ketik supplier) atau tab Keluar (pilih alasan: Terjual, Rusak, atau Pajangan).',
        'Isi jumlah barang (mendukung angka desimal seperti 0.5 kg), lalu klik tombol simpan stok.',
        'Di Wi-Fi lokal yang sama, gunakan QR Code pada fitur Scanner HP → Laptop bila ingin memindai pakai kamera HP.',
      ],
    },
    {
      title: isAdmin ? '3. Transaksi Banyak Barang dalam 1 Faktur' : '2. Transaksi Banyak Barang dalam 1 Faktur',
      role: 'Admin & Pegawai',
      target: 'transaksi',
      targetLabel: 'Buka Riwayat Transaksi',
      show: true,
      steps: [
        'Buka menu Riwayat Transaksi, lalu klik Catat Transaksi.',
        'Pilih jenis (Barang keluar / Barang masuk), barang, dan jumlah, lalu klik Tambah ke daftar untuk setiap item.',
        'Ulangi sampai seluruh barang masuk ke daftar faktur, kemudian klik Simpan.',
        'Klik tombol Bukti pada baris transaksi untuk melihat atau mencetak faktur.',
      ],
    },
    {
      title: isAdmin ? '4. Peringatan Stok Menipis & Cetak Label Barcode' : '3. Peringatan Stok Menipis & Cetak Label Barcode',
      role: 'Admin & Pegawai',
      target: 'barang',
      targetLabel: 'Lihat Data Barang',
      show: true,
      steps: [
        'Bila stok ≤ batas minimum, angka merah muncul pada ikon lonceng di pojok kanan atas.',
        'Klik ikon lonceng untuk menghubungi supplier aktif lewat tombol WA atau klik Isi stok agar langsung menuju halaman Scan Masuk.',
        isAdmin
          ? 'Klik Selesai pada peringatan jika sudah ditindaklanjuti.'
          : 'Minta Admin menekan Selesai bila peringatan sudah ditangani.',
        'Untuk mencetak stiker karung/rak, klik ikon barcode di menu Data Barang lalu pilih jumlah label (1, 4, 8, atau 12).',
      ],
    },
    {
      title: '5. Stok Opname, Batalkan Transaksi & Laporan',
      role: 'Admin',
      target: 'laporan',
      targetLabel: 'Buka Laporan',
      show: isAdmin,
      steps: [
        'Stok Opname: di Data Barang klik ikon Edit, ubah angka Stok sekarang, lalu klik Simpan. Selisih otomatis tercatat di Riwayat Transaksi.',
        'Batalkan Faktur Salah: di Riwayat Transaksi klik Batalkan agar stok barang dikembalikan otomatis.',
        'Laporan: buka menu Laporan, pilih tab Penjualan / Laba Kotor / Sisa Stok, atur periode tanggal, lalu klik Export CSV atau Cetak Laporan.',
      ],
    },
  ].filter((w) => w.show);

  return (
    <div className="page-body">
      <div className="table-panel-card" style={{ marginBottom: 16 }}>
        <div className="panel-header">
          <div>
            <div className="panel-title">Panduan Penggunaan Sistem</div>
            <div className="panel-sub">
              Masuk sebagai <strong>{isAdmin ? 'Administrator (Akses Penuh)' : 'Pegawai Gudang (Akses Operasional)'}</strong> &middot; Toko Agen Sembako H. Mulyono
            </div>
          </div>
          <span className={isAdmin ? 'pill-aktif' : 'pill-status-menipis'}>
            {isAdmin ? 'Mode Admin' : 'Mode Pegawai'}
          </span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 12,
            padding: '14px 16px',
          }}
        >
          <div
            style={{
              border: '1px solid var(--border-soft)',
              borderRadius: 'var(--radius)',
              padding: 12,
              background: '#fafaf8',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 600, marginBottom: 4 }}>
              <ShieldCheck size={15} color="var(--primary)" />
              <span>Pemisahan Hak Akses</span>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.5 }}>
              Akun Pegawai tidak dapat melihat <strong>harga beli (modal)</strong>, <strong>omzet</strong>, <strong>laba kotor</strong>, menu Akun Pegawai, maupun Laporan.
            </div>
          </div>

          <div
            style={{
              border: '1px solid var(--border-soft)',
              borderRadius: 'var(--radius)',
              padding: 12,
              background: '#fafaf8',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 600, marginBottom: 4 }}>
              <Bell size={15} color="var(--primary)" />
              <span>Notifikasi Stok Otomatis</span>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.5 }}>
              Ikon lonceng kanan atas otomatis menampilkan peringatan saat stok barang mencapai atau turun di bawah batas minimum.
            </div>
          </div>

          <div
            style={{
              border: '1px solid var(--border-soft)',
              borderRadius: 'var(--radius)',
              padding: 12,
              background: '#fafaf8',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 600, marginBottom: 4 }}>
              <User size={15} color="var(--primary)" />
              <span>Profil &amp; Keamanan Sesi</span>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.5 }}>
              Klik nama Anda / <strong>Profil</strong> di kiri bawah untuk ganti kata sandi. Sesi lama di perangkat lain otomatis dicabut saat sandi berubah.
            </div>
          </div>
        </div>
      </div>

      <div className="table-panel-card" style={{ marginBottom: 16 }}>
        <div className="panel-header">
          <div>
            <div className="panel-title">Daftar Menu &amp; Hak Akses</div>
            <div className="panel-sub">Klik tombol menu di kolom kanan untuk langsung berpindah halaman</div>
          </div>
        </div>
        <div className="table-scroll-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Menu</th>
                <th>Hak Akses Admin</th>
                <th>Hak Akses Pegawai</th>
                <th>Fungsi Utama</th>
                <th style={{ textAlign: 'right' }}>Pintasan</th>
              </tr>
            </thead>
            <tbody>
              {menuRows.map((m) => {
                const Icon = m.icon;
                const canOpen = isAdmin || !m.adminOnly;
                return (
                  <tr key={m.key}>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 600 }}>
                        <Icon size={14} color="var(--primary)" />
                        <span>{m.label}</span>
                      </span>
                    </td>
                    <td>{m.admin}</td>
                    <td style={{ color: m.adminOnly ? 'var(--muted)' : 'var(--text)' }}>{m.staff}</td>
                    <td style={{ color: 'var(--muted)' }}>{m.desc}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {canOpen && onNavigate ? (
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => onNavigate(m.key)}
                        >
                          <span>Buka</span>
                          <ArrowRight size={13} />
                        </button>
                      ) : (
                        <span style={{ fontSize: 12, color: 'var(--muted)' }}>—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="table-panel-card" style={{ marginBottom: 16 }}>
        <div className="panel-header">
          <div>
            <div className="panel-title">Alur Kerja Harian</div>
            <div className="panel-sub">Langkah praktis sesuai peran akun yang sedang digunakan</div>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '14px 16px' }}>
          {workflows.map((wf) => (
            <div
              key={wf.title}
              style={{
                border: '1px solid var(--border-soft)',
                borderRadius: 'var(--radius)',
                padding: '12px 14px',
                background: '#fff',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 8,
                  marginBottom: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontWeight: 600, fontSize: 13.5 }}>{wf.title}</span>
                  <span className="pill-aktif" style={{ fontSize: 11 }}>{wf.role}</span>
                </div>
                {onNavigate && (
                  <button
                    type="button"
                    className="btn-outline-action"
                    style={{ padding: '4px 10px', fontSize: 12 }}
                    onClick={() => onNavigate(wf.target)}
                  >
                    <span>{wf.targetLabel}</span>
                    <ArrowRight size={12} />
                  </button>
                )}
              </div>
              <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.65, color: 'var(--text)' }}>
                {wf.steps.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </div>

      <div className="table-panel-card">
        <div className="panel-header">
          <div>
            <div className="panel-title">Tips &amp; Kendala Umum</div>
            <div className="panel-sub">Solusi cepat bila mengalami masalah saat menggunakan aplikasi</div>
          </div>
        </div>
        <div className="table-scroll-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: '30%' }}>Situasi</th>
                <th>Penjelasan &amp; Solusi</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>Gagal masuk (salah tab)</strong></td>
                <td>Pastikan memilih tab <strong>Admin</strong> untuk akun pemilik toko dan tab <strong>Pegawai</strong> untuk staf gudang. Salah password 5x berturut-turut akan mengunci login selama 3 menit.</td>
              </tr>
              <tr>
                <td><strong>Barang lama tidak ketemu di Riwayat</strong></td>
                <td>Halaman awal memuat <strong>500 transaksi terbaru</strong> agar ringan. Klik tombol <strong>Muat lebih lama</strong> di bawah tabel untuk menampilkan &amp; mencari riwayat yang lebih lama.</td>
              </tr>
              <tr>
                <td><strong>Barang / Pegawai tidak bisa dihapus</strong></td>
                <td>Data yang sudah memiliki riwayat transaksi dilindungi agar laporan masa lalu tetap akurat. Untuk pegawai yang sudah tidak bekerja, cukup ubah statusnya menjadi <strong>Nonaktif</strong>.</td>
              </tr>
              <tr>
                <td><strong>Data belum berubah setelah transaksi</strong></td>
                <td>Klik tombol <strong>Segarkan</strong> di pojok kanan atas untuk menarik data terbaru dari server.</td>
              </tr>
              <tr>
                <td><strong>Selalu keluar setelah selesai</strong></td>
                <td>Pada perangkat bersama, selalu klik tombol <strong>Keluar</strong> di pojok kiri bawah agar sesi login langsung ditutup dan data layar dibersihkan.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
