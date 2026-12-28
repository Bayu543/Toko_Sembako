import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ScanBarcode,
  Bell,
  Clock,
  Home,
  Package,
  UserPlus,
  Building2,
  FileText,
  LogOut,
  Plus,
  ArrowRight,
  Search,
  Download,
  Edit3,
  Trash2,
  X,
  RefreshCw,
  Save,
  Camera,
  Printer,
  MessageCircle,
  User,
  BookOpen,
} from 'lucide-react';
import BarcodeCameraScanner, {
  playScannerBeep,
  unlockScannerAudio,
} from './BarcodeCameraScanner.jsx';
import MulyonoSackLogo from './components/MulyonoSackLogo.jsx';
import PhoneBridgeView from './components/PhoneBridgeView.jsx';
import LoginView from './components/LoginView.jsx';
import PanduanView from './components/PanduanView.jsx';
import {
  NotifModal,
  AuditModal,
  ConfirmDialogModal,
  BarcodeLabelModal,
  TransaksiReceiptModal,
  ProfileModal,
} from './components/SystemModals.jsx';
import {
  formatRP,
  formatRupiahNormal,
  formatRibuanTitik,
  cleanLokasi,
  buildWhatsAppUrl,
  csvCell,
  SATUAN_OPTIONS,
} from './utils/formatters.js';
import {
  REMEMBERED_LOGIN_ID_KEY,
  getStoredAuthSession,
  saveStoredAuthSession,
  clearStoredAuthSession,
  installAuthFetchInterceptor,
  fetchJsonWithRetry,
} from './utils/authSession.js';

installAuthFetchInterceptor();

