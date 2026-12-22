import React, { useState, useEffect } from 'react';
import MulyonoSackLogo from './MulyonoSackLogo.jsx';
import BarcodeCameraScanner, {
  playScannerBeep,
  unlockScannerAudio,
} from '../BarcodeCameraScanner.jsx';
import { formatRupiahNormal } from '../utils/formatters.js';

const BRIDGE_PAIR_STORAGE_KEY = 'toko_sembako_bridge_pair_v1';

export default function PhoneBridgeView({
  phoneBridgeStatus,
  setPhoneBridgeStatus,
  phoneBridgeManual,
  setPhoneBridgeManual,
}) {
  const [pairingCode, setPairingCode] = useState(() => {
    if (typeof window === 'undefined') return '';
    const fromUrl = new URLSearchParams(window.location.search).get('pair') || '';
    if (fromUrl.trim()) return fromUrl.trim().toUpperCase();
    try {
      return window.sessionStorage.getItem(BRIDGE_PAIR_STORAGE_KEY) || '';
    } catch (_) {
      return '';
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (pairingCode.trim()) {
        window.sessionStorage.setItem(
          BRIDGE_PAIR_STORAGE_KEY,
          pairingCode.trim().toUpperCase()
        );
      }
    } catch (_) {}
  }, [pairingCode]);

  const pushBarcodeToLaptop = async (rawCode) => {
    const code = String(rawCode || '').trim();
    if (!code) return;
    const cleanPair = pairingCode.trim().toUpperCase();
    unlockScannerAudio();
    playScannerBeep();
    setPhoneBridgeStatus({ loading: true, code, msg: `Mengirim ${code} ke laptop...` });
    try {
      const [pushRes, idRes] = await Promise.all([
        fetch('/api/scanner-bridge/push', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(cleanPair ? { 'X-Bridge-Pair': cleanPair } : {}),
          },
          body: JSON.stringify({ code, pair: cleanPair }),
        }),
        fetch(
          `/api/barcode-identify/${encodeURIComponent(code)}?pair=${encodeURIComponent(
            cleanPair
          )}`
        ),
      ]);

      if (pushRes.status === 401) {
        const errData = await pushRes.json().catch(() => ({}));
        setPhoneBridgeStatus({
          loading: false,
          code,
          msg:
            errData.message ||
            'Kode Pairing tidak cocok. Scan ulang QR di laptop atau ketik Kode Pairing 6 karakter yang tertera di layar laptop.',
        });
        return;
      }

      const pushData = pushRes.ok ? await pushRes.json() : { delivered: 0 };
      const idData = idRes.ok ? await idRes.json() : null;
      const prod = idData?.product;
      setPhoneBridgeStatus({
        loading: false,
        code,
        delivered: pushData.delivered || 0,
        product: prod || null,
        msg:
          pushData.delivered > 0
            ? `Terkirim ke laptop (${code})`
            : `Terbaca ${code}. Pastikan halaman Scan / Tambah Barang sedang terbuka di laptop.`,
      });
    } catch (_) {
      setPhoneBridgeStatus({
        loading: false,
        code,
        msg: `Gagal mengirim ${code}. Pastikan HP & laptop di Wi-Fi yang sama.`,
      });
    }
  };

  const isLanHost =
    typeof window !== 'undefined' &&
    /^(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)$/.test(
      window.location.hostname
    );

  return (
    <div className="phone-bridge-page">
      <div className="phone-bridge-card">
        <div className="login-brand" style={{ marginBottom: 14 }}>
          <MulyonoSackLogo size={38} />
          <div>
            <div className="login-brand-name">Scanner HP &rarr; Laptop</div>
            <div className="login-brand-sub">Toko Sembako H. Mulyono</div>
          </div>
        </div>

        {!isLanHost && (
          <div className="alert" style={{ marginBottom: 12, fontSize: 12.5, background: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e', padding: '8px 10px', borderRadius: 4 }}>
            Jembatan Scanner HP &rarr; Laptop memerlukan server lokal dalam satu Wi-Fi (bukan hosting serverless Vercel). Di versi online, silakan buka menu <strong>Scan Barang</strong> langsung dari kamera HP ini.
          </div>
        )}

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            marginBottom: 12,
            padding: '8px 10px',
            background: '#fafaf8',
            border: '1px solid var(--border)',
            borderRadius: 4,
          }}
        >
          <label
            htmlFor="bridge-pair-input"
            style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text)' }}
          >
            Kode Pairing Laptop:
          </label>
          <input
            id="bridge-pair-input"
            type="text"
            className="field mono"
            style={{ width: 120, textAlign: 'center', fontWeight: 700, letterSpacing: 1 }}
            maxLength={12}
            value={pairingCode}
            onChange={(e) => setPairingCode(e.target.value.toUpperCase())}
            placeholder="6 digit"
          />
        </div>

        <BarcodeCameraScanner
          enablePhoneBridge={false}
          preferNativePhoto
          onDetected={(code) => pushBarcodeToLaptop(code)}
        />

        <form
          onSubmit={(e) => {
            e.preventDefault();
            pushBarcodeToLaptop(phoneBridgeManual);
            setPhoneBridgeManual('');
          }}
          style={{ display: 'flex', gap: 6, marginTop: 12 }}
        >
          <input
            type="text"
            className="field mono"
            value={phoneBridgeManual}
            onChange={(e) => setPhoneBridgeManual(e.target.value)}
            placeholder="Atau ketik angka barcode"
          />
          <button type="submit" className="btn">
            Kirim
          </button>
        </form>

        {phoneBridgeStatus && (
          <div className="lookup-status" style={{ marginTop: 12 }}>
            <div>
              <strong>{phoneBridgeStatus.msg}</strong>
            </div>
            {phoneBridgeStatus.product && (
              <div className="cell-sub" style={{ marginTop: 4 }}>
                {phoneBridgeStatus.product.nama_barang}
                {phoneBridgeStatus.product.harga_beli !== null &&
                  phoneBridgeStatus.product.harga_beli !== undefined && (
                    <> &middot; Modal {formatRupiahNormal(phoneBridgeStatus.product.harga_beli)}</>
                  )}{' '}
                &middot; Jual {formatRupiahNormal(phoneBridgeStatus.product.harga_jual)}
              </div>
            )}
          </div>
        )}

        <div className="login-help" style={{ marginTop: 14 }}>
          <a href="/" style={{ color: 'var(--primary)' }}>
            Buka aplikasi utama di HP ini
          </a>
        </div>
      </div>
    </div>
  );
}
