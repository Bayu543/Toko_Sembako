import React, { useState, useRef } from 'react';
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
  Play,
  Download,
} from 'lucide-react';

const ADMIN_VIDEO = {
  src: '/tutorial/panduan-admin.mp4',
  poster: '/tutorial/thumbnail-admin.jpg',
  downloadName: 'panduan-admin-toko-sembako.mp4',
  title: 'Video Tutorial Khusus Administrator',
  subtitle: 'Durasi 2 menit 23 detik · HD 720p · Narasi Bahasa Indonesia & subtitle lengkap',
  badge: 'Mode Admin',
  chapters: [
    { id: 'adm_intro', label: 'Pembuka', time: 0.0 },
    { id: 'login', label: 'Login Admin', time: 14.0 },
    { id: 'dashboard', label: 'Dashboard & Omzet', time: 27.7 },
    { id: 'barang', label: 'Data Barang', time: 43.0 },
    { id: 'barang_modal', label: 'Tambah Barang', time: 55.2 },
    { id: 'scan', label: 'Scan Barang', time: 68.7 },
    { id: 'adm_pegawai', label: 'Akun Pegawai', time: 84.1 },
    { id: 'supplier', label: 'Supplier & WA', time: 95.5 },
    { id: 'transaksi', label: 'Transaksi & Void', time: 109.3 },
    { id: 'laporan', label: 'Laporan & CSV', time: 122.6 },
  ],
};

const PEGAWAI_VIDEO = {
  src: '/tutorial/panduan-pegawai.mp4',
  poster: '/tutorial/thumbnail-pegawai.jpg',
  downloadName: 'panduan-pegawai-toko-sembako.mp4',
  title: 'Video Tutorial Khusus Pegawai Gudang',
  subtitle: 'Durasi 1 menit 59 detik · HD 720p · Narasi Bahasa Indonesia & subtitle lengkap',
  badge: 'Mode Pegawai',
  chapters: [
    { id: 'stf_intro', label: 'Pembuka', time: 0.0 },
    { id: 'stf_login', label: 'Login Pegawai', time: 15.3 },
    { id: 'stf_scan', label: 'Scan Barang', time: 27.7 },
    { id: 'stf_dashboard', label: 'Dashboard Gudang', time: 44.8 },
    { id: 'stf_barang', label: 'Data Barang & Barcode', time: 59.1 },
    { id: 'stf_supplier', label: 'Supplier & WA', time: 73.3 },
    { id: 'stf_transaksi', label: 'Transaksi & Bukti', time: 85.2 },
    { id: 'stf_panduan', label: 'Panduan & Keluar', time: 98.7 },
  ],
};

function formatChapterTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export default function PanduanView({ isAdmin = false, onNavigate }) {
  const [activeTab, setActiveTab] = useState('semua');
  const [currentTime, setCurrentTime] = useState(0);
  const videoRef = useRef(null);

  const videoConfig = isAdmin ? ADMIN_VIDEO : PEGAWAI_VIDEO;
  const chapters = videoConfig.chapters;

  const jumpToChapter = (sec) => {
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = sec;
    setCurrentTime(sec);
    el.play().catch(() => {});
  };

  let activeChapterId = chapters[0].id;
  for (const ch of chapters) {
    if (currentTime >= ch.time - 0.25) activeChapterId = ch.id;
  }

  const menuRows = [
    {
      key: 'dashboard',
      icon: Home,
      label: 'Dashboard',
      admin: 'Penuh (omzet & tren)',
      staff: 'Terbatas (tanpa omzet)',
      desc: 'Ringkasan barang, stok fisik, grafik kategori, dan daftar stok menipis.',
    },
    {
      key: 'barang',
      icon: Package,
      label: 'Data Barang',
      admin: 'Tambah, Edit & Hapus',
      staff: 'Lihat & Cetak Barcode',
      desc: 'Cari/filter barang, Export CSV, cetak stiker barcode, harga, foto, & opname.',
    },
    {
      key: 'scan',
      icon: ScanBarcode,
      label: 'Scan Barang',
      admin: 'Penuh (modal & jual)',
      staff: 'Catat Masuk / Keluar',
      desc: 'Scan via kamera, scanner USB, atau pilih daftar untuk mutasi stok cepat.',
    },
    {
      key: 'pegawai',
      icon: UserPlus,
      label: 'Akun Pegawai',
      admin: 'Kelola Penuh',
      staff: 'Khusus Admin',
      desc: 'Buat akun staf, ubah jabatan, reset sandi, aktif/nonaktifkan, atau hapus akun.',
      adminOnly: true,
    },
    {
      key: 'supplier',
      icon: Building2,
      label: 'Supplier',
      admin: 'Tambah, Edit & Hapus',
      staff: 'Lihat & Kontak WA',
      desc: 'Kontak pemasok, kota, tautan WhatsApp langsung, dan jumlah pasokan.',
    },
    {
      key: 'transaksi',
      icon: Clock,
      label: 'Riwayat Transaksi',
      admin: 'Lihat, Bukti & Batalkan',
      staff: 'Catat & Lihat Bukti',
      desc: 'Faktur multi-barang, cetak bukti transaksi, dan pembatalan (khusus Admin).',
    },
    {
      key: 'laporan',
      icon: FileText,
      label: 'Laporan',
      admin: 'Akses Penuh',
      staff: 'Khusus Admin',
      desc: 'Penjualan, Laba Kotor, dan Sisa Stok dengan filter tanggal, CSV, & cetak.',
      adminOnly: true,
    },
  ];

  const rawWorkflows = [
    {
      title: 'Menambah Barang Baru',
      role: 'Admin',
      target: 'barang',
      targetLabel: 'Buka Data Barang',
      show: isAdmin,
      steps: [
        'Buka Data Barang, lalu klik Tambah Barang.',
        'Scan/ketik barcode agar nama & perkiraan harga terisi otomatis (tetap cek ulang).',
        'Pilih Kategori, Satuan, Lokasi, foto (opsional), lalu isi Harga Beli, Harga Jual, Stok Awal & Batas Minimum.',
        'Klik Simpan. Hindari karakter /, \\, ?, #, atau % pada kode SKU manual.',
      ],
    },
    {
      title: 'Scan Barang Masuk / Keluar',
      role: 'Admin & Pegawai',
      target: 'scan',
      targetLabel: 'Buka Scan Barang',
      show: true,
      steps: [
        'Buka Scan Barang, arahkan barcode ke kamera, pakai scanner USB, atau pilih dari daftar kiri.',
        'Pilih tab Masuk (isi supplier) atau tab Keluar (Terjual, Rusak, atau Pajangan).',
        'Isi jumlah (mendukung desimal, mis. 0.5 kg), lalu klik simpan stok.',
        'Di Wi-Fi lokal yang sama, gunakan QR Code Scanner HP → Laptop untuk memindai via HP.',
      ],
    },
    {
      title: 'Transaksi Banyak Barang (1 Faktur)',
      role: 'Admin & Pegawai',
      target: 'transaksi',
      targetLabel: 'Buka Riwayat Transaksi',
      show: true,
      steps: [
        'Buka Riwayat Transaksi, lalu klik Catat Transaksi.',
        'Pilih jenis (Masuk/Keluar), barang, dan jumlah, lalu klik Tambah ke daftar.',
        'Ulangi untuk barang lainnya, kemudian klik Simpan satu kali.',
        'Klik tombol Bukti pada baris transaksi untuk melihat atau mencetak faktur.',
      ],
    },
    {
      title: 'Peringatan Stok & Label Barcode',
      role: 'Admin & Pegawai',
      target: 'barang',
      targetLabel: 'Lihat Data Barang',
      show: true,
      steps: [
        'Bila stok ≤ batas minimum, angka merah tampil pada ikon lonceng kanan atas.',
        'Klik lonceng untuk menghubungi supplier aktif via WA atau klik Isi stok.',
        isAdmin
          ? 'Klik Selesai pada peringatan jika sudah ditindaklanjuti.'
          : 'Minta Admin menekan Selesai bila peringatan sudah ditangani.',
        'Di Data Barang, klik ikon barcode untuk mencetak 1, 4, 8, atau 12 label stiker.',
      ],
    },
    {
      title: 'Stok Opname, Batalkan Transaksi & Laporan',
      role: 'Admin',
      target: 'laporan',
      targetLabel: 'Buka Laporan',
      show: isAdmin,
      wide: true,
      steps: [
        'Stok Opname: di Data Barang klik ikon Edit, ubah Stok sekarang, lalu Simpan (selisih otomatis masuk ke Riwayat Transaksi).',
        'Batalkan Transaksi Salah: di Riwayat Transaksi klik Batalkan agar stok barang kembali otomatis.',
        'Laporan: buka menu Laporan, pilih tab Penjualan / Laba Kotor / Sisa Stok, atur periode tanggal, lalu klik Export CSV atau Cetak Laporan.',
      ],
    },
  ];

  const workflows = rawWorkflows
    .filter((w) => w.show)
    .map((w, idx) => ({ ...w, num: idx + 1 }));

  const tips = [
    {
      q: 'Gagal masuk karena salah tab',
      a: 'Pilih tab Admin untuk pemilik toko dan tab Pegawai untuk staf gudang. Salah kata sandi 5x berturut-turut akan mengunci login 3 menit.',
    },
    {
      q: 'Transaksi lama tidak muncul saat dicari',
      a: 'Halaman awal memuat 500 transaksi terbaru agar tetap ringan. Klik tombol Muat lebih lama di bawah tabel untuk memuat riwayat sebelumnya.',
    },
    {
      q: 'Barang atau pegawai tidak bisa dihapus',
      a: 'Data yang memiliki riwayat transaksi dilindungi demi akurasi laporan. Untuk pegawai yang sudah berhenti, ubah statusnya ke Nonaktif.',
    },
    {
      q: 'Data belum berubah atau komputer dipakai bersama',
      a: 'Klik Segarkan di kanan atas untuk memuat data terbaru. Bila selesai bekerja di perangkat bersama, selalu klik Keluar di kiri bawah.',
    },
  ];

  const showVideo = activeTab === 'semua' || activeTab === 'video';
  const showMenu = activeTab === 'semua' || activeTab === 'menu';
  const showAlur = activeTab === 'semua' || activeTab === 'alur';
  const showTips = activeTab === 'semua' || activeTab === 'tips';

  return (
    <div className="page-body">
      <div className="panduan-intro-bar">
        <div>
          <div style={{ fontSize: 13.5, color: 'var(--text)' }}>
            Anda masuk sebagai{' '}
            <strong>{isAdmin ? 'Administrator (Akses Penuh)' : 'Pegawai Gudang (Akses Operasional)'}</strong>
            <span style={{ color: 'var(--muted)' }}> &middot; Toko Agen Sembako H. Mulyono</span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div className="portal-mode-tabs">
            {[
              { key: 'semua', label: 'Semua' },
              { key: 'video', label: 'Video Tutorial' },
              { key: 'alur', label: 'Alur Kerja' },
              { key: 'menu', label: 'Menu & Akses' },
              { key: 'tips', label: 'Tips' },
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                className={`portal-mode-tab ${activeTab === t.key ? 'active' : ''}`}
                onClick={() => setActiveTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="panduan-highlight-grid">
        <div className="panduan-highlight-card">
          <div className="panduan-icon-chip">
            <ShieldCheck size={16} />
          </div>
          <div>
            <div className="panduan-highlight-title">Pemisahan Hak Akses</div>
            <div className="panduan-highlight-text">
              Akun Pegawai tidak dapat melihat <strong>harga beli</strong>, <strong>omzet</strong>, <strong>laba</strong>, Akun Pegawai, maupun Laporan.
            </div>
          </div>
        </div>

        <div className="panduan-highlight-card">
          <div className="panduan-icon-chip">
            <Bell size={16} />
          </div>
          <div>
            <div className="panduan-highlight-title">Peringatan Stok Otomatis</div>
            <div className="panduan-highlight-text">
              Ikon lonceng kanan atas otomatis menyala saat stok menyentuh atau turun di bawah batas minimum.
            </div>
          </div>
        </div>

        <div className="panduan-highlight-card">
          <div className="panduan-icon-chip">
            <User size={16} />
          </div>
          <div>
            <div className="panduan-highlight-title">Profil &amp; Keamanan Sesi</div>
            <div className="panduan-highlight-text">
              Klik <strong>Profil</strong> di kiri bawah untuk ganti kata sandi. Sesi lama di perangkat lain otomatis dicabut.
            </div>
          </div>
        </div>
      </div>

      {showVideo && (
        <div className="panduan-section-card">
          <div className="panduan-section-head">
            <div>
              <div className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span>{videoConfig.title}</span>
                <span className={isAdmin ? 'pill-aktif' : 'pill-status-menipis'} style={{ fontSize: 11 }}>
                  {videoConfig.badge}
                </span>
              </div>
              <div className="panel-sub">{videoConfig.subtitle}</div>
            </div>
            <a
              href={videoConfig.src}
              download={videoConfig.downloadName}
              className="btn-outline-action"
              style={{ textDecoration: 'none', padding: '5px 11px', fontSize: 12.5 }}
            >
              <Download size={13} />
              <span>Unduh MP4</span>
            </a>
          </div>

          <div className="panduan-video-layout">
            <div className="panduan-video-frame">
              <video
                key={videoConfig.src}
                ref={videoRef}
                className="panduan-video-el"
                src={videoConfig.src}
                poster={videoConfig.poster}
                controls
                preload="metadata"
                playsInline
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
              >
                Browser Anda tidak mendukung pemutar video HTML5.
              </video>
            </div>

            <div className="panduan-chapters-box">
              <div className="panduan-chapters-head">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Play size={13} color="var(--primary)" />
                  <span>Daftar Bab ({videoConfig.badge})</span>
                </span>
                <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                  {chapters.length} bab
                </span>
              </div>
              <div className="panduan-chapters-list">
                {chapters.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    className={`panduan-chapter-btn ${activeChapterId === ch.id ? 'active' : ''}`}
                    onClick={() => jumpToChapter(ch.time)}
                  >
                    <span className="panduan-chapter-time">{formatChapterTime(ch.time)}</span>
                    <span>{ch.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {showAlur && (
        <div className="panduan-section-card">
          <div className="panduan-section-head">
            <div>
              <div className="panel-title">Alur Kerja Harian</div>
              <div className="panel-sub">Langkah praktis sesuai peran akun Anda</div>
            </div>
            <span className={isAdmin ? 'pill-aktif' : 'pill-status-menipis'}>
              {isAdmin ? 'Mode Admin' : 'Mode Pegawai'}
            </span>
          </div>

          <div className="panduan-workflow-grid">
            {workflows.map((wf) => (
              <div
                key={wf.title}
                className={`panduan-wf-card ${wf.wide ? 'span-2' : ''}`}
              >
                <div>
                  <div className="panduan-wf-head">
                    <div className="panduan-wf-title-row">
                      <span className="panduan-step-num">{wf.num}</span>
                      <span className="panduan-wf-title">{wf.title}</span>
                    </div>
                    <span className="pill-aktif" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>
                      {wf.role}
                    </span>
                  </div>
                  <ul className="panduan-steps">
                    {wf.steps.map((s, idx) => (
                      <li key={idx}>{s}</li>
                    ))}
                  </ul>
                </div>

                {onNavigate && (
                  <div className="panduan-wf-foot">
                    <button
                      type="button"
                      className="btn-outline-action"
                      style={{ padding: '4px 10px', fontSize: 12 }}
                      onClick={() => onNavigate(wf.target)}
                    >
                      <span>{wf.targetLabel}</span>
                      <ArrowRight size={12} />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {showMenu && (
        <div className="panduan-section-card">
          <div className="panduan-section-head">
            <div>
              <div className="panel-title">Daftar Menu &amp; Hak Akses</div>
              <div className="panel-sub">Klik Buka untuk langsung berpindah ke halaman terkait</div>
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
      )}

      {showTips && (
        <div className="panduan-section-card" style={{ marginBottom: 0 }}>
          <div className="panduan-section-head">
            <div>
              <div className="panel-title">Tips &amp; Kendala Umum</div>
              <div className="panel-sub">Solusi cepat saat mengoperasikan aplikasi</div>
            </div>
          </div>
          <div className="panduan-tips-grid">
            {tips.map((t) => (
              <div key={t.q} className="panduan-tip-item">
                <div className="panduan-tip-q">{t.q}</div>
                <div className="panduan-tip-a">{t.a}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
