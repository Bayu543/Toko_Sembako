export function formatRP(num) {
  const n = Number(num) || 0;
  return 'Rp ' + n.toLocaleString('id-ID');
}

export function formatRupiahNormal(num) {
  const n = Number(num) || 0;
  return 'Rp ' + n.toLocaleString('id-ID');
}

export function formatRibuanTitik(val) {
  const raw = String(val ?? '').replace(/\D/g, '');
  if (!raw) return '';
  return Number(raw).toLocaleString('id-ID');
}

export function cleanLokasi(val) {
  return val && val !== '-' ? val : '';
}

export function buildWhatsAppUrl(rawPhone, text = '') {
  let digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.startsWith('0')) {
    digits = '62' + digits.slice(1);
  } else if (digits.startsWith('8')) {
    digits = '62' + digits;
  }
  const encodedText = encodeURIComponent(text || '');
  if (!digits) {
    return `https://api.whatsapp.com/send?text=${encodedText}`;
  }
  return `https://wa.me/${digits}${encodedText ? `?text=${encodedText}` : ''}`;
}

export function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeSvgMarkup(svgStr) {
  const raw = String(svgStr || '').trim();
  if (!raw.startsWith('<svg')) return '';
  return raw
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

export function csvCell(val) {
  const raw = String(val ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export const SATUAN_OPTIONS = [
  'Karung',
  'Dus/Karton',
  'Kilogram',
  'Pcs',
  'Renceng',
  'Sak',
  'Peti Kayu',
  'Bal',
];
