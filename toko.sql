-- --------------------------------------------------------
-- Host:                         127.0.0.1
-- Versi server:                 8.4.3 - MySQL Community Server - GPL
-- OS Server:                    Win64
-- HeidiSQL Versi:               12.8.0.6908
-- --------------------------------------------------------

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET NAMES utf8 */;
/*!50503 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;


-- Membuang struktur basisdata untuk db_toko_sembako
CREATE DATABASE IF NOT EXISTS `db_toko_sembako` /*!40100 DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci */ /*!80016 DEFAULT ENCRYPTION='N' */;
USE `db_toko_sembako`;

-- membuang struktur untuk table db_toko_sembako.barang
CREATE TABLE IF NOT EXISTS `barang` (
  `id_barang` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `kode_barcode` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `nama_barang` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  `id_kategori` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `satuan` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'Karung',
  `lokasi_penyimpanan` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT 'Palet A-03 (Zona Kering)',
  `harga_beli` decimal(15,2) NOT NULL DEFAULT '0.00',
  `harga_jual` decimal(15,2) NOT NULL DEFAULT '0.00',
  `stok` decimal(15,2) NOT NULL DEFAULT '0.00',
  `stok_minimal` decimal(15,2) NOT NULL DEFAULT '10.00',
  `foto_kemasan` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT '',
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id_barang`),
  UNIQUE KEY `kode_barcode` (`kode_barcode`),
  KEY `fk_barang_kategori` (`id_kategori`),
  CONSTRAINT `fk_barang_kategori` FOREIGN KEY (`id_kategori`) REFERENCES `kategori` (`id_kategori`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Membuang data untuk tabel db_toko_sembako.barang: ~0 rows (lebih kurang)

-- membuang struktur untuk table db_toko_sembako.barang_keluar
CREATE TABLE IF NOT EXISTS `barang_keluar` (
  `id_transaksi` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `jenis_keluar` enum('Terjual','Rusak','Pajangan','Penyesuaian') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'Terjual',
  PRIMARY KEY (`id_transaksi`),
  CONSTRAINT `fk_bk_transaksi` FOREIGN KEY (`id_transaksi`) REFERENCES `transaksi` (`id_transaksi`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Membuang data untuk tabel db_toko_sembako.barang_keluar: ~0 rows (lebih kurang)

-- membuang struktur untuk table db_toko_sembako.barang_masuk
CREATE TABLE IF NOT EXISTS `barang_masuk` (
  `id_transaksi` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `id_supplier` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `nama_supplier` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  PRIMARY KEY (`id_transaksi`),
  KEY `fk_bm_supplier` (`id_supplier`),
  CONSTRAINT `fk_bm_supplier` FOREIGN KEY (`id_supplier`) REFERENCES `supplier` (`id_supplier`) ON DELETE SET NULL,
  CONSTRAINT `fk_bm_transaksi` FOREIGN KEY (`id_transaksi`) REFERENCES `transaksi` (`id_transaksi`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Membuang data untuk tabel db_toko_sembako.barang_masuk: ~0 rows (lebih kurang)

-- membuang struktur untuk table db_toko_sembako.detail_transaksi
CREATE TABLE IF NOT EXISTS `detail_transaksi` (
  `id_detail` int NOT NULL AUTO_INCREMENT,
  `id_transaksi` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `id_barang` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `jumlah` decimal(15,2) NOT NULL,
  `harga_beli_satuan` decimal(15,2) NOT NULL,
  `harga_jual_satuan` decimal(15,2) NOT NULL,
  PRIMARY KEY (`id_detail`),
  KEY `fk_dt_transaksi` (`id_transaksi`),
  KEY `fk_dt_barang` (`id_barang`),
  CONSTRAINT `fk_dt_barang` FOREIGN KEY (`id_barang`) REFERENCES `barang` (`id_barang`) ON DELETE RESTRICT,
  CONSTRAINT `fk_dt_transaksi` FOREIGN KEY (`id_transaksi`) REFERENCES `transaksi` (`id_transaksi`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=8 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Membuang data untuk tabel db_toko_sembako.detail_transaksi: ~0 rows (lebih kurang)

-- membuang struktur untuk table db_toko_sembako.kategori
CREATE TABLE IF NOT EXISTS `kategori` (
  `id_kategori` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `nama_kategori` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  PRIMARY KEY (`id_kategori`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Membuang data untuk tabel db_toko_sembako.kategori: ~4 rows (lebih kurang)
INSERT INTO `kategori` (`id_kategori`, `nama_kategori`) VALUES
	('KAT-01', 'Sembako'),
	('KAT-02', 'Minuman'),
	('KAT-03', 'Makanan'),
	('KAT-04', 'Lainnya');

-- membuang struktur untuk table db_toko_sembako.log_aktivitas
CREATE TABLE IF NOT EXISTS `log_aktivitas` (
  `id_log` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `id_pengguna` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `waktu` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `aktivitas` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `hasil` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  PRIMARY KEY (`id_log`),
  KEY `fk_log_pengguna` (`id_pengguna`),
  CONSTRAINT `fk_log_pengguna` FOREIGN KEY (`id_pengguna`) REFERENCES `pengguna` (`id_pengguna`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Membuang data untuk tabel db_toko_sembako.log_aktivitas: ~45 rows (lebih kurang)
INSERT INTO `log_aktivitas` (`id_log`, `id_pengguna`, `waktu`, `aktivitas`, `hasil`) VALUES
	('LOG-002768-337', 'ADM-01', '2026-11-27 17:23:22', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-007392-335', 'ADM-01', '2026-11-27 17:06:47', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-039095-320', 'ADM-01', '2026-11-27 16:50:39', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-151326-736', 'ADM-01', '2026-11-27 17:59:11', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-180739-269', 'ADM-01', '2026-11-27 17:09:40', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-252543-907', NULL, '2026-11-27 12:27:32', 'Percobaan masuk gagal (mulyomo) pada Portal Admin', 'GAGAL'),
	('LOG-260963-699', 'ADM-01', '2026-11-27 12:27:40', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-289002-549', 'ADM-01', '2026-11-27 17:11:29', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-295479-782', 'ADM-01', '2026-11-27 13:01:35', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-296565-755', 'ADM-01', '2026-11-27 11:21:36', 'Login Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-345826-675', 'ADM-01', '2026-11-28 19:35:45', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-379530-401', 'ADM-01', '2026-11-27 17:46:19', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-385459-511', 'ADM-01', '2026-11-27 16:39:45', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-392792-620', 'ADM-01', '2026-11-28 19:36:32', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-399437-569', 'ADM-01', '2026-11-27 11:06:39', 'Login Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-448214-554', 'ADM-01', '2026-11-27 10:34:08', 'Login Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-449750-264', 'ADM-01', '2026-11-27 17:47:29', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-474959-322', 'ADM-01', '2026-11-27 16:24:34', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-489677-310', 'ADM-01', '2026-11-27 21:58:09', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-490435-300', 'ADM-01', '2026-11-27 16:08:10', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-542617-635', 'ADM-01', '2026-11-27 23:22:22', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-547790-176', 'ADM-01', '2026-11-27 16:59:07', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-574580-804', 'ADM-01', '2026-11-28 19:39:34', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-574747-186', 'ADM-01', '2026-11-28 19:39:34', 'Memperbarui profil akun (@mulyono)', 'BERHASIL'),
	('LOG-576901-478', 'ADM-01', '2026-11-27 17:49:36', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-683745-334', 'ADM-01', '2026-11-27 17:51:23', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-698086-327', 'ADM-01', '2026-11-27 22:34:58', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-737756-267', 'ADM-01', '2026-11-27 22:18:57', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-738016-487', 'ADM-01', '2026-11-27 22:18:58', 'Membatalkan transaksi #OUT-20261127-307 (Keluar 4 Karung Barang Uji B), stok kembali menjadi 10 Karung', 'BERHASIL'),
	('LOG-738033-460', 'ADM-01', '2026-11-27 22:18:58', 'Membatalkan transaksi #OUT-20261127-307 (Keluar 3 Karung Barang Uji A), stok kembali menjadi 10 Karung', 'BERHASIL'),
	('LOG-738058-401', 'ADM-01', '2026-11-27 22:18:58', 'Membatalkan transaksi #IN-20261127-447 (Masuk 10 Karung Barang Uji B), stok kembali menjadi 0 Karung', 'BERHASIL'),
	('LOG-738073-251', 'ADM-01', '2026-11-27 22:18:58', 'Membatalkan transaksi #IN-20261127-165 (Masuk 10 Karung Barang Uji A), stok kembali menjadi 0 Karung', 'BERHASIL'),
	('LOG-753878-682', 'ADM-01', '2026-11-27 17:52:33', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-759236-474', 'ADM-01', '2026-11-27 15:55:59', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-765954-536', 'ADM-01', '2026-11-27 11:29:25', 'Login Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-820882-402', 'ADM-01', '2026-11-27 21:47:00', 'Administrator (@mulyono) mencoba masuk lewat tab Shift Pegawai', 'DITOLAK (ROLE)'),
	('LOG-820956-246', 'ADM-01', '2026-11-27 21:47:01', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-828402-500', 'ADM-01', '2026-11-27 10:57:08', 'Login Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-841876-425', 'ADM-01', '2026-11-27 11:14:01', 'Login Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-863981-944', 'ADM-01', '2026-11-27 17:54:23', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-875456-495', 'ADM-01', '2026-11-27 17:04:35', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-881565-440', 'ADM-01', '2026-11-27 15:41:21', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-915898-107', 'ADM-01', '2026-11-27 16:15:15', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-939381-561', 'ADM-01', '2026-11-27 17:05:39', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL'),
	('LOG-961934-299', 'ADM-01', '2026-11-28 19:46:02', 'Masuk ke Portal Admin (H. Mulyono)', 'BERHASIL');

-- membuang struktur untuk table db_toko_sembako.notifikasi
CREATE TABLE IF NOT EXISTS `notifikasi` (
  `id_notif` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `id_barang` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `id_admin` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `jenis` varchar(60) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'Stok Menipis',
  `pesan` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `waktu_kirim` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `status_kirim` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'Terkirim',
  PRIMARY KEY (`id_notif`),
  KEY `fk_notif_barang` (`id_barang`),
  KEY `fk_notif_admin` (`id_admin`),
  CONSTRAINT `fk_notif_admin` FOREIGN KEY (`id_admin`) REFERENCES `pengguna` (`id_pengguna`) ON DELETE CASCADE,
  CONSTRAINT `fk_notif_barang` FOREIGN KEY (`id_barang`) REFERENCES `barang` (`id_barang`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Membuang data untuk tabel db_toko_sembako.notifikasi: ~0 rows (lebih kurang)

-- membuang struktur untuk table db_toko_sembako.pengguna
CREATE TABLE IF NOT EXISTS `pengguna` (
  `id_pengguna` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `nama` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `username` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `kata_sandi_hash` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `peran` enum('ADMIN','STAF_GUDANG') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'STAF_GUDANG',
  `jabatan_label` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'Pegawai Gudang',
  `no_whatsapp` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `aktif` tinyint(1) NOT NULL DEFAULT '1',
  `terakhir_aktif` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT 'Hari ini, 08.15',
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id_pengguna`),
  UNIQUE KEY `username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Membuang data untuk tabel db_toko_sembako.pengguna: ~1 rows (lebih kurang)
INSERT INTO `pengguna` (`id_pengguna`, `nama`, `username`, `kata_sandi_hash`, `peran`, `jabatan_label`, `no_whatsapp`, `aktif`, `terakhir_aktif`, `created_at`) VALUES
	('ADM-01', 'H. Mulyono', 'mulyono', 'scrypt$d2b332157bb76512010f98e53abe23cd$bee9c98b1e5c81893e5e2b60f65341dd1801cee32241281c59e25bd344adf794f646494f35ad572d163b92264e47518e56e0fc98ead11bf2b6117697bf4c42a2', 'ADMIN', 'Pemilik Toko', '081234567890', 1, 'Hari ini, 19.46', '2026-11-11 05:41:28');

-- membuang struktur untuk table db_toko_sembako.supplier
CREATE TABLE IF NOT EXISTS `supplier` (
  `id_supplier` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `nama_perusahaan` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  `kontak_pic` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `telepon` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `kota` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `pasokan` int NOT NULL DEFAULT '0',
  `aktif` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id_supplier`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Membuang data untuk tabel db_toko_sembako.supplier: ~0 rows (lebih kurang)

-- membuang struktur untuk table db_toko_sembako.transaksi
CREATE TABLE IF NOT EXISTS `transaksi` (
  `id_transaksi` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tanggal` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `jenis_transaksi` enum('Masuk','Keluar') COLLATE utf8mb4_unicode_ci NOT NULL,
  `catatan` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT '',
  `id_pengguna` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `nama_petugas` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  PRIMARY KEY (`id_transaksi`),
  KEY `fk_transaksi_pengguna` (`id_pengguna`),
  CONSTRAINT `fk_transaksi_pengguna` FOREIGN KEY (`id_pengguna`) REFERENCES `pengguna` (`id_pengguna`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Membuang data untuk tabel db_toko_sembako.transaksi: ~0 rows (lebih kurang)

/*!40103 SET TIME_ZONE=IFNULL(@OLD_TIME_ZONE, 'system') */;
/*!40101 SET SQL_MODE=IFNULL(@OLD_SQL_MODE, '') */;
/*!40014 SET FOREIGN_KEY_CHECKS=IFNULL(@OLD_FOREIGN_KEY_CHECKS, 1) */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40111 SET SQL_NOTES=IFNULL(@OLD_SQL_NOTES, 1) */;
