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
  `foto_kemasan` mediumtext COLLATE utf8mb4_unicode_ci,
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
  CONSTRAINT `fk_dt_barang` FOREIGN KEY (`id_barang`) REFERENCES `barang` (`id_barang`) ON DELETE RESTRICT ON UPDATE CASCADE,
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

-- Data log_aktivitas dikosongkan untuk instalasi bersih (0 rows)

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
  CONSTRAINT `fk_notif_barang` FOREIGN KEY (`id_barang`) REFERENCES `barang` (`id_barang`) ON DELETE CASCADE ON UPDATE CASCADE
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
  `token_version` int NOT NULL DEFAULT '1',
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