export default function App() {
  const isPhoneBridgeMode =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('hp-scan') === '1';

  const initialSession = getStoredAuthSession();

  const [phoneBridgeStatus, setPhoneBridgeStatus] = useState(null);
  const [phoneBridgeManual, setPhoneBridgeManual] = useState('');

  const [viewMode, setViewMode] = useState(() =>
    initialSession?.user ? 'app' : 'login-admin'
  );
  const [activeMenu, setActiveMenu] = useState(() =>
    initialSession?.user?.peran === 'STAF_GUDANG' ? 'scan' : 'dashboard'
  );
  const [portalRoleView, setPortalRoleView] = useState(
    () => initialSession?.user?.peran || 'ADMIN'
  );

  const [currentUser, setCurrentUser] = useState(
    () =>
      initialSession?.user || {
        id_pengguna: '',
        nama: 'Admin Gudang',
        username: '',
        peran: 'ADMIN',
        jabatan_label: 'Pemilik Toko',
        no_whatsapp: '',
      }
  );

  const [loginId, setLoginId] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      return window.localStorage.getItem(REMEMBERED_LOGIN_ID_KEY) || '';
    } catch (_) {
      return '';
    }
  });
  const [loginPassword, setLoginPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [rememberSession, setRememberSession] = useState(true);
  const [loginError, setLoginError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isSyncingData, setIsSyncingData] = useState(false);
  const fetchSeqRef = useRef(0);
  const barcodeLookupAbortRef = useRef(null);
  const barcodeLookupSeqRef = useRef(0);
  const barcodeDebounceRef = useRef(null);

  const [barangList, setBarangList] = useState([]);
  const [kategoriList, setKategoriList] = useState([]);
  const [pegawaiList, setPegawaiList] = useState([]);
  const [supplierList, setSupplierList] = useState([]);
  const [transaksiList, setTransaksiList] = useState([]);
  const [transaksiTotal, setTransaksiTotal] = useState(0);
  const [loadingMoreTrx, setLoadingMoreTrx] = useState(false);
  const [dashboardData, setDashboardData] = useState({
    stokMenipis: [],
    stats: {
      totalProduk: 0,
      totalStokFisik: 0,
      totalNilaiPenjualan: 0,
      totalTrxPenjualan: 0,
      totalQtyMasuk: 0,
      totalTrxMasuk: 0,
      totalQtyKeluar: 0,
      totalTrxKeluar: 0,
    },
    komposisiKategori: [],
    trenPenjualan: [],
    notifikasi: [],
    logAktivitas: [],
  });
  const [laporanData, setLaporanData] = useState({
    stokSisa: [],
    penjualan: [],
  });

  const [searchBarang, setSearchBarang] = useState('');
  const [filterKategori, setFilterKategori] = useState('Semua Kategori');
  const [filterStokBarang, setFilterStokBarang] = useState('Semua Stok');
  const [barangPage, setBarangPage] = useState(1);
  const [barangPageSize, setBarangPageSize] = useState(15);
  const [searchPegawai, setSearchPegawai] = useState('');
  const [filterStatusPegawai, setFilterStatusPegawai] = useState('Semua Status');
  const [searchSupplier, setSearchSupplier] = useState('');
  const [filterStatusSupplier, setFilterStatusSupplier] = useState('Semua Status');
  const [searchTransaksi, setSearchTransaksi] = useState('');
  const [filterJenisTransaksi, setFilterJenisTransaksi] = useState('Semua Status');
  const [trxPage, setTrxPage] = useState(1);
  const [trxPageSize, setTrxPageSize] = useState(15);
  const [laporanTab, setLaporanTab] = useState('penjualan');
  const [laporanDatePreset, setLaporanDatePreset] = useState('semua');
  const [laporanDateStart, setLaporanDateStart] = useState('');
  const [laporanDateEnd, setLaporanDateEnd] = useState('');
  const [trxCartItems, setTrxCartItems] = useState([]);

  const [showBarangModal, setShowBarangModal] = useState(false);
  const [editingBarang, setEditingBarang] = useState(null);
  const [barangForm, setBarangForm] = useState({
    id_barang: '',
    kode_barcode: '',
    nama_barang: '',
    id_kategori: 'KAT-01',
    satuan: 'Karung',
    lokasi_penyimpanan: '',
    harga_beli: '',
    harga_jual: '',
    stok: 0,
    stok_minimal: 5,
    foto_kemasan: '',
  });

  const [showPegawaiModal, setShowPegawaiModal] = useState(false);
  const [editingPegawai, setEditingPegawai] = useState(null);
  const [pegawaiForm, setPegawaiForm] = useState({
    nama: '',
    username: '',
    kata_sandi_hash: '',
    peran: 'STAF_GUDANG',
    jabatan_label: 'Pegawai Gudang',
    no_whatsapp: '',
    aktif: 1,
  });

  const [showSupplierModal, setShowSupplierModal] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState(null);
  const [supplierForm, setSupplierForm] = useState({
    nama_perusahaan: '',
    kontak_pic: '',
    telepon: '',
    kota: '',
    pasokan: 0,
    aktif: 1,
  });

  const [showTransaksiModal, setShowTransaksiModal] = useState(false);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [transaksiForm, setTransaksiForm] = useState({
    jenis_transaksi: 'Keluar',
    id_barang: '',
    jumlah: 1,
    keterangan: 'Terjual',
    nama_supplier: '',
    nama_petugas: '',
  });

  const [scanPageInput, setScanPageInput] = useState('');
  const [quickScanFilter, setQuickScanFilter] = useState('');
  const [selectedScanBarangId, setSelectedScanBarangId] = useState('');
  const [scanPageAction, setScanPageAction] = useState('Masuk');
  const [scanPageQty, setScanPageQty] = useState(1);
  const [scanPageJenisKeluar, setScanPageJenisKeluar] = useState('Terjual');
  const [scanPageSupplier, setScanPageSupplier] = useState('');
  const [scanSessionLogs, setScanSessionLogs] = useState([]);
  const [lastScanFeedback, setLastScanFeedback] = useState(null);

  const [showNotifModal, setShowNotifModal] = useState(false);
  const [showAuditModal, setShowAuditModal] = useState(false);
  const [showModalCamera, setShowModalCamera] = useState(false);
  const [showTrxModalCamera, setShowTrxModalCamera] = useState(false);
  const [barcodeLookupStatus, setBarcodeLookupStatus] = useState(null);
  const [showNewKategoriInput, setShowNewKategoriInput] = useState(false);
  const [newKategoriName, setNewKategoriName] = useState('');
  const [editKategoriName, setEditKategoriName] = useState('');
  const [savingKategori, setSavingKategori] = useState(false);
  const [barcodeLabelItem, setBarcodeLabelItem] = useState(null);
  const [receiptTrxItem, setReceiptTrxItem] = useState(null);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [toast, setToast] = useState(null);

  const resetSessionState = () => {
    fetchSeqRef.current += 1;
    barcodeLookupSeqRef.current += 1;
    if (barcodeLookupAbortRef.current) {
      barcodeLookupAbortRef.current.abort();
      barcodeLookupAbortRef.current = null;
    }
    if (barcodeDebounceRef.current) {
      clearTimeout(barcodeDebounceRef.current);
      barcodeDebounceRef.current = null;
    }
    setBarangList([]);
    setKategoriList([]);
    setPegawaiList([]);
    setSupplierList([]);
    setTransaksiList([]);
    setTransaksiTotal(0);
    setDashboardData({
      stokMenipis: [],
      stats: {
        totalProduk: 0,
        totalStokFisik: 0,
        totalNilaiPenjualan: 0,
        totalTrxPenjualan: 0,
        totalQtyMasuk: 0,
        totalTrxMasuk: 0,
        totalQtyKeluar: 0,
        totalTrxKeluar: 0,
      },
      komposisiKategori: [],
      trenPenjualan: [],
      notifikasi: [],
      logAktivitas: [],
    });
    setLaporanData({ stokSisa: [], penjualan: [] });
    setScanPageInput('');
    setSelectedScanBarangId('');
    setScanSessionLogs([]);
    setLastScanFeedback(null);
    setScanPageSupplier('');
    setTrxCartItems([]);
    setEditingBarang(null);
    setEditingPegawai(null);
    setEditingSupplier(null);
    setShowBarangModal(false);
    setShowPegawaiModal(false);
    setShowSupplierModal(false);
    setShowTransaksiModal(false);
    setShowNotifModal(false);
    setShowAuditModal(false);
    setShowProfileModal(false);
    setBarcodeLabelItem(null);
    setReceiptTrxItem(null);
    setBarcodeLookupStatus(null);
    setSearchBarang('');
    setSearchPegawai('');
    setSearchSupplier('');
    setSearchTransaksi('');
    setIsSyncingData(false);
    setCurrentUser({
      id_pengguna: '',
      nama: 'Admin Gudang',
      username: '',
      peran: 'ADMIN',
      jabatan_label: 'Pemilik Toko',
      no_whatsapp: '',
    });
  };

  const showToastMsg = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4500);
  };

  const askConfirm = ({
    title = 'Konfirmasi',
    message = '',
    confirmLabel = 'Ya, Lanjutkan',
    cancelLabel = 'Batal',
    danger = false,
  }) =>
    new Promise((resolve) => {
      setConfirmDialog({
        title,
        message,
        confirmLabel,
        cancelLabel,
        danger,
        alertOnly: false,
        onResolve: resolve,
      });
    });

  const showUiAlert = (message, title = 'Perhatian') => {
    setConfirmDialog({
      title,
      message,
      confirmLabel: 'Mengerti',
      alertOnly: true,
      onResolve: () => {},
    });
  };

  const todayShortStr = useMemo(() => {
    return new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });
  }, []);

  const todayFullStr = useMemo(() => {
    return new Date().toLocaleDateString('id-ID', {
      weekday: 'long',
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });
  }, []);

  const fetchAllData = async (roleOverride, targets = null) => {
    const activeSession = getStoredAuthSession();
    if (!activeSession?.token) return;
    const role = roleOverride || activeSession.user?.peran || portalRoleView;
    const isAdminRole = role === 'ADMIN';
    const seqId = ++fetchSeqRef.current;

    setIsSyncingData(true);
    try {
      // Saat muat penuh (login awal / buka ulang aplikasi / tombol muat ulang), ambil semuanya lewat 1 request /api/bootstrap!
      if (!targets) {
        try {
          const bootRes = await fetchJsonWithRetry(
            '/api/bootstrap',
            {},
            { timeoutMs: 12000, retries: 1 }
          );

          if (bootRes.status === 401) {
            clearStoredAuthSession();
            resetSessionState();
            setViewMode(role === 'STAF_GUDANG' ? 'login-staff' : 'login-admin');
            setLoginError('Sesi login Anda telah berakhir. Silakan masuk kembali.');
            return;
          }

          if (bootRes.ok && bootRes.data?.success) {
            if (seqId !== fetchSeqRef.current) return;
            const d = bootRes.data;
            if (d.user) {
              setCurrentUser(d.user);
              setPortalRoleView(d.user.peran);
            }
            if (Array.isArray(d.barang)) {
              setBarangList(d.barang);
              if (d.barang.length > 0) {
                setSelectedScanBarangId((prev) => prev || d.barang[0].id_barang);
              }
            }
            if (Array.isArray(d.kategori)) setKategoriList(d.kategori);
            if (Array.isArray(d.pegawai)) setPegawaiList(d.pegawai);
            if (Array.isArray(d.supplier)) {
              setSupplierList(d.supplier);
              if (d.supplier.length > 0) {
                setScanPageSupplier((prev) => prev || d.supplier[0].nama_perusahaan);
              }
            }
            if (Array.isArray(d.transaksi)) {
              setTransaksiList(d.transaksi);
              setTransaksiTotal(Number(d.transaksiTotal ?? d.transaksi.length));
            }
            if (d.dashboard) setDashboardData(d.dashboard);
            if (d.laporan) setLaporanData(d.laporan);
            return;
          }
        } catch (_) {
          // Lanjut ke fallback individual endpoint di bawah bila /api/bootstrap gagal
        }
      }

      const shouldFetch = (key) => !targets || targets.includes(key);

      // Gunakan Promise.allSettled agar 1 endpoint yang lambat/gagal tidak pernah membuat dashboard macet ("stack")
      const settled = await Promise.allSettled([
        shouldFetch('barang')
          ? fetchJsonWithRetry('/api/barang', {}, { timeoutMs: 10000, retries: 1 })
          : Promise.resolve(null),
        shouldFetch('kategori')
          ? fetchJsonWithRetry('/api/kategori', {}, { timeoutMs: 10000, retries: 1 })
          : Promise.resolve(null),
        isAdminRole && shouldFetch('pegawai')
          ? fetchJsonWithRetry('/api/pegawai', {}, { timeoutMs: 10000, retries: 1 })
          : Promise.resolve(null),
        shouldFetch('supplier')
          ? fetchJsonWithRetry('/api/supplier', {}, { timeoutMs: 10000, retries: 1 })
          : Promise.resolve(null),
        shouldFetch('transaksi')
          ? fetchJsonWithRetry('/api/transaksi', {}, { timeoutMs: 10000, retries: 1 })
          : Promise.resolve(null),
        shouldFetch('dashboard')
          ? fetchJsonWithRetry('/api/dashboard', {}, { timeoutMs: 10000, retries: 1 })
          : Promise.resolve(null),
        isAdminRole && shouldFetch('laporan')
          ? fetchJsonWithRetry('/api/laporan', {}, { timeoutMs: 10000, retries: 1 })
          : Promise.resolve(null),
      ]);

      if (seqId !== fetchSeqRef.current) return;

      const unwrap = (idx) =>
        settled[idx]?.status === 'fulfilled' ? settled[idx].value : null;

      const resBarang = unwrap(0);
      const resKat = unwrap(1);
      const resPeg = unwrap(2);
      const resSup = unwrap(3);
      const resTrx = unwrap(4);
      const resDash = unwrap(5);
      const resLap = unwrap(6);

      if (
        resBarang?.status === 401 ||
        resDash?.status === 401 ||
        resTrx?.status === 401
      ) {
        clearStoredAuthSession();
        resetSessionState();
        setViewMode(role === 'STAF_GUDANG' ? 'login-staff' : 'login-admin');
        setLoginError('Sesi login Anda telah berakhir. Silakan masuk kembali.');
        return;
      }

      if (resBarang?.ok && Array.isArray(resBarang.data)) {
        setBarangList(resBarang.data);
        if (resBarang.data.length > 0) {
          setSelectedScanBarangId((prev) => prev || resBarang.data[0].id_barang);
        }
      }
      if (resKat?.ok && Array.isArray(resKat.data)) setKategoriList(resKat.data);
      if (resPeg?.ok && Array.isArray(resPeg.data)) setPegawaiList(resPeg.data);
      if (resSup?.ok && Array.isArray(resSup.data)) {
        setSupplierList(resSup.data);
        if (resSup.data.length > 0) {
          setScanPageSupplier((prev) => prev || resSup.data[0].nama_perusahaan);
        }
      }
      if (resTrx?.ok && Array.isArray(resTrx.data)) {
        setTransaksiList(resTrx.data);
        const totalHdr = Number(resTrx.headers?.get('X-Total-Count'));
        setTransaksiTotal(!Number.isNaN(totalHdr) && totalHdr > 0 ? totalHdr : resTrx.data.length);
      }
      if (resDash?.ok && resDash.data) setDashboardData(resDash.data);
      if (resLap?.ok && resLap.data) setLaporanData(resLap.data);
    } catch (error) {
      console.error('Gagal memuat data:', error);
    } finally {
      if (seqId === fetchSeqRef.current) {
        setIsSyncingData(false);
      }
    }
  };

  useEffect(() => {
    const stored = getStoredAuthSession();
    if (!stored?.token) return;
    // Langsung muat semua data & verifikasi sesi lewat 1 request /api/bootstrap (tanpa double roundtrip /api/auth/me)
    fetchAllData(stored.user?.peran);
  }, []);

  const marginCalculation = useMemo(() => {
    const hpp = Number(barangForm.harga_beli) || 0;
    const jual = Number(barangForm.harga_jual) || 0;
    const diff = jual - hpp;
    const pct = hpp > 0 ? ((diff / hpp) * 100).toFixed(2) : '0.00';
    return {
      diff,
      pct,
      isPositive: diff >= 0,
    };
  }, [barangForm.harga_beli, barangForm.harga_jual]);

  const handleLoginSubmit = async (e, mode) => {
    if (e && e.preventDefault) e.preventDefault();
    if (isLoggingIn) return;
    setLoginError('');

    const activeMode = mode || viewMode;
    const isStaff = activeMode === 'login-staff';

    if (!loginId.trim() || !loginPassword.trim()) {
      setLoginError('Username dan kata sandi wajib diisi.');
      return;
    }

    setIsLoggingIn(true);
    try {
      const { ok, data } = await fetchJsonWithRetry(
        '/api/auth/login',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            identifier: loginId.trim(),
            password: loginPassword.trim(),
            portalType: isStaff ? 'Shift Pegawai' : 'Portal Admin',
            rememberSession,
          }),
        },
        { timeoutMs: 12000, retries: 1 }
      );

      if (!ok || !data?.success) {
        setLoginError(data?.message || 'Username atau kata sandi salah.');
        return;
      }

      saveStoredAuthSession({
        token: data.token,
        user: data.user,
        remember: rememberSession,
      });

      try {
        if (rememberSession) {
          window.localStorage.setItem(REMEMBERED_LOGIN_ID_KEY, loginId.trim());
        } else {
          window.localStorage.removeItem(REMEMBERED_LOGIN_ID_KEY);
        }
      } catch (_) {}

      setCurrentUser(data.user);
      setPortalRoleView(data.user.peran);
      setViewMode('app');
      setActiveMenu(data.user.peran === 'STAF_GUDANG' ? 'scan' : 'dashboard');
      showToastMsg(`Masuk sebagai ${data.user.nama}`);
      fetchAllData(data.user.peran);
    } catch (err) {
      if (err?.name === 'AbortError') {
        setLoginError('Koneksi ke server terlalu lama (timeout). Silakan klik Masuk sekali lagi.');
      } else {
        setLoginError('Tidak bisa terhubung ke server. Pastikan server atau koneksi internet aktif.');
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleAutoGenerateSKU = (customName) => {
    const targetName =
      typeof customName === 'string' ? customName : barangForm.nama_barang;
    if (targetName && targetName.trim()) {
      const words = targetName
        .trim()
        .toUpperCase()
        .split(/\s+/)
        .filter(Boolean);
      const p1 = (words[0] || 'BRG').slice(0, 3);
      const p2 = words
        .slice(1, 3)
        .map((w) => w[0])
        .join('');
      const weightMatch = targetName.toUpperCase().match(/(\d+\s*(KG|L|LITER|GR|ML|PCS|DUS))/);
      const suffix = weightMatch
        ? weightMatch[1].replace(/\s+/g, '')
        : String(barangList.length + 1).padStart(3, '0');
      const generated = `${p1}-${p2 || 'SKU'}-${suffix}`;
      setBarangForm((prev) => ({ ...prev, id_barang: generated }));
    } else {
      const nextIdx = barangList.length + 1;
      setBarangForm((prev) => ({
        ...prev,
        id_barang: `BRG-${String(nextIdx).padStart(3, '0')}`,
      }));
    }
  };

  const applyScannedBarcodeToNewProduct = async (rawCode) => {
    const code = (rawCode || '').trim();
    if (!code) return;
    unlockScannerAudio();
    playScannerBeep();

    if (barcodeLookupAbortRef.current) {
      barcodeLookupAbortRef.current.abort();
    }
    const controller = new AbortController();
    barcodeLookupAbortRef.current = controller;
    const reqSeq = ++barcodeLookupSeqRef.current;

    setBarcodeLookupStatus({
      loading: true,
      text: `Mencari data barcode ${code}...`,
    });

    const fallbackSku = `SKU-${code.slice(-6).toUpperCase()}`;
    setBarangForm((prev) => ({
      ...prev,
      kode_barcode: code,
      id_barang: prev.id_barang && !prev.id_barang.startsWith('SKU-') ? prev.id_barang : fallbackSku,
      lokasi_penyimpanan: prev.lokasi_penyimpanan || 'Palet A-01 (Gudang Utama)',
      stok: Number(prev.stok) > 0 ? prev.stok : 1,
    }));

    try {
      const res = await fetch(`/api/barcode-identify/${encodeURIComponent(code)}`, {
        signal: controller.signal,
      });
      if (reqSeq !== barcodeLookupSeqRef.current) return;
      if (res.ok) {
        const data = await res.json();
        if (reqSeq !== barcodeLookupSeqRef.current) return;
        if (data && data.recognized && data.product) {
          const p = data.product;
          const hppVal = Number(p.harga_beli) || 0;
          const jualVal = Number(p.harga_jual) || 0;
          const marginVal = jualVal - hppVal;
          const marginPct = hppVal > 0 ? ((marginVal / hppVal) * 100).toFixed(2) : '0.00';

          setBarangForm((prev) => ({
            ...prev,
            kode_barcode: code,
            id_barang: p.id_barang || fallbackSku,
            nama_barang: p.nama_barang || prev.nama_barang || '',
            id_kategori: p.id_kategori || prev.id_kategori || 'KAT-01',
            satuan: p.satuan || prev.satuan || 'Dus/Karton',
            lokasi_penyimpanan:
              p.lokasi_penyimpanan || prev.lokasi_penyimpanan || 'Palet A-01 (Gudang Utama)',
            harga_beli: hppVal > 0 ? hppVal : prev.harga_beli,
            harga_jual: jualVal > 0 ? jualVal : prev.harga_jual,
          }));

          if (data.partialBrandOnly) {
            setBarcodeLookupStatus({
              loading: false,
              text: `Barcode ${code} terdeteksi dari produsen ${p.merek}. Silakan isi nama barang dan sesuaikan harganya.`,
            });
            showToastMsg(`Produsen dikenali: ${p.merek}`);
            return;
          }

          setBarcodeLookupStatus({
            loading: false,
            alreadyInDb: Boolean(data.alreadyInDb),
            existingProduct: data.alreadyInDb ? p : null,
            text: data.alreadyInDb
              ? `Barcode ini sudah terdaftar sebagai "${p.nama_barang}" (SKU ${p.id_barang}).`
              : `Ditemukan: ${p.nama_barang}${p.merek ? ` (${p.merek})` : ''}. Harga beli Rp ${hppVal.toLocaleString('id-ID')}, jual Rp ${jualVal.toLocaleString('id-ID')} (untung ${marginPct}%). Harga ini perkiraan, sesuaikan dengan harga Anda.`,
          });
          showToastMsg(`Barcode dikenali: ${p.nama_barang}`);
          return;
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError' || reqSeq !== barcodeLookupSeqRef.current) return;
    }

    if (reqSeq !== barcodeLookupSeqRef.current) return;
    setBarangForm((prev) => ({
      ...prev,
      kode_barcode: code,
      id_barang: prev.id_barang || fallbackSku,
    }));
    setBarcodeLookupStatus({
      loading: false,
      text: `Barcode ${code} belum ada datanya di katalog online. Silakan isi nama barang dan harganya secara manual.`,
    });
  };

  const openAddBarang = (withCameraOpen = true, initialBarcode = '') => {
    setEditingBarang(null);
    setBarcodeLookupStatus(null);
    setShowNewKategoriInput(false);
    setNewKategoriName('');
    const cleanCode = typeof initialBarcode === 'string' ? initialBarcode.trim() : '';
    const autoSku = cleanCode ? `SKU-${cleanCode.slice(-6).toUpperCase()}` : '';

    setBarangForm({
      id_barang: autoSku,
      kode_barcode: cleanCode,
      nama_barang: '',
      id_kategori: kategoriList[0]?.id_kategori || 'KAT-01',
      satuan: 'Karung',
      lokasi_penyimpanan: 'Palet A-01 (Gudang Utama)',
      harga_beli: '',
      harga_jual: '',
      stok: 1,
      stok_minimal: 5,
      foto_kemasan: '',
    });
    setShowModalCamera(Boolean(withCameraOpen));
    setShowBarangModal(true);

    if (cleanCode) {
      applyScannedBarcodeToNewProduct(cleanCode);
    }
  };

  const openEditBarang = (b) => {
    setEditingBarang(b);
    setBarcodeLookupStatus(null);
    setShowModalCamera(false);
    setShowNewKategoriInput(false);
    setNewKategoriName('');
    setBarangForm({
      id_barang: b.id_barang,
      kode_barcode: b.kode_barcode || '',
      nama_barang: b.nama_barang,
      id_kategori: b.id_kategori || 'KAT-01',
      satuan: b.satuan || 'Karung',
      lokasi_penyimpanan: b.lokasi_penyimpanan || '',
      harga_beli: Number(b.harga_beli),
      harga_jual: Number(b.harga_jual),
      stok: Number(b.stok),
      stok_minimal: Number(b.stok_minimal || 5),
      foto_kemasan: b.foto_kemasan || '',
    });
    setShowBarangModal(true);
  };

  const handleFotoKemasanFileChange = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onerror = () => {
      showUiAlert('Gagal membaca file gambar. Coba pilih file JPG/PNG/WebP lain.');
    };
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => {
        showUiAlert('Format gambar tidak didukung atau file rusak. Gunakan JPG, PNG, atau WebP.');
      };
      img.onload = () => {
        const maxDim = 220;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round((img.width || maxDim) * scale));
        const h = Math.max(1, Math.round((img.height || maxDim) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
          setBarangForm((prev) => ({ ...prev, foto_kemasan: dataUrl }));
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const handleSaveBarang = async (e, { allowBelowCost = false } = {}) => {
    if (e && e.preventDefault) e.preventDefault();
    if (barangForm.harga_beli === '' || barangForm.harga_jual === '') {
      showUiAlert('Harga beli (modal) dan harga jual wajib diisi.');
      return;
    }
    try {
      const url = editingBarang
        ? `/api/barang/${encodeURIComponent(editingBarang.id_barang)}`
        : '/api/barang';
      const method = editingBarang ? 'PUT' : 'POST';

      const payload = {
        ...barangForm,
        harga_beli: Number(barangForm.harga_beli),
        harga_jual: Number(barangForm.harga_jual),
        stok: barangForm.stok === '' ? 0 : Number(barangForm.stok),
        stok_minimal: barangForm.stok_minimal === '' ? 1 : Number(barangForm.stok_minimal),
        id_pengguna: currentUser.id_pengguna,
        nama_petugas: currentUser.nama,
        allow_below_cost: allowBelowCost,
      };
      if (editingBarang) {
        payload.expected_stok = Number(editingBarang.stok);
      }

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.belowCost && !allowBelowCost) {
          const confirmLoss = await askConfirm({
            title: 'Konfirmasi Harga di Bawah Modal',
            message: `${data.message}\n\nTetap simpan barang ini?`,
            confirmLabel: 'Ya, Tetap Simpan',
            cancelLabel: 'Perbaiki Harga',
            danger: true,
          });
          if (confirmLoss) {
            await handleSaveBarang(null, { allowBelowCost: true });
          }
          return;
        }
        if (data.duplicateBarcode && data.existingBarang) {
          setBarcodeLookupStatus({
            loading: false,
            alreadyInDb: true,
            existingProduct: data.existingBarang,
            text: data.message,
          });
        }
        showUiAlert(data.message || 'Gagal menyimpan data barang.', 'Gagal Menyimpan Barang');
        if (data.staleStock) {
          fetchAllData(undefined, ['barang', 'transaksi', 'dashboard', 'laporan']);
        }
        return;
      }
      setShowBarangModal(false);
      if (data.barang) {
        setSelectedScanBarangId(data.barang.id_barang);
      }
      showToastMsg(data.message);
      fetchAllData(undefined, ['barang', 'transaksi', 'dashboard', 'laporan', 'supplier']);
    } catch (_) {
      showUiAlert('Gagal menyimpan. Cek koneksi ke server.', 'Kesalahan Koneksi');
    }
  };

  const handleCreateKategori = async () => {
    const clean = newKategoriName.trim();
    if (!clean) {
      showUiAlert('Masukkan nama kategori baru.');
      return;
    }
    setSavingKategori(true);
    try {
      const res = await fetch('/api/kategori', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nama_kategori: clean }),
      });
      const data = await res.json();
      if (!res.ok) {
        showUiAlert(data.message || 'Gagal menambahkan kategori.');
        return;
      }
      setKategoriList((prev) => [...prev, data]);
      setBarangForm((prev) => ({ ...prev, id_kategori: data.id_kategori }));
      setNewKategoriName('');
      setShowNewKategoriInput(false);
      showToastMsg(`Kategori "${data.nama_kategori}" (${data.id_kategori}) ditambahkan.`);
      fetchAllData(undefined, ['kategori', 'dashboard']);
    } catch (_) {
      showUiAlert('Gagal menambahkan kategori.');
    } finally {
      setSavingKategori(false);
    }
  };

  const handleRenameSelectedKategori = async () => {
    const targetId = barangForm.id_kategori;
    const clean = editKategoriName.trim();
    if (!targetId || !clean) {
      showUiAlert('Masukkan nama baru untuk kategori yang dipilih.');
      return;
    }
    setSavingKategori(true);
    try {
      const res = await fetch(`/api/kategori/${encodeURIComponent(targetId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nama_kategori: clean }),
      });
      const data = await res.json();
      if (!res.ok) {
        showUiAlert(data.message || 'Gagal mengubah nama kategori.');
        return;
      }
      setKategoriList((prev) =>
        prev.map((k) =>
          k.id_kategori === targetId ? { ...k, nama_kategori: data.nama_kategori } : k
        )
      );
      setEditKategoriName('');
      showToastMsg(data.message || 'Nama kategori diperbarui.');
      fetchAllData(undefined, ['kategori', 'barang', 'dashboard', 'laporan']);
    } catch (_) {
      showUiAlert('Gagal mengubah nama kategori.');
    } finally {
      setSavingKategori(false);
    }
  };

  const handleDeleteSelectedKategori = async () => {
    const targetId = barangForm.id_kategori;
    const targetObj = kategoriList.find((k) => k.id_kategori === targetId);
    if (!targetId || !targetObj) return;

    const ok = await askConfirm({
      title: 'Hapus Kategori',
      message: `Hapus kategori "${targetObj.nama_kategori}" (${targetId})?\n(Kategori hanya dapat dihapus bila belum dipakai oleh barang mana pun)`,
      confirmLabel: 'Hapus Kategori',
      cancelLabel: 'Batal',
      danger: true,
    });
    if (!ok) return;

    setSavingKategori(true);
    try {
      const res = await fetch(`/api/kategori/${encodeURIComponent(targetId)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        showUiAlert(data.message || 'Gagal menghapus kategori.');
        return;
      }
      const remaining = kategoriList.filter((k) => k.id_kategori !== targetId);
      setKategoriList(remaining);
      setBarangForm((prev) => ({
        ...prev,
        id_kategori: remaining[0]?.id_kategori || 'KAT-01',
      }));
      showToastMsg(data.message || 'Kategori dihapus.');
      fetchAllData(undefined, ['kategori', 'dashboard']);
    } catch (_) {
      showUiAlert('Gagal menghapus kategori.');
    } finally {
      setSavingKategori(false);
    }
  };

  const handleDeleteBarang = async (id_barang, nama_barang) => {
    const ok = await askConfirm({
      title: 'Hapus Barang',
      message: `Apakah Anda yakin ingin menghapus barang "${nama_barang}" (SKU ${id_barang})?`,
      confirmLabel: 'Hapus Barang',
      cancelLabel: 'Batal',
      danger: true,
    });
    if (!ok) return;

    try {
      const res = await fetch(`/api/barang/${encodeURIComponent(id_barang)}`, {
        method: 'DELETE',
      });
      const data = await res.json();

      if (res.status === 409 && data.hasTransactions) {
        const confirmForce = await askConfirm({
          title: 'Barang Memiliki Riwayat Transaksi',
          message:
            `${data.message}\n\n` +
            `Apakah Anda tetap ingin menghapus paksa "${nama_barang}" beserta seluruh (${data.totalTrx}) riwayat transaksinya?\n` +
            `(Pilih "Batal" bila ingin menjaga laporan omzet penjualan masa lalu tetap utuh)`,
          confirmLabel: 'Hapus Paksa & Riwayat',
          cancelLabel: 'Batal (Jaga Laporan)',
          danger: true,
        });
        if (!confirmForce) return;

        const forceRes = await fetch(
          `/api/barang/${encodeURIComponent(id_barang)}?force=1`,
          { method: 'DELETE' }
        );
        const forceData = await forceRes.json();
        if (!forceRes.ok) {
          showUiAlert(forceData.message || 'Gagal menghapus barang.');
          return;
        }
        showToastMsg(forceData.message);
        fetchAllData(undefined, ['barang', 'transaksi', 'dashboard', 'laporan', 'supplier']);
        return;
      }

      if (!res.ok) {
        showUiAlert(data.message || 'Gagal menghapus barang.');
        return;
      }

      showToastMsg(data.message);
      fetchAllData(undefined, ['barang', 'transaksi', 'dashboard', 'laporan', 'supplier']);
    } catch (_) {
      showUiAlert('Gagal menghapus barang.');
    }
  };

  const handleExportCSV = () => {
    const isAdminUser = portalRoleView === 'ADMIN';
    const headers = [
      isAdminUser
        ? 'SKU,Barcode,Nama Barang,Kategori,Satuan,Lokasi,Harga Beli,Harga Jual,Stok,Stok Minimum'
        : 'SKU,Barcode,Nama Barang,Kategori,Satuan,Lokasi,Harga Jual,Stok,Stok Minimum',
    ];
    const rows = filteredBarang.map((b) =>
      isAdminUser
        ? [
            csvCell(b.id_barang),
            csvCell(b.kode_barcode || ''),
            csvCell(b.nama_barang),
            csvCell(b.nama_kategori || ''),
            csvCell(b.satuan),
            csvCell(b.lokasi_penyimpanan || ''),
            Number(b.harga_beli ?? 0),
            Number(b.harga_jual ?? 0),
            Number(b.stok ?? 0),
            Number(b.stok_minimal ?? 0),
          ].join(',')
        : [
            csvCell(b.id_barang),
            csvCell(b.kode_barcode || ''),
            csvCell(b.nama_barang),
            csvCell(b.nama_kategori || ''),
            csvCell(b.satuan),
            csvCell(b.lokasi_penyimpanan || ''),
            Number(b.harga_jual ?? 0),
            Number(b.stok ?? 0),
            Number(b.stok_minimal ?? 0),
          ].join(',')
    );
    const csv = [...headers, ...rows].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'data_barang_mulyono.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToastMsg('File CSV berhasil diunduh.');
  };

  const openAddPegawai = () => {
    setEditingPegawai(null);
    setPegawaiForm({
      nama: '',
      username: '',
      kata_sandi_hash: '',
      peran: 'STAF_GUDANG',
      jabatan_label: 'Pegawai Gudang',
      no_whatsapp: '',
      aktif: 1,
    });
    setShowPegawaiModal(true);
  };

  const openEditPegawai = (p) => {
    setEditingPegawai(p);
    setPegawaiForm({
      nama: p.nama,
      username: p.username,
      kata_sandi_hash: '',
      peran: p.peran,
      jabatan_label:
        p.jabatan_label || (p.peran === 'ADMIN' ? 'Administrator' : 'Pegawai Gudang'),
      no_whatsapp: p.no_whatsapp || '',
      aktif: p.aktif ? 1 : 0,
    });
    setShowPegawaiModal(true);
  };

  const handleSavePegawai = async (e) => {
    e.preventDefault();
    try {
      const url = editingPegawai
        ? `/api/pegawai/${editingPegawai.id_pengguna}`
        : '/api/pegawai';
      const method = editingPegawai ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pegawaiForm),
      });
      const data = await res.json();
      if (!res.ok) {
        showUiAlert(data.message || 'Gagal menyimpan data pegawai.');
        return;
      }
      setShowPegawaiModal(false);
      showToastMsg(data.message);
      fetchAllData(undefined, ['pegawai', 'dashboard']);
    } catch (_) {
      showUiAlert('Gagal menyimpan data pegawai.');
    }
  };

  const handleTogglePegawaiStatus = async (p) => {
    try {
      const res = await fetch(`/api/pegawai/${encodeURIComponent(p.id_pengguna)}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aktif: !p.aktif }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showUiAlert(data.message || 'Gagal mengubah status akun.');
        return;
      }
      showToastMsg(
        `@${p.username} sekarang ${!p.aktif ? 'aktif' : 'nonaktif'}.`
      );
      fetchAllData(undefined, ['pegawai']);
    } catch (_) {
      showUiAlert('Gagal mengubah status akun. Cek koneksi ke server.', 'Kesalahan Koneksi');
    }
  };

  const handleLoadMoreTransaksi = async () => {
    if (loadingMoreTrx || transaksiList.length >= transaksiTotal) return;
    setLoadingMoreTrx(true);
    try {
      const res = await fetch(
        `/api/transaksi?limit=500&offset=${transaksiList.length}`
      );
      if (!res.ok) {
        showUiAlert('Gagal memuat transaksi lama.');
        return;
      }
      const totalHeader = Number(res.headers.get('X-Total-Count'));
      const olderRows = await res.json();
      if (Array.isArray(olderRows) && olderRows.length > 0) {
        setTransaksiList((prev) => {
          const seen = new Set(prev.map((x) => `${x.id_transaksi}-${x.id_detail}`));
          const merged = [...prev];
          for (const row of olderRows) {
            const k = `${row.id_transaksi}-${row.id_detail}`;
            if (!seen.has(k)) {
              seen.add(k);
              merged.push(row);
            }
          }
          return merged;
        });
      }
      if (!Number.isNaN(totalHeader) && totalHeader > 0) {
        setTransaksiTotal(totalHeader);
      }
    } catch (_) {
      showUiAlert('Gagal memuat transaksi lama. Cek koneksi ke server.');
    } finally {
      setLoadingMoreTrx(false);
    }
  };

  const handleDeletePegawai = async (p) => {
    if (p.id_pengguna === currentUser.id_pengguna) {
      showUiAlert('Tidak dapat menghapus akun Anda sendiri yang sedang digunakan.');
      return;
    }
    const ok = await askConfirm({
      title: 'Hapus Akun Pegawai',
      message: `Hapus akun pegawai "${p.nama}" (@${p.username})?\n\nTip: Bila pegawai masih punya riwayat kerja, lebih baik nonaktifkan akun agar audit tetap utuh.`,
      confirmLabel: 'Hapus Akun',
      cancelLabel: 'Batal',
      danger: true,
    });
    if (!ok) return;

    try {
      const res = await fetch(`/api/pegawai/${encodeURIComponent(p.id_pengguna)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (res.status === 409 && data.hasTransactions) {
        const forceOk = await askConfirm({
          title: 'Pegawai Memiliki Riwayat Transaksi',
          message: `${data.message}\n\nPilih "Batal" lalu ubah status ke Nonaktif, atau "Tetap Hapus" untuk menghapus permanen.`,
          confirmLabel: 'Tetap Hapus',
          cancelLabel: 'Batal (Sarankan Nonaktif)',
          danger: true,
        });
        if (!forceOk) return;
        const resForce = await fetch(
          `/api/pegawai/${encodeURIComponent(p.id_pengguna)}?force=1`,
          { method: 'DELETE' }
        );
        const dataForce = await resForce.json();
        if (!resForce.ok) {
          showUiAlert(dataForce.message || 'Gagal menghapus akun pegawai.');
          return;
        }
        showToastMsg(dataForce.message || 'Akun pegawai berhasil dihapus.');
        fetchAllData(undefined, ['pegawai', 'dashboard']);
        return;
      }
      if (!res.ok) {
        showUiAlert(data.message || 'Gagal menghapus akun pegawai.');
        return;
      }
      showToastMsg(data.message || 'Akun pegawai berhasil dihapus.');
      fetchAllData(undefined, ['pegawai', 'dashboard']);
    } catch (_) {
      showUiAlert('Gagal menghapus akun pegawai.');
    }
  };

  const openAddSupplier = () => {
    setEditingSupplier(null);
    setSupplierForm({
      nama_perusahaan: '',
      kontak_pic: '',
      telepon: '',
      kota: '',
      pasokan: 0,
      aktif: 1,
    });
    setShowSupplierModal(true);
  };

  const openEditSupplier = (s) => {
    setEditingSupplier(s);
    setSupplierForm({
      nama_perusahaan: s.nama_perusahaan,
      kontak_pic: s.kontak_pic,
      telepon: s.telepon,
      kota: s.kota,
      pasokan: s.pasokan,
      aktif: s.aktif ? 1 : 0,
    });
    setShowSupplierModal(true);
  };

  const handleSaveSupplier = async (e) => {
    e.preventDefault();
    try {
      const url = editingSupplier
        ? `/api/supplier/${encodeURIComponent(editingSupplier.id_supplier)}`
        : '/api/supplier';
      const method = editingSupplier ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(supplierForm),
      });
      const data = await res.json();
      if (!res.ok) {
        showUiAlert(data.message || 'Gagal menyimpan data supplier.');
        return;
      }
      setShowSupplierModal(false);
      showToastMsg(data.message);
      fetchAllData(undefined, ['supplier']);
    } catch (_) {
      showUiAlert('Gagal menyimpan data supplier. Cek koneksi ke server.', 'Kesalahan Koneksi');
    }
  };

  const handleDeleteSupplier = async (s) => {
    const ok = await askConfirm({
      title: 'Hapus Supplier',
      message: `Apakah Anda yakin ingin menghapus supplier "${s.nama_perusahaan}" (${s.id_supplier})?`,
      confirmLabel: 'Hapus Supplier',
      cancelLabel: 'Batal',
      danger: true,
    });
    if (!ok) return;

    try {
      const res = await fetch(`/api/supplier/${encodeURIComponent(s.id_supplier)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (res.status === 409 && data.hasTransactions) {
        const forceOk = await askConfirm({
          title: 'Supplier Memiliki Riwayat Barang Masuk',
          message: `${data.message}\n\nTetap hapus data master supplier ini?`,
          confirmLabel: 'Tetap Hapus',
          cancelLabel: 'Batal',
          danger: true,
        });
        if (!forceOk) return;
        const resForce = await fetch(
          `/api/supplier/${encodeURIComponent(s.id_supplier)}?force=1`,
          { method: 'DELETE' }
        );
        const dataForce = await resForce.json();
        if (!resForce.ok) {
          showUiAlert(dataForce.message || 'Gagal menghapus supplier.');
          return;
        }
        showToastMsg(dataForce.message || 'Supplier dihapus.');
        fetchAllData(undefined, ['supplier']);
        return;
      }
      if (!res.ok) {
        showUiAlert(data.message || 'Gagal menghapus supplier.');
        return;
      }
      showToastMsg(data.message || 'Supplier dihapus.');
      fetchAllData(undefined, ['supplier']);
    } catch (_) {
      showUiAlert('Gagal menghapus supplier. Cek koneksi ke server.', 'Kesalahan Koneksi');
    }
  };

  const openTransaksiModal = () => {
    setBarcodeInput('');
    setShowTrxModalCamera(false);
    setTrxCartItems([]);
    setTransaksiForm({
      jenis_transaksi: 'Keluar',
      id_barang: barangList[0]?.id_barang || '',
      jumlah: 1,
      keterangan: 'Terjual',
      nama_supplier: supplierList[0]?.nama_perusahaan || '-',
      nama_petugas: currentUser.nama || 'Admin',
    });
    setShowTransaksiModal(true);
  };

  const handleAddItemToTrxCart = (overrideIdBarang, overrideQty) => {
    const targetId = overrideIdBarang || transaksiForm.id_barang;
    const rawQty = Number(overrideQty !== undefined ? overrideQty : transaksiForm.jumlah);
    if (!Number.isFinite(rawQty) || rawQty <= 0) {
      showUiAlert('Jumlah barang harus lebih dari 0.');
      return;
    }
    const qty = Math.round((rawQty + Number.EPSILON) * 100) / 100;
    if (!targetId) {
      showUiAlert('Pilih barang terlebih dahulu.');
      return;
    }
    const found = barangList.find((b) => b.id_barang === targetId);
    if (!found) return;

    setTrxCartItems((prev) => {
      const existingIdx = prev.findIndex((it) => it.id_barang === targetId);
      const currentInCart = existingIdx >= 0 ? Number(prev[existingIdx].jumlah) : 0;
      const nextQty = Math.round((currentInCart + qty + Number.EPSILON) * 100) / 100;
      if (transaksiForm.jenis_transaksi === 'Keluar' && nextQty > Number(found.stok)) {
        showUiAlert(
          `Stok tidak cukup. ${found.nama_barang} tinggal ${Number(found.stok)} ${found.satuan}.`,
          'Stok Tidak Cukup'
        );
        return prev;
      }
      if (existingIdx >= 0) {
        const copy = [...prev];
        copy[existingIdx] = { ...copy[existingIdx], jumlah: nextQty };
        return copy;
      }
      return [
        ...prev,
        {
          id_barang: found.id_barang,
          nama_barang: found.nama_barang,
          satuan: found.satuan,
          stok: Number(found.stok),
          harga_beli: Number(found.harga_beli),
          harga_jual: Number(found.harga_jual),
          jumlah: qty,
        },
      ];
    });
    setTransaksiForm((prev) => ({ ...prev, jumlah: 1 }));
  };

  const handleBarcodeLookup = async () => {
    if (!barcodeInput.trim()) return;
    unlockScannerAudio();
    try {
      const res = await fetch(`/api/barang/barcode/${encodeURIComponent(barcodeInput.trim())}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.found) {
        showUiAlert(data.message || 'Barcode belum terdaftar.');
        return;
      }
      playScannerBeep();
      setTransaksiForm((prev) => ({
        ...prev,
        id_barang: data.barang.id_barang,
      }));
      showToastMsg(
        `Ditemukan: ${data.barang.nama_barang} (stok ${Number(data.barang.stok)} ${data.barang.satuan})`
      );
    } catch (_) {
      showUiAlert('Gagal mencari barcode. Cek koneksi ke server.', 'Kesalahan Koneksi');
    }
  };

  const handleSaveTransaksi = async (e) => {
    e.preventDefault();
    const itemsPayload =
      trxCartItems.length > 0
        ? trxCartItems.map((it) => ({ id_barang: it.id_barang, jumlah: Number(it.jumlah) }))
        : transaksiForm.id_barang
        ? [{ id_barang: transaksiForm.id_barang, jumlah: Number(transaksiForm.jumlah) }]
        : [];

    if (itemsPayload.length === 0) {
      showUiAlert('Pilih minimal 1 barang terlebih dahulu.');
      return;
    }
    if (transaksiForm.jenis_transaksi === 'Keluar') {
      for (const it of itemsPayload) {
        const found = barangList.find((b) => b.id_barang === it.id_barang);
        if (found && Number(it.jumlah) > Number(found.stok)) {
          showUiAlert(
            `Stok tidak cukup. ${found.nama_barang} tinggal ${Number(found.stok)} ${found.satuan}, tidak bisa keluar ${it.jumlah}.`,
            'Stok Tidak Cukup'
          );
          return;
        }
      }
    }
    try {
      const res = await fetch('/api/transaksi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...transaksiForm,
          items: itemsPayload,
          id_pengguna: currentUser.id_pengguna,
          nama_petugas: currentUser.nama,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showUiAlert(data.message || 'Gagal mencatat transaksi.', 'Transaksi Ditolak');
        return;
      }
      setShowTransaksiModal(false);
      setTrxCartItems([]);
      if (Array.isArray(data.whatsappAlerts) && data.whatsappAlerts.length > 1) {
        showToastMsg(`${data.message} ${data.whatsappAlerts.length} peringatan stok menipis aktif.`);
      } else if (data.whatsappAlert) {
        showToastMsg(`${data.message} ${data.whatsappAlert.pesan}`);
      } else {
        showToastMsg(data.message);
      }
      fetchAllData(undefined, ['barang', 'transaksi', 'dashboard', 'laporan', 'supplier']);
    } catch (_) {
      showUiAlert('Gagal mencatat transaksi. Cek koneksi ke server.', 'Kesalahan Koneksi');
    }
  };

  const handleVoidTransaksi = async (t) => {
    const labelAksi =
      t.jenis_transaksi === 'Keluar'
        ? `Stok ${t.nama_barang} akan dikembalikan +${Number(t.jumlah)} ${t.satuan || ''}.`
        : `Stok ${t.nama_barang} akan dikurangi kembali -${Number(t.jumlah)} ${t.satuan || ''}.`;
    const ok = await askConfirm({
      title: 'Batalkan Transaksi',
      message: `Batalkan transaksi ${t.id_transaksi} (${t.jenis_transaksi} ${Number(t.jumlah)} ${
        t.satuan || ''
      } ${t.nama_barang})?\n\n${labelAksi}`,
      confirmLabel: 'Ya, Batalkan Transaksi',
      cancelLabel: 'Tutup',
      danger: true,
    });
    if (!ok) return;

    try {
      const targetId = t.id_detail || t.id_transaksi;
      const res = await fetch(`/api/transaksi/${encodeURIComponent(targetId)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showUiAlert(data.message || 'Gagal membatalkan transaksi.');
        return;
      }
      showToastMsg(data.message);
      fetchAllData(undefined, ['barang', 'transaksi', 'dashboard', 'laporan', 'supplier']);
    } catch (_) {
      showUiAlert('Gagal membatalkan transaksi.');
    }
  };

  const activeScannedBarang = useMemo(() => {
    if (!barangList.length) return null;
    if (selectedScanBarangId) {
      return barangList.find((b) => b.id_barang === selectedScanBarangId) || null;
    }
    return (
      barangList.find((b) => b.kode_barcode && b.kode_barcode === scanPageInput.trim()) ||
      barangList[0]
    );
  }, [barangList, selectedScanBarangId, scanPageInput]);

  const filteredQuickScanBarang = useMemo(() => {
    const q = quickScanFilter.toLowerCase().trim();
    if (!q) return barangList;
    return barangList.filter(
      (b) =>
        b.nama_barang.toLowerCase().includes(q) ||
        b.id_barang.toLowerCase().includes(q) ||
        (b.kode_barcode && b.kode_barcode.toLowerCase().includes(q)) ||
        (b.nama_kategori && b.nama_kategori.toLowerCase().includes(q))
    );
  }, [barangList, quickScanFilter]);

  const handleScanPageLookup = async (e, overrideCode) => {
    if (e && e.preventDefault) e.preventDefault();
    const query = (overrideCode !== undefined ? overrideCode : scanPageInput).trim();
    if (!query) return;
    unlockScannerAudio();
    playScannerBeep();
    if (overrideCode !== undefined) {
      setScanPageInput(query);
    }

    const cleanQuery = /^0\d{12}$/.test(query) ? query.slice(1) : query;
    const qLower = query.toLowerCase();
    const cleanLower = cleanQuery.toLowerCase();
    const qNoSpace = query.replace(/\s+/g, '').toLowerCase();
    const allowPartialName = /[a-zA-Z]/.test(query) && query.length >= 3;

    const localMatch =
      barangList.find(
        (b) =>
          b.kode_barcode &&
          (b.kode_barcode.toLowerCase() === qLower ||
            b.kode_barcode.toLowerCase() === cleanLower)
      ) ||
      barangList.find(
        (b) => b.id_barang.replace(/\s+/g, '').toLowerCase() === qNoSpace
      ) ||
      barangList.find((b) => b.nama_barang.toLowerCase() === qLower) ||
      (allowPartialName
        ? barangList.find((b) => b.nama_barang.toLowerCase().includes(qLower))
        : null);

    if (localMatch) {
      setSelectedScanBarangId(localMatch.id_barang);
      const timeNow = new Date().toTimeString().slice(0, 8);
      setLastScanFeedback({
        waktu: timeNow,
        nama: localMatch.nama_barang,
        barcode: localMatch.kode_barcode || cleanQuery,
        stok: `${Number(localMatch.stok)} ${localMatch.satuan}`,
      });
      setScanSessionLogs((prev) => [
        {
          waktu: timeNow,
          kode: localMatch.id_barang,
          barcode: localMatch.kode_barcode || '-',
          nama: localMatch.nama_barang,
          aksi: `Ditemukan, stok ${Number(localMatch.stok)} ${localMatch.satuan}`,
          status: 'OK',
        },
        ...prev.slice(0, 9),
      ]);
      showToastMsg(
        `Ditemukan: ${localMatch.nama_barang} (stok ${Number(localMatch.stok)} ${localMatch.satuan})`
      );
      return;
    }

    try {
      const res = await fetch(`/api/barang/barcode/${encodeURIComponent(cleanQuery)}`);
      const data = await res.json();
      if (res.ok && data.found && data.barang) {
        const timeNow = new Date().toTimeString().slice(0, 8);
        setSelectedScanBarangId(data.barang.id_barang);
        setLastScanFeedback({
          waktu: timeNow,
          nama: data.barang.nama_barang,
          barcode: data.barang.kode_barcode || cleanQuery,
          stok: `${Number(data.barang.stok)} ${data.barang.satuan}`,
        });
        showToastMsg(`Ditemukan: ${data.barang.nama_barang}`);
      } else if (isAdmin) {
        showToastMsg(
          `Barcode ${cleanQuery} belum terdaftar. Membuka form Tambah Barang otomatis...`
        );
        openAddBarang(false, cleanQuery);
      } else {
        showUiAlert(
          `Barcode ${cleanQuery} belum terdaftar di katalog barang. Hubungi Admin untuk menambahkan barang baru.`,
          'Barcode Belum Terdaftar'
        );
      }
    } catch (_) {
      if (isAdmin) {
        openAddBarang(false, cleanQuery);
      } else {
        showUiAlert('Gagal memeriksa barcode. Cek koneksi ke server.', 'Kesalahan Koneksi');
      }
    }
  };

  const handleSelectQuickScanItem = (item) => {
    setSelectedScanBarangId(item.id_barang);
    setScanPageInput(item.kode_barcode || item.id_barang);
    const timeNow = new Date().toTimeString().slice(0, 8);
    setScanSessionLogs((prev) => [
      {
        waktu: timeNow,
        kode: item.id_barang,
        barcode: item.kode_barcode || '-',
        nama: item.nama_barang,
        aksi: `Dipilih dari daftar, stok ${Number(item.stok)} ${item.satuan}`,
        status: 'OK',
      },
      ...prev.slice(0, 9),
    ]);
  };

  const handleExecuteScanTransaction = async (e) => {
    e.preventDefault();
    if (!activeScannedBarang) return;

    const qtyNum = Number(scanPageQty);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      showUiAlert('Jumlah harus lebih dari 0.');
      return;
    }

    const payload = {
      jenis_transaksi: scanPageAction,
      id_barang: activeScannedBarang.id_barang,
      jumlah: qtyNum,
      keterangan: scanPageAction === 'Keluar' ? scanPageJenisKeluar : 'Pembelian',
      nama_supplier: scanPageSupplier || supplierList[0]?.nama_perusahaan || '-',
      id_pengguna: currentUser.id_pengguna,
      nama_petugas: currentUser.nama,
    };

    try {
      const res = await fetch('/api/transaksi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showUiAlert(data.message || 'Gagal menyimpan stok.', 'Stok Tidak Cukup / Gagal');
        return;
      }

      const timeNow = new Date().toTimeString().slice(0, 8);
      setScanSessionLogs((prev) => [
        {
          waktu: timeNow,
          kode: activeScannedBarang.id_barang,
          barcode: activeScannedBarang.kode_barcode || '-',
          nama: activeScannedBarang.nama_barang,
          aksi: `${
            scanPageAction === 'Masuk' ? 'Masuk' : 'Keluar'
          } ${qtyNum} ${activeScannedBarang.satuan}, sisa ${
            data.stok_terbaru
          } ${activeScannedBarang.satuan}`,
          status: scanPageAction === 'Masuk' ? 'MASUK' : 'KELUAR',
        },
        ...prev.slice(0, 9),
      ]);

      if (data.whatsappAlert) {
        showToastMsg(`${data.message} ${data.whatsappAlert.pesan}`);
      } else {
        showToastMsg(data.message);
      }
      fetchAllData(undefined, ['barang', 'transaksi', 'dashboard', 'laporan', 'supplier']);
    } catch (_) {
      showUiAlert('Gagal menyimpan stok. Cek koneksi ke server.', 'Kesalahan Koneksi');
    }
  };

  const filteredBarang = useMemo(() => {
    return (barangList || []).filter((b) => {
      const q = searchBarang.toLowerCase().trim();
      const matchSearch =
        !q ||
        String(b.id_barang || '').toLowerCase().includes(q) ||
        String(b.nama_barang || '').toLowerCase().includes(q) ||
        String(b.kode_barcode || '').toLowerCase().includes(q);
      const matchKat =
        filterKategori === 'Semua Kategori' ||
        b.nama_kategori === filterKategori ||
        b.id_kategori === filterKategori;
      const matchStok =
        filterStokBarang === 'Semua Stok' ||
        (filterStokBarang === 'Stok Menipis' && Number(b.stok) <= Number(b.stok_minimal));
      return matchSearch && matchKat && matchStok;
    });
  }, [barangList, searchBarang, filterKategori, filterStokBarang]);

  const totalBarangPages = useMemo(() => {
    if (barangPageSize <= 0) return 1;
    return Math.max(1, Math.ceil(filteredBarang.length / barangPageSize));
  }, [filteredBarang.length, barangPageSize]);

  const paginatedBarang = useMemo(() => {
    if (barangPageSize <= 0) return filteredBarang;
    const safePage = Math.min(barangPage, totalBarangPages);
    const start = (safePage - 1) * barangPageSize;
    return filteredBarang.slice(start, start + barangPageSize);
  }, [filteredBarang, barangPage, barangPageSize, totalBarangPages]);

  const filteredPegawai = useMemo(() => {
    return (pegawaiList || []).filter((p) => {
      const q = searchPegawai.toLowerCase().trim();
      const matchSearch =
        !q ||
        String(p.nama || '').toLowerCase().includes(q) ||
        String(p.username || '').toLowerCase().includes(q) ||
        String(p.jabatan_label || '').toLowerCase().includes(q);
      const matchStatus =
        filterStatusPegawai === 'Semua Status' ||
        (filterStatusPegawai === 'Aktif' && p.aktif) ||
        (filterStatusPegawai === 'Nonaktif' && !p.aktif);
      return matchSearch && matchStatus;
    });
  }, [pegawaiList, searchPegawai, filterStatusPegawai]);

  const filteredSupplier = useMemo(() => {
    return (supplierList || []).filter((s) => {
      const q = searchSupplier.toLowerCase().trim();
      const matchSearch =
        !q ||
        String(s.nama_perusahaan || '').toLowerCase().includes(q) ||
        String(s.kontak_pic || '').toLowerCase().includes(q) ||
        String(s.kota || '').toLowerCase().includes(q);
      const matchStatus =
        filterStatusSupplier === 'Semua Status' ||
        (filterStatusSupplier === 'Aktif' && s.aktif) ||
        (filterStatusSupplier === 'Nonaktif' && !s.aktif);
      return matchSearch && matchStatus;
    });
  }, [supplierList, searchSupplier, filterStatusSupplier]);

  const filteredTransaksi = useMemo(() => {
    return (transaksiList || []).filter((t) => {
      const q = searchTransaksi.toLowerCase().trim();
      const matchSearch =
        !q ||
        String(t.id_transaksi || '').toLowerCase().includes(q) ||
        String(t.nama_barang || '').toLowerCase().includes(q) ||
        String(t.nama_petugas || '').toLowerCase().includes(q);
      const matchStatus =
        filterJenisTransaksi === 'Semua Status' ||
        t.jenis_transaksi === filterJenisTransaksi;
      return matchSearch && matchStatus;
    });
  }, [transaksiList, searchTransaksi, filterJenisTransaksi]);

  const totalTrxPages = useMemo(() => {
    if (trxPageSize <= 0) return 1;
    return Math.max(1, Math.ceil(filteredTransaksi.length / trxPageSize));
  }, [filteredTransaksi.length, trxPageSize]);

  const paginatedTransaksi = useMemo(() => {
    if (trxPageSize <= 0) return filteredTransaksi;
    const safePage = Math.min(trxPage, totalTrxPages);
    const start = (safePage - 1) * trxPageSize;
    return filteredTransaksi.slice(start, start + trxPageSize);
  }, [filteredTransaksi, trxPage, trxPageSize, totalTrxPages]);

  const kategoriStats = useMemo(() => {
    const list = dashboardData?.komposisiKategori || [];
    const totalCount = list.reduce((sum, item) => sum + Number(item.jumlah_produk || 0), 0);
    return list.map((item) => {
      const pct =
        totalCount > 0
          ? Math.round((Number(item.jumlah_produk || 0) / totalCount) * 100)
          : 0;
      return {
        ...item,
        pct,
      };
    });
  }, [dashboardData?.komposisiKategori]);

  const filteredLaporanPenjualan = useMemo(() => {
    const rows = laporanData?.penjualan || [];
    if (laporanDatePreset === 'semua') return rows;

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    return rows.filter((r) => {
      if (!r.tanggal) return false;
      const d = new Date(r.tanggal);
      if (Number.isNaN(d.getTime())) return false;

      if (laporanDatePreset === 'hari-ini') {
        return d >= todayStart && d <= todayEnd;
      }
      if (laporanDatePreset === '7-hari') {
        const sevenDaysAgo = new Date(todayStart.getTime() - 6 * 24 * 60 * 60 * 1000);
        return d >= sevenDaysAgo && d <= todayEnd;
      }
      if (laporanDatePreset === 'bulan-ini') {
        return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
      }
      if (laporanDatePreset === 'custom') {
        if (laporanDateStart) {
          const s = new Date(`${laporanDateStart}T00:00:00`);
          if (d < s) return false;
        }
        if (laporanDateEnd) {
          const e = new Date(`${laporanDateEnd}T23:59:59.999`);
          if (d > e) return false;
        }
        return true;
      }
      return true;
    });
  }, [laporanData?.penjualan, laporanDatePreset, laporanDateStart, laporanDateEnd]);

  // ==========================================================================
  // MODE SCANNER HP -> LAPTOP (/?hp-scan=1)
  // ==========================================================================
  if (isPhoneBridgeMode) {
    return (
      <PhoneBridgeView
        phoneBridgeStatus={phoneBridgeStatus}
        setPhoneBridgeStatus={setPhoneBridgeStatus}
        phoneBridgeManual={phoneBridgeManual}
        setPhoneBridgeManual={setPhoneBridgeManual}
      />
    );
  }

  // ==========================================================================
  // HALAMAN LOGIN
  // ==========================================================================
  if (viewMode === 'login-admin' || viewMode === 'login-staff') {
    return (
      <LoginView
        viewMode={viewMode}
        setViewMode={setViewMode}
        loginId={loginId}
        setLoginId={setLoginId}
        loginPassword={loginPassword}
        setLoginPassword={setLoginPassword}
        showPass={showPass}
        setShowPass={setShowPass}
        rememberSession={rememberSession}
        setRememberSession={setRememberSession}
        loginError={loginError}
        setLoginError={setLoginError}
        isLoggingIn={isLoggingIn}
        handleLoginSubmit={handleLoginSubmit}
      />
    );
  }

  // ==========================================================================
  // DATA BANTU TAMPILAN
  // ==========================================================================
  const isAdmin = portalRoleView === 'ADMIN';
  const MENU_TITLES = {
    dashboard: 'Dashboard',
    barang: 'Data Barang',
    scan: 'Scan Barang',
    pegawai: 'Akun Pegawai',
    supplier: 'Supplier',
    transaksi: 'Riwayat Transaksi',
    laporan: 'Laporan',
    panduan: 'Panduan',
  };
  const menuItems = [
    { key: 'dashboard', label: 'Dashboard', icon: Home },
    { key: 'barang', label: 'Data Barang', icon: Package },
    { key: 'scan', label: 'Scan Barang', icon: ScanBarcode },
    { key: 'pegawai', label: 'Akun Pegawai', icon: UserPlus, adminOnly: true },
    { key: 'supplier', label: 'Supplier', icon: Building2 },
    { key: 'transaksi', label: 'Riwayat Transaksi', icon: Clock },
    { key: 'laporan', label: 'Laporan', icon: FileText, adminOnly: true },
    { key: 'panduan', label: 'Panduan', icon: BookOpen },
  ].filter((m) => isAdmin || !m.adminOnly);

  const lowStockCount = (dashboardData?.stokMenipis || []).length;

  const totalOmzet = filteredLaporanPenjualan.reduce(
    (s, r) => s + Number(r.total_penjualan || 0),
    0
  );
  const totalModalTerjual = filteredLaporanPenjualan.reduce(
    (s, r) => s + Number(r.total_modal || 0),
    0
  );
  const totalLaba = filteredLaporanPenjualan.reduce(
    (s, r) => s + Number(r.laba_kotor || 0),
    0
  );
  const totalNilaiStok = (laporanData?.stokSisa || []).reduce(
    (s, b) => s + Number(b.nilai_modal || 0),
    0
  );

  const handleExportLaporanCSV = () => {
    let csv = '';
    let filename = '';
    if (laporanTab === 'stoksisa') {
      const headers = ['SKU,Nama Barang,Kategori,Lokasi,Stok,Satuan,Minimum,Nilai Modal'];
      const rows = (laporanData.stokSisa || []).map((b) =>
        [
          csvCell(b.id_barang),
          csvCell(b.nama_barang),
          csvCell(b.nama_kategori || ''),
          csvCell(b.lokasi_penyimpanan || ''),
          Number(b.stok),
          csvCell(b.satuan),
          Number(b.stok_minimal),
          Number(b.nilai_modal || 0),
        ].join(',')
      );
      rows.push(`"TOTAL NILAI STOK","","","","","","",${totalNilaiStok}`);
      csv = [...headers, ...rows].join('\n');
      filename = 'laporan_sisa_stok_mulyono.csv';
    } else {
      const headers = [
        'No Faktur,Tanggal,Nama Barang,Jumlah,Satuan,Harga Beli,Harga Jual,Total Modal,Total Penjualan,Laba Kotor,Petugas',
      ];
      const rows = filteredLaporanPenjualan.map((r) =>
        [
          csvCell(r.id_transaksi),
          csvCell(new Date(r.tanggal).toLocaleDateString('id-ID')),
          csvCell(r.nama_barang),
          Number(r.jumlah),
          csvCell(r.satuan || ''),
          Number(r.harga_beli_satuan || 0),
          Number(r.harga_jual_satuan || 0),
          Number(r.total_modal || 0),
          Number(r.total_penjualan || 0),
          Number(r.laba_kotor || 0),
          csvCell(r.nama_petugas || ''),
        ].join(',')
      );
      rows.push(
        `"TOTAL","","","","","","",${totalModalTerjual},${totalOmzet},${totalLaba},""`
      );
      csv = [...headers, ...rows].join('\n');
      filename = `laporan_${laporanTab}_mulyono.csv`;
    }
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToastMsg(`File ${filename} berhasil diunduh.`);
  };

  return (
    <div className="app-shell">
      <div className="workspace-layout">
        {/* ====================================================================
            SIDEBAR
            ==================================================================== */}
        <aside className="sidebar">
          <div>
            <div className="sidebar-brand">
              <MulyonoSackLogo size={34} />
              <div>
                <div className="sidebar-brand-name">H. Mulyono</div>
                <div className="sidebar-brand-sub">Toko Agen Sembako</div>
              </div>
            </div>

            <nav className="sidebar-nav">
              {menuItems.map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.key}
                    type="button"
                    className={`sidebar-nav-btn ${activeMenu === m.key ? 'active' : ''}`}
                    onClick={() => setActiveMenu(m.key)}
                  >
                    <Icon size={17} />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="sidebar-bottom">
            <div
              onClick={() => setShowProfileModal(true)}
              style={{ cursor: 'pointer' }}
              title="Klik untuk ubah profil & kata sandi saya"
            >
              <div className="user-name-text">{currentUser.nama}</div>
              <div className="user-role-sub">
                {currentUser.jabatan_label || (isAdmin ? 'Admin' : 'Pegawai')} &middot;{' '}
                <span style={{ textDecoration: 'underline' }}>Profil</span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn-logout"
                style={{ padding: '6px 8px' }}
                onClick={() => setShowProfileModal(true)}
                title="Ubah Profil & Kata Sandi Saya"
              >
                <User size={14} />
              </button>
              <button
                type="button"
                className="btn-logout"
                onClick={async () => {
                  try {
                    await fetch('/api/auth/logout', { method: 'POST' });
                  } catch (_) {}
                  clearStoredAuthSession();
                  resetSessionState();
                  setLoginPassword('');
                  setViewMode('login-admin');
                }}
              >
                <LogOut size={14} />
                <span>Keluar</span>
              </button>
            </div>
          </div>
        </aside>

        {/* ====================================================================
            KONTEN
            ==================================================================== */}
        <div className="main-area">
          <header className="content-topbar">
            <h1 className="topbar-title">{MENU_TITLES[activeMenu] || 'Dashboard'}</h1>
            <div className="topbar-actions-right">
              <button
                type="button"
                className={`sync-status-btn ${isSyncingData ? 'is-syncing' : ''}`}
                title="Muat ulang data terbaru dari server"
                onClick={() => fetchAllData()}
              >
                <RefreshCw size={13} className={isSyncingData ? 'spin-anim' : ''} />
                <span>{isSyncingData ? 'Memuat data...' : 'Segarkan'}</span>
              </button>
              <span className="topbar-date">{todayFullStr}</span>
              <button
                type="button"
                className="notif-bell-btn"
                title="Peringatan stok"
                onClick={() => setShowNotifModal(true)}
              >
                <Bell size={16} />
                {lowStockCount > 0 && <span className="notif-count">{lowStockCount}</span>}
              </button>
            </div>
          </header>

          {/* ================================================================
              DASHBOARD
              ================================================================ */}
          {activeMenu === 'dashboard' && (
            <div className="page-body">
              <div className={isAdmin ? 'kpi-grid' : 'kpi-grid kpi-grid-staff'}>
                <div className="kpi-card">
                  <div className="kpi-label">Jumlah barang</div>
                  <div className="kpi-value">
                    {Number(dashboardData.stats?.totalProduk || 0).toLocaleString('id-ID')}
                  </div>
                  <div className="kpi-subtext">
                    Total stok{' '}
                    {Number(dashboardData.stats?.totalStokFisik || 0).toLocaleString('id-ID')}
                  </div>
                </div>

                {isAdmin && (
                  <div className="kpi-card">
                    <div className="kpi-label">Penjualan</div>
                    <div className="kpi-value">
                      {formatRupiahNormal(dashboardData.stats?.totalNilaiPenjualan || 0)}
                    </div>
                    <div className="kpi-subtext">
                      {Number(dashboardData.stats?.totalTrxPenjualan || 0)} transaksi
                    </div>
                  </div>
                )}

                <div className="kpi-card">
                  <div className="kpi-label">Barang masuk</div>
                  <div className="kpi-value">
                    {Number(dashboardData.stats?.totalQtyMasuk || 0).toLocaleString('id-ID')}
                  </div>
                  <div className="kpi-subtext">
                    {Number(dashboardData.stats?.totalTrxMasuk || 0)} transaksi
                  </div>
                </div>

                <div className="kpi-card">
                  <div className="kpi-label">Barang keluar</div>
                  <div className="kpi-value">
                    {Number(dashboardData.stats?.totalQtyKeluar || 0).toLocaleString('id-ID')}
                  </div>
                  <div className="kpi-subtext">
                    {Number(dashboardData.stats?.totalTrxKeluar || 0)} transaksi
                  </div>
                </div>
              </div>

              <div className={isAdmin ? 'charts-row' : 'charts-row charts-row-single'}>
                {isAdmin && (
                  <div className="chart-card">
                    <div className="chart-card-title">Penjualan per bulan</div>
                    {dashboardData.trenPenjualan && dashboardData.trenPenjualan.length > 0 ? (
                      <table className="mini-table">
                        <tbody>
                          {dashboardData.trenPenjualan.map((tr, i) => (
                            <tr key={i}>
                              <td>{tr.label_bulan}</td>
                              <td>{formatRupiahNormal(tr.total_penjualan)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <div className="empty-box">Belum ada penjualan.</div>
                    )}
                  </div>
                )}

                <div className="chart-card">
                  <div className="chart-card-title">Barang per kategori</div>
                  {barangList.length === 0 ? (
                    <div className="empty-box">Belum ada barang.</div>
                  ) : (
                    <div className="kategori-bars">
                      {kategoriStats.map((k) => (
                        <div key={k.id_kategori}>
                          <div className="kategori-bar-label">
                            <span>{k.nama_kategori}</span>
                            <span>{Number(k.jumlah_produk)}</span>
                          </div>
                          <div className="kategori-bar-track">
                            <div
                              className="kategori-bar-fill"
                              style={{ width: `${k.pct}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="table-panel-card">
                <div className="panel-header">
                  <div>
                    <div className="panel-title">Stok menipis</div>
                    <div className="panel-sub">
                      {lowStockCount > 0
                        ? `${lowStockCount} barang perlu dipesan lagi`
                        : 'Semua stok masih aman'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => setActiveMenu('barang')}
                  >
                    <span>Lihat data barang</span>
                    <ArrowRight size={14} />
                  </button>
                </div>

                <div className="table-scroll-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Barang</th>
                      <th>Kategori</th>
                      <th className="num">Stok</th>
                      <th className="num">Minimum</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lowStockCount === 0 ? (
                      <tr>
                        <td colSpan={5} className="empty-cell">
                          {barangList.length === 0
                            ? 'Belum ada barang. Tambahkan lewat menu Data Barang.'
                            : 'Tidak ada stok yang menipis.'}
                        </td>
                      </tr>
                    ) : (
                      dashboardData.stokMenipis.map((item) => (
                        <tr key={item.id_barang}>
                          <td>
                            <div>{item.nama_barang}</div>
                            <div className="cell-sub">{item.id_barang}</div>
                          </td>
                          <td>{item.nama_kategori || '-'}</td>
                          <td className="num">
                            {Number(item.stok)} {item.satuan}
                          </td>
                          <td className="num">
                            {Number(item.stok_minimal)} {item.satuan}
                          </td>
                          <td>
                            <span
                              className={
                                item.status_stok === 'Krisis'
                                  ? 'pill-status-krisis'
                                  : 'pill-status-menipis'
                              }
                            >
                              {item.status_stok === 'Krisis' ? 'Hampir habis' : 'Menipis'}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
              DATA BARANG
              ================================================================ */}
          {activeMenu === 'barang' && (
            <div className="page-body">
              <div className="table-panel-card">
                <div className="filter-toolbar">
                  <div className="search-input-box">
                    <Search size={15} className="search-icon" />
                    <input
                      type="text"
                      value={searchBarang}
                      onChange={(e) => {
                        setSearchBarang(e.target.value);
                        setBarangPage(1);
                      }}
                      placeholder="Cari nama, SKU, atau barcode"
                    />
                  </div>

                  <div className="filter-right-group">
                    <select
                      className="select-pill"
                      value={filterKategori}
                      onChange={(e) => {
                        setFilterKategori(e.target.value);
                        setBarangPage(1);
                      }}
                    >
                      <option value="Semua Kategori">Semua kategori</option>
                      {kategoriList.map((k) => (
                        <option key={k.id_kategori} value={k.nama_kategori}>
                          {k.nama_kategori}
                        </option>
                      ))}
                    </select>

                    <select
                      className="select-pill"
                      value={filterStokBarang}
                      onChange={(e) => {
                        setFilterStokBarang(e.target.value);
                        setBarangPage(1);
                      }}
                    >
                      <option value="Semua Stok">Semua stok</option>
                      <option value="Stok Menipis">
                        Stok menipis ({lowStockCount})
                      </option>
                    </select>

                    <button
                      type="button"
                      className="btn-outline-action"
                      onClick={handleExportCSV}
                    >
                      <Download size={14} />
                      <span>Export CSV</span>
                    </button>

                    {isAdmin && (
                      <button type="button" className="btn" onClick={() => openAddBarang(true)}>
                        <Plus size={15} />
                        <span>Tambah Barang</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="table-scroll-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th>Nama Barang</th>
                      <th>Kategori</th>
                      {isAdmin && <th className="num">Harga Beli</th>}
                      <th className="num">Harga Jual</th>
                      <th className="num">Stok</th>
                      <th style={{ textAlign: 'right' }}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedBarang.length === 0 ? (
                      <tr>
                        <td colSpan={isAdmin ? 7 : 6} className="empty-cell">
                          {barangList.length === 0
                            ? 'Belum ada barang. Klik "Tambah Barang" untuk mulai.'
                            : 'Tidak ada barang yang cocok.'}
                        </td>
                      </tr>
                    ) : (
                      paginatedBarang.map((b) => {
                        const isLow = Number(b.stok) <= Number(b.stok_minimal);
                        const info = [b.kode_barcode, cleanLokasi(b.lokasi_penyimpanan)]
                          .filter(Boolean)
                          .join(' · ');
                        return (
                          <tr key={b.id_barang}>
                            <td className="mono">{b.id_barang}</td>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                {b.foto_kemasan ? (
                                  <img
                                    src={b.foto_kemasan}
                                    alt={b.nama_barang}
                                    style={{
                                      width: 34,
                                      height: 34,
                                      objectFit: 'cover',
                                      borderRadius: 5,
                                      border: '1px solid var(--border)',
                                      flexShrink: 0,
                                    }}
                                  />
                                ) : (
                                  <div
                                    style={{
                                      width: 34,
                                      height: 34,
                                      borderRadius: 5,
                                      border: '1px solid var(--border-soft)',
                                      background: '#f5f6f3',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      color: 'var(--muted)',
                                      flexShrink: 0,
                                    }}
                                    title="Belum ada foto kemasan"
                                  >
                                    <Package size={15} />
                                  </div>
                                )}
                                <div>
                                  <div>{b.nama_barang}</div>
                                  {info && <div className="cell-sub">{info}</div>}
                                </div>
                              </div>
                            </td>
                            <td>{b.nama_kategori || '-'}</td>
                            {isAdmin && <td className="num">{formatRP(b.harga_beli)}</td>}
                            <td className="num">{formatRP(b.harga_jual)}</td>
                            <td className={`num ${isLow ? 'text-danger' : ''}`}>
                              {Number(b.stok)} {b.satuan}
                            </td>
                            <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                              <button
                                type="button"
                                className="icon-action-btn"
                                title="Cetak Label Barcode"
                                onClick={() => setBarcodeLabelItem(b)}
                              >
                                <ScanBarcode size={15} />
                              </button>
                              {isAdmin && (
                                <>
                                  <button
                                    type="button"
                                    className="icon-action-btn"
                                    title="Edit"
                                    onClick={() => openEditBarang(b)}
                                  >
                                    <Edit3 size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-action-btn"
                                    title="Hapus"
                                    onClick={() => handleDeleteBarang(b.id_barang, b.nama_barang)}
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
                </div>

                <div
                  className="table-footer-bar"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 10,
                  }}
                >
                  <span>
                    Menampilkan {paginatedBarang.length} dari {filteredBarang.length} barang
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <select
                      className="select-pill"
                      style={{ padding: '4px 8px', fontSize: 12 }}
                      value={barangPageSize}
                      onChange={(e) => {
                        setBarangPageSize(Number(e.target.value));
                        setBarangPage(1);
                      }}
                    >
                      <option value={15}>15 / hal</option>
                      <option value={30}>30 / hal</option>
                      <option value={50}>50 / hal</option>
                      <option value={0}>Semua</option>
                    </select>
                    {barangPageSize > 0 && totalBarangPages > 1 && (
                      <>
                        <button
                          type="button"
                          className="btn-outline-action"
                          style={{ padding: '4px 9px', fontSize: 12 }}
                          disabled={barangPage <= 1}
                          onClick={() => setBarangPage((p) => Math.max(1, p - 1))}
                        >
                          Sebelumnya
                        </button>
                        <span style={{ fontSize: 12.5 }}>
                          Hal {Math.min(barangPage, totalBarangPages)} / {totalBarangPages}
                        </span>
                        <button
                          type="button"
                          className="btn-outline-action"
                          style={{ padding: '4px 9px', fontSize: 12 }}
                          disabled={barangPage >= totalBarangPages}
                          onClick={() =>
                            setBarangPage((p) => Math.min(totalBarangPages, p + 1))
                          }
                        >
                          Berikutnya
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
              SCAN BARANG
              ================================================================ */}
          {activeMenu === 'scan' && (
            <div className="page-body">
              <div className="scan-page-grid">
                <div className="scanner-card">
                  <div className="scanner-viewfinder">
                    <BarcodeCameraScanner
                      autoStart
                      paused={showBarangModal || showTransaksiModal}
                      onDetected={(code) => handleScanPageLookup(null, code)}
                    />

                    <form
                      onSubmit={handleScanPageLookup}
                      style={{ display: 'flex', gap: 6, marginTop: 10 }}
                    >
                      <input
                        type="text"
                        className="field mono"
                        value={scanPageInput}
                        onChange={(e) => setScanPageInput(e.target.value)}
                        placeholder="Ketik barcode atau SKU, lalu Enter"
                      />
                      <button type="submit" className="btn">
                        Cari
                      </button>
                    </form>
                    <div className="field-helper-note">
                      Alat scanner USB juga bisa langsung dipakai di kolom ini.
                    </div>
                  </div>

                  <div className="panel-header">
                    <div className="panel-title">Pilih dari daftar</div>
                    {isAdmin && (
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => openAddBarang(true, scanPageInput.trim())}
                      >
                        <Plus size={14} />
                        <span>Barang baru</span>
                      </button>
                    )}
                  </div>

                  <div className="search-input-box" style={{ width: '100%', marginBottom: 8 }}>
                    <Search size={15} className="search-icon" />
                    <input
                      type="text"
                      value={quickScanFilter}
                      onChange={(e) => setQuickScanFilter(e.target.value)}
                      placeholder="Cari barang"
                    />
                  </div>

                  <div className="quick-scan-list">
                    {filteredQuickScanBarang.length === 0 ? (
                      <div className="empty-box" style={{ border: 'none' }}>
                        {barangList.length === 0 ? 'Belum ada barang.' : 'Tidak ditemukan.'}
                      </div>
                    ) : (
                      filteredQuickScanBarang.map((item) => {
                        const isSelected =
                          activeScannedBarang &&
                          activeScannedBarang.id_barang === item.id_barang;
                        const isLow = Number(item.stok) <= Number(item.stok_minimal);
                        return (
                          <button
                            key={item.id_barang}
                            type="button"
                            className={`quick-scan-item ${isSelected ? 'active' : ''}`}
                            onClick={() => handleSelectQuickScanItem(item)}
                          >
                            <div>
                              <div>{item.nama_barang}</div>
                              <div className="cell-sub">
                                {item.id_barang}
                                {item.kode_barcode ? ` · ${item.kode_barcode}` : ''}
                              </div>
                            </div>
                            <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                              <div className={isLow ? 'text-danger' : ''}>
                                {Number(item.stok)} {item.satuan}
                              </div>
                              <div className="cell-sub">{formatRupiahNormal(item.harga_jual)}</div>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                <div className="scanner-card">
                  {lastScanFeedback && (
                    <div
                      className="scanner-msg scanner-msg-ok"
                      style={{ marginTop: 0, marginBottom: 12 }}
                    >
                      <span>
                        <strong>[{lastScanFeedback.waktu}] Barcode {lastScanFeedback.barcode} terbaca:</strong>{' '}
                        {lastScanFeedback.nama} (stok {lastScanFeedback.stok}). Pilih Masuk/Keluar di bawah lalu klik Simpan Stok.
                      </span>
                    </div>
                  )}
                  {activeScannedBarang ? (
                    <>
                      <div className="scanned-product-banner">
                        <div className="scanned-product-head">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            {activeScannedBarang.foto_kemasan && (
                              <img
                                src={activeScannedBarang.foto_kemasan}
                                alt={activeScannedBarang.nama_barang}
                                style={{
                                  width: 48,
                                  height: 48,
                                  objectFit: 'cover',
                                  borderRadius: 6,
                                  border: '1px solid var(--border)',
                                  flexShrink: 0,
                                }}
                              />
                            )}
                            <div>
                              <h3>{activeScannedBarang.nama_barang}</h3>
                              <div className="scanned-meta-badges">
                                <span>{activeScannedBarang.nama_kategori || '-'}</span>
                                <span>SKU {activeScannedBarang.id_barang}</span>
                                {activeScannedBarang.kode_barcode && (
                                  <span>Barcode {activeScannedBarang.kode_barcode}</span>
                                )}
                                {cleanLokasi(activeScannedBarang.lokasi_penyimpanan) && (
                                  <span>Lokasi: {activeScannedBarang.lokasi_penyimpanan}</span>
                                )}
                              </div>
                            </div>
                          </div>
                          {isAdmin && (
                            <button
                              type="button"
                              className="btn-outline-action"
                              onClick={() => openEditBarang(activeScannedBarang)}
                            >
                              <Edit3 size={14} />
                              <span>Edit</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="scanned-stats-grid">
                        <div className="scanned-stat-box">
                          <div className="scanned-stat-label">Stok</div>
                          <div
                            className={`scanned-stat-val ${
                              Number(activeScannedBarang.stok) <=
                              Number(activeScannedBarang.stok_minimal)
                                ? 'text-danger'
                                : ''
                            }`}
                          >
                            {Number(activeScannedBarang.stok)} {activeScannedBarang.satuan}
                          </div>
                        </div>
                        <div className="scanned-stat-box">
                          <div className="scanned-stat-label">Minimum</div>
                          <div className="scanned-stat-val">
                            {Number(activeScannedBarang.stok_minimal)} {activeScannedBarang.satuan}
                          </div>
                        </div>
                        {isAdmin && (
                          <div className="scanned-stat-box">
                            <div className="scanned-stat-label">Harga beli</div>
                            <div className="scanned-stat-val">
                              {formatRupiahNormal(activeScannedBarang.harga_beli)}
                            </div>
                          </div>
                        )}
                        <div className="scanned-stat-box">
                          <div className="scanned-stat-label">Harga jual</div>
                          <div className="scanned-stat-val">
                            {formatRupiahNormal(activeScannedBarang.harga_jual)}
                          </div>
                        </div>
                      </div>

                      <form
                        onSubmit={handleExecuteScanTransaction}
                        style={{ display: 'block', marginBottom: 16 }}
                      >
                        <div className="panel-header">
                          <div className="panel-title">Catat stok</div>
                          <div className="portal-mode-tabs">
                            <button
                              type="button"
                              className={`portal-mode-tab ${
                                scanPageAction === 'Masuk' ? 'active' : ''
                              }`}
                              onClick={() => setScanPageAction('Masuk')}
                            >
                              Masuk
                            </button>
                            <button
                              type="button"
                              className={`portal-mode-tab ${
                                scanPageAction === 'Keluar' ? 'active' : ''
                              }`}
                              onClick={() => setScanPageAction('Keluar')}
                            >
                              Keluar
                            </button>
                          </div>
                        </div>

                        <div className="form-grid-2" style={{ marginBottom: 12 }}>
                          <div>
                            <label className="form-label">
                              Jumlah ({activeScannedBarang.satuan})
                            </label>
                            <div className="stepper-box">
                              <button
                                type="button"
                                className="stepper-btn"
                                onClick={() =>
                                  setScanPageQty((q) => {
                                    const n = Number(q) || 1;
                                    return n > 1 ? Math.round((n - 1) * 100) / 100 : n;
                                  })
                                }
                              >
                                &minus;
                              </button>
                              <input
                                type="number"
                                min="0.01"
                                step="any"
                                value={scanPageQty}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setScanPageQty(v === '' ? '' : v);
                                }}
                                onBlur={() => {
                                  const n = Number(scanPageQty);
                                  if (!Number.isFinite(n) || n <= 0) setScanPageQty(1);
                                }}
                                required
                              />
                              <button
                                type="button"
                                className="stepper-btn"
                                onClick={() => setScanPageQty((q) => Number(q) + 1)}
                              >
                                +
                              </button>
                            </div>
                            <div className="qty-preset-row">
                              {[1, 5, 10, 25, 50].map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  className="qty-preset-btn"
                                  onClick={() => setScanPageQty(preset)}
                                >
                                  {preset}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div>
                            {scanPageAction === 'Masuk' ? (
                              <>
                                <label className="form-label">Dari supplier</label>
                                <input
                                  type="text"
                                  className="field"
                                  list="supplier-options"
                                  value={scanPageSupplier}
                                  onChange={(e) => setScanPageSupplier(e.target.value)}
                                  placeholder="Nama supplier"
                                />
                                <datalist id="supplier-options">
                                  {supplierList.map((s) => (
                                    <option key={s.id_supplier} value={s.nama_perusahaan} />
                                  ))}
                                </datalist>
                              </>
                            ) : (
                              <>
                                <label className="form-label">Alasan keluar</label>
                                <select
                                  className="field"
                                  value={scanPageJenisKeluar}
                                  onChange={(e) => setScanPageJenisKeluar(e.target.value)}
                                >
                                  <option value="Terjual">Terjual</option>
                                  <option value="Rusak">Rusak / kedaluwarsa</option>
                                  <option value="Pajangan">Dipajang di toko</option>
                                </select>
                              </>
                            )}
                            {(isAdmin || scanPageAction === 'Keluar') && (
                              <div className="field-helper-note" style={{ marginTop: 8 }}>
                                Nilai:{' '}
                                <strong style={{ color: 'var(--text)' }}>
                                  {formatRupiahNormal(
                                    Number(scanPageQty) *
                                      Number(
                                        scanPageAction === 'Masuk'
                                          ? activeScannedBarang.harga_beli
                                          : activeScannedBarang.harga_jual
                                      )
                                  )}
                                </strong>
                              </div>
                            )}
                          </div>
                        </div>

                        <button
                          type="submit"
                          className="btn btn-block"
                          style={
                            scanPageAction === 'Keluar'
                              ? { background: 'var(--danger)', borderColor: 'var(--danger)' }
                              : undefined
                          }
                        >
                          {scanPageAction === 'Masuk'
                            ? `Simpan stok masuk (+${scanPageQty} ${activeScannedBarang.satuan})`
                            : `Simpan stok keluar (−${scanPageQty} ${activeScannedBarang.satuan})`}
                        </button>
                      </form>

                      {scanSessionLogs.length > 0 && (
                        <div>
                          <div className="panel-title" style={{ marginBottom: 4 }}>
                            Riwayat scan
                          </div>
                          <table className="mini-table">
                            <tbody>
                              {scanSessionLogs.map((log, index) => (
                                <tr key={index}>
                                  <td>
                                    <div>{log.nama}</div>
                                    <div className="cell-sub">{log.aksi}</div>
                                  </td>
                                  <td style={{ color: 'var(--muted)', fontWeight: 400 }}>
                                    {String(log.waktu).slice(0, 5)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="empty-box" style={{ padding: 40 }}>
                      <div style={{ fontWeight: 600, color: 'var(--text)', marginBottom: 4 }}>
                        Belum ada barang
                      </div>
                      <div style={{ marginBottom: 12 }}>
                        Scan barcode kemasan di sebelah kiri untuk menambahkan barang baru.
                      </div>
                      {isAdmin && (
                        <button type="button" className="btn" onClick={() => openAddBarang(true)}>
                          <Plus size={15} />
                          <span>Tambah Barang</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
              AKUN PEGAWAI
              ================================================================ */}
          {isAdmin && activeMenu === 'pegawai' && (
            <div className="page-body">
              <div className="table-panel-card">
                <div className="filter-toolbar">
                  <div className="search-input-box">
                    <Search size={15} className="search-icon" />
                    <input
                      type="text"
                      value={searchPegawai}
                      onChange={(e) => setSearchPegawai(e.target.value)}
                      placeholder="Cari nama atau username"
                    />
                  </div>

                  <div className="filter-right-group">
                    <select
                      className="select-pill"
                      value={filterStatusPegawai}
                      onChange={(e) => setFilterStatusPegawai(e.target.value)}
                    >
                      <option value="Semua Status">Semua status</option>
                      <option value="Aktif">Aktif</option>
                      <option value="Nonaktif">Nonaktif</option>
                    </select>
                    <button type="button" className="btn" onClick={openAddPegawai}>
                      <Plus size={15} />
                      <span>Tambah Pegawai</span>
                    </button>
                  </div>
                </div>

                <div className="table-scroll-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Nama</th>
                      <th>Username</th>
                      <th>Jabatan</th>
                      <th>Status</th>
                      <th>Terakhir Aktif</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPegawai.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="empty-cell">
                          Tidak ada akun yang cocok.
                        </td>
                      </tr>
                    ) : (
                      filteredPegawai.map((p) => {
                        const initials = (p.nama || 'PG')
                          .split(' ')
                          .map((n) => n[0])
                          .join('')
                          .slice(0, 2)
                          .toUpperCase();
                        return (
                          <tr key={p.id_pengguna}>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center' }}>
                                <span className="avatar-circle-initial">{initials}</span>
                                <span>{p.nama}</span>
                              </div>
                            </td>
                            <td style={{ color: 'var(--muted)' }}>@{p.username}</td>
                            <td>
                              {p.jabatan_label ||
                                (p.peran === 'ADMIN' ? 'Administrator' : 'Pegawai Gudang')}
                            </td>
                            <td>
                              <span
                                className={p.aktif ? 'pill-aktif' : 'pill-nonaktif'}
                                style={{ cursor: 'pointer' }}
                                title="Klik untuk mengubah status"
                                onClick={() => handleTogglePegawaiStatus(p)}
                              >
                                {p.aktif ? 'Aktif' : 'Nonaktif'}
                              </span>
                            </td>
                            <td style={{ color: 'var(--muted)' }}>{p.terakhir_aktif || '-'}</td>
                            <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                              <button
                                type="button"
                                className="icon-action-btn"
                                onClick={() => openEditPegawai(p)}
                                title="Edit"
                              >
                                <Edit3 size={15} />
                              </button>
                              <button
                                type="button"
                                className="icon-action-btn"
                                onClick={() => handleDeletePegawai(p)}
                                disabled={p.id_pengguna === currentUser.id_pengguna}
                                style={
                                  p.id_pengguna === currentUser.id_pengguna
                                    ? { opacity: 0.35, cursor: 'not-allowed' }
                                    : undefined
                                }
                                title={
                                  p.id_pengguna === currentUser.id_pengguna
                                    ? 'Akun sedang digunakan'
                                    : 'Hapus akun pegawai'
                                }
                              >
                                <Trash2 size={15} />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
                </div>

                <div className="table-footer-bar">
                  {filteredPegawai.length} dari {pegawaiList.length} akun
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
              SUPPLIER
              ================================================================ */}
          {activeMenu === 'supplier' && (
            <div className="page-body">
              <div className="table-panel-card">
                <div className="filter-toolbar">
                  <div className="search-input-box">
                    <Search size={15} className="search-icon" />
                    <input
                      type="text"
                      value={searchSupplier}
                      onChange={(e) => setSearchSupplier(e.target.value)}
                      placeholder="Cari nama, kontak, atau kota"
                    />
                  </div>

                  <div className="filter-right-group">
                    <select
                      className="select-pill"
                      value={filterStatusSupplier}
                      onChange={(e) => setFilterStatusSupplier(e.target.value)}
                    >
                      <option value="Semua Status">Semua status</option>
                      <option value="Aktif">Aktif</option>
                      <option value="Nonaktif">Nonaktif</option>
                    </select>
                    {isAdmin && (
                      <button type="button" className="btn" onClick={openAddSupplier}>
                        <Plus size={15} />
                        <span>Tambah Supplier</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="table-scroll-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Nama Perusahaan</th>
                      <th>Kontak</th>
                      <th>Telepon</th>
                      <th>Kota</th>
                      <th className="num">Jenis Barang</th>
                      <th>Status</th>
                      {isAdmin && <th />}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSupplier.length === 0 ? (
                      <tr>
                        <td colSpan={isAdmin ? 7 : 6} className="empty-cell">
                          {supplierList.length === 0
                            ? isAdmin
                              ? 'Belum ada supplier. Klik "Tambah Supplier" untuk menambahkan.'
                              : 'Belum ada supplier terdaftar.'
                            : 'Tidak ada supplier yang cocok.'}
                        </td>
                      </tr>
                    ) : (
                      filteredSupplier.map((s) => (
                        <tr key={s.id_supplier}>
                          <td>{s.nama_perusahaan}</td>
                          <td>{s.kontak_pic}</td>
                          <td className="mono">
                            {s.telepon ? (
                              <a
                                href={buildWhatsAppUrl(
                                  s.telepon,
                                  `Halo ${s.kontak_pic || s.nama_perusahaan}, kami dari Toko Agen Sembako H. Mulyono ingin menanyakan pasokan barang.`
                                )}
                                target="_blank"
                                rel="noreferrer"
                                style={{
                                  color: 'var(--primary)',
                                  textDecoration: 'none',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 5,
                                }}
                                title="Hubungi supplier ini via WhatsApp"
                              >
                                <MessageCircle size={13} />
                                <span>{s.telepon}</span>
                              </a>
                            ) : (
                              '-'
                            )}
                          </td>
                          <td>{s.kota}</td>
                          <td className="num">{s.pasokan}</td>
                          <td>
                            <span className={s.aktif ? 'pill-aktif' : 'pill-nonaktif'}>
                              {s.aktif ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </td>
                          {isAdmin && (
                            <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                              <button
                                type="button"
                                className="icon-action-btn"
                                title="Edit"
                                onClick={() => openEditSupplier(s)}
                              >
                                <Edit3 size={15} />
                              </button>
                              <button
                                type="button"
                                className="icon-action-btn"
                                title="Hapus"
                                onClick={() => handleDeleteSupplier(s)}
                              >
                                <Trash2 size={15} />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                </div>

                <div className="table-footer-bar">
                  {filteredSupplier.length} dari {supplierList.length} supplier
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
              RIWAYAT TRANSAKSI
              ================================================================ */}
          {activeMenu === 'transaksi' && (
            <div className="page-body">
              <div className="table-panel-card">
                <div className="filter-toolbar">
                  <div className="search-input-box">
                    <Search size={15} className="search-icon" />
                    <input
                      type="text"
                      value={searchTransaksi}
                      onChange={(e) => {
                        setSearchTransaksi(e.target.value);
                        setTrxPage(1);
                      }}
                      placeholder="Cari no. transaksi, barang, atau petugas"
                    />
                  </div>

                  <div className="filter-right-group">
                    <select
                      className="select-pill"
                      value={filterJenisTransaksi}
                      onChange={(e) => {
                        setFilterJenisTransaksi(e.target.value);
                        setTrxPage(1);
                      }}
                    >
                      <option value="Semua Status">Masuk &amp; keluar</option>
                      <option value="Masuk">Masuk saja</option>
                      <option value="Keluar">Keluar saja</option>
                    </select>
                    <button type="button" className="btn" onClick={openTransaksiModal}>
                      <Plus size={15} />
                      <span>Catat Transaksi</span>
                    </button>
                  </div>
                </div>

                <div className="table-scroll-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>No. Transaksi</th>
                      <th>Tanggal</th>
                      <th>Barang</th>
                      <th>Jenis</th>
                      <th>Keterangan</th>
                      <th className="num">Jumlah</th>
                      <th>Petugas</th>
                      <th style={{ textAlign: 'right' }}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedTransaksi.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="empty-cell">
                          Belum ada transaksi.
                        </td>
                      </tr>
                    ) : (
                      paginatedTransaksi.map((t) => {
                        const isKeluar = t.jenis_transaksi === 'Keluar';
                        return (
                          <tr key={`${t.id_transaksi}-${t.id_detail}`}>
                            <td className="mono">{t.id_transaksi}</td>
                            <td style={{ whiteSpace: 'nowrap' }}>
                              {new Date(t.tanggal).toLocaleDateString('id-ID', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })}
                            </td>
                            <td>{t.nama_barang}</td>
                            <td>
                              <span className={isKeluar ? 'pill-nonaktif' : 'pill-aktif'}>
                                {t.jenis_transaksi}
                              </span>
                            </td>
                            <td style={{ color: 'var(--muted)' }}>
                              {t.catatan}
                              {!isKeluar &&
                              t.nama_supplier &&
                              t.nama_supplier !== '-' &&
                              t.nama_supplier !== t.catatan
                                ? ` · ${t.nama_supplier}`
                                : ''}
                            </td>
                            <td className={`num ${isKeluar ? 'text-danger' : 'text-success'}`}>
                              {isKeluar ? '−' : '+'}
                              {Number(t.jumlah)} {t.satuan || ''}
                            </td>
                            <td>{t.nama_petugas}</td>
                            <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                              <button
                                type="button"
                                className="btn-outline-action"
                                style={{ padding: '3px 8px', fontSize: 12, marginRight: 6 }}
                                onClick={() => setReceiptTrxItem(t)}
                                title="Lihat & cetak bukti / faktur transaksi ini"
                              >
                                <Printer size={12} />
                                <span>Bukti</span>
                              </button>
                              {isAdmin && (
                                <button
                                  type="button"
                                  className="btn-outline-action"
                                  style={{ padding: '3px 8px', fontSize: 12 }}
                                  onClick={() => handleVoidTransaksi(t)}
                                  title="Batalkan transaksi ini dan kembalikan stok barang"
                                >
                                  Batalkan
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
                </div>

                <div
                  className="table-footer-bar"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 10,
                  }}
                >
                  <span>
                    Menampilkan {paginatedTransaksi.length} dari {filteredTransaksi.length} transaksi
                    {transaksiTotal > transaksiList.length
                      ? searchTransaksi.trim()
                        ? ` (pencarian pada ${transaksiList.length} dari ${transaksiTotal} total — klik "Muat lebih lama")`
                        : ` (${transaksiTotal} total di database)`
                      : ''}
                  </span>
                  {transaksiTotal > transaksiList.length && (
                    <button
                      type="button"
                      className="btn-outline-action"
                      style={{ padding: '4px 10px', fontSize: 12 }}
                      disabled={loadingMoreTrx}
                      onClick={handleLoadMoreTransaksi}
                    >
                      {loadingMoreTrx
                        ? 'Memuat...'
                        : `Muat lebih lama (${transaksiTotal - transaksiList.length} tersisa)`}
                    </button>
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <select
                      className="select-pill"
                      style={{ padding: '4px 8px', fontSize: 12 }}
                      value={trxPageSize}
                      onChange={(e) => {
                        setTrxPageSize(Number(e.target.value));
                        setTrxPage(1);
                      }}
                    >
                      <option value={15}>15 / hal</option>
                      <option value={30}>30 / hal</option>
                      <option value={50}>50 / hal</option>
                      <option value={0}>Semua</option>
                    </select>
                    {trxPageSize > 0 && totalTrxPages > 1 && (
                      <>
                        <button
                          type="button"
                          className="btn-outline-action"
                          style={{ padding: '4px 9px', fontSize: 12 }}
                          disabled={trxPage <= 1}
                          onClick={() => setTrxPage((p) => Math.max(1, p - 1))}
                        >
                          Sebelumnya
                        </button>
                        <span style={{ fontSize: 12.5 }}>
                          Hal {Math.min(trxPage, totalTrxPages)} / {totalTrxPages}
                        </span>
                        <button
                          type="button"
                          className="btn-outline-action"
                          style={{ padding: '4px 9px', fontSize: 12 }}
                          disabled={trxPage >= totalTrxPages}
                          onClick={() => setTrxPage((p) => Math.min(totalTrxPages, p + 1))}
                        >
                          Berikutnya
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
              LAPORAN
              ================================================================ */}
          {isAdmin && activeMenu === 'laporan' && (
            <div className="page-body">
              <div
                className="section-header-row no-print"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 10,
                  marginBottom: 12,
                }}
              >
                <div className="portal-mode-tabs">
                  <button
                    type="button"
                    className={`portal-mode-tab ${laporanTab === 'penjualan' ? 'active' : ''}`}
                    onClick={() => setLaporanTab('penjualan')}
                  >
                    Penjualan
                  </button>
                  <button
                    type="button"
                    className={`portal-mode-tab ${laporanTab === 'labarugi' ? 'active' : ''}`}
                    onClick={() => setLaporanTab('labarugi')}
                  >
                    Laba Kotor
                  </button>
                  <button
                    type="button"
                    className={`portal-mode-tab ${laporanTab === 'stoksisa' ? 'active' : ''}`}
                    onClick={() => setLaporanTab('stoksisa')}
                  >
                    Sisa Stok
                  </button>
                </div>

                <div className="filter-right-group">
                  {laporanTab !== 'stoksisa' && (
                    <>
                      <select
                        className="select-pill"
                        value={laporanDatePreset}
                        onChange={(e) => setLaporanDatePreset(e.target.value)}
                      >
                        <option value="semua">Semua waktu</option>
                        <option value="hari-ini">Hari ini</option>
                        <option value="7-hari">7 hari terakhir</option>
                        <option value="bulan-ini">Bulan ini</option>
                        <option value="custom">Pilih tanggal...</option>
                      </select>
                      {laporanDatePreset === 'custom' && (
                        <>
                          <input
                            type="date"
                            className="select-pill"
                            value={laporanDateStart}
                            onChange={(e) => setLaporanDateStart(e.target.value)}
                            title="Dari tanggal"
                          />
                          <span style={{ color: 'var(--muted)', fontSize: 12 }}>s/d</span>
                          <input
                            type="date"
                            className="select-pill"
                            value={laporanDateEnd}
                            onChange={(e) => setLaporanDateEnd(e.target.value)}
                            title="Sampai tanggal"
                          />
                        </>
                      )}
                    </>
                  )}

                  <button
                    type="button"
                    className="btn-outline-action"
                    onClick={handleExportLaporanCSV}
                  >
                    <Download size={14} />
                    <span>Export CSV</span>
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => window.print()}
                  >
                    <FileText size={14} />
                    <span>Cetak Laporan</span>
                  </button>
                </div>
              </div>

              <div className="table-panel-card">
                <div className="table-scroll-wrap">
                {laporanTab === 'penjualan' && (
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>No. Faktur</th>
                        <th>Tanggal</th>
                        <th>Barang</th>
                        <th className="num">Jumlah</th>
                        <th className="num">Harga Satuan</th>
                        <th className="num">Total</th>
                        <th>Petugas</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredLaporanPenjualan.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="empty-cell">
                            Belum ada penjualan pada periode ini.
                          </td>
                        </tr>
                      ) : (
                        filteredLaporanPenjualan.map((row, i) => (
                          <tr key={i}>
                            <td className="mono">{row.id_transaksi}</td>
                            <td>{new Date(row.tanggal).toLocaleDateString('id-ID')}</td>
                            <td>{row.nama_barang}</td>
                            <td className="num">
                              {Number(row.jumlah)} {row.satuan}
                            </td>
                            <td className="num">{formatRupiahNormal(row.harga_jual_satuan)}</td>
                            <td className="num">{formatRupiahNormal(row.total_penjualan)}</td>
                            <td>{row.nama_petugas}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    {filteredLaporanPenjualan.length > 0 && (
                      <tfoot>
                        <tr>
                          <td colSpan={5}>Total</td>
                          <td className="num">{formatRupiahNormal(totalOmzet)}</td>
                          <td />
                        </tr>
                      </tfoot>
                    )}
                  </table>
                )}

                {laporanTab === 'labarugi' && (
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>No. Faktur</th>
                        <th>Barang</th>
                        <th className="num">Jumlah</th>
                        <th className="num">Harga Beli</th>
                        <th className="num">Harga Jual</th>
                        <th className="num">Total Modal</th>
                        <th className="num">Total Jual</th>
                        <th className="num">Laba</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredLaporanPenjualan.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="empty-cell">
                            Belum ada penjualan pada periode ini.
                          </td>
                        </tr>
                      ) : (
                        filteredLaporanPenjualan.map((row, i) => (
                          <tr key={i}>
                            <td className="mono">{row.id_transaksi}</td>
                            <td>{row.nama_barang}</td>
                            <td className="num">
                              {Number(row.jumlah)} {row.satuan}
                            </td>
                            <td className="num">{formatRupiahNormal(row.harga_beli_satuan)}</td>
                            <td className="num">{formatRupiahNormal(row.harga_jual_satuan)}</td>
                            <td className="num">{formatRupiahNormal(row.total_modal)}</td>
                            <td className="num">{formatRupiahNormal(row.total_penjualan)}</td>
                            <td
                              className={`num ${
                                Number(row.laba_kotor) < 0 ? 'text-danger' : 'text-success'
                              }`}
                            >
                              {formatRupiahNormal(row.laba_kotor)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    {filteredLaporanPenjualan.length > 0 && (
                      <tfoot>
                        <tr>
                          <td colSpan={5}>Total</td>
                          <td className="num">{formatRupiahNormal(totalModalTerjual)}</td>
                          <td className="num">{formatRupiahNormal(totalOmzet)}</td>
                          <td className="num">{formatRupiahNormal(totalLaba)}</td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                )}

                {laporanTab === 'stoksisa' && (
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>SKU</th>
                        <th>Nama Barang</th>
                        <th>Kategori</th>
                        <th>Lokasi</th>
                        <th className="num">Stok</th>
                        <th className="num">Minimum</th>
                        <th className="num">Nilai Modal</th>
                      </tr>
                    </thead>
                    <tbody>
                      {laporanData.stokSisa.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="empty-cell">
                            Belum ada barang.
                          </td>
                        </tr>
                      ) : (
                        laporanData.stokSisa.map((b) => (
                          <tr key={b.id_barang}>
                            <td className="mono">{b.id_barang}</td>
                            <td>{b.nama_barang}</td>
                            <td>{b.nama_kategori || '-'}</td>
                            <td style={{ color: 'var(--muted)' }}>
                              {cleanLokasi(b.lokasi_penyimpanan) || '-'}
                            </td>
                            <td
                              className={`num ${
                                Number(b.stok) <= Number(b.stok_minimal) ? 'text-danger' : ''
                              }`}
                            >
                              {Number(b.stok)} {b.satuan}
                            </td>
                            <td className="num">
                              {Number(b.stok_minimal)} {b.satuan}
                            </td>
                            <td className="num">{formatRupiahNormal(b.nilai_modal)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    {laporanData.stokSisa.length > 0 && (
                      <tfoot>
                        <tr>
                          <td colSpan={6}>Total nilai stok</td>
                          <td className="num">{formatRupiahNormal(totalNilaiStok)}</td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                )}
                </div>
              </div>
            </div>
          )}

          {activeMenu === 'panduan' && (
            <PanduanView
              isAdmin={isAdmin}
              onNavigate={(menuKey) => setActiveMenu(menuKey)}
            />
          )}

          <footer className="global-footer">
            <span>&copy; 2026 Toko Agen Sembako H. Mulyono</span>
            {isAdmin && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <button
                  type="button"
                  className="footer-link"
                  onClick={() => setShowAuditModal(true)}
                >
                  Log aktivitas
                </button>
              </div>
            )}
          </footer>
        </div>
      </div>

      {/* ======================================================================
          MODAL: TAMBAH / EDIT BARANG
          ====================================================================== */}
      {showBarangModal && (
        <div className="modal-backdrop" onClick={() => setShowBarangModal(false)}>
          <div className="komoditas-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="komoditas-modal-header">
              <h3>{editingBarang ? 'Edit Barang' : 'Tambah Barang'}</h3>
              <button
                type="button"
                className="komoditas-close-btn"
                onClick={() => setShowBarangModal(false)}
                title="Tutup"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveBarang}>
              <div className="komoditas-modal-body">
                {!editingBarang && (
                  <div className="scan-assist-box">
                    <div className="scan-assist-head">
                      <div>
                        <div className="scan-assist-title">Isi otomatis dari barcode</div>
                        <div className="scan-assist-sub">
                          Scan barcode kemasan, data barang dan perkiraan harga akan terisi.
                          Cek lagi sebelum disimpan.
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn-outline-action"
                        onClick={() => setShowModalCamera((prev) => !prev)}
                      >
                        <Camera size={14} />
                        <span>{showModalCamera ? 'Tutup kamera' : 'Buka kamera'}</span>
                      </button>
                    </div>

                    {showModalCamera && (
                      <div style={{ marginTop: 10 }}>
                        <BarcodeCameraScanner
                          compact
                          autoStart
                          autoStopOnDetect
                          onDetected={(code) => applyScannedBarcodeToNewProduct(code)}
                        />
                      </div>
                    )}

                    {barcodeLookupStatus && (
                      <div className="lookup-status">
                        <div>{barcodeLookupStatus.text}</div>
                        {barcodeLookupStatus.alreadyInDb && barcodeLookupStatus.existingProduct && (
                          <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn"
                              onClick={() => {
                                const ex = barcodeLookupStatus.existingProduct;
                                setShowBarangModal(false);
                                setSelectedScanBarangId(ex.id_barang);
                                setScanPageInput(ex.kode_barcode || ex.id_barang);
                                setActiveMenu('scan');
                                showToastMsg(`Membuka "${ex.nama_barang}" di Scan Barang.`);
                              }}
                            >
                              Tambah / Kurangi Stok Barang Ini
                            </button>
                            <button
                              type="button"
                              className="btn-outline-action"
                              onClick={() => {
                                const ex =
                                  barangList.find(
                                    (b) => b.id_barang === barcodeLookupStatus.existingProduct.id_barang
                                  ) || barcodeLookupStatus.existingProduct;
                                openEditBarang(ex);
                              }}
                            >
                              Edit Data Barang Ini
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="komoditas-section-title">Info barang</div>

                <div style={{ marginBottom: 12 }}>
                  <div className="komoditas-field-label-row">
                    <label className="komoditas-label">
                      Nama barang <span className="req-star">*</span>
                    </label>
                  </div>
                  <input
                    type="text"
                    className="komoditas-input"
                    value={barangForm.nama_barang}
                    onChange={(e) => setBarangForm({ ...barangForm, nama_barang: e.target.value })}
                    placeholder="mis. Beras Pandan Wangi 25 kg"
                    required
                  />
                </div>

                <div className="form-grid-2" style={{ marginBottom: 12 }}>
                  <div>
                    <div className="komoditas-field-label-row">
                      <label className="komoditas-label">Barcode</label>
                    </div>
                    <div className="barcode-input-group">
                      <span className="barcode-left-icon">
                        <ScanBarcode size={16} />
                      </span>
                      <input
                        type="text"
                        value={barangForm.kode_barcode}
                        onChange={(e) => {
                          const val = e.target.value;
                          setBarangForm({ ...barangForm, kode_barcode: val });
                          if (barcodeDebounceRef.current) {
                            clearTimeout(barcodeDebounceRef.current);
                          }
                          if (!editingBarang && val.trim().length >= 12) {
                            const captured = val.trim();
                            barcodeDebounceRef.current = setTimeout(() => {
                              applyScannedBarcodeToNewProduct(captured);
                            }, 350);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (!editingBarang) {
                              applyScannedBarcodeToNewProduct(barangForm.kode_barcode);
                            }
                          }
                        }}
                        placeholder="Scan atau ketik"
                      />
                      {!editingBarang && (
                        <button
                          type="button"
                          className="barcode-scan-btn"
                          onClick={() =>
                            barangForm.kode_barcode.trim()
                              ? applyScannedBarcodeToNewProduct(barangForm.kode_barcode)
                              : setShowModalCamera(true)
                          }
                          title="Cari data barang dari barcode"
                        >
                          Cari
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="komoditas-field-label-row">
                      <label className="komoditas-label">
                        SKU <span className="req-star">*</span>
                      </label>
                      <button
                        type="button"
                        className="auto-gen-btn"
                        onClick={() => handleAutoGenerateSKU()}
                      >
                        <RefreshCw size={11} />
                        <span>Buat otomatis</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      className="komoditas-input sku-bold"
                      value={barangForm.id_barang}
                      onChange={(e) => setBarangForm({ ...barangForm, id_barang: e.target.value })}
                      placeholder="mis. BRS-PW-25KG"
                      required
                    />
                  </div>
                </div>

                <div className="form-grid-2" style={{ marginBottom: 12 }}>
                  <div>
                    <div className="komoditas-field-label-row">
                      <label className="komoditas-label">
                        Kategori <span className="req-star">*</span>
                      </label>
                      <button
                        type="button"
                        className="auto-gen-btn"
                        onClick={() => setShowNewKategoriInput((prev) => !prev)}
                      >
                        <Plus size={11} />
                        <span>{showNewKategoriInput ? 'Tutup' : 'Kategori baru'}</span>
                      </button>
                    </div>
                    <select
                      className="komoditas-input"
                      value={barangForm.id_kategori}
                      onChange={(e) => setBarangForm({ ...barangForm, id_kategori: e.target.value })}
                      required
                    >
                      <option value="" disabled>
                        Pilih kategori
                      </option>
                      {kategoriList.map((k) => (
                        <option key={k.id_kategori} value={k.id_kategori}>
                          {k.nama_kategori}
                        </option>
                      ))}
                    </select>
                    {showNewKategoriInput && (
                      <div
                        style={{
                          marginTop: 6,
                          padding: 8,
                          background: '#fafaf8',
                          border: '1px solid var(--border)',
                          borderRadius: 4,
                        }}
                      >
                        <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                          <input
                            type="text"
                            className="komoditas-input"
                            value={newKategoriName}
                            onChange={(e) => setNewKategoriName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleCreateKategori();
                              }
                            }}
                            placeholder="Tambah kategori baru..."
                          />
                          <button
                            type="button"
                            className="btn"
                            style={{ padding: '0 10px', whiteSpace: 'nowrap' }}
                            disabled={savingKategori}
                            onClick={handleCreateKategori}
                          >
                            + Tambah
                          </button>
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <input
                            type="text"
                            className="komoditas-input"
                            value={editKategoriName}
                            onChange={(e) => setEditKategoriName(e.target.value)}
                            placeholder={`Ganti nama (${
                              kategoriList.find((k) => k.id_kategori === barangForm.id_kategori)
                                ?.nama_kategori || barangForm.id_kategori
                            })...`}
                          />
                          <button
                            type="button"
                            className="btn-outline-action"
                            style={{ padding: '0 9px', whiteSpace: 'nowrap' }}
                            disabled={savingKategori}
                            onClick={handleRenameSelectedKategori}
                            title="Simpan nama baru untuk kategori yang sedang dipilih"
                          >
                            Ubah
                          </button>
                          <button
                            type="button"
                            className="btn-outline-action"
                            style={{
                              padding: '0 9px',
                              whiteSpace: 'nowrap',
                              color: 'var(--danger)',
                            }}
                            disabled={savingKategori}
                            onClick={handleDeleteSelectedKategori}
                            title="Hapus kategori yang sedang dipilih (bila belum dipakai barang)"
                          >
                            Hapus
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="komoditas-field-label-row">
                      <label className="komoditas-label">
                        Lokasi di gudang <span className="req-star">*</span>
                      </label>
                    </div>
                    <input
                      type="text"
                      className="komoditas-input"
                      value={barangForm.lokasi_penyimpanan}
                      onChange={(e) =>
                        setBarangForm({ ...barangForm, lokasi_penyimpanan: e.target.value })
                      }
                      placeholder="mis. Rak A-01"
                      required
                    />
                  </div>
                </div>

                <div>
                  <div className="komoditas-field-label-row">
                    <span className="komoditas-label">
                      Satuan <span className="req-star">*</span>
                    </span>
                  </div>
                  <div className="satuan-grid-6">
                    {SATUAN_OPTIONS.map((sat) => (
                      <button
                        key={sat}
                        type="button"
                        className={`satuan-pill-btn ${barangForm.satuan === sat ? 'selected' : ''}`}
                        onClick={() => setBarangForm({ ...barangForm, satuan: sat })}
                      >
                        {sat}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="komoditas-field" style={{ marginTop: 12 }}>
                  <div className="komoditas-field-label-row">
                    <label className="komoditas-label">Foto kemasan (opsional)</label>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    {barangForm.foto_kemasan ? (
                      <img
                        src={barangForm.foto_kemasan}
                        alt="Preview kemasan"
                        style={{
                          width: 48,
                          height: 48,
                          objectFit: 'cover',
                          borderRadius: 6,
                          border: '1px solid var(--border)',
                        }}
                      />
                    ) : (
                      <div
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: 6,
                          border: '1px dashed var(--border)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: 'var(--muted)',
                        }}
                      >
                        <Package size={18} />
                      </div>
                    )}
                    <label className="btn-outline-action" style={{ cursor: 'pointer' }}>
                      <Camera size={14} />
                      <span>Pilih / Ambil Foto</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        style={{ display: 'none' }}
                        onChange={handleFotoKemasanFileChange}
                      />
                    </label>
                    {barangForm.foto_kemasan && (
                      <button
                        type="button"
                        className="btn-outline-action"
                        onClick={() => setBarangForm((prev) => ({ ...prev, foto_kemasan: '' }))}
                      >
                        <X size={14} />
                        <span>Hapus Foto</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="komoditas-section-divider" />
                <div className="komoditas-section-title">Harga</div>

                <div className="pricing-grid-3">
                  <div>
                    <div className="komoditas-field-label-row">
                      <label className="komoditas-label">
                        Harga beli (modal) <span className="req-star">*</span>
                      </label>
                    </div>
                    <div className="rp-input-wrapper">
                      <span className="rp-prefix">Rp</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={formatRibuanTitik(barangForm.harga_beli)}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/\D/g, '');
                          setBarangForm({ ...barangForm, harga_beli: raw ? Number(raw) : 0 });
                        }}
                        placeholder="0"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <div className="komoditas-field-label-row">
                      <label className="komoditas-label">
                        Harga jual <span className="req-star">*</span>
                      </label>
                    </div>
                    <div className="rp-input-wrapper">
                      <span className="rp-prefix">Rp</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={formatRibuanTitik(barangForm.harga_jual)}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/\D/g, '');
                          setBarangForm({ ...barangForm, harga_jual: raw ? Number(raw) : 0 });
                        }}
                        placeholder="0"
                        required
                      />
                    </div>
                  </div>

                  <div className="margin-summary-box">
                    <div>
                      <div className="margin-label-top">Untung</div>
                      <div className="margin-label-sub">
                        per {String(barangForm.satuan || '').toLowerCase()}
                      </div>
                    </div>
                    <div className="margin-val-right">
                      <div
                        className="margin-rp-text"
                        style={{
                          color: marginCalculation.isPositive ? 'var(--primary)' : 'var(--danger)',
                        }}
                      >
                        {marginCalculation.isPositive ? '' : '−'}Rp{' '}
                        {Math.abs(marginCalculation.diff).toLocaleString('id-ID')}
                      </div>
                      <div className="margin-pct-badge">{marginCalculation.pct}%</div>
                    </div>
                  </div>
                </div>

                <div className="komoditas-section-divider" />
                <div className="komoditas-section-title">Stok</div>

                <div className="form-grid-2">
                  <div>
                    <div className="komoditas-field-label-row">
                      <label className="komoditas-label">
                        {editingBarang ? 'Stok sekarang' : 'Stok awal'}{' '}
                        <span className="req-star">*</span>
                      </label>
                    </div>
                    <div className="stepper-box">
                      <button
                        type="button"
                        className="stepper-btn"
                        onClick={() =>
                          setBarangForm((prev) => ({
                            ...prev,
                            stok: Math.max(0, Number(prev.stok) - 1),
                          }))
                        }
                      >
                        &minus;
                      </button>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={barangForm.stok}
                        onChange={(e) =>
                          setBarangForm({ ...barangForm, stok: e.target.value === '' ? '' : e.target.value })
                        }
                        onBlur={() => {
                          const n = Number(barangForm.stok);
                          if (barangForm.stok === '' || !Number.isFinite(n) || n < 0) {
                            setBarangForm((prev) => ({ ...prev, stok: 0 }));
                          }
                        }}
                        required
                      />
                      <button
                        type="button"
                        className="stepper-btn"
                        onClick={() =>
                          setBarangForm((prev) => ({ ...prev, stok: Number(prev.stok) + 1 }))
                        }
                      >
                        +
                      </button>
                    </div>
                    <div className="field-helper-note">Dalam satuan {barangForm.satuan}</div>
                  </div>

                  <div>
                    <div className="komoditas-field-label-row">
                      <label className="komoditas-label">
                        Batas minimum <span className="req-star">*</span>
                      </label>
                    </div>
                    <div className="stepper-box">
                      <button
                        type="button"
                        className="stepper-btn"
                        onClick={() =>
                          setBarangForm((prev) => ({
                            ...prev,
                            stok_minimal: Math.max(1, Number(prev.stok_minimal) - 1),
                          }))
                        }
                      >
                        &minus;
                      </button>
                      <input
                        type="number"
                        min="1"
                        step="any"
                        value={barangForm.stok_minimal}
                        onChange={(e) =>
                          setBarangForm({
                            ...barangForm,
                            stok_minimal: e.target.value === '' ? '' : e.target.value,
                          })
                        }
                        onBlur={() => {
                          const n = Number(barangForm.stok_minimal);
                          if (barangForm.stok_minimal === '' || !Number.isFinite(n) || n < 1) {
                            setBarangForm((prev) => ({ ...prev, stok_minimal: 1 }));
                          }
                        }}
                        required
                      />
                      <button
                        type="button"
                        className="stepper-btn"
                        onClick={() =>
                          setBarangForm((prev) => ({
                            ...prev,
                            stok_minimal: Number(prev.stok_minimal) + 1,
                          }))
                        }
                      >
                        +
                      </button>
                    </div>
                    <div className="field-helper-note">
                      Muncul peringatan kalau stok tinggal {barangForm.stok_minimal}{' '}
                      {barangForm.satuan} atau kurang
                    </div>
                  </div>
                </div>
              </div>

              <div className="komoditas-modal-footer">
                <button
                  type="button"
                  className="btn-outline-action"
                  onClick={() => setShowBarangModal(false)}
                >
                  Batal
                </button>
                <button type="submit" className="btn">
                  <Save size={14} />
                  <span>Simpan</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================================
          MODAL 2: TAMBAH & UBAH AKUN PEGAWAI
          ====================================================================== */}
      {showPegawaiModal && (
        <div className="modal-backdrop" onClick={() => setShowPegawaiModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                {editingPegawai ? 'Edit Akun Pegawai' : 'Tambah Akun Pegawai'}
              </h3>
              <button
                type="button"
                onClick={() => setShowPegawaiModal(false)}
                style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleSavePegawai}>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">Nama lengkap</label>
                  <input
                    className="modal-input"
                    value={pegawaiForm.nama}
                    onChange={(e) =>
                      setPegawaiForm({ ...pegawaiForm, nama: e.target.value })
                    }
                    placeholder="mis. Joko Santoso"
                    required
                  />
                </div>
                <div className="form-grid-2">
                  <div className="form-group">
                    <label className="form-label">Username</label>
                    <input
                      className="modal-input"
                      value={pegawaiForm.username}
                      onChange={(e) =>
                        setPegawaiForm({ ...pegawaiForm, username: e.target.value })
                      }
                      placeholder="mis. joko"
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">No. WhatsApp</label>
                    <input
                      className="modal-input"
                      value={pegawaiForm.no_whatsapp}
                      onChange={(e) =>
                        setPegawaiForm({ ...pegawaiForm, no_whatsapp: e.target.value })
                      }
                      placeholder="08xxxxxxxxxx"
                    />
                  </div>
                </div>
                <div className="form-grid-2">
                  <div className="form-group">
                    <label className="form-label">Jabatan</label>
                    <select
                      className="modal-input"
                      value={pegawaiForm.jabatan_label}
                      onChange={(e) => {
                        const label = e.target.value;
                        setPegawaiForm({
                          ...pegawaiForm,
                          jabatan_label: label,
                          peran: label === 'Administrator' ? 'ADMIN' : 'STAF_GUDANG',
                        });
                      }}
                    >
                      <option value="Pegawai Gudang">Pegawai Gudang</option>
                      <option value="Administrator">Administrator</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Status</label>
                    <select
                      className="modal-input"
                      value={pegawaiForm.aktif}
                      onChange={(e) =>
                        setPegawaiForm({
                          ...pegawaiForm,
                          aktif: Number(e.target.value),
                        })
                      }
                    >
                      <option value={1}>Aktif</option>
                      <option value={0}>Nonaktif</option>
                    </select>
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">
                    Kata sandi {editingPegawai && '(kosongkan jika tidak diganti)'}
                  </label>
                  <input
                    type="password"
                    className="modal-input"
                    value={pegawaiForm.kata_sandi_hash}
                    onChange={(e) =>
                      setPegawaiForm({
                        ...pegawaiForm,
                        kata_sandi_hash: e.target.value,
                      })
                    }
                    placeholder="Minimal 8 karakter"
                    minLength={editingPegawai && !pegawaiForm.kata_sandi_hash ? undefined : 8}
                    required={!editingPegawai}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn-outline-action"
                  onClick={() => setShowPegawaiModal(false)}
                >
                  Batal
                </button>
                <button type="submit" className="btn-green-primary">
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================================
          MODAL 3: TAMBAH & UBAH MITRA SUPPLIER
          ====================================================================== */}
      {showSupplierModal && (
        <div className="modal-backdrop" onClick={() => setShowSupplierModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                {editingSupplier ? 'Edit Supplier' : 'Tambah Supplier'}
              </h3>
              <button
                type="button"
                onClick={() => setShowSupplierModal(false)}
                style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleSaveSupplier}>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">Nama perusahaan / toko</label>
                  <input
                    className="modal-input"
                    value={supplierForm.nama_perusahaan}
                    onChange={(e) =>
                      setSupplierForm({
                        ...supplierForm,
                        nama_perusahaan: e.target.value,
                      })
                    }
                    placeholder="mis. CV Sumber Rejeki"
                    required
                  />
                </div>
                <div className="form-grid-2">
                  <div className="form-group">
                    <label className="form-label">Nama kontak</label>
                    <input
                      className="modal-input"
                      value={supplierForm.kontak_pic}
                      onChange={(e) =>
                        setSupplierForm({ ...supplierForm, kontak_pic: e.target.value })
                      }
                      placeholder="mis. Pak Budi"
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">No. telepon / WA</label>
                    <input
                      className="modal-input"
                      value={supplierForm.telepon}
                      onChange={(e) =>
                        setSupplierForm({ ...supplierForm, telepon: e.target.value })
                      }
                      placeholder="08xxxxxxxxxx"
                      required
                    />
                  </div>
                </div>
                <div className="form-grid-2">
                  <div className="form-group">
                    <label className="form-label">Kota</label>
                    <input
                      className="modal-input"
                      value={supplierForm.kota}
                      onChange={(e) =>
                        setSupplierForm({ ...supplierForm, kota: e.target.value })
                      }
                      placeholder="mis. Bekasi"
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Jumlah jenis barang</label>
                    <input
                      type="number"
                      className="modal-input"
                      value={supplierForm.pasokan}
                      onChange={(e) =>
                        setSupplierForm({ ...supplierForm, pasokan: e.target.value })
                      }
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">Status</label>
                  <select
                    className="modal-input"
                    value={supplierForm.aktif}
                    onChange={(e) =>
                      setSupplierForm({
                        ...supplierForm,
                        aktif: Number(e.target.value),
                      })
                    }
                  >
                    <option value={1}>Aktif</option>
                    <option value={0}>Nonaktif</option>
                  </select>
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn-outline-action"
                  onClick={() => setShowSupplierModal(false)}
                >
                  Batal
                </button>
                <button type="submit" className="btn-green-primary">
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================================
          MODAL 4: CATAT TRANSAKSI BARANG MASUK & KELUAR
          ====================================================================== */}
      {showTransaksiModal && (
        <div className="modal-backdrop" onClick={() => setShowTransaksiModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Catat Transaksi</h3>
              <button
                type="button"
                onClick={() => setShowTransaksiModal(false)}
                style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleSaveTransaksi}>
              <div className="modal-body">
                <div className="scan-assist-box">
                  <div className="form-label">Cari pakai barcode / SKU</div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      className="modal-input mono"
                      value={barcodeInput}
                      onChange={(e) => setBarcodeInput(e.target.value)}
                      placeholder="Scan atau ketik barcode"
                    />
                    <button
                      type="button"
                      className="btn-outline-action"
                      onClick={() => setShowTrxModalCamera((prev) => !prev)}
                    >
                      <Camera size={14} />
                      <span>{showTrxModalCamera ? 'Tutup' : 'Kamera'}</span>
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={handleBarcodeLookup}
                    >
                      Cari
                    </button>
                  </div>
                  {showTrxModalCamera && (
                    <div style={{ marginTop: 10 }}>
                      <BarcodeCameraScanner
                        compact
                        autoStart
                        onDetected={async (code) => {
                          setBarcodeInput(code);
                          setShowTrxModalCamera(false);
                          try {
                            const res = await fetch(
                              `/api/barang/barcode/${encodeURIComponent(code)}`
                            );
                            const data = await res.json().catch(() => ({}));
                            if (res.ok && data.found && data.barang) {
                              setTransaksiForm((prev) => ({
                                ...prev,
                                id_barang: data.barang.id_barang,
                              }));
                              showToastMsg(`Ditemukan: ${data.barang.nama_barang}`);
                            } else {
                              showToastMsg(`Barcode ${code} belum terdaftar.`);
                            }
                          } catch (_) {
                            showUiAlert('Gagal mencari barcode. Cek koneksi ke server.', 'Kesalahan Koneksi');
                          }
                        }}
                      />
                    </div>
                  )}
                </div>

                <div className="form-grid-2">
                  <div className="form-group">
                    <label className="form-label">Jenis</label>
                    <select
                      className="modal-input"
                      value={transaksiForm.jenis_transaksi}
                      onChange={(e) => {
                        const j = e.target.value;
                        setTransaksiForm({
                          ...transaksiForm,
                          jenis_transaksi: j,
                          keterangan: j === 'Keluar' ? 'Terjual' : 'Pembelian',
                          nama_supplier:
                            j === 'Masuk'
                              ? transaksiForm.nama_supplier && transaksiForm.nama_supplier !== '-'
                                ? transaksiForm.nama_supplier
                                : supplierList[0]?.nama_perusahaan || ''
                              : '-',
                        });
                      }}
                    >
                      <option value="Keluar">Barang keluar</option>
                      <option value="Masuk">Barang masuk</option>
                    </select>
                  </div>

                  <div className="form-group">
                    <label className="form-label">
                      {transaksiForm.jenis_transaksi === 'Keluar'
                        ? 'Alasan keluar'
                        : 'Dari supplier'}
                    </label>
                    {transaksiForm.jenis_transaksi === 'Keluar' ? (
                      <select
                        className="modal-input"
                        value={transaksiForm.keterangan}
                        onChange={(e) =>
                          setTransaksiForm({
                            ...transaksiForm,
                            keterangan: e.target.value,
                          })
                        }
                      >
                        <option value="Terjual">Terjual</option>
                        <option value="Rusak">Rusak / kedaluwarsa</option>
                        <option value="Pajangan">Dipajang di toko</option>
                      </select>
                    ) : (
                      <>
                        <input
                          type="text"
                          className="modal-input"
                          list="trx-modal-supplier-options"
                          value={
                            transaksiForm.nama_supplier === '-'
                              ? ''
                              : transaksiForm.nama_supplier
                          }
                          onChange={(e) =>
                            setTransaksiForm({
                              ...transaksiForm,
                              nama_supplier: e.target.value,
                            })
                          }
                          placeholder="Pilih atau ketik nama supplier"
                        />
                        <datalist id="trx-modal-supplier-options">
                          {supplierList.map((s) => (
                            <option key={s.id_supplier} value={s.nama_perusahaan} />
                          ))}
                        </datalist>
                      </>
                    )}
                  </div>
                </div>

                {transaksiForm.jenis_transaksi === 'Masuk' && (
                  <div className="form-group">
                    <label className="form-label">Catatan / No. Surat Jalan</label>
                    <input
                      className="modal-input"
                      value={transaksiForm.keterangan}
                      onChange={(e) =>
                        setTransaksiForm({
                          ...transaksiForm,
                          keterangan: e.target.value,
                        })
                      }
                      placeholder="mis. Pembelian / Restock rutin"
                    />
                  </div>
                )}

                <div className="form-group">
                  <label className="form-label">Barang</label>
                  <select
                    className="modal-input"
                    value={transaksiForm.id_barang}
                    onChange={(e) =>
                      setTransaksiForm({ ...transaksiForm, id_barang: e.target.value })
                    }
                    required
                  >
                    <option value="" disabled>
                      -- pilih barang --
                    </option>
                    {barangList.map((b) => (
                      <option key={b.id_barang} value={b.id_barang}>
                        {b.id_barang} — {b.nama_barang} (stok {Number(b.stok)}{' '}
                        {b.satuan})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-grid-2">
                  <div className="form-group">
                    <label className="form-label">Jumlah</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        className="modal-input"
                        value={transaksiForm.jumlah}
                        onChange={(e) =>
                          setTransaksiForm({ ...transaksiForm, jumlah: e.target.value })
                        }
                        required={trxCartItems.length === 0}
                      />
                      <button
                        type="button"
                        className="btn-outline-action"
                        style={{ whiteSpace: 'nowrap' }}
                        onClick={() => handleAddItemToTrxCart()}
                        title="Tambahkan barang ini ke daftar transaksi untuk input banyak barang sekaligus"
                      >
                        <Plus size={14} />
                        <span>Tambah ke daftar</span>
                      </button>
                    </div>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Petugas (sesuai akun login)</label>
                    <input
                      className="modal-input"
                      value={currentUser.nama || transaksiForm.nama_petugas}
                      readOnly
                      style={{ background: '#f3f4f2', color: 'var(--muted)' }}
                    />
                  </div>
                </div>

                {trxCartItems.length > 0 && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: 10,
                      border: '1px solid var(--border)',
                      borderRadius: 4,
                      background: '#fafaf8',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: 6,
                        fontSize: 13,
                        fontWeight: 600,
                      }}
                    >
                      <span>Daftar Barang ({trxCartItems.length} item)</span>
                      <button
                        type="button"
                        className="link-btn"
                        style={{ fontSize: 12 }}
                        onClick={() => setTrxCartItems([])}
                      >
                        Kosongkan
                      </button>
                    </div>
                    <table className="mini-table">
                      <tbody>
                        {trxCartItems.map((it) => (
                          <tr key={it.id_barang}>
                            <td>
                              <div>{it.nama_barang}</div>
                              <div className="cell-sub">{it.id_barang}</div>
                            </td>
                            <td className="num" style={{ whiteSpace: 'nowrap' }}>
                              {it.jumlah} {it.satuan}
                            </td>
                            <td style={{ textAlign: 'right', width: 32 }}>
                              <button
                                type="button"
                                className="icon-action-btn"
                                onClick={() =>
                                  setTrxCartItems((prev) =>
                                    prev.filter((x) => x.id_barang !== it.id_barang)
                                  )
                                }
                                title="Hapus dari daftar"
                              >
                                <X size={14} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn-outline-action"
                  onClick={() => setShowTransaksiModal(false)}
                >
                  Batal
                </button>
                <button type="submit" className="btn-green-primary">
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <NotifModal
        showNotifModal={showNotifModal}
        setShowNotifModal={setShowNotifModal}
        notifikasi={dashboardData.notifikasi}
        supplierList={supplierList}
        isAdmin={isAdmin}
        showToastMsg={showToastMsg}
        onRefreshDashboard={() => fetchAllData(undefined, ['dashboard'])}
        onJumpToRestock={(idBarang) => {
          setShowNotifModal(false);
          setSelectedScanBarangId(idBarang);
          setScanPageAction('Masuk');
          setActiveMenu('scan');
        }}
      />

      <AuditModal
        showAuditModal={isAdmin && showAuditModal}
        setShowAuditModal={setShowAuditModal}
        logAktivitas={dashboardData.logAktivitas}
      />

      <BarcodeLabelModal
        item={barcodeLabelItem}
        onClose={() => setBarcodeLabelItem(null)}
        onPopupBlocked={() =>
          showUiAlert('Jendela cetak diblokir browser. Izinkan pop-up untuk situs ini lalu coba lagi.', 'Popup Diblokir')
        }
      />

      <TransaksiReceiptModal
        trx={receiptTrxItem}
        onClose={() => setReceiptTrxItem(null)}
        onPopupBlocked={() =>
          showUiAlert('Jendela cetak diblokir browser. Izinkan pop-up untuk situs ini lalu coba lagi.', 'Popup Diblokir')
        }
      />

      <ProfileModal
        showProfileModal={showProfileModal}
        setShowProfileModal={setShowProfileModal}
        currentUser={currentUser}
        onProfileUpdated={(updatedUser, newToken) => {
          setCurrentUser(updatedUser);
          const stored = getStoredAuthSession();
          const tokenToSave = newToken || stored?.token;
          if (tokenToSave) {
            saveStoredAuthSession({
              token: tokenToSave,
              user: updatedUser,
              remember: rememberSession,
            });
          }
          fetchAllData(undefined, ['pegawai', 'dashboard']);
        }}
        showToastMsg={showToastMsg}
        showUiAlert={showUiAlert}
      />

      <ConfirmDialogModal
        dialog={confirmDialog}
        onClose={() => setConfirmDialog(null)}
      />

      {toast && (
        <div className="toast-banner">
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
