import React, { useState, useEffect } from 'react';
import { X, Printer, MessageCircle, Save } from 'lucide-react';
import {
  formatRupiahNormal,
  buildWhatsAppUrl,
  escapeHtml,
  sanitizeSvgMarkup,
} from '../utils/formatters.js';

export function NotifModal({
  showNotifModal,
  setShowNotifModal,
  notifikasi = [],
  supplierList = [],
  isAdmin = false,
  showToastMsg,
  onRefreshDashboard,
  onJumpToRestock,
}) {
  if (!showNotifModal) return null;

  const activeSupplierPhone =
    supplierList.find((s) => s.aktif && s.telepon)?.telepon || '';

  return (
    <div className="modal-backdrop" onClick={() => setShowNotifModal(false)}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Peringatan Stok</h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {isAdmin && notifikasi.length > 0 && (
              <button
                type="button"
                className="btn-outline-action"
                style={{ padding: '4px 9px', fontSize: 12 }}
                onClick={async () => {
                  try {
                    const res = await fetch('/api/notifikasi', { method: 'DELETE' });
                    if (!res.ok) {
                      const err = await res.json().catch(() => ({}));
                      showToastMsg(err.message || 'Tidak memiliki izin membersihkan peringatan.');
                      return;
                    }
                    showToastMsg('Semua peringatan stok dibersihkan.');
                    onRefreshDashboard();
                  } catch (_) {
                    showToastMsg('Gagal membersihkan peringatan stok.');
                  }
                }}
              >
                Bersihkan semua
              </button>
            )}
            <button
              type="button"
              className="komoditas-close-btn"
              onClick={() => setShowNotifModal(false)}
            >
              <X size={18} />
            </button>
          </div>
        </div>
        <div className="modal-body">
          {notifikasi.length === 0 ? (
            <div className="empty-box">Belum ada peringatan.</div>
          ) : (
            <table className="mini-table">
              <tbody>
                {notifikasi.map((n) => {
                  const waPhone = n.supplier_telepon || activeSupplierPhone;
                  const waMessage = `Halo Mitra Supplier, kami dari *Toko Agen Sembako H. Mulyono* ingin memesan (restock) barang:\n- *${
                    n.nama_barang || n.id_barang
                  }*\n- Catatan Gudang: ${n.pesan}\nMohon info ketersediaan dan pengiriman. Terima kasih.`;
                  const waHref = buildWhatsAppUrl(waPhone, waMessage);

                  return (
                    <tr key={n.id_notif}>
                      <td>
                        <div>{n.pesan}</div>
                        <div className="cell-sub">
                          {new Date(n.waktu_kirim).toLocaleString('id-ID')}
                        </div>
                      </td>
                      <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noreferrer"
                          className="btn-outline-action"
                          style={{
                            padding: '3px 8px',
                            fontSize: 12,
                            marginRight: 6,
                            textDecoration: 'none',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                          title="Pesan restock barang ini via WhatsApp"
                        >
                          <MessageCircle size={12} />
                          <span>WA</span>
                        </a>
                        {n.id_barang && (
                          <button
                            type="button"
                            className="btn-outline-action"
                            style={{ padding: '3px 8px', fontSize: 12, marginRight: 6 }}
                            onClick={() => onJumpToRestock(n.id_barang)}
                          >
                            Isi stok
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            className="btn-outline-action"
                            style={{ padding: '3px 8px', fontSize: 12 }}
                            onClick={async () => {
                              try {
                                const res = await fetch(`/api/notifikasi/${encodeURIComponent(n.id_notif)}`, {
                                  method: 'DELETE',
                                });
                                if (!res.ok) {
                                  const err = await res.json().catch(() => ({}));
                                  showToastMsg(err.message || 'Tidak memiliki izin menandai selesai.');
                                  return;
                                }
                                onRefreshDashboard();
                              } catch (_) {
                                showToastMsg('Gagal menandai peringatan selesai.');
                              }
                            }}
                          >
                            Selesai
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

export function AuditModal({ showAuditModal, setShowAuditModal, logAktivitas = [] }) {
  if (!showAuditModal) return null;

  return (
    <div className="modal-backdrop" onClick={() => setShowAuditModal(false)}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Log Aktivitas</h3>
          <button
            type="button"
            className="komoditas-close-btn"
            onClick={() => setShowAuditModal(false)}
          >
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          {logAktivitas.length === 0 ? (
            <div className="empty-box">Belum ada aktivitas.</div>
          ) : (
            <table className="mini-table">
              <tbody>
                {logAktivitas.map((l) => (
                  <tr key={l.id_log}>
                    <td>
                      <div>{l.aktivitas}</div>
                      <div className="cell-sub">
                        {new Date(l.waktu).toLocaleString('id-ID')}
                        {l.id_pengguna ? ` · ${l.id_pengguna}` : ''}
                      </div>
                    </td>
                    <td>
                      <span
                        className={
                          l.hasil === 'BERHASIL' ? 'pill-aktif' : 'pill-nonaktif'
                        }
                      >
                        {l.hasil}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

export function ConfirmDialogModal({ dialog, onClose }) {
  if (!dialog) return null;

  const handleResolve = (result) => {
    if (typeof dialog.onResolve === 'function') {
      dialog.onResolve(result);
    }
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      style={{ zIndex: 1200 }}
      onClick={() => handleResolve(false)}
    >
      <div
        className="modal-card"
        style={{ maxWidth: 440 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>{dialog.title || (dialog.alertOnly ? 'Perhatian' : 'Konfirmasi')}</h3>
          <button
            type="button"
            className="komoditas-close-btn"
            onClick={() => handleResolve(false)}
            title="Tutup"
          >
            <X size={18} />
          </button>
        </div>
        <div
          className="modal-body"
          style={{
            fontSize: 13.5,
            lineHeight: 1.55,
            color: 'var(--text)',
            whiteSpace: 'pre-line',
          }}
        >
          {dialog.message}
        </div>
        <div className="modal-footer">
          {!dialog.alertOnly && (
            <button
              type="button"
              className="btn-outline-action"
              onClick={() => handleResolve(false)}
            >
              {dialog.cancelLabel || 'Batal'}
            </button>
          )}
          <button
            type="button"
            className={dialog.danger ? 'btn' : 'btn-green-primary'}
            style={
              dialog.danger
                ? { background: 'var(--danger)', borderColor: 'var(--danger)', color: '#fff' }
                : undefined
            }
            onClick={() => handleResolve(true)}
            autoFocus
          >
            {dialog.confirmLabel || (dialog.alertOnly ? 'Mengerti' : 'Ya, Lanjutkan')}
          </button>
        </div>
      </div>
    </div>
  );
}

export function BarcodeLabelModal({ item, onClose, onPopupBlocked }) {
  const [svg, setSvg] = useState('');
  const [copies, setCopies] = useState(4);
  const [loading, setLoading] = useState(false);

  const targetCode = item ? item.kode_barcode || item.id_barang : '';

  useEffect(() => {
    if (!item || !targetCode) return;
    setLoading(true);
    fetch(`/api/barcode-svg/${encodeURIComponent(targetCode)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.svg) setSvg(data.svg);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [item, targetCode]);

  if (!item) return null;

  const handlePrintLabels = () => {
    const win = window.open('', '_blank', 'width=720,height=640');
    if (!win) {
      if (onPopupBlocked) onPopupBlocked();
      return;
    }
    const safeName = escapeHtml(item.nama_barang);
    const safeCode = escapeHtml(targetCode);
    const safeSku = escapeHtml(item.id_barang);
    const safeSatuan = escapeHtml(item.satuan);
    const safeSvg = sanitizeSvgMarkup(svg);
    const cardsHtml = Array.from({ length: Math.max(1, Number(copies) || 1) })
      .map(
        () => `
        <div class="label-box">
          <div class="store">TOKO AGEN SEMBAKO H. MULYONO</div>
          <div class="name">${safeName}</div>
          <div class="barcode-svg">${safeSvg}</div>
          <div class="code">${safeCode}</div>
          <div class="meta">SKU: ${safeSku} &middot; ${escapeHtml(
          formatRupiahNormal(item.harga_jual)
        )} / ${safeSatuan}</div>
        </div>`
      )
      .join('');

    win.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Label Barcode - ${safeName}</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 12px; color: #111; }
    .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
    .label-box {
      border: 1px dashed #333;
      border-radius: 4px;
      padding: 10px;
      text-align: center;
      page-break-inside: avoid;
    }
    .store { font-size: 9px; font-weight: 700; letter-spacing: 0.5px; color: #444; margin-bottom: 3px; }
    .name { font-size: 12px; font-weight: 700; margin-bottom: 6px; }
    .barcode-svg svg { max-width: 210px; height: 56px; }
    .code { font-family: monospace; font-size: 12px; font-weight: 700; margin-top: 2px; }
    .meta { font-size: 10.5px; color: #333; margin-top: 3px; }
  </style>
</head>
<body>
  <div class="grid">${cardsHtml}</div>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`);
    win.document.close();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Cetak Label Barcode</h3>
          <button type="button" className="komoditas-close-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <div
            style={{
              border: '1px dashed var(--border)',
              borderRadius: 4,
              padding: 14,
              textAlign: 'center',
              background: '#fff',
              marginBottom: 12,
            }}
          >
            <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--muted)' }}>
              TOKO AGEN SEMBAKO H. MULYONO
            </div>
            <div style={{ fontSize: 14, fontWeight: 700, margin: '4px 0 8px' }}>
              {item.nama_barang}
            </div>
            {loading ? (
              <div style={{ padding: 16, fontSize: 12, color: 'var(--muted)' }}>
                Membuat barcode...
              </div>
            ) : svg ? (
              <div
                style={{ display: 'flex', justifyContent: 'center', maxHeight: 72 }}
                dangerouslySetInnerHTML={{ __html: sanitizeSvgMarkup(svg) }}
              />
            ) : null}
            <div className="mono" style={{ fontSize: 13, fontWeight: 700, marginTop: 4 }}>
              {targetCode}
            </div>
            <div className="cell-sub" style={{ marginTop: 4 }}>
              SKU: {item.id_barang} &middot; {formatRupiahNormal(item.harga_jual)} / {item.satuan}
            </div>
          </div>

          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">Jumlah stiker yang dicetak</label>
            <div style={{ display: 'flex', gap: 6 }}>
              {[1, 4, 8, 12].map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`satuan-pill-btn ${copies === n ? 'selected' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setCopies(n)}
                >
                  {n} label
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn-outline-action" onClick={onClose}>
            Tutup
          </button>
          <button type="button" className="btn-green-primary" onClick={handlePrintLabels}>
            <Printer size={14} />
            <span style={{ marginLeft: 6 }}>Cetak {copies} Label</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function TransaksiReceiptModal({ trx, onClose, onPopupBlocked }) {
  if (!trx) return null;

  const isKeluar = trx.jenis_transaksi === 'Keluar';
  const hasUnitPrice = isKeluar ? true : trx.harga_beli_satuan !== null && trx.harga_beli_satuan !== undefined;
  const unitPrice = isKeluar
    ? Number(trx.harga_jual_satuan || 0)
    : Number(trx.harga_beli_satuan || 0);
  const totalPrice = Number(trx.jumlah || 0) * unitPrice;
  const tglStr = new Date(trx.tanggal).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const handlePrintReceipt = () => {
    const win = window.open('', '_blank', 'width=640,height=580');
    if (!win) {
      if (onPopupBlocked) onPopupBlocked();
      return;
    }
    const safeTrxId = escapeHtml(trx.id_transaksi);
    const safeJenis = escapeHtml(trx.jenis_transaksi);
    const safeCatatan = escapeHtml(trx.catatan || '-');
    const safeSupplier =
      !isKeluar && trx.nama_supplier && trx.nama_supplier !== '-'
        ? ` (${escapeHtml(trx.nama_supplier)})`
        : '';
    const safePetugas = escapeHtml(trx.nama_petugas || '-');
    const safeBarang = escapeHtml(trx.nama_barang);
    const safeSku = escapeHtml(trx.id_barang);
    const safeSatuan = escapeHtml(trx.satuan || '');
    const safeSignRight =
      !isKeluar && trx.nama_supplier && trx.nama_supplier !== '-'
        ? escapeHtml(trx.nama_supplier)
        : '....................';

    win.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Bukti Transaksi ${safeTrxId}</title>
  <style>
    body { font-family: Arial, sans-serif; padding: 20px; color: #111; max-width: 520px; margin: 0 auto; }
    .head { border-bottom: 2px solid #20372a; padding-bottom: 10px; margin-bottom: 12px; }
    .title { font-size: 16px; font-weight: 700; }
    .sub { font-size: 12px; color: #555; }
    table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 13px; }
    th, td { border-bottom: 1px solid #ddd; padding: 7px 4px; text-align: left; }
    .num { text-align: right; }
    .sign { display: flex; justify-content: space-between; margin-top: 32px; font-size: 12px; text-align: center; }
    .sign div { width: 42%; }
    .line { margin-top: 44px; border-top: 1px solid #333; padding-top: 4px; }
  </style>
</head>
<body>
  <div class="head">
    <div class="title">TOKO AGEN SEMBAKO H. MULYONO</div>
    <div class="sub">Bukti Transaksi Gudang (${isKeluar ? 'BARANG KELUAR' : 'BARANG MASUK'})</div>
  </div>
  <table>
    <tr><td><strong>No. Transaksi</strong></td><td>${safeTrxId}</td></tr>
    <tr><td><strong>Tanggal</strong></td><td>${escapeHtml(tglStr)}</td></tr>
    <tr><td><strong>Jenis / Keterangan</strong></td><td>${safeJenis} &middot; ${safeCatatan}${safeSupplier}</td></tr>
    <tr><td><strong>Petugas Gudang</strong></td><td>${safePetugas}</td></tr>
  </table>
  <table>
    <thead>
      <tr>
        <th>Barang</th>
        <th class="num">Jumlah</th>
        <th class="num">Harga Satuan</th>
        <th class="num">Total</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>${safeBarang}<br/><small>${safeSku}</small></td>
        <td class="num">${Number(trx.jumlah)} ${safeSatuan}</td>
        <td class="num">${hasUnitPrice ? escapeHtml(formatRupiahNormal(unitPrice)) : '-'}</td>
        <td class="num"><strong>${hasUnitPrice ? escapeHtml(formatRupiahNormal(totalPrice)) : '-'}</strong></td>
      </tr>
    </tbody>
  </table>
  <div class="sign">
    <div>Petugas Gudang<div class="line">${escapeHtml(trx.nama_petugas || 'Petugas')}</div></div>
    <div>${isKeluar ? 'Penerima Barang' : 'Supplier / Pengirim'}<div class="line">${safeSignRight}</div></div>
  </div>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`);
    win.document.close();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Bukti Transaksi {trx.id_transaksi}</h3>
          <button type="button" className="komoditas-close-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body" style={{ fontSize: 13.5 }}>
          <table className="mini-table">
            <tbody>
              <tr>
                <td>No. Transaksi</td>
                <td className="mono">{trx.id_transaksi}</td>
              </tr>
              <tr>
                <td>Tanggal</td>
                <td>{tglStr}</td>
              </tr>
              <tr>
                <td>Jenis</td>
                <td>
                  <span className={isKeluar ? 'pill-nonaktif' : 'pill-aktif'}>
                    {trx.jenis_transaksi}
                  </span>
                </td>
              </tr>
              <tr>
                <td>Keterangan</td>
                <td>
                  {trx.catatan || '-'}
                  {!isKeluar && trx.nama_supplier && trx.nama_supplier !== '-'
                    ? ` · ${trx.nama_supplier}`
                    : ''}
                </td>
              </tr>
              <tr>
                <td>Barang</td>
                <td>
                  {trx.nama_barang} ({trx.id_barang})
                </td>
              </tr>
              <tr>
                <td>Jumlah</td>
                <td>
                  {Number(trx.jumlah)} {trx.satuan || ''}
                </td>
              </tr>
              <tr>
                <td>Harga Satuan</td>
                <td>{hasUnitPrice ? formatRupiahNormal(unitPrice) : '-'}</td>
              </tr>
              <tr>
                <td>
                  <strong>Total Nilai</strong>
                </td>
                <td>
                  <strong>{hasUnitPrice ? formatRupiahNormal(totalPrice) : '-'}</strong>
                </td>
              </tr>
              <tr>
                <td>Petugas</td>
                <td>{trx.nama_petugas || '-'}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn-outline-action" onClick={onClose}>
            Tutup
          </button>
          <button type="button" className="btn-green-primary" onClick={handlePrintReceipt}>
            <Printer size={14} />
            <span style={{ marginLeft: 6 }}>Cetak Bukti / Faktur</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function ProfileModal({
  showProfileModal,
  setShowProfileModal,
  currentUser,
  onProfileUpdated,
  showToastMsg,
  showUiAlert,
}) {
  const [nama, setNama] = useState('');
  const [noWhatsapp, setNoWhatsapp] = useState('');
  const [passwordLama, setPasswordLama] = useState('');
  const [passwordBaru, setPasswordBaru] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (showProfileModal && currentUser) {
      setNama(currentUser.nama || '');
      setNoWhatsapp(currentUser.no_whatsapp || '');
      setPasswordLama('');
      setPasswordBaru('');
    }
  }, [showProfileModal, currentUser]);

  if (!showProfileModal) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nama,
          no_whatsapp: noWhatsapp,
          password_lama: passwordLama,
          password_baru: passwordBaru,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showUiAlert(data.message || 'Gagal memperbarui profil.', 'Gagal Menyimpan Profil');
        return;
      }
      onProfileUpdated(data.user, data.token);
      setShowProfileModal(false);
      showToastMsg(data.message || 'Profil berhasil diperbarui.');
    } catch (_) {
      showUiAlert('Gagal terhubung ke server.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => setShowProfileModal(false)}>
      <div className="modal-card" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Profil &amp; Kata Sandi Saya</h3>
          <button
            type="button"
            className="komoditas-close-btn"
            onClick={() => setShowProfileModal(false)}
          >
            <X size={18} />
          </button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label className="form-label">Username &amp; Peran</label>
              <input
                type="text"
                className="modal-input"
                value={`@${currentUser?.username || ''} — ${
                  currentUser?.jabatan_label ||
                  (currentUser?.peran === 'ADMIN' ? 'Administrator' : 'Pegawai Gudang')
                }`}
                disabled
                style={{ background: '#f3f4f2', color: 'var(--muted)' }}
              />
            </div>
            <div className="form-group">
              <label className="form-label">Nama lengkap</label>
              <input
                type="text"
                className="modal-input"
                value={nama}
                onChange={(e) => setNama(e.target.value)}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label">No. WhatsApp</label>
              <input
                type="text"
                className="modal-input"
                value={noWhatsapp}
                onChange={(e) => setNoWhatsapp(e.target.value)}
                placeholder="08xxxxxxxxxx"
              />
            </div>
            <div className="komoditas-section-divider" />
            <div className="form-group">
              <label className="form-label">
                Kata sandi lama (isi hanya jika ingin ganti sandi)
              </label>
              <input
                type="password"
                className="modal-input"
                value={passwordLama}
                onChange={(e) => setPasswordLama(e.target.value)}
                placeholder="Kosongkan jika tidak ganti kata sandi"
              />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Kata sandi baru</label>
              <input
                type="password"
                className="modal-input"
                value={passwordBaru}
                onChange={(e) => setPasswordBaru(e.target.value)}
                placeholder="Minimal 8 karakter"
                minLength={passwordBaru ? 8 : undefined}
                required={Boolean(passwordLama)}
              />
            </div>
          </div>
          <div className="modal-footer">
            <button
              type="button"
              className="btn-outline-action"
              onClick={() => setShowProfileModal(false)}
            >
              Batal
            </button>
            <button type="submit" className="btn-green-primary" disabled={saving}>
              <Save size={14} />
              <span style={{ marginLeft: 6 }}>Simpan Profil</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
