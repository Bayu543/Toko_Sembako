import express from 'express';
import cors from 'cors';
import mysql from 'mysql2/promise';
import crypto from 'crypto';
import https from 'https';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn, execSync } from 'child_process';
import {
  prepareZXingModule as prepareZXingWriter,
  writeBarcode,
} from 'zxing-wasm/writer';

// Muat konfigurasi dari file .env secara otomatis
function loadDotEnv() {
  const envPath = path.resolve('.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}
loadDotEnv();

const writerWasmPath = path.resolve(
  'node_modules/zxing-wasm/dist/writer/zxing_writer.wasm'
);
try {
  if (fs.existsSync(writerWasmPath)) {
    prepareZXingWriter({
      overrides: { wasmBinary: fs.readFileSync(writerWasmPath) },
    });
  }
} catch (_) {}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', process.env.VERCEL ? 1 : false);
const PORT = Number(process.env.PORT || 3001);
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 3443);
const IS_PROD = Boolean(process.env.VERCEL || process.env.NODE_ENV === 'production');
const AUTH_SECRET = (() => {
  const fromEnv = (process.env.AUTH_SECRET || '').trim();
  if (fromEnv) return fromEnv;
  if (IS_PROD) {
    throw new Error('AUTH_SECRET wajib disetel pada environment produksi.');
  }
  console.warn(
    '⚠️ AUTH_SECRET tidak ditemukan di .env lokal — menggunakan kunci sementara per-proses.'
  );
  return crypto.randomBytes(32).toString('hex');
})();

const ALLOWED_CORS_ORIGINS = new Set(
  [
    'https://toko-sembako-one.vercel.app',
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '',
    ...(process.env.CORS_ORIGINS || '').split(','),
  ]
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean)
);

function isAllowedCorsOrigin(origin) {
  if (!origin) return true; // same-origin, Postman, curl, server-to-server
  const clean = origin.trim().replace(/\/$/, '');
  if (ALLOWED_CORS_ORIGINS.has(clean)) return true;
  try {
    const { protocol, hostname } = new URL(clean);
    if (protocol !== 'http:' && protocol !== 'https:') return false;
    if (hostname === 'localhost' || hostname === '127.0.0.1') return true;
    // Izinkan jaringan LAN privat hanya di luar produksi untuk jembatan scanner HP lokal
    if (
      !IS_PROD &&
      /^(192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)$/.test(hostname)
    ) {
      return true;
    }
  } catch (_) {}
  return false;
}

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});
app.use(
  cors({
    origin(origin, callback) {
      if (isAllowedCorsOrigin(origin)) return callback(null, true);
      return callback(null, false);
    },
  })
);
app.use(express.json({ limit: '4mb' }));

// Konfigurasi Koneksi MySQL / TiDB Cloud dari Environment (.env / Vercel Env)
function buildDbConfig() {
  const host = (process.env.DB_HOST || '127.0.0.1').trim();
  const port = Number(process.env.DB_PORT || 3306);
  const useSsl =
    process.env.DB_SSL === 'true' ||
    process.env.DB_SSL === '1' ||
    /tidbcloud\.com|aivencloud\.com|psdb\.cloud|planetscale/i.test(host) ||
    port === 4000;

  return {
    host,
    port,
    user: (process.env.DB_USER || 'root').trim(),
    password: process.env.DB_PASSWORD || '',
    database: (process.env.DB_NAME || 'db_toko_sembako').trim(),
    multipleStatements: false,
    connectTimeout: 8000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
    ...(useSsl
      ? {
          ssl: {
            minVersion: 'TLSv1.2',
            rejectUnauthorized: true,
          },
        }
      : {}),
  };
}

let dbConfig = buildDbConfig();
let pool;
let dbInitPromise = null;

function isTransientConnError(err) {
  const code = String(err?.code || '');
  const msg = String(err?.message || '');
  return (
    code === 'PROTOCOL_CONNECTION_LOST' ||
    code === 'ECONNRESET' ||
    code === 'EPIPE' ||
    code === 'ETIMEDOUT' ||
    /Connection lost|closed state|read ECONNRESET/i.test(msg)
  );
}

async function safeRollback(conn) {
  if (!conn) return;
  try {
    await conn.rollback();
  } catch (_) {}
}

function roundQty(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function parseStrictNonNegative(val) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') {
    return null;
  }
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

function formatWibYmd(dateObj = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(dateObj);
  const y = parts.find((p) => p.type === 'year')?.value || '2026';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}${m}${d}`;
}

function generateLogId() {
  return `LOG-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function sendServerError(res, err, fallbackMessage = 'Terjadi kesalahan internal pada server.', extra = {}) {
  const code = err?.code || '';
  const errno = err?.errno;
  console.error('[API ERROR]', code || errno || '', err?.message || err);

  if (code === 'ER_NO_REFERENCED_ROW_2' || errno === 1452) {
    return res.status(400).json({ ...extra, message: 'Data referensi yang dipilih tidak ditemukan.' });
  }
  if (code === 'ER_ROW_IS_REFERENCED_2' || errno === 1451) {
    return res.status(409).json({ ...extra, message: 'Data masih dirujuk oleh transaksi atau catatan lain.' });
  }
  if (code === 'ER_DUP_ENTRY' || errno === 1062) {
    return res.status(409).json({ ...extra, message: 'Data yang dimasukkan sudah terdaftar.' });
  }
  if (code === 'ER_DATA_TOO_LONG' || errno === 1406) {
    return res.status(400).json({ ...extra, message: 'Panjang data melebihi batas yang diizinkan.' });
  }
  if (code === 'ER_TRUNCATED_WRONG_VALUE' || errno === 1292 || errno === 1366) {
    return res.status(400).json({ ...extra, message: 'Format nilai data tidak valid.' });
  }
  return res.status(500).json({ ...extra, message: fallbackMessage });
}

function isValidFotoKemasan(value) {
  if (value === undefined || value === null || value === '') return true;
  if (typeof value !== 'string') return false;
  const clean = value.trim();
  if (!clean) return true;
  if (clean.length > 500000) return false;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\r\n]+$/i.test(clean)) {
    return true;
  }
  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch (_) {
    return false;
  }
}

function createResilientPool(cfg) {
  const rawPool = mysql.createPool({
    ...cfg,
    waitForConnections: true,
    connectionLimit: process.env.VERCEL ? 6 : 12,
    maxIdle: process.env.VERCEL ? 2 : 6,
    idleTimeout: 45000,
    queueLimit: 0,
  });

  const origQuery = rawPool.query.bind(rawPool);
  rawPool.query = async (...args) => {
    try {
      return await origQuery(...args);
    } catch (err) {
      if (isTransientConnError(err)) {
        return await origQuery(...args);
      }
      throw err;
    }
  };
  return rawPool;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ============================================================================
// KEAMANAN PASSWORD (SCRYPT HASH), SANITASI USER, & TOKEN SESI (HMAC-SHA256)
// ============================================================================
function hashPassword(plainPassword) {
  const plain = String(plainPassword || '');
  if (plain.startsWith('scrypt$')) return plain;
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(plainPassword, storedHash) {
  if (!plainPassword || !storedHash) return false;
  const plain = String(plainPassword);
  const stored = String(storedHash);
  if (stored.startsWith('scrypt$')) {
    const parts = stored.split('$');
    if (parts.length !== 3) return false;
    const [, salt, keyHex] = parts;
    try {
      const derived = crypto.scryptSync(plain, salt, 64);
      const keyBuf = Buffer.from(keyHex, 'hex');
      if (derived.length !== keyBuf.length) return false;
      return crypto.timingSafeEqual(derived, keyBuf);
    } catch (_) {
      return false;
    }
  }
  return false;
}

function sanitizeUserRow(u) {
  if (!u) return null;
  const { kata_sandi_hash, token_version, ...safeUser } = u;
  return {
    ...safeUser,
    aktif: Boolean(u.aktif),
  };
}

// NFR-03: Data harga beli hanya boleh diakses oleh akun Admin
function sanitizeBarangForRole(row, peran) {
  if (!row || peran === 'ADMIN') return row;
  const { harga_beli, ...safeRow } = row;
  return { ...safeRow, harga_beli: null };
}

function sanitizeTransaksiForRole(row, peran) {
  if (!row || peran === 'ADMIN') return row;
  const { harga_beli_satuan, ...safeRow } = row;
  return { ...safeRow, harga_beli_satuan: null };
}

function createAuthToken(user, remember = true) {
  const ttlMs = remember ? 7 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000;
  const payload = {
    sub: user.id_pengguna,
    username: user.username,
    peran: user.peran,
    tv: Number(user.token_version || 1),
    iat: Date.now(),
    exp: Date.now() + ttlMs,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', AUTH_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

function createSseTicket(user) {
  const payload = {
    sub: user.id_pengguna,
    peran: user.peran,
    purpose: 'sse',
    iat: Date.now(),
    exp: Date.now() + 60 * 1000,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', AUTH_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifyAuthToken(token, { expectedPurpose = null } = {}) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payloadB64, sig] = token.split('.');
  if (!payloadB64 || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', AUTH_SECRET)
    .update(payloadB64)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Date.now()) return null;
    if (expectedPurpose) {
      if (payload.purpose !== expectedPurpose) return null;
    } else if (payload.purpose) {
      return null;
    }
    return payload;
  } catch (_) {
    return null;
  }
}

function extractTokenFromReq(req, { allowTicketQuery = false } = {}) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return { token: authHeader.slice(7).trim(), isTicket: false };
  }
  if (allowTicketQuery && req.query && typeof req.query.ticket === 'string') {
    return { token: req.query.ticket.trim(), isTicket: true };
  }
  return { token: '', isTicket: false };
}

// Cache singkat profil user aktif di lokal saja (dinonaktifkan di serverless agar perubahan status/peran langsung berlaku merata)
const authUserCache = new Map();
const AUTH_USER_CACHE_TTL_MS = process.env.VERCEL ? 0 : 5000;

// Daftar pencabutan token saat logout (hash SHA-256 + persistensi MySQL agar lintas instance serverless)
const revokedTokenHashes = new Map();

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function revokeAuthToken(token, expMs) {
  if (!token) return;
  const hash = hashToken(token);
  const now = Date.now();
  const safeExp = Number(expMs) || now + 24 * 60 * 60 * 1000;
  for (const [k, exp] of revokedTokenHashes.entries()) {
    if (exp <= now) revokedTokenHashes.delete(k);
  }
  revokedTokenHashes.set(hash, safeExp);
  try {
    await pool.query(
      `INSERT IGNORE INTO revoked_tokens (token_hash, expires_at) VALUES (?, ?)`,
      [hash, new Date(safeExp)]
    );
    await pool.query(`DELETE FROM revoked_tokens WHERE expires_at <= NOW()`);
  } catch (_) {}
}

async function isTokenRevoked(token) {
  if (!token) return false;
  const hash = hashToken(token);
  const exp = revokedTokenHashes.get(hash);
  if (exp) {
    if (exp <= Date.now()) {
      revokedTokenHashes.delete(hash);
    } else {
      return true;
    }
  }
  try {
    const [rows] = await pool.query(
      `SELECT expires_at FROM revoked_tokens WHERE token_hash = ? AND expires_at > NOW() LIMIT 1`,
      [hash]
    );
    if (rows.length > 0) {
      const dbExp = new Date(rows[0].expires_at).getTime();
      revokedTokenHashes.set(hash, dbExp || Date.now() + 60 * 60 * 1000);
      return true;
    }
  } catch (_) {}
  return false;
}

function invalidateAuthUserCache(userId = null) {
  if (userId) {
    authUserCache.delete(String(userId));
  } else {
    authUserCache.clear();
  }
}

async function requireAuth(req, res, next) {
  try {
    const allowTicketQuery = Boolean(req.allowSseTicketQuery);
    const { token, isTicket } = extractTokenFromReq(req, { allowTicketQuery });
    const payload = verifyAuthToken(token, {
      expectedPurpose: isTicket ? 'sse' : null,
    });
    if (!payload || !payload.sub || (!isTicket && (await isTokenRevoked(token)))) {
      return res.status(401).json({
        success: false,
        message: 'Sesi login tidak ditemukan atau sudah berakhir. Silakan masuk kembali.',
      });
    }
    req.authToken = token;
    req.authPayload = payload;

    const cacheKey = String(payload.sub);
    if (AUTH_USER_CACHE_TTL_MS > 0) {
      const cached = authUserCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        if (!isTicket && payload.tv !== undefined && Number(payload.tv) !== cached.tokenVersion) {
          authUserCache.delete(cacheKey);
          return res.status(401).json({
            success: false,
            message: 'Sesi login sudah tidak berlaku (kata sandi/status akun berubah). Silakan masuk kembali.',
          });
        }
        req.user = cached.user;
        return next();
      }
    }

    const [rows] = await pool.query(
      `SELECT id_pengguna, nama, username, peran, jabatan_label, no_whatsapp, aktif, terakhir_aktif, token_version
       FROM pengguna
       WHERE id_pengguna = ?
       LIMIT 1`,
      [payload.sub]
    );
    const user = rows[0];
    if (!user || !user.aktif) {
      authUserCache.delete(cacheKey);
      return res.status(401).json({
        success: false,
        message: 'Akun tidak aktif atau tidak ditemukan. Silakan masuk kembali.',
      });
    }
    const dbTokenVersion = Number(user.token_version || 1);
    if (!isTicket && Number(payload.tv || 1) !== dbTokenVersion) {
      authUserCache.delete(cacheKey);
      return res.status(401).json({
        success: false,
        message: 'Sesi login sudah tidak berlaku (kata sandi/status akun berubah). Silakan masuk kembali.',
      });
    }
    const safeUser = sanitizeUserRow(user);
    if (AUTH_USER_CACHE_TTL_MS > 0) {
      authUserCache.set(cacheKey, {
        user: safeUser,
        tokenVersion: dbTokenVersion,
        expiresAt: Date.now() + AUTH_USER_CACHE_TTL_MS,
      });
    }
    req.user = safeUser;
    next();
  } catch (err) {
    return sendServerError(res, err, 'Terjadi kesalahan internal pada server.', { success: false });
  }
}

async function requireAdmin(req, res, next) {
  await requireAuth(req, res, () => {
    if (!req.user || req.user.peran !== 'ADMIN') {
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak. Fitur ini hanya dapat diakses oleh Administrator.',
      });
    }
    next();
  });
}

// ============================================================================
// PROTEKSI PAIRING TOKEN JEMBATAN SCANNER HP & RATE LIMITER LOGIN (BRUTE-FORCE)
// ============================================================================
let bridgePairingKey = (
  process.env.BRIDGE_PAIRING_KEY || crypto.randomBytes(3).toString('hex')
).toUpperCase();

function extractBridgePairFromReq(req) {
  const fromHeader = req.headers['x-bridge-pair'];
  const fromQuery = req.query?.pair;
  const fromBody = req.body?.pair;
  return String(fromHeader || fromQuery || fromBody || '')
    .trim()
    .toUpperCase();
}

function isValidBridgePair(candidate) {
  if (!candidate || !bridgePairingKey) return false;
  const a = Buffer.from(String(candidate).toUpperCase());
  const b = Buffer.from(String(bridgePairingKey).toUpperCase());
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// Rate limiter per-IP untuk endpoint sensitif (pairing scanner HP & identifikasi barcode eksternal)
function createIpRateLimiter({ max = 30, windowMs = 60 * 1000, message = 'Terlalu banyak permintaan. Coba lagi sebentar.' }) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const ip = getClientIp(req);
    const prev = hits.get(ip);
    if (!prev || now - prev.windowStart > windowMs) {
      hits.set(ip, { count: 1, windowStart: now });
      return next();
    }
    prev.count += 1;
    if (prev.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((prev.windowStart + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        success: false,
        retryAfterSec,
        message,
      });
    }
    next();
  };
}

const barcodeIdentifyRateLimiter = createIpRateLimiter({
  max: 30,
  windowMs: 60 * 1000,
  message: 'Terlalu banyak permintaan identifikasi barcode. Tunggu 1 menit sebelum mencoba lagi.',
});

const bridgeRateLimiter = createIpRateLimiter({
  max: 40,
  windowMs: 60 * 1000,
  message: 'Terlalu banyak permintaan jembatan scanner. Tunggu sebentar sebelum mencoba lagi.',
});

const pairFailureTracker = new Map();
const MAX_PAIR_FAILS = 10;
const PAIR_WINDOW_MS = 5 * 60 * 1000;
const PAIR_LOCK_MS = 5 * 60 * 1000;

async function requireAuthOrBridgePair(req, res, next) {
  const allowTicketQuery = req.path === '/api/scanner-bridge/stream';
  const { token, isTicket } = extractTokenFromReq(req, { allowTicketQuery });
  if (token && verifyAuthToken(token, { expectedPurpose: isTicket ? 'sse' : null })) {
    req.allowSseTicketQuery = allowTicketQuery;
    return requireAuth(req, res, next);
  }

  const ip = getClientIp(req);
  const now = Date.now();
  const failEntry = pairFailureTracker.get(ip);
  if (failEntry && failEntry.lockedUntil && failEntry.lockedUntil > now) {
    const retryAfterSec = Math.ceil((failEntry.lockedUntil - now) / 1000);
    return res.status(429).json({
      success: false,
      recognized: false,
      retryAfterSec,
      message: `Terlalu banyak percobaan Kode Pairing salah. Coba lagi dalam ${retryAfterSec} detik.`,
    });
  }

  const pairCandidate = extractBridgePairFromReq(req);
  if (isValidBridgePair(pairCandidate)) {
    pairFailureTracker.delete(ip);
    req.bridgePaired = true;
    return next();
  }

  if (pairCandidate) {
    if (!failEntry || now - failEntry.firstAttemptAt > PAIR_WINDOW_MS) {
      pairFailureTracker.set(ip, { count: 1, firstAttemptAt: now, lockedUntil: 0 });
    } else {
      failEntry.count += 1;
      if (failEntry.count >= MAX_PAIR_FAILS) {
        failEntry.lockedUntil = now + PAIR_LOCK_MS;
      }
      pairFailureTracker.set(ip, failEntry);
    }
  }

  return res.status(401).json({
    success: false,
    recognized: false,
    message:
      'Akses ditolak. Kode Pairing Scanner HP tidak cocok atau sesi login tidak ditemukan. Scan ulang QR Code di laptop atau masukkan Kode Pairing 6 karakter.',
  });
}

const loginAttemptTracker = new Map();
const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 5 * 60 * 1000; // 5 menit
const LOGIN_LOCK_MS = 3 * 60 * 1000; // Kunci 3 menit setelah 5x gagal

function getClientIp(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

async function checkLoginRateLimit(ip, identifier) {
  const now = Date.now();
  const key = `${ip}::${String(identifier || '').toLowerCase()}`.slice(0, 160);
  try {
    const [rows] = await pool.query(
      `SELECT attempt_count, window_start, locked_until FROM auth_rate_limit WHERE rate_key = ? LIMIT 1`,
      [key]
    );
    if (rows.length > 0) {
      const row = rows[0];
      const lockedMs = row.locked_until ? new Date(row.locked_until).getTime() : 0;
      if (lockedMs && lockedMs > now) {
        return { locked: true, key, retryAfterSec: Math.ceil((lockedMs - now) / 1000) };
      }
      const winMs = row.window_start ? new Date(row.window_start).getTime() : 0;
      if (now - winMs > LOGIN_WINDOW_MS) {
        await pool.query(`DELETE FROM auth_rate_limit WHERE rate_key = ?`, [key]);
        return { locked: false, key, remainingAttempts: MAX_LOGIN_ATTEMPTS };
      }
      return {
        locked: false,
        key,
        remainingAttempts: Math.max(0, MAX_LOGIN_ATTEMPTS - Number(row.attempt_count || 0)),
      };
    }
    return { locked: false, key, remainingAttempts: MAX_LOGIN_ATTEMPTS };
  } catch (_) {
    const entry = loginAttemptTracker.get(key);
    if (!entry) return { locked: false, key, remainingAttempts: MAX_LOGIN_ATTEMPTS };
    if (entry.lockedUntil && entry.lockedUntil > now) {
      return { locked: true, key, retryAfterSec: Math.ceil((entry.lockedUntil - now) / 1000) };
    }
    if (now - entry.firstAttemptAt > LOGIN_WINDOW_MS) {
      loginAttemptTracker.delete(key);
      return { locked: false, key, remainingAttempts: MAX_LOGIN_ATTEMPTS };
    }
    return {
      locked: false,
      key,
      remainingAttempts: Math.max(0, MAX_LOGIN_ATTEMPTS - entry.count),
    };
  }
}

async function recordFailedLoginAttempt(key) {
  const now = Date.now();
  try {
    const [rows] = await pool.query(
      `SELECT attempt_count, window_start FROM auth_rate_limit WHERE rate_key = ? LIMIT 1`,
      [key]
    );
    if (rows.length === 0 || now - new Date(rows[0].window_start).getTime() > LOGIN_WINDOW_MS) {
      await pool.query(
        `REPLACE INTO auth_rate_limit (rate_key, attempt_count, window_start, locked_until)
         VALUES (?, 1, ?, NULL)`,
        [key, new Date(now)]
      );
      return { locked: false, count: 1, remainingAttempts: MAX_LOGIN_ATTEMPTS - 1 };
    }
    const nextCount = Number(rows[0].attempt_count || 0) + 1;
    if (nextCount >= MAX_LOGIN_ATTEMPTS) {
      const lockUntil = new Date(now + LOGIN_LOCK_MS);
      await pool.query(
        `UPDATE auth_rate_limit SET attempt_count = ?, locked_until = ? WHERE rate_key = ?`,
        [nextCount, lockUntil, key]
      );
      return {
        locked: true,
        count: nextCount,
        remainingAttempts: 0,
        retryAfterSec: Math.ceil(LOGIN_LOCK_MS / 1000),
      };
    }
    await pool.query(
      `UPDATE auth_rate_limit SET attempt_count = ? WHERE rate_key = ?`,
      [nextCount, key]
    );
    return {
      locked: false,
      count: nextCount,
      remainingAttempts: MAX_LOGIN_ATTEMPTS - nextCount,
    };
  } catch (_) {
    const prev = loginAttemptTracker.get(key);
    if (!prev || now - prev.firstAttemptAt > LOGIN_WINDOW_MS) {
      const next = { count: 1, firstAttemptAt: now, lockedUntil: 0 };
      loginAttemptTracker.set(key, next);
      return { locked: false, count: 1, remainingAttempts: MAX_LOGIN_ATTEMPTS - 1 };
    }
    prev.count += 1;
    if (prev.count >= MAX_LOGIN_ATTEMPTS) {
      prev.lockedUntil = now + LOGIN_LOCK_MS;
      loginAttemptTracker.set(key, prev);
      return {
        locked: true,
        count: prev.count,
        remainingAttempts: 0,
        retryAfterSec: Math.ceil(LOGIN_LOCK_MS / 1000),
      };
    }
    loginAttemptTracker.set(key, prev);
    return {
      locked: false,
      count: prev.count,
      remainingAttempts: MAX_LOGIN_ATTEMPTS - prev.count,
    };
  }
}

async function clearLoginRateLimit(key) {
  loginAttemptTracker.delete(key);
  try {
    await pool.query(`DELETE FROM auth_rate_limit WHERE rate_key = ?`, [key]);
  } catch (_) {}
}

async function migratePlainTextPasswords() {
  try {
    const [users] = await pool.query(`SELECT id_pengguna, kata_sandi_hash FROM pengguna`);
    let migrated = 0;
    for (const u of users) {
      const stored = String(u.kata_sandi_hash || '');
      if (stored && !stored.startsWith('scrypt$')) {
        const hashed = hashPassword(stored);
        await pool.query(`UPDATE pengguna SET kata_sandi_hash = ? WHERE id_pengguna = ?`, [
          hashed,
          u.id_pengguna,
        ]);
        migrated++;
      }
    }
    if (migrated > 0) {
      console.log(`🔒 Otomatis mengenkripsi (scrypt) ${migrated} kata sandi pengguna di database.`);
    }
  } catch (err) {
    console.error('⚠️ Gagal migrasi hash password:', err.message);
  }
}

// ============================================================================
// HELPER INTEGRITAS DATABASE: ID ANTI-BENTROK, RELASI SUPPLIER, & DEDUPLIKASI NOTIFIKASI
// ============================================================================
async function generateNextSequentialId(connOrPool, table, idColumn, prefix, padLen = 3) {
  const [rows] = await connOrPool.query(
    `SELECT ${idColumn} AS id FROM ${table} WHERE ${idColumn} LIKE ?`,
    [`${prefix}-%`]
  );
  const existingSet = new Set();
  let maxNum = 0;
  const re = new RegExp(`^${prefix}-(\\d+)$`, 'i');
  for (const r of rows) {
    const idStr = String(r.id || '').toUpperCase();
    existingSet.add(idStr);
    const m = idStr.match(re);
    if (m) {
      const num = parseInt(m[1], 10);
      if (!Number.isNaN(num) && num > maxNum) maxNum = num;
    }
  }
  let nextNum = maxNum + 1;
  while (true) {
    const candidate = `${prefix}-${String(nextNum).padStart(padLen, '0')}`;
    if (!existingSet.has(candidate.toUpperCase())) {
      const [chk] = await connOrPool.query(
        `SELECT ${idColumn} FROM ${table} WHERE ${idColumn} = ? LIMIT 1`,
        [candidate]
      );
      if (chk.length === 0) return candidate;
    }
    nextNum++;
  }
}

async function generateUniqueTransaksiId(connOrPool, prefix, dateObj = new Date()) {
  const ymd = formatWibYmd(dateObj);
  for (let attempt = 0; attempt < 25; attempt++) {
    const randSuffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const candidate = `${prefix}-${ymd}-${randSuffix}`;
    const [chk] = await connOrPool.query(
      `SELECT id_transaksi FROM transaksi WHERE id_transaksi = ? LIMIT 1`,
      [candidate]
    );
    if (chk.length === 0) return candidate;
  }
  return `${prefix}-${ymd}-${Date.now().toString(36).slice(-5).toUpperCase()}`;
}

async function resolveSupplierForBarangMasuk(connOrPool, rawSupplierInput) {
  const clean = String(rawSupplierInput || '').trim();
  if (!clean || clean === '-') {
    return { id_supplier: null, nama_supplier: clean || '-' };
  }
  const [rows] = await connOrPool.query(
    `SELECT id_supplier, nama_perusahaan
     FROM supplier
     WHERE id_supplier = ? OR LOWER(TRIM(nama_perusahaan)) = LOWER(?)
     LIMIT 1`,
    [clean, clean]
  );
  if (rows.length > 0) {
    return {
      id_supplier: rows[0].id_supplier,
      nama_supplier: rows[0].nama_perusahaan,
    };
  }
  return { id_supplier: null, nama_supplier: clean };
}

async function syncSupplierPasokanCount(connOrPool, id_supplier = null, { recalcExact = false } = {}) {
  try {
    // Sinkronkan id_supplier yang sebelumnya NULL tetapi nama_supplier cocok dengan nama_perusahaan
    await connOrPool.query(`
      UPDATE barang_masuk bm
      JOIN supplier s ON LOWER(TRIM(bm.nama_supplier)) = LOWER(TRIM(s.nama_perusahaan))
      SET bm.id_supplier = s.id_supplier
      WHERE bm.id_supplier IS NULL
    `);

    const whereClause = id_supplier ? `WHERE s.id_supplier = ?` : ``;
    const params = id_supplier ? [id_supplier] : [];
    const countExpr = `(
      SELECT COUNT(DISTINCT dt.id_barang)
      FROM barang_masuk bm
      JOIN detail_transaksi dt ON bm.id_transaksi = dt.id_transaksi
      WHERE bm.id_supplier = s.id_supplier
         OR LOWER(TRIM(bm.nama_supplier)) = LOWER(TRIM(s.nama_perusahaan))
    )`;
    await connOrPool.query(
      `
      UPDATE supplier s
      SET s.pasokan = ${recalcExact ? countExpr : `GREATEST(s.pasokan, ${countExpr})`}
      ${whereClause}
    `,
      params
    );
  } catch (_) {}
}

async function syncLowStockNotification(
  connOrPool,
  { id_barang, nama_barang, stok, stok_minimal, satuan, validUserId }
) {
  const curStok = Number(stok);
  const minStok = Number(stok_minimal);

  // Bila stok sudah di atas batas minimum, hapus peringatan stok menipis untuk barang ini
  if (curStok > minStok) {
    await connOrPool.query(`DELETE FROM notifikasi WHERE id_barang = ?`, [id_barang]);
    return null;
  }

  const statusLevel = curStok <= minStok / 2 ? 'Krisis' : 'Menipis';
  const pesanWA = `Stok ${nama_barang} (${id_barang}) tinggal ${curStok} ${satuan} (minimum ${minStok} ${satuan}).`;

  const [existing] = await connOrPool.query(
    `SELECT id_notif FROM notifikasi WHERE id_barang = ? ORDER BY waktu_kirim DESC`,
    [id_barang]
  );

  if (existing.length > 0) {
    const keepId = existing[0].id_notif;
    await connOrPool.query(
      `UPDATE notifikasi
       SET jenis = ?, pesan = ?, waktu_kirim = NOW(), status_kirim = 'Peringatan Stok Aktif'
       WHERE id_notif = ?`,
      [statusLevel, pesanWA, keepId]
    );
    if (existing.length > 1) {
      await connOrPool.query(
        `DELETE FROM notifikasi WHERE id_barang = ? AND id_notif <> ?`,
        [id_barang, keepId]
      );
    }
    return {
      id_notif: keepId,
      status: statusLevel,
      pesan: pesanWA,
    };
  }

  let adminId = validUserId;
  if (!adminId) {
    const [uRows] = await connOrPool.query(`SELECT id_pengguna FROM pengguna LIMIT 1`);
    adminId = uRows[0]?.id_pengguna || null;
  }
  if (!adminId) return null;

  const notifId = `NTF-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 89)}`;
  await connOrPool.query(
    `INSERT INTO notifikasi (id_notif, id_barang, id_admin, jenis, pesan, waktu_kirim, status_kirim)
     VALUES (?, ?, ?, ?, ?, NOW(), 'Peringatan Stok Aktif')`,
    [notifId, id_barang, adminId, statusLevel, pesanWA]
  );
  return {
    id_notif: notifId,
    status: statusLevel,
    pesan: pesanWA,
  };
}

async function ensureSchemaMigrations() {
  try {
    // Hanya jalankan ALTER TABLE bila kolom belum sesuai (menghindari MDL lock saat cold start)
    const [colRows] = await pool.query(`SHOW COLUMNS FROM barang_keluar LIKE 'jenis_keluar'`);
    const colType = String(colRows[0]?.Type || '');
    if (colRows.length > 0 && !colType.includes('Penyesuaian')) {
      await pool.query(`
        ALTER TABLE barang_keluar
        MODIFY COLUMN jenis_keluar ENUM('Terjual','Rusak','Pajangan','Penyesuaian') NOT NULL DEFAULT 'Terjual'
      `);
    }
    const [fotoColRows] = await pool.query(`SHOW COLUMNS FROM barang LIKE 'foto_kemasan'`);
    const fotoColType = String(fotoColRows[0]?.Type || '').toLowerCase();
    if (fotoColRows.length > 0 && !fotoColType.includes('text')) {
      await pool.query(
        `ALTER TABLE barang MODIFY COLUMN foto_kemasan MEDIUMTEXT COLLATE utf8mb4_unicode_ci`
      );
    }
    const [tvColRows] = await pool.query(`SHOW COLUMNS FROM pengguna LIKE 'token_version'`);
    if (tvColRows.length === 0) {
      await pool.query(
        `ALTER TABLE pengguna ADD COLUMN token_version INT NOT NULL DEFAULT 1 AFTER aktif`
      );
    }
    await pool.query(`
      CREATE TABLE IF NOT EXISTS revoked_tokens (
        token_hash VARCHAR(64) COLLATE utf8mb4_unicode_ci PRIMARY KEY,
        expires_at DATETIME NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS auth_rate_limit (
        rate_key VARCHAR(160) COLLATE utf8mb4_unicode_ci PRIMARY KEY,
        attempt_count INT NOT NULL DEFAULT 0,
        window_start DATETIME NOT NULL,
        locked_until DATETIME DEFAULT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  } catch (_) {}
}

async function runDataCleanup() {
  try {
    await pool.query(`
      DELETE n FROM notifikasi n
      JOIN barang b ON n.id_barang = b.id_barang
      WHERE b.stok > b.stok_minimal
    `);
    const [allNotifs] = await pool.query(
      `SELECT id_notif, id_barang FROM notifikasi ORDER BY waktu_kirim DESC`
    );
    const seenBarang = new Set();
    for (const n of allNotifs) {
      if (seenBarang.has(n.id_barang)) {
        await pool.query(`DELETE FROM notifikasi WHERE id_notif = ?`, [n.id_notif]);
      } else {
        seenBarang.add(n.id_barang);
      }
    }
    await syncSupplierPasokanCount(pool);
  } catch (_) {}
}

async function ensureSchemaIntegrityAndCleanup() {
  await ensureSchemaMigrations();
  await runDataCleanup();
}

// Otomatis jalankan MySQL Laragon bila belum hidup di Windows lokal (mencegah ECONNREFUSED 127.0.0.1:3306)
async function ensureLaragonMySQLRunning() {
  if (process.platform !== 'win32') {
    return false;
  }
  const mysqldPath =
    process.env.LARAGON_MYSQLD_PATH ||
    'C:\\laragon\\bin\\mysql\\mysql-8.4.3-winx64\\bin\\mysqld.exe';
  const myIniPath =
    process.env.LARAGON_MYINI_PATH ||
    'C:\\laragon\\bin\\mysql\\mysql-8.4.3-winx64\\my.ini';

  if (fs.existsSync(mysqldPath)) {
    console.log('🔄 Menyalakan service MySQL Laragon secara otomatis...');
    const args = fs.existsSync(myIniPath) ? [`--defaults-file=${myIniPath}`] : [];
    const child = spawn(mysqldPath, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();

    for (let attempt = 1; attempt <= 10; attempt++) {
      await sleep(1000);
      try {
        const testConn = await mysql.createConnection({
          host: dbConfig.host,
          port: dbConfig.port,
          user: dbConfig.user,
          password: dbConfig.password,
        });
        await testConn.end();
        return true;
      } catch (_) {}
    }
  }
  return false;
}

async function ensureTablesAndDefaultAdmin() {
  const tableDdls = [
    `CREATE TABLE IF NOT EXISTS kategori (
      id_kategori VARCHAR(20) COLLATE utf8mb4_unicode_ci PRIMARY KEY,
      nama_kategori VARCHAR(100) COLLATE utf8mb4_unicode_ci NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

    `CREATE TABLE IF NOT EXISTS pengguna (
      id_pengguna VARCHAR(30) COLLATE utf8mb4_unicode_ci PRIMARY KEY,
      nama VARCHAR(120) COLLATE utf8mb4_unicode_ci NOT NULL,
      username VARCHAR(80) COLLATE utf8mb4_unicode_ci NOT NULL UNIQUE,
      kata_sandi_hash VARCHAR(255) COLLATE utf8mb4_unicode_ci NOT NULL,
      peran ENUM('ADMIN','STAF_GUDANG') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'STAF_GUDANG',
      jabatan_label VARCHAR(80) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'Pegawai Gudang',
      no_whatsapp VARCHAR(30) COLLATE utf8mb4_unicode_ci DEFAULT '',
      aktif TINYINT(1) NOT NULL DEFAULT 1,
      token_version INT NOT NULL DEFAULT 1,
      terakhir_aktif VARCHAR(80) COLLATE utf8mb4_unicode_ci DEFAULT 'Baru terdaftar',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

    `CREATE TABLE IF NOT EXISTS supplier (
      id_supplier VARCHAR(30) COLLATE utf8mb4_unicode_ci PRIMARY KEY,
      nama_perusahaan VARCHAR(150) COLLATE utf8mb4_unicode_ci NOT NULL,
      kontak_pic VARCHAR(120) COLLATE utf8mb4_unicode_ci NOT NULL,
      telepon VARCHAR(50) COLLATE utf8mb4_unicode_ci DEFAULT '',
      kota VARCHAR(100) COLLATE utf8mb4_unicode_ci DEFAULT '',
      pasokan INT NOT NULL DEFAULT 0,
      aktif TINYINT(1) NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

    `CREATE TABLE IF NOT EXISTS barang (
      id_barang VARCHAR(30) COLLATE utf8mb4_unicode_ci PRIMARY KEY,
      kode_barcode VARCHAR(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
      nama_barang VARCHAR(160) COLLATE utf8mb4_unicode_ci NOT NULL,
      id_kategori VARCHAR(20) COLLATE utf8mb4_unicode_ci NOT NULL,
      satuan VARCHAR(50) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'Karung',
      lokasi_penyimpanan VARCHAR(120) COLLATE utf8mb4_unicode_ci DEFAULT '',
      harga_beli DECIMAL(15,2) NOT NULL DEFAULT 0,
      harga_jual DECIMAL(15,2) NOT NULL DEFAULT 0,
      stok DECIMAL(15,2) NOT NULL DEFAULT 0,
      stok_minimal DECIMAL(15,2) NOT NULL DEFAULT 5,
      foto_kemasan MEDIUMTEXT COLLATE utf8mb4_unicode_ci,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT fk_barang_kategori FOREIGN KEY (id_kategori) REFERENCES kategori(id_kategori) ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

    `CREATE TABLE IF NOT EXISTS transaksi (
      id_transaksi VARCHAR(40) COLLATE utf8mb4_unicode_ci PRIMARY KEY,
      tanggal DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      jenis_transaksi ENUM('Masuk','Keluar') COLLATE utf8mb4_unicode_ci NOT NULL,
      catatan VARCHAR(255) COLLATE utf8mb4_unicode_ci DEFAULT '',
      id_pengguna VARCHAR(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
      nama_petugas VARCHAR(100) COLLATE utf8mb4_unicode_ci DEFAULT 'Petugas'
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

    `CREATE TABLE IF NOT EXISTS barang_masuk (
      id_transaksi VARCHAR(40) COLLATE utf8mb4_unicode_ci PRIMARY KEY,
      id_supplier VARCHAR(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
      nama_supplier VARCHAR(150) COLLATE utf8mb4_unicode_ci DEFAULT '-',
      CONSTRAINT fk_bm_transaksi FOREIGN KEY (id_transaksi) REFERENCES transaksi(id_transaksi) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

    `CREATE TABLE IF NOT EXISTS barang_keluar (
      id_transaksi VARCHAR(40) COLLATE utf8mb4_unicode_ci PRIMARY KEY,
      jenis_keluar ENUM('Terjual','Rusak','Pajangan','Penyesuaian') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'Terjual',
      CONSTRAINT fk_bk_transaksi FOREIGN KEY (id_transaksi) REFERENCES transaksi(id_transaksi) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

    `CREATE TABLE IF NOT EXISTS detail_transaksi (
      id_detail INT AUTO_INCREMENT PRIMARY KEY,
      id_transaksi VARCHAR(40) COLLATE utf8mb4_unicode_ci NOT NULL,
      id_barang VARCHAR(30) COLLATE utf8mb4_unicode_ci NOT NULL,
      jumlah DECIMAL(15,2) NOT NULL,
      harga_beli_satuan DECIMAL(15,2) NOT NULL DEFAULT 0,
      harga_jual_satuan DECIMAL(15,2) NOT NULL DEFAULT 0,
      CONSTRAINT fk_dt_transaksi FOREIGN KEY (id_transaksi) REFERENCES transaksi(id_transaksi) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

    `CREATE TABLE IF NOT EXISTS notifikasi (
      id_notif VARCHAR(40) COLLATE utf8mb4_unicode_ci PRIMARY KEY,
      id_barang VARCHAR(30) COLLATE utf8mb4_unicode_ci NOT NULL,
      id_admin VARCHAR(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
      jenis VARCHAR(60) COLLATE utf8mb4_unicode_ci DEFAULT 'Menipis',
      pesan TEXT COLLATE utf8mb4_unicode_ci,
      waktu_kirim DATETIME DEFAULT CURRENT_TIMESTAMP,
      status_kirim VARCHAR(60) COLLATE utf8mb4_unicode_ci DEFAULT 'Peringatan Stok Aktif'
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

    `CREATE TABLE IF NOT EXISTS log_aktivitas (
      id_log VARCHAR(40) COLLATE utf8mb4_unicode_ci PRIMARY KEY,
      id_pengguna VARCHAR(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
      waktu DATETIME DEFAULT CURRENT_TIMESTAMP,
      aktivitas TEXT COLLATE utf8mb4_unicode_ci,
      hasil VARCHAR(50) COLLATE utf8mb4_unicode_ci DEFAULT 'BERHASIL'
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

    `CREATE TABLE IF NOT EXISTS revoked_tokens (
      token_hash VARCHAR(64) COLLATE utf8mb4_unicode_ci PRIMARY KEY,
      expires_at DATETIME NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

    `CREATE TABLE IF NOT EXISTS auth_rate_limit (
      rate_key VARCHAR(160) COLLATE utf8mb4_unicode_ci PRIMARY KEY,
      attempt_count INT NOT NULL DEFAULT 0,
      window_start DATETIME NOT NULL,
      locked_until DATETIME DEFAULT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  ];

  const conn = await pool.getConnection();
  try {
    await conn.query(`SET FOREIGN_KEY_CHECKS = 0`);

    for (const ddl of tableDdls) {
      try {
        await conn.query(ddl);
      } catch (ddlErr) {
        if (/foreign key constraint|incompatible/i.test(ddlErr.message || '')) {
          // Lepas FK yang tidak kompatibel dari import SQL lama lalu ulangi pembuatan tabel tanpa constraint FK
          const fkDropStatements = [
            `ALTER TABLE log_aktivitas DROP FOREIGN KEY fk_log_pengguna`,
            `ALTER TABLE notifikasi DROP FOREIGN KEY fk_notif_admin`,
            `ALTER TABLE notifikasi DROP FOREIGN KEY fk_notif_barang`,
            `ALTER TABLE transaksi DROP FOREIGN KEY fk_transaksi_pengguna`,
            `ALTER TABLE barang_masuk DROP FOREIGN KEY fk_bm_supplier`,
            `ALTER TABLE barang_masuk DROP FOREIGN KEY fk_bm_transaksi`,
            `ALTER TABLE barang_keluar DROP FOREIGN KEY fk_bk_transaksi`,
            `ALTER TABLE detail_transaksi DROP FOREIGN KEY fk_dt_barang`,
            `ALTER TABLE detail_transaksi DROP FOREIGN KEY fk_dt_transaksi`,
            `ALTER TABLE barang DROP FOREIGN KEY fk_barang_kategori`,
          ];
          for (const dropSql of fkDropStatements) {
            try {
              await conn.query(dropSql);
            } catch (_) {}
          }
          const ddlWithoutFk = ddl.replace(/,\s*CONSTRAINT\s+\w+\s+FOREIGN KEY[^,\n)]+/gi, '');
          await conn.query(ddlWithoutFk);
        } else {
          throw ddlErr;
        }
      }
    }
  } finally {
    try {
      await conn.query(`SET FOREIGN_KEY_CHECKS = 1`);
    } catch (_) {}
    conn.release();
  }

  const [katCount] = await pool.query(`SELECT COUNT(*) AS cnt FROM kategori`);
  if (Number(katCount[0]?.cnt || 0) === 0) {
    await pool.query(`
      INSERT IGNORE INTO kategori (id_kategori, nama_kategori) VALUES
      ('KAT-01', 'Sembako Utama (Beras, Minyak, Gula)'),
      ('KAT-02', 'Minuman, Air Mineral & Susu'),
      ('KAT-03', 'Makanan Kemasan & Mie Instan'),
      ('KAT-04', 'Kebutuhan Rumah Tangga')
    `);
  }

  const [userCount] = await pool.query(`SELECT COUNT(*) AS cnt FROM pengguna`);
  if (Number(userCount[0]?.cnt || 0) === 0) {
    const defaultAdminHash = hashPassword(process.env.DEFAULT_ADMIN_PASSWORD || 'admin123');
    await pool.query(
      `INSERT IGNORE INTO pengguna (id_pengguna, nama, username, kata_sandi_hash, peran, jabatan_label, no_whatsapp, aktif, terakhir_aktif)
       VALUES ('ADM-01', 'H. Mulyono', 'mulyono', ?, 'ADMIN', 'Pemilik / Administrator', '081234567890', 1, 'Akun Utama')`,
      [defaultAdminHash]
    );
  }
}

async function initDatabase() {
  dbConfig = buildDbConfig();
  try {
    if (!pool) {
      pool = createResilientPool(dbConfig);
    }

    // Fast-path: Cek dalam 1 query ringan apakah database & tabel utama sudah siap (memangkas cold-start dari 22 query menjadi 1 query!)
    let needsFullSetup = false;
    try {
      const [uCheck] = await pool.query(`SELECT COUNT(*) AS cnt FROM pengguna`);
      if (Number(uCheck[0]?.cnt || 0) === 0) {
        needsFullSetup = true;
      }
    } catch (fastErr) {
      if (fastErr.code === 'ECONNREFUSED' && !process.env.VERCEL) {
        const started = await ensureLaragonMySQLRunning();
        if (!started) throw fastErr;
        pool = createResilientPool(dbConfig);
        needsFullSetup = true;
      } else if (
        fastErr.code === 'ER_BAD_DB_ERROR' ||
        fastErr.errno === 1049 ||
        /Unknown database/i.test(fastErr.message || '')
      ) {
        const { database, ...rootConfig } = dbConfig;
        const rootConn = await mysql.createConnection(rootConfig);
        await rootConn.query(
          `CREATE DATABASE IF NOT EXISTS \`${dbConfig.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
        );
        await rootConn.end();
        pool = createResilientPool(dbConfig);
        needsFullSetup = true;
      } else if (
        fastErr.code === 'ER_NO_SUCH_TABLE' ||
        fastErr.errno === 1146 ||
        /doesn't exist/i.test(fastErr.message || '')
      ) {
        needsFullSetup = true;
      } else {
        throw fastErr;
      }
    }

    if (needsFullSetup) {
      await ensureTablesAndDefaultAdmin();
      await migratePlainTextPasswords();
      await ensureSchemaIntegrityAndCleanup();
    } else if (process.env.VERCEL) {
      // Pada cold start serverless, jalankan hanya migrasi skema ringan (tanpa cleanup berat)
      await ensureSchemaMigrations();
    } else {
      // Di server lokal, jalankan migrasi & pemeliharaan di latar belakang tanpa memblokir request pertama
      await ensureSchemaMigrations();
      setTimeout(() => {
        migratePlainTextPasswords()
          .then(() => runDataCleanup())
          .catch(() => {});
      }, 500);
    }

    console.log(
      `✅ Terhubung langsung ke Database MySQL (${dbConfig.host}:${dbConfig.port} / ${dbConfig.database})`
    );
  } catch (error) {
    console.error('❌ Gagal terhubung ke MySQL:', error.message);
    throw error;
  }
}

function ensureDbReady() {
  if (!dbInitPromise) {
    dbInitPromise = initDatabase().catch((err) => {
      dbInitPromise = null;
      throw err;
    });
  }
  return dbInitPromise;
}

app.use('/api', async (req, res, next) => {
  try {
    await ensureDbReady();
    next();
  } catch (err) {
    console.error('[DB INIT ERROR]', err?.code || '', err?.message || err);
    res.status(500).json({
      success: false,
      message: 'Gagal terhubung ke database. Silakan coba lagi beberapa saat.',
    });
  }
});

// Endpoint Health-Check untuk verifikasi kesiapan peluncuran & pemantauan produksi
app.get('/api/health', async (req, res) => {
  const startedAt = Date.now();
  try {
    await pool.query('SELECT 1 AS ok');
    res.json({
      status: 'ok',
      database: 'connected',
      latencyMs: Date.now() - startedAt,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[HEALTH ERROR]', err?.code || '', err?.message || err);
    res.status(503).json({
      status: 'degraded',
      database: 'disconnected',
      message: 'Koneksi database belum tersedia.',
      timestamp: new Date().toISOString(),
    });
  }
});

// ============================================================================
// 1. AUTENTIKASI & LOG AKTIVITAS REAL DARI MYSQL (UC-01, UC-06, FR-01, NFR-03)
// ============================================================================
app.post('/api/auth/login', async (req, res) => {
  try {
    const { identifier, password, portalType, rememberSession = true } = req.body;
    const cleanId = (identifier || '').trim().replace(/^@/, '');

    if (!cleanId || !password) {
      return res.status(400).json({
        success: false,
        message: 'Username dan kata sandi wajib diisi.',
      });
    }

    const clientIp = getClientIp(req);
    const rateCheck = await checkLoginRateLimit(clientIp, cleanId);
    if (rateCheck.locked) {
      return res.status(429).json({
        success: false,
        retryAfterSec: rateCheck.retryAfterSec,
        message: `Terlalu banyak percobaan login gagal (${MAX_LOGIN_ATTEMPTS}x). Silakan tunggu ${rateCheck.retryAfterSec} detik sebelum mencoba kembali.`,
      });
    }

    const [rows] = await pool.query(
      `SELECT * FROM pengguna 
       WHERE LOWER(username) = LOWER(?) 
          OR LOWER(id_pengguna) = LOWER(?) 
          OR no_whatsapp = ?
       LIMIT 1`,
      [cleanId, cleanId, cleanId]
    );

    const user = rows[0] || null;
    const logId = generateLogId();
    const nowTime = new Date();
    const jamMenit = nowTime.toTimeString().slice(0, 5).replace(':', '.');

    if (!user || !verifyPassword(password, user.kata_sandi_hash)) {
      const failState = await recordFailedLoginAttempt(rateCheck.key);
      try {
        await pool.query(
          `INSERT IGNORE INTO log_aktivitas (id_log, id_pengguna, waktu, aktivitas, hasil)
           VALUES (?, ?, NOW(), ?, ?)`,
          [
            logId,
            user ? user.id_pengguna : null,
            `Percobaan masuk gagal (${cleanId}) pada ${portalType || 'Portal Sistem'} [percobaan ${failState.count}/${MAX_LOGIN_ATTEMPTS}]`,
            failState.locked ? 'DIKUNCI (RATE LIMIT)' : 'GAGAL',
          ]
        );
      } catch (_) {}

      if (failState.locked) {
        return res.status(429).json({
          success: false,
          retryAfterSec: failState.retryAfterSec,
          message: `Anda telah gagal login ${MAX_LOGIN_ATTEMPTS} kali berturut-turut. Demi keamanan, akses login dikunci sementara selama ${Math.ceil(
            failState.retryAfterSec / 60
          )} menit (${failState.retryAfterSec} detik).`,
        });
      }

      return res.status(401).json({
        success: false,
        remainingAttempts: failState.remainingAttempts,
        message: `Username atau kata sandi salah. (Sisa percobaan: ${failState.remainingAttempts}x)`,
      });
    }

    await clearLoginRateLimit(rateCheck.key);

    if (!user.aktif) {
      try {
        await pool.query(
          `INSERT IGNORE INTO log_aktivitas (id_log, id_pengguna, waktu, aktivitas, hasil)
           VALUES (?, ?, NOW(), ?, 'DITOLAK (NONAKTIF)')`,
          [logId, user.id_pengguna, `Percobaan masuk akun nonaktif (@${user.username})`]
        );
      } catch (_) {}
      return res.status(403).json({
        success: false,
        message: 'Akun ini sedang dinonaktifkan. Hubungi admin.',
      });
    }

    // Validasi kesesuaian tab login ("Portal Admin" vs "Shift Pegawai") dengan peran akun
    if (portalType === 'Portal Admin' && user.peran !== 'ADMIN') {
      try {
        await pool.query(
          `INSERT IGNORE INTO log_aktivitas (id_log, id_pengguna, waktu, aktivitas, hasil)
           VALUES (?, ?, NOW(), ?, 'DITOLAK (ROLE)')`,
          [
            logId,
            user.id_pengguna,
            `Pegawai (@${user.username}) mencoba masuk lewat tab Portal Admin`,
          ]
        );
      } catch (_) {}
      return res.status(403).json({
        success: false,
        message: `Akun @${user.username} adalah Pegawai Gudang. Silakan pilih tab "Pegawai" untuk masuk.`,
      });
    }

    if (portalType === 'Shift Pegawai' && user.peran !== 'STAF_GUDANG') {
      try {
        await pool.query(
          `INSERT IGNORE INTO log_aktivitas (id_log, id_pengguna, waktu, aktivitas, hasil)
           VALUES (?, ?, NOW(), ?, 'DITOLAK (ROLE)')`,
          [
            logId,
            user.id_pengguna,
            `Administrator (@${user.username}) mencoba masuk lewat tab Shift Pegawai`,
          ]
        );
      } catch (_) {}
      return res.status(403).json({
        success: false,
        message: `Akun @${user.username} adalah Administrator. Silakan pilih tab "Admin" untuk masuk.`,
      });
    }

    const terakhirAktifStr = `Hari ini, ${jamMenit}`;
    const safeUser = sanitizeUserRow({
      ...user,
      terakhir_aktif: terakhirAktifStr,
    });

    if (AUTH_USER_CACHE_TTL_MS > 0) {
      authUserCache.set(String(user.id_pengguna), {
        user: safeUser,
        tokenVersion: Number(user.token_version || 1),
        expiresAt: Date.now() + AUTH_USER_CACHE_TTL_MS,
      });
    }

    // Jalankan update terakhir_aktif & log_aktivitas secara paralel (1 roundtrip, bukan 2 sekuensial)
    try {
      await Promise.all([
        pool.query(`UPDATE pengguna SET terakhir_aktif = ? WHERE id_pengguna = ?`, [
          terakhirAktifStr,
          user.id_pengguna,
        ]),
        pool.query(
          `INSERT IGNORE INTO log_aktivitas (id_log, id_pengguna, waktu, aktivitas, hasil)
           VALUES (?, ?, NOW(), ?, 'BERHASIL')`,
          [
            logId,
            user.id_pengguna,
            `Masuk ke ${user.peran === 'ADMIN' ? 'Portal Admin' : 'Terminal Shift Pegawai'} (${user.nama})`,
          ]
        ),
      ]);
    } catch (_) {}

    const token = createAuthToken(user, Boolean(rememberSession));

    res.json({
      success: true,
      token,
      user: safeUser,
    });
  } catch (err) {
    sendServerError(res, err, 'Terjadi kesalahan internal pada server.', { success: false });
  }
});

app.get('/api/auth/me', requireAuth, async (req, res) => {
  res.json({
    success: true,
    user: req.user,
  });
});

// Fitur Ubah Profil & Kata Sandi Sendiri (Untuk Pegawai Gudang maupun Admin)
app.put('/api/auth/profile', requireAuth, async (req, res) => {
  try {
    const userId = req.user.id_pengguna;
    const { nama, no_whatsapp = '', password_lama = '', password_baru = '' } = req.body;

    if (!nama || !nama.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Nama lengkap tidak boleh kosong.',
      });
    }

    const [rows] = await pool.query(
      `SELECT * FROM pengguna WHERE id_pengguna = ? LIMIT 1`,
      [userId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Akun tidak ditemukan.' });
    }
    const currentDbUser = rows[0];

    const cleanWa = String(no_whatsapp || '').trim();
    if (cleanWa) {
      const [waDup] = await pool.query(
        `SELECT id_pengguna FROM pengguna WHERE no_whatsapp = ? AND id_pengguna <> ? LIMIT 1`,
        [cleanWa, userId]
      );
      if (waDup.length > 0) {
        return res.status(409).json({
          success: false,
          message: 'Nomor WhatsApp sudah digunakan oleh akun lain.',
        });
      }
    }

    let nextPasswordHash = '';
    if (password_baru !== undefined && password_baru !== null && String(password_baru).length > 0) {
      const trimmedNew = String(password_baru).trim();
      if (!trimmedNew) {
        return res.status(400).json({
          success: false,
          message: 'Kata sandi baru tidak boleh hanya berisi spasi.',
        });
      }
      if (trimmedNew.length < 8) {
        return res.status(400).json({
          success: false,
          message: 'Kata sandi baru minimal 8 karakter.',
        });
      }
      if (!password_lama || !verifyPassword(password_lama, currentDbUser.kata_sandi_hash)) {
        return res.status(400).json({
          success: false,
          message: 'Kata sandi lama tidak sesuai.',
        });
      }
      nextPasswordHash = hashPassword(trimmedNew);
    } else if (password_lama) {
      return res.status(400).json({
        success: false,
        message: 'Kata sandi baru wajib diisi jika ingin mengganti kata sandi.',
      });
    }

    await pool.query(
      `UPDATE pengguna
       SET nama = ?, no_whatsapp = ?
       ${nextPasswordHash ? ', kata_sandi_hash = ?, token_version = token_version + 1' : ''}
       WHERE id_pengguna = ?`,
      nextPasswordHash
        ? [nama.trim(), cleanWa, nextPasswordHash, userId]
        : [nama.trim(), cleanWa, userId]
    );

    if (nextPasswordHash) {
      await revokeAuthToken(req.authToken, req.authPayload?.exp);
    }

    const logId = generateLogId();
    await pool.query(
      `INSERT IGNORE INTO log_aktivitas (id_log, id_pengguna, waktu, aktivitas, hasil)
       VALUES (?, ?, NOW(), ?, 'BERHASIL')`,
      [
        logId,
        userId,
        `Memperbarui profil akun (@${currentDbUser.username})${
          nextPasswordHash ? ' & mengganti kata sandi (seluruh sesi lama dicabut)' : ''
        }`,
      ]
    );

    const [updatedRows] = await pool.query(
      `SELECT * FROM pengguna WHERE id_pengguna = ? LIMIT 1`,
      [userId]
    );
    invalidateAuthUserCache(userId);
    const updatedUserRow = updatedRows[0];
    const newToken = nextPasswordHash ? createAuthToken(updatedUserRow, true) : undefined;

    res.json({
      success: true,
      message: nextPasswordHash
        ? 'Profil dan kata sandi Anda berhasil diperbarui. Sesi lama pada perangkat lain telah dicabut.'
        : 'Profil Anda berhasil diperbarui.',
      user: sanitizeUserRow(updatedUserRow),
      ...(newToken ? { token: newToken } : {}),
    });
  } catch (err) {
    sendServerError(res, err, 'Terjadi kesalahan internal pada server.', { success: false });
  }
});

app.post('/api/auth/logout', requireAuth, async (req, res) => {
  await revokeAuthToken(req.authToken, req.authPayload?.exp);
  try {
    const logId = generateLogId();
    await pool.query(
      `INSERT IGNORE INTO log_aktivitas (id_log, id_pengguna, waktu, aktivitas, hasil)
       VALUES (?, ?, NOW(), ?, 'BERHASIL')`,
      [logId, req.user.id_pengguna, `Keluar dari sistem (${req.user.nama})`]
    );
  } catch (_) {}
  res.json({ success: true });
});

// ============================================================================
// 2. MASTER BARANG & KATEGORI (UC-04, UC-05, UC-07, FR-02, FR-08)
// ============================================================================
app.get('/api/kategori', requireAuth, async (req, res) => {
  try {
    const [rows] = await pool.query(`SELECT * FROM kategori ORDER BY id_kategori ASC`);
    res.json(rows);
  } catch (err) {
    sendServerError(res, err);
  }
});

app.post('/api/kategori', requireAdmin, async (req, res) => {
  try {
    const { nama_kategori } = req.body;
    if (!nama_kategori || !nama_kategori.trim()) {
      return res.status(400).json({ message: 'Nama kategori wajib diisi.' });
    }
    const cleanName = nama_kategori.trim();
    const [dupName] = await pool.query(
      `SELECT id_kategori, nama_kategori FROM kategori WHERE LOWER(TRIM(nama_kategori)) = LOWER(?) LIMIT 1`,
      [cleanName]
    );
    if (dupName.length > 0) {
      return res.status(409).json({
        message: `Kategori "${dupName[0].nama_kategori}" (${dupName[0].id_kategori}) sudah ada.`,
      });
    }
    const id_kategori = await generateNextSequentialId(pool, 'kategori', 'id_kategori', 'KAT', 2);
    await pool.query(`INSERT INTO kategori (id_kategori, nama_kategori) VALUES (?, ?)`, [
      id_kategori,
      cleanName,
    ]);
    res.status(201).json({ id_kategori, nama_kategori: cleanName });
  } catch (err) {
    sendServerError(res, err);
  }
});

app.put('/api/kategori/:id', requireAdmin, async (req, res) => {
  try {
    const id_kategori = decodeURIComponent(req.params.id);
    const { nama_kategori } = req.body;
    if (!nama_kategori || !nama_kategori.trim()) {
      return res.status(400).json({ message: 'Nama kategori wajib diisi.' });
    }
    const cleanName = nama_kategori.trim();
    const [dup] = await pool.query(
      `SELECT id_kategori, nama_kategori FROM kategori
       WHERE LOWER(TRIM(nama_kategori)) = LOWER(?) AND id_kategori <> ?
       LIMIT 1`,
      [cleanName, id_kategori]
    );
    if (dup.length > 0) {
      return res.status(409).json({
        message: `Nama kategori "${cleanName}" sudah digunakan oleh ${dup[0].id_kategori}.`,
      });
    }
    const [updRes] = await pool.query(`UPDATE kategori SET nama_kategori = ? WHERE id_kategori = ?`, [
      cleanName,
      id_kategori,
    ]);
    if (!updRes.affectedRows) {
      return res.status(404).json({ message: 'Kategori tidak ditemukan.' });
    }
    res.json({
      id_kategori,
      nama_kategori: cleanName,
      message: `Kategori ${id_kategori} berhasil diubah menjadi "${cleanName}".`,
    });
  } catch (err) {
    sendServerError(res, err);
  }
});

app.delete('/api/kategori/:id', requireAdmin, async (req, res) => {
  try {
    const id_kategori = decodeURIComponent(req.params.id);
    const [used] = await pool.query(
      `SELECT COUNT(*) AS cnt FROM barang WHERE id_kategori = ?`,
      [id_kategori]
    );
    const countUsed = Number(used[0]?.cnt || 0);
    if (countUsed > 0) {
      return res.status(409).json({
        message: `Kategori ${id_kategori} sedang dipakai oleh ${countUsed} barang. Pindahkan kategori barang tersebut terlebih dahulu sebelum menghapus kategori ini.`,
      });
    }
    const [allKat] = await pool.query(`SELECT COUNT(*) AS cnt FROM kategori`);
    if (Number(allKat[0]?.cnt || 0) <= 1) {
      return res.status(400).json({
        message: 'Tidak dapat menghapus satu-satunya kategori di sistem.',
      });
    }
    const [delRes] = await pool.query(`DELETE FROM kategori WHERE id_kategori = ?`, [id_kategori]);
    if (!delRes.affectedRows) {
      return res.status(404).json({ message: 'Kategori tidak ditemukan.' });
    }
    res.json({ message: `Kategori ${id_kategori} berhasil dihapus.` });
  } catch (err) {
    sendServerError(res, err);
  }
});

//Tabel Pola 11-Modul Standar ISO/IEC 15417 Code-128 (0..106)
const CODE128_PATTERNS = [
  '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
  '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
  '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
  '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
  '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
  '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
  '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
  '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
  '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
  '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
  '114131','311141','411131','211412','211214','211232','2331112',
];

function generateCode128BSvg(rawText) {
  const clean = String(rawText || '')
    .trim()
    .replace(/[^\x20-\x7E]/g, '');
  if (!clean) return '';

  const codes = [104]; // Start Code B
  let checksum = 104;
  for (let i = 0; i < clean.length; i++) {
    const val = clean.charCodeAt(i) - 32;
    codes.push(val);
    checksum += val * (i + 1);
  }
  codes.push(checksum % 103);
  codes.push(106); // Stop

  const quietModules = 10;
  let totalModules = quietModules * 2;
  for (const c of codes) {
    const pat = CODE128_PATTERNS[c];
    for (let i = 0; i < pat.length; i++) totalModules += Number(pat[i]);
  }

  const moduleW = 2;
  const height = 64;
  const svgW = totalModules * moduleW;
  let x = quietModules * moduleW;
  const rects = [];

  for (const c of codes) {
    const pat = CODE128_PATTERNS[c];
    for (let i = 0; i < pat.length; i++) {
      const w = Number(pat[i]) * moduleW;
      if (i % 2 === 0) {
        rects.push(`<rect x="${x}" y="4" width="${w}" height="${height - 8}" fill="#000000" />`);
      }
      x += w;
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${height}" width="100%" height="${height}"><rect width="100%" height="100%" fill="#ffffff" />${rects.join('')}</svg>`;
}

// Generator SVG Label Barcode (EAN-13 / Code-128) untuk Cetak Stiker Karung & Kemasan
app.get('/api/barcode-svg/:code', requireAuth, async (req, res) => {
  try {
    const rawCode = decodeURIComponent(req.params.code || '').trim();
    if (!rawCode) {
      return res.status(400).json({ success: false, message: 'Kode barcode/SKU kosong.' });
    }
    let svg = '';
    try {
      const result = await writeBarcode(rawCode, {
        format: 'Code128',
        width: 260,
        height: 64,
        withQuietZones: true,
      });
      svg = result?.svg || '';
    } catch (_) {}

    if (!svg || !svg.includes('<svg')) {
      svg = generateCode128BSvg(rawCode);
    }

    res.json({
      success: Boolean(svg),
      code: rawCode,
      svg,
    });
  } catch (err) {
    sendServerError(res, err, 'Terjadi kesalahan internal pada server.', { success: false });
  }
});

// Backup Database Lengkap (.json) untuk Admin Sebelum/Sesudah Pindah Hosting
app.get('/api/backup', requireAdmin, async (req, res) => {
  try {
    const [
      [kategori],
      [supplier],
      [barang],
      [transaksi],
      [barang_masuk],
      [barang_keluar],
      [detail_transaksi],
      [pengguna],
    ] = await Promise.all([
      pool.query(`SELECT * FROM kategori ORDER BY id_kategori ASC`),
      pool.query(`SELECT * FROM supplier ORDER BY id_supplier ASC`),
      pool.query(`SELECT * FROM barang ORDER BY id_barang ASC`),
      pool.query(`SELECT * FROM transaksi ORDER BY tanggal DESC`),
      pool.query(`SELECT * FROM barang_masuk`),
      pool.query(`SELECT * FROM barang_keluar`),
      pool.query(`SELECT * FROM detail_transaksi ORDER BY id_detail ASC`),
      pool.query(
        `SELECT id_pengguna, nama, username, peran, jabatan_label, no_whatsapp, aktif, terakhir_aktif, created_at FROM pengguna`
      ),
    ]);

    res.json({
      success: true,
      app: 'Toko Agen Sembako H. Mulyono - WMS Backup',
      exportedAt: new Date().toISOString(),
      exportedBy: req.user?.username || 'admin',
      counts: {
        kategori: kategori.length,
        supplier: supplier.length,
        barang: barang.length,
        transaksi: transaksi.length,
        detail_transaksi: detail_transaksi.length,
        pengguna: pengguna.length,
      },
      data: {
        kategori,
        supplier,
        barang,
        transaksi,
        barang_masuk,
        barang_keluar,
        detail_transaksi,
        pengguna: pengguna.map(sanitizeUserRow),
      },
    });
  } catch (err) {
    sendServerError(res, err, 'Terjadi kesalahan internal pada server.', { success: false });
  }
});

app.get('/api/barang', requireAuth, async (req, res) => {
  try {
    const { search = '', kategori = '' } = req.query;
    let sql = `
      SELECT b.*, k.nama_kategori
      FROM barang b
      LEFT JOIN kategori k ON b.id_kategori = k.id_kategori
      WHERE 1=1
    `;
    const params = [];

    if (search.trim()) {
      sql += ` AND (b.id_barang LIKE ? OR b.nama_barang LIKE ? OR b.kode_barcode LIKE ?)`;
      const q = `%${search.trim()}%`;
      params.push(q, q, q);
    }

    if (kategori && kategori !== 'Semua Kategori') {
      sql += ` AND (k.nama_kategori = ? OR b.id_kategori = ?)`;
      params.push(kategori, kategori);
    }

    sql += ` ORDER BY b.created_at DESC, b.id_barang ASC`;
    const [rows] = await pool.query(sql, params);
    res.json(rows.map((r) => sanitizeBarangForRole(r, req.user?.peran)));
  } catch (err) {
    sendServerError(res, err);
  }
});

// ============================================================================
// KATALOG & MESIN PENGENALAN BARCODE OTOMATIS PRODUK INDONESIA (EAN-13)
// ============================================================================
const INDONESIAN_BARCODE_DICTIONARY = {
  // Beras, Minyak, Gula, Tepung, Sembako Utama
  '8992388102914': { nama: 'Beras Pandan Wangi Super Cianjur 25 Kg', kategori: 'KAT-01', satuan: 'Karung', hpp: 310000, jual: 335000 },
  '8991002100015': { nama: 'Beras Premium Ramos Super 5 Kg', kategori: 'KAT-01', satuan: 'Karung', hpp: 68000, jual: 78000 },
  '8991002100022': { nama: 'Minyak Goreng Sawit Pouch 2 Liter', kategori: 'KAT-01', satuan: 'Dus/Karton', hpp: 31000, jual: 37000 },
  '8992745610014': { nama: 'Bimoli Minyak Goreng Klasik Pouch 2 Liter', kategori: 'KAT-01', satuan: 'Dus/Karton', hpp: 34000, jual: 38500 },
  '8992745610021': { nama: 'Bimoli Minyak Goreng Pouch 1 Liter', kategori: 'KAT-01', satuan: 'Dus/Karton', hpp: 17500, jual: 20000 },
  '8998866200318': { nama: 'Minyak Goreng Sedaap 2 Liter', kategori: 'KAT-01', satuan: 'Dus/Karton', hpp: 33000, jual: 37500 },
  '8992775201015': { nama: 'Tropical Minyak Goreng Botol 2 Liter', kategori: 'KAT-01', satuan: 'Dus/Karton', hpp: 34500, jual: 39000 },
  '8992753101108': { nama: 'Sunco Minyak Goreng Baik 2 Liter', kategori: 'KAT-01', satuan: 'Dus/Karton', hpp: 35000, jual: 39500 },
  '8995177101013': { nama: 'Gulaku Gula Pasir Tebu Premium 1 Kg', kategori: 'KAT-01', satuan: 'Sak', hpp: 16000, jual: 18500 },
  '8995177101020': { nama: 'Gulaku Gula Pasir Kuning 1 Kg', kategori: 'KAT-01', satuan: 'Sak', hpp: 15800, jual: 18000 },
  '8993175531016': { nama: 'Rose Brand Gula Pasir Kristal Putih 1 Kg', kategori: 'KAT-01', satuan: 'Sak', hpp: 15800, jual: 18000 },
  '8993175101011': { nama: 'Rose Brand Tepung Beras 500g', kategori: 'KAT-01', satuan: 'Dus/Karton', hpp: 6800, jual: 8500 },
  '8992696401013': { nama: 'Bogasari Tepung Terigu Segitiga Biru 1 Kg', kategori: 'KAT-01', satuan: 'Sak', hpp: 11500, jual: 13500 },
  '8992696402010': { nama: 'Bogasari Tepung Terigu Kunci Biru 1 Kg', kategori: 'KAT-01', satuan: 'Sak', hpp: 11800, jual: 14000 },
  '8992696403017': { nama: 'Bogasari Tepung Terigu Cakra Kembar 1 Kg', kategori: 'KAT-01', satuan: 'Sak', hpp: 12200, jual: 14500 },
  '8999999030124': { nama: 'Kecap Manis Bango Pouch 520ml', kategori: 'KAT-01', satuan: 'Dus/Karton', hpp: 21500, jual: 25000 },
  '8999999001681': { nama: 'Blue Band Margarine Serbaguna 200g', kategori: 'KAT-01', satuan: 'Dus/Karton', hpp: 8500, jual: 10500 },

  // Mie Instan & Makanan
  '089686010947': { nama: 'Indomie Mi Instan Goreng Spesial 85g', kategori: 'KAT-03', satuan: 'Dus/Karton', hpp: 2800, jual: 3500 },
  '089686010015': { nama: 'Indomie Mi Instan Rasa Ayam Bawang 69g', kategori: 'KAT-03', satuan: 'Dus/Karton', hpp: 2700, jual: 3400 },
  '089686010107': { nama: 'Indomie Mi Instan Rasa Soto Mie 70g', kategori: 'KAT-03', satuan: 'Dus/Karton', hpp: 2700, jual: 3400 },
  '089686010039': { nama: 'Indomie Mi Instan Rasa Kaldu Ayam 65g', kategori: 'KAT-03', satuan: 'Dus/Karton', hpp: 2600, jual: 3200 },
  '089686043204': { nama: 'Indomie Mi Instan Goreng Rendang 91g', kategori: 'KAT-03', satuan: 'Dus/Karton', hpp: 2900, jual: 3500 },
  '089686060461': { nama: 'Pop Mie Rasa Ayam 75g', kategori: 'KAT-03', satuan: 'Dus/Karton', hpp: 4300, jual: 5500 },
  '8998866200011': { nama: 'Mie Sedaap Mi Instan Goreng 90g', kategori: 'KAT-03', satuan: 'Dus/Karton', hpp: 2750, jual: 3400 },
  '8998866200028': { nama: 'Mie Sedaap Mi Instan Rasa Soto 75g', kategori: 'KAT-03', satuan: 'Dus/Karton', hpp: 2650, jual: 3300 },
  '8996001300015': { nama: 'Biskuit Roma Kelapa 300g', kategori: 'KAT-03', satuan: 'Dus/Karton', hpp: 8800, jual: 11000 },
  '8996001301210': { nama: 'Roma Malkist Crackers 135g', kategori: 'KAT-03', satuan: 'Dus/Karton', hpp: 5800, jual: 7500 },
  '8996001410127': { nama: 'Wafer Beng-Beng Regular 25g', kategori: 'KAT-03', satuan: 'Dus/Karton', hpp: 2000, jual: 2500 },

  // Minuman, Air Mineral, Kopi, Teh, Susu
  '8886008101053': { nama: 'Aqua Air Mineral Botol 600ml', kategori: 'KAT-02', satuan: 'Dus/Karton', hpp: 2600, jual: 3500 },
  '8886008101091': { nama: 'Aqua Air Mineral Botol 1500ml', kategori: 'KAT-02', satuan: 'Dus/Karton', hpp: 5200, jual: 6500 },
  '8886008101015': { nama: 'Aqua Air Mineral Gelas 220ml (1 Dus / 48 Cup)', kategori: 'KAT-02', satuan: 'Dus/Karton', hpp: 32000, jual: 38000 },
  '8996001600269': { nama: 'Le Minerale Air Mineral Botol 600ml', kategori: 'KAT-02', satuan: 'Dus/Karton', hpp: 2500, jual: 3500 },
  '8996001600276': { nama: 'Le Minerale Air Mineral Botol 1500ml', kategori: 'KAT-02', satuan: 'Dus/Karton', hpp: 5000, jual: 6500 },
  '8996001600146': { nama: 'Teh Pucuk Harum Melati Botol 350ml', kategori: 'KAT-02', satuan: 'Dus/Karton', hpp: 2900, jual: 3800 },
  '8993005111012': { nama: 'Teh Botol Sosro Kotak 250ml', kategori: 'KAT-02', satuan: 'Dus/Karton', hpp: 2800, jual: 3500 },
  '8998866200578': { nama: 'Floridina Orange Botol 350ml', kategori: 'KAT-02', satuan: 'Dus/Karton', hpp: 2600, jual: 3500 },
  '8998866202015': { nama: 'Golda Coffee Dolce Latte 200ml', kategori: 'KAT-02', satuan: 'Dus/Karton', hpp: 2600, jual: 3500 },
  '8991002101210': { nama: 'Kopi Kapal Api Special Mix 25g (1 Renceng)', kategori: 'KAT-02', satuan: 'Dus/Karton', hpp: 13500, jual: 16000 },
  '8991002103016': { nama: 'Kopi Good Day Cappuccino 25g', kategori: 'KAT-02', satuan: 'Dus/Karton', hpp: 18500, jual: 22000 },
  '8992753101016': { nama: 'Susu Kental Manis Frisian Flag Putih Pouch 545g', kategori: 'KAT-02', satuan: 'Dus/Karton', hpp: 14800, jual: 17500 },
  '8998009010217': { nama: 'Ultra Milk Susu UHT Coklat 250ml', kategori: 'KAT-02', satuan: 'Dus/Karton', hpp: 5800, jual: 7200 },
  '8992696404458': { nama: 'Nestle Bear Brand Susu Steril 189ml', kategori: 'KAT-02', satuan: 'Dus/Karton', hpp: 9500, jual: 11000 },
};

// Prefix GS1 Produsen FMCG & Sembako di Indonesia
const GS1_MANUFACTURER_PREFIXES = [
  { prefix: '089686', brand: 'Indofood', defaultName: 'Indofood Mi Instan / Produk Pangan', kategori: 'KAT-03', satuan: 'Dus/Karton' },
  { prefix: '8992696', brand: 'Nestle / Bogasari', defaultName: 'Nestle / Bogasari Produk Pangan', kategori: 'KAT-01', satuan: 'Dus/Karton' },
  { prefix: '8998866', brand: 'Wings Food', defaultName: 'Wings Food Produk Kemasan', kategori: 'KAT-03', satuan: 'Dus/Karton' },
  { prefix: '8998899', brand: 'Wings Care', defaultName: 'Wings Kebutuhan Rumah Tangga', kategori: 'KAT-04', satuan: 'Dus/Karton' },
  { prefix: '8996001', brand: 'Mayora Indah', defaultName: 'Mayora Makanan & Minuman Kemasan', kategori: 'KAT-03', satuan: 'Dus/Karton' },
  { prefix: '8886008', brand: 'Aqua Danone', defaultName: 'Aqua Air Mineral Kemasan', kategori: 'KAT-02', satuan: 'Dus/Karton' },
  { prefix: '8991002', brand: 'Kapal Api / Santos', defaultName: 'Kapal Api / Good Day Kopi Kemasan', kategori: 'KAT-02', satuan: 'Dus/Karton' },
  { prefix: '8999999', brand: 'Unilever Indonesia', defaultName: 'Unilever Produk Grosir Harian', kategori: 'KAT-01', satuan: 'Dus/Karton' },
  { prefix: '8998009', brand: 'Ultrajaya', defaultName: 'Ultra Milk / Teh Kotak Kemasan', kategori: 'KAT-02', satuan: 'Dus/Karton' },
  { prefix: '8992753', brand: 'Frisian Flag', defaultName: 'Frisian Flag Susu Kemasan', kategori: 'KAT-02', satuan: 'Dus/Karton' },
  { prefix: '8992745', brand: 'Salim Ivomas (Bimoli)', defaultName: 'Bimoli Minyak Goreng Sawit', kategori: 'KAT-01', satuan: 'Dus/Karton' },
  { prefix: '8993175', brand: 'Rose Brand', defaultName: 'Rose Brand Tepung & Gula Kemasan', kategori: 'KAT-01', satuan: 'Karung' },
  { prefix: '8995177', brand: 'Gulaku', defaultName: 'Gulaku Gula Pasir Tebu', kategori: 'KAT-01', satuan: 'Karung' },
  { prefix: '8992775', brand: 'Tropical', defaultName: 'Tropical Minyak Goreng', kategori: 'KAT-01', satuan: 'Dus/Karton' },
  { prefix: '8993005', brand: 'Sinar Sosro', defaultName: 'Teh Botol Sosro Minuman Kemasan', kategori: 'KAT-02', satuan: 'Dus/Karton' },
  { prefix: '8992761', brand: 'Garudafood', defaultName: 'Garudafood Snack & Kacang Kemasan', kategori: 'KAT-03', satuan: 'Dus/Karton' },
  { prefix: '8994096', brand: 'Sasa Inti', defaultName: 'Sasa Bumbu & Penyedap Masak', kategori: 'KAT-01', satuan: 'Dus/Karton' },
  { prefix: '8992802', brand: 'Ajinomoto', defaultName: 'Ajinomoto / Masako / Sajiku Bumbu', kategori: 'KAT-01', satuan: 'Dus/Karton' },
  { prefix: '8992741', brand: 'Heinz ABC', defaultName: 'ABC Kecap / Sambal / Sirup Kemasan', kategori: 'KAT-01', satuan: 'Dus/Karton' },
  { prefix: '8992388', brand: 'Sembako Beras Nasional', defaultName: 'Beras Pilihan Kemasan Karung', kategori: 'KAT-01', satuan: 'Karung' },
  { prefix: '8992772', brand: 'Indomilk', defaultName: 'Indomilk Susu Kemasan', kategori: 'KAT-02', satuan: 'Dus/Karton' },
  { prefix: '8993417', brand: 'Nabati', defaultName: 'Nabati Wafer & Snack Kemasan', kategori: 'KAT-03', satuan: 'Dus/Karton' },
  { prefix: '8992760', brand: 'Orang Tua (OT)', defaultName: 'OT Tango / Teh Gelas Kemasan', kategori: 'KAT-03', satuan: 'Dus/Karton' },
  { prefix: '8997035', brand: 'Sania / Wilmar', defaultName: 'Sania / Fortune Minyak Goreng', kategori: 'KAT-01', satuan: 'Dus/Karton' },
  { prefix: '8992759', brand: 'SariWangi / Unilever', defaultName: 'SariWangi Teh Celup Kemasan', kategori: 'KAT-02', satuan: 'Dus/Karton' },
];

function classifyProductFromName(name, rawWebPrice = 0) {
  const cleanName = (name || '').trim();
  const lower = cleanName.toLowerCase();
  let id_kategori = 'KAT-01';
  let satuan = 'Dus/Karton';
  let lokasi_penyimpanan = 'Palet A-01 (Zona Sembako Kering)';
  let harga_beli = 25000;
  let harga_jual = 29000;

  // Ekstrak Merek dari kata pertama atau daftar merek populer
  const knownBrands = [
    'Indomie', 'Mie Sedaap', 'Pop Mie', 'Sarimi', 'Bimoli', 'Tropical', 'Sunco',
    'Filma', 'Sania', 'Fortune', 'Gulaku', 'Rose Brand', 'Bogasari', 'Segitiga Biru',
    'Cakra Kembar', 'Kunci Biru', 'Bango', 'ABC', 'Royco', 'Masako', 'Sasa',
    'Blue Band', 'Aqua', 'Le Minerale', 'Vit', 'Teh Pucuk Harum', 'Teh Botol Sosro',
    'Floridina', 'Golda', 'Kapal Api', 'Good Day', 'Torabika', 'Luwak White Koffie',
    'Frisian Flag', 'Indomilk', 'Ultra Milk', 'Bear Brand', 'Dancow', 'Milo',
    'Roma', 'Beng-Beng', 'Nabati', 'Good Time', 'Sunlight', 'Rinso', 'Lifebuoy',
  ];
  const matchedBrand = knownBrands.find((b) => lower.includes(b.toLowerCase()));
  const merek = matchedBrand || (cleanName.split(/\s+/)[0] || 'Grosir Nasional');

  // Klasifikasi Kategori, Satuan, Lokasi Gudang, serta Kalkulasi HPP & Harga Jual Grosir
  if (/beras/.test(lower)) {
    id_kategori = 'KAT-01';
    lokasi_penyimpanan = 'Palet A-01 (Zona Beras & Karungan)';
    if (/50\s*kg/.test(lower)) {
      satuan = 'Karung';
      harga_beli = 640000;
      harga_jual = 695000;
    } else if (/25\s*kg/.test(lower)) {
      satuan = 'Karung';
      harga_beli = 310000;
      harga_jual = 335000;
    } else if (/10\s*kg/.test(lower)) {
      satuan = 'Karung';
      harga_beli = 132000;
      harga_jual = 145000;
    } else {
      satuan = 'Karung';
      harga_beli = 68000;
      harga_jual = 78000;
    }
  } else if (/gula/.test(lower)) {
    id_kategori = 'KAT-01';
    lokasi_penyimpanan = 'Palet A-02 (Zona Gula & Tepung)';
    if (/50\s*kg|karung/.test(lower)) {
      satuan = 'Karung';
      harga_beli = 690000;
      harga_jual = 750000;
    } else {
      satuan = 'Sak';
      harga_beli = 16000;
      harga_jual = 18500;
    }
  } else if (/tepung/.test(lower)) {
    id_kategori = 'KAT-01';
    lokasi_penyimpanan = 'Palet A-02 (Zona Gula & Tepung)';
    if (/25\s*kg|karung/.test(lower)) {
      satuan = 'Karung';
      harga_beli = 215000;
      harga_jual = 245000;
    } else {
      satuan = 'Sak';
      harga_beli = 11500;
      harga_jual = 13500;
    }
  } else if (/minyak/.test(lower)) {
    id_kategori = 'KAT-01';
    satuan = 'Dus/Karton';
    lokasi_penyimpanan = 'Palet B-01 (Rak Minyak Goreng)';
    if (/5\s*l/.test(lower)) {
      harga_beli = 82000;
      harga_jual = 92000;
    } else if (/2\s*l/.test(lower)) {
      harga_beli = 33500;
      harga_jual = 38000;
    } else {
      harga_beli = 17000;
      harga_jual = 19500;
    }
  } else if (/telur/.test(lower)) {
    id_kategori = 'KAT-01';
    satuan = 'Peti Kayu';
    lokasi_penyimpanan = 'Zona Sejuk C-01 (Telur)';
    harga_beli = 385000;
    harga_jual = 425000;
  } else if (/kecap|saus|margarin|mentega|bumbu|royco|masako|sasa|garam/.test(lower)) {
    id_kategori = 'KAT-01';
    satuan = 'Dus/Karton';
    lokasi_penyimpanan = 'Palet A-04 (Rak Bumbu & Sembako)';
    harga_beli = 18000;
    harga_jual = 21500;
  } else if (
    /air|aqua|minerale|vit|teh|kopi|susu|minuman|floridina|golda|fanta|coca|sprite|pocari|mizone|ultra|frisian|indomilk|bear brand|milo|dancow/.test(
      lower
    )
  ) {
    id_kategori = 'KAT-02';
    satuan = 'Dus/Karton';
    lokasi_penyimpanan = 'Palet D-01 (Area Minuman & Kartonan)';
    if (/susu|frisian|indomilk|dancow|bear brand|ultra/.test(lower)) {
      harga_beli = 14500;
      harga_jual = 17000;
    } else if (/kopi|kapal api|good day|torabika/.test(lower)) {
      harga_beli = 14000;
      harga_jual = 16500;
    } else if (/1500\s*ml|1\.5\s*l/.test(lower)) {
      harga_beli = 5200;
      harga_jual = 6500;
    } else {
      harga_beli = 2800;
      harga_jual = 3500;
    }
  } else if (
    /mie|indomie|sedaap|sarimi|pop mie|biskuit|roma|wafer|snack|roti|coklat|kacang|keripik|malkist|beng-beng|nabati|chitato/.test(
      lower
    )
  ) {
    id_kategori = 'KAT-03';
    satuan = 'Dus/Karton';
    lokasi_penyimpanan = 'Palet C-02 (Rak Makanan & Mie Instan)';
    if (/dus|karton|40\s*pcs/.test(lower)) {
      harga_beli = 108000;
      harga_jual = 118000;
    } else if (/mie|indomie|sedaap|sarimi/.test(lower)) {
      harga_beli = 2800;
      harga_jual = 3500;
    } else {
      harga_beli = 7500;
      harga_jual = 9500;
    }
  } else if (/sabun|shampo|deterjen|rinso|sunlight|pasta gigi|pepsodent|tisu|pembersih/.test(lower)) {
    id_kategori = 'KAT-04';
    satuan = 'Dus/Karton';
    lokasi_penyimpanan = 'Palet E-01 (Kebutuhan Rumah Tangga)';
    harga_beli = 14000;
    harga_jual = 16800;
  }

  // Bila ada harga pasar dari web retail, hitung HPP kulakan (~88% dari harga retail) & Harga Jual Grosir
  if (rawWebPrice && rawWebPrice >= 1000) {
    harga_jual = Math.round(rawWebPrice / 100) * 100;
    harga_beli = Math.round((harga_jual * 0.88) / 100) * 100;
  }

  return {
    merek,
    id_kategori,
    satuan,
    lokasi_penyimpanan,
    harga_beli,
    harga_jual,
  };
}

function buildSkuFromNameAndBarcode(name, barcode) {
  const words = (name || '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (words.length >= 2) {
    const p1 = words[0].slice(0, 3);
    const p2 = words
      .slice(1, 3)
      .map((w) => w[0])
      .join('');
    const suffix = (barcode || '').slice(-4) || String(Math.floor(100 + Math.random() * 900));
    return `${p1}-${p2}-${suffix}`;
  }
  return `SKU-${(barcode || '').slice(-6).toUpperCase()}`;
}

async function fetchJsonWithTimeout(url, timeoutMs = 2800) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'TokoSembakoMulyonoWMS/1.0',
        Accept: 'application/json',
      },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    return await res.json();
  } catch (_) {
    clearTimeout(timer);
    return null;
  }
}

function cleanProductTitle(rawTitle, barcode) {
  return (rawTitle || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/^(Jual|Beli|Harga|Promo|Diskon|Produk|Review|Cek Harga)\s+/i, '')
    .replace(
      /\s*[-|•–—:]\s*(KlikIndomaret|Indomaret|Alfagift|Alfamart|Tokopedia|Shopee|Blibli|Lazada|Bhinneka|Ralali|Monotaro|OpenFoodFacts|Open Food Facts|Barcode|UPC|EAN|Go-UPC|Amazon|Walmart|Bing|Google|Terbaru|Murah|Original|Gratis Ongkir).*$/i,
      ''
    )
    .replace(new RegExp(barcode, 'g'), '')
    .replace(/^[\s\-|:•]+|[\s\-|:•]+$/g, '')
    .trim();
}

/**
 * Memastikan judul hasil pencarian web benar-benar nama produk Indonesia/Latin yang valid,
 * BUKAN judul artikel forum bahasa Mandarin/Jepang/Rusia/Arab (seperti Zhihu/Baidu/Quora).
 */
function isValidProductTitle(title, url = '') {
  if (!title || title.length < 4 || title.length > 110) return false;

  // Tolak karakter Mandarin/Jepang/Korea (CJK), Sirilik, Arab, Thailand, Ibrani, dll.
  if (
    /[\u0400-\u04FF\u0600-\u06FF\u0900-\u097F\u0E00-\u0E7F\u3000-\u9FFF\uAC00-\uD7AF\uFF00-\uFFEF]/.test(
      title
    )
  ) {
    return false;
  }

  // Tolak domain forum, tanya-jawab, sosial media, kamus, dan situs non-produk
  const lowerUrl = (url || '').toLowerCase();
  const lowerTitle = title.toLowerCase();
  const blockedPatterns =
    /zhihu|baidu|weibo|bilibili|douyin|qq\.com|163\.com|csdn|github|stackoverflow|stackexchange|quora|reddit|wikipedia|brainly|youtube|tiktok|facebook|instagram|twitter|x\.com|pinterest|linkedin|duckduckgo|bing|google|lookup|not found|error 404|question|jawaban|pengertian|arti kata/i;

  if (blockedPatterns.test(lowerUrl) || blockedPatterns.test(lowerTitle)) {
    return false;
  }

  // Tolak kalimat tanya atau judul artikel
  if (/[?？]/.test(title)) return false;
  if (/^(why|how|what|when|where|who|apakah|bagaimana|mengapa|kenapa)\s+/i.test(title)) {
    return false;
  }

  // Harus memiliki huruf alfabet Latin
  if (!/[a-zA-Z]{3,}/.test(title)) return false;

  // Cek apakah berasal dari e-commerce / katalog produk atau mengandung kata produk/kemasan
  const isRetailSite =
    /indomaret|alfagift|alfamart|tokopedia|shopee|blibli|lazada|bhinneka|ralali|monotaro|sayurbox|segari|hypermart|superindo|lotte|yogya|openfoodfacts|upcitemdb|barcodelookup|go-upc|ean-search/i.test(
      lowerUrl + ' ' + lowerTitle
    );

  const hasProductKeyword =
    /\b(\d+\s*(gr|gram|g|kg|ml|l|liter|ltr|pcs|pack|sachet|btl|botol|kaleng|dus|karton|box|pouch|sak|karung)|beras|minyak|gula|tepung|mie|mi|indomie|sedaap|kopi|teh|susu|air|aqua|minerale|biskuit|wafer|roma|roti|snack|coklat|keju|kecap|saus|sambal|bumbu|royco|masako|sasa|garam|mentega|margarin|sabun|shampo|deterjen|rinso|sunlight|pepsodent|lifebuoy|tisu|popok|sarden|kornet)\b/i.test(
      lowerTitle
    );

  return isRetailSite || hasProductKeyword;
}

function extractRupiahPrice(htmlChunk) {
  const priceMatch = (htmlChunk || '').match(/Rp\.?\s*([0-9]{1,3}(?:\.[0-9]{3})+)/i);
  if (priceMatch && priceMatch[1]) {
    const val = Number(priceMatch[1].replace(/\./g, ''));
    if (val >= 1000 && val <= 5000000) return val;
  }
  return 0;
}

async function searchWebForBarcodeName(barcode) {
  // Jangan cari di mesin pencari umum bila kode terlalu pendek (< 12 digit) kecuali EAN-8 Indonesia (899...)
  if (barcode.length < 12 && !barcode.startsWith('899')) {
    return null;
  }

  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
  };

  const fetchHtml = async (url) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const res = await fetch(url, { signal: controller.signal, headers });
      clearTimeout(timer);
      if (!res.ok) return '';
      return await res.text();
    } catch (_) {
      clearTimeout(timer);
      return '';
    }
  };

  const queryIndo = `"${barcode}" (indomaret OR alfamart OR tokopedia OR shopee OR blibli OR produk)`;
  const [ddgHtml, bingHtml] = await Promise.all([
    fetchHtml(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(queryIndo)}`),
    fetchHtml(`https://www.bing.com/search?q=${encodeURIComponent(queryIndo)}`),
  ]);

  const foundPrice = extractRupiahPrice(ddgHtml) || extractRupiahPrice(bingHtml);

  // 1. Parse DuckDuckGo titles
  if (ddgHtml) {
    const matches = [
      ...ddgHtml.matchAll(/class="result__a"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi),
    ];
    for (const m of matches) {
      const href = m[1] || '';
      const rawText = m[2] || '';
      const title = cleanProductTitle(rawText, barcode);
      if (isValidProductTitle(title, href + ' ' + rawText)) {
        return { title, price: foundPrice };
      }
    }
  }

  // 2. Parse Bing titles
  if (bingHtml) {
    const matches = [
      ...bingHtml.matchAll(/<h2[^>]*>\s*<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>\s*<\/h2>/gi),
    ];
    for (const m of matches) {
      const href = m[1] || '';
      const rawText = m[2] || '';
      const title = cleanProductTitle(rawText, barcode);
      if (isValidProductTitle(title, href + ' ' + rawText)) {
        return { title, price: foundPrice };
      }
    }
  }

  return null;
}

// Endpoint Pengenalan Produk Otomatis saat Scan Barcode Pertama Kali (Diproteksi Token Auth atau Kode Pairing Scanner HP + Rate Limit)
app.get('/api/barcode-identify/:kode', barcodeIdentifyRateLimiter, requireAuthOrBridgePair, async (req, res) => {
  const canSeeCost = Boolean(req.user && req.user.peran === 'ADMIN');
  const sendIdentify = (payload) => {
    if (payload?.product && !canSeeCost) {
      return res.json({
        ...payload,
        product: { ...payload.product, harga_beli: null },
      });
    }
    return res.json(payload);
  };
  try {
    const rawKode = (req.params.kode || '').trim();
    const kode = /^0\d{12}$/.test(rawKode) ? rawKode.slice(1) : rawKode;
    if (!kode) {
      return res.status(400).json({ recognized: false, message: 'Kode barcode kosong.' });
    }

    // 1. Cek apakah sudah ada di database MySQL Laragon
    const [dbRows] = await pool.query(
      `SELECT b.*, k.nama_kategori
       FROM barang b
       LEFT JOIN kategori k ON b.id_kategori = k.id_kategori
       WHERE b.kode_barcode = ? OR b.kode_barcode = ? OR REPLACE(b.id_barang, ' ', '') = REPLACE(?, ' ', '')
       LIMIT 1`,
      [kode, rawKode, kode]
    );
    if (dbRows.length > 0) {
      const b = dbRows[0];
      const classifiedExisting = classifyProductFromName(b.nama_barang);
      return sendIdentify({
        recognized: true,
        alreadyInDb: true,
        source: 'Katalog Gudang H. Mulyono',
        product: {
          merek: classifiedExisting.merek,
          id_barang: b.id_barang,
          kode_barcode: b.kode_barcode || kode,
          nama_barang: b.nama_barang,
          id_kategori: b.id_kategori,
          satuan: b.satuan,
          lokasi_penyimpanan: b.lokasi_penyimpanan || classifiedExisting.lokasi_penyimpanan,
          harga_beli: Number(b.harga_beli),
          harga_jual: Number(b.harga_jual),
        },
      });
    }

    // 2. Cek Kamus Barcode Produk Indonesia Built-in
    if (INDONESIAN_BARCODE_DICTIONARY[kode]) {
      const dictItem = INDONESIAN_BARCODE_DICTIONARY[kode];
      const classified = classifyProductFromName(dictItem.nama);
      return sendIdentify({
        recognized: true,
        alreadyInDb: false,
        source: 'Katalog Barcode Sembako & FMCG Indonesia',
        product: {
          merek: classified.merek,
          id_barang: buildSkuFromNameAndBarcode(dictItem.nama, kode),
          kode_barcode: kode,
          nama_barang: dictItem.nama,
          id_kategori: dictItem.kategori,
          satuan: dictItem.satuan,
          lokasi_penyimpanan: classified.lokasi_penyimpanan,
          harga_beli: dictItem.hpp || classified.harga_beli,
          harga_jual: dictItem.jual || classified.harga_jual,
        },
      });
    }

    // 3. Cek Paralel ke OpenFoodFacts, OpenProductsFacts, OpenBeautyFacts, UPCitemdb & Web E-Commerce (dibatasi <= 1200ms sesuai NFR-01 <= 2 detik)
    const [offData, opfData, obfData, upcData, webHit] = await Promise.all([
      fetchJsonWithTimeout(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(kode)}.json`, 1100),
      fetchJsonWithTimeout(`https://world.openproductsfacts.org/api/v2/product/${encodeURIComponent(kode)}.json`, 1100),
      fetchJsonWithTimeout(`https://world.openbeautyfacts.org/api/v2/product/${encodeURIComponent(kode)}.json`, 1100),
      fetchJsonWithTimeout(`https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(kode)}`, 1100),
      Promise.race([
        searchWebForBarcodeName(kode),
        new Promise((resolve) => setTimeout(() => resolve(null), 1200)),
      ]),
    ]);

    let detectedName = '';
    let detectedSource = '';
    let detectedWebPrice = 0;

    for (const [apiData, srcLabel] of [
      [offData, 'OpenFoodFacts Global'],
      [opfData, 'OpenProductsFacts'],
      [obfData, 'OpenBeautyFacts'],
    ]) {
      if (apiData && apiData.product) {
        const p = apiData.product;
        const brand = (p.brands || '').split(',')[0].trim();
        const pName =
          p.product_name_id || p.product_name || p.generic_name_id || p.generic_name || '';
        const qty = p.quantity || '';
        const combined = [
          brand && !pName.toLowerCase().includes(brand.toLowerCase()) ? brand : '',
          pName,
          qty && !pName.toLowerCase().includes(qty.toLowerCase()) ? qty : '',
        ]
          .filter(Boolean)
          .join(' ')
          .trim();

        if (
          combined &&
          !/[\u0400-\u04FF\u0600-\u06FF\u3000-\u9FFF\uAC00-\uD7AF]/.test(combined)
        ) {
          detectedName = combined;
          detectedSource = srcLabel;
          break;
        }
      }
    }

    if (!detectedName && upcData && Array.isArray(upcData.items) && upcData.items.length > 0) {
      const item = upcData.items[0];
      const upcCombined = [item.brand, item.title].filter(Boolean).join(' ').trim();
      if (
        upcCombined &&
        !/[\u0400-\u04FF\u0600-\u06FF\u3000-\u9FFF\uAC00-\uD7AF]/.test(upcCombined)
      ) {
        detectedName = upcCombined;
        detectedSource = 'UPCitemdb Global Catalog';
      }
    }

    // 4. Bila belum ditemukan di API di atas, gunakan hasil pencarian web e-commerce Indonesia
    if (!detectedName && webHit && webHit.title) {
      detectedName = webHit.title;
      detectedWebPrice = webHit.price || 0;
      detectedSource = 'Katalog Retail & E-Commerce Indonesia';
    }

    // 5. Bila masih belum ditemukan di katalog online, kenali dari Prefix GS1 Produsen Indonesia & otomatis isi semua field
    if (!detectedName) {
      const normalizedKode = kode.startsWith('0089686') ? kode.slice(1) : kode;
      const matchedPrefix = GS1_MANUFACTURER_PREFIXES.find(
        (m) => normalizedKode.startsWith(m.prefix) || kode.startsWith(m.prefix)
      );
      if (matchedPrefix) {
        const autoName = `${matchedPrefix.defaultName || matchedPrefix.brand} #${kode.slice(-4)}`;
        const classified = classifyProductFromName(autoName);
        return sendIdentify({
          recognized: true,
          alreadyInDb: false,
          source: 'Identifikasi GS1 Produsen Indonesia',
          product: {
            merek: matchedPrefix.brand,
            id_barang: buildSkuFromNameAndBarcode(autoName, kode),
            kode_barcode: kode,
            nama_barang: autoName,
            id_kategori: matchedPrefix.kategori,
            satuan: matchedPrefix.satuan,
            lokasi_penyimpanan: classified.lokasi_penyimpanan,
            harga_beli: classified.harga_beli,
            harga_jual: classified.harga_jual,
          },
        });
      }

      // Prefix 899 = Produk Nasional Indonesia (GS1 Indonesia), 888 = Singapura/ASEAN, 955 = Malaysia, 885 = Thailand
      let fallbackBrand = 'Grosir Sembako';
      let fallbackTitle = `Produk Sembako Grosir #${kode.slice(-4)}`;
      if (kode.startsWith('899')) {
        fallbackBrand = 'Produk Indonesia (GS1 899)';
        fallbackTitle = `Produk Kemasan Indonesia #${kode.slice(-4)}`;
      } else if (kode.startsWith('089') || kode.startsWith('896')) {
        fallbackBrand = 'Indofood / Pangan Nasional';
        fallbackTitle = `Produk Pangan Kemasan #${kode.slice(-4)}`;
      }
      const classifiedFallback = classifyProductFromName(fallbackTitle);
      return sendIdentify({
        recognized: true,
        alreadyInDb: false,
        source: 'Identifikasi Standar GS1',
        product: {
          merek: fallbackBrand,
          id_barang: buildSkuFromNameAndBarcode(fallbackTitle, kode),
          kode_barcode: kode,
          nama_barang: fallbackTitle,
          id_kategori: classifiedFallback.id_kategori,
          satuan: classifiedFallback.satuan,
          lokasi_penyimpanan: classifiedFallback.lokasi_penyimpanan,
          harga_beli: classifiedFallback.harga_beli,
          harga_jual: classifiedFallback.harga_jual,
        },
      });
    }

    const {
      merek,
      id_kategori,
      satuan,
      lokasi_penyimpanan,
      harga_beli,
      harga_jual,
    } = classifyProductFromName(detectedName, detectedWebPrice);
    const id_barang = buildSkuFromNameAndBarcode(detectedName, kode);

    return sendIdentify({
      recognized: true,
      alreadyInDb: false,
      source: detectedSource,
      product: {
        merek,
        id_barang,
        kode_barcode: kode,
        nama_barang: detectedName,
        id_kategori,
        satuan,
        lokasi_penyimpanan,
        harga_beli,
        harga_jual,
      },
    });
  } catch (err) {
    sendServerError(res, err, 'Gagal mengidentifikasi barcode saat ini.', { recognized: false });
  }
});

// UC-04: Cari barang berdasarkan kode barcode (Target <= 2 detik NFR-01)
app.get('/api/barang/barcode/:kode', requireAuth, async (req, res) => {
  try {
    const rawKode = (req.params.kode || '').trim();
    const kode = /^0\d{12}$/.test(rawKode) ? rawKode.slice(1) : rawKode;
    const [rows] = await pool.query(
      `SELECT b.*, k.nama_kategori
       FROM barang b
       LEFT JOIN kategori k ON b.id_kategori = k.id_kategori
       WHERE b.kode_barcode = ? OR b.kode_barcode = ? OR REPLACE(b.id_barang, ' ', '') = REPLACE(?, ' ', '')
       LIMIT 1`,
      [kode, rawKode, kode]
    );
    if (!rows.length) {
      return res.status(404).json({
        found: false,
        message: 'Barcode ini belum terdaftar.',
      });
    }
    res.json({ found: true, barang: sanitizeBarangForRole(rows[0], req.user?.peran) });
  } catch (err) {
    sendServerError(res, err);
  }
});

// UC-07: Tambah Komoditas Barang Baru + Catat Stok Awal Masuk (Admin)
app.post('/api/barang', requireAdmin, async (req, res) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const {
      id_barang,
      kode_barcode,
      nama_barang,
      id_kategori = 'KAT-01',
      satuan = 'Karung',
      lokasi_penyimpanan = '',
      harga_beli,
      harga_jual,
      stok = 0,
      stok_minimal = 5,
      foto_kemasan = '',
      nama_petugas = 'Admin',
      id_pengguna = null,
      nama_supplier = 'Stok Awal Gudang',
      allow_below_cost = false,
    } = req.body;

    const cleanNama = typeof nama_barang === 'string' ? nama_barang.trim() : '';
    const cleanSatuan = typeof satuan === 'string' ? satuan.trim() : '';
    if (!cleanNama || !cleanSatuan) {
      await safeRollback(conn);
      return res.status(400).json({
        message: 'Nama barang dan satuan wajib diisi.',
      });
    }

    const hargaBeliNum = parseStrictNonNegative(harga_beli);
    const hargaJualNum = parseStrictNonNegative(harga_jual);
    const stokNum = parseStrictNonNegative(stok);
    const stokMinNum = parseStrictNonNegative(stok_minimal);
    if (
      hargaBeliNum === null ||
      hargaJualNum === null ||
      stokNum === null ||
      stokMinNum === null
    ) {
      await safeRollback(conn);
      return res.status(400).json({
        message: 'Harga beli, harga jual, stok, dan stok minimal wajib berupa angka dan tidak boleh bernilai negatif.',
      });
    }
    const initialQty = roundQty(stokNum);
    const safeStokMin = roundQty(stokMinNum);

    // Validasi keberadaan id_kategori sebelum INSERT (menutup DEF-SQA-01 tanpa bocor skema SQL)
    const cleanKatId = String(id_kategori || '').trim() || 'KAT-01';
    const [katRows] = await conn.query(
      `SELECT id_kategori FROM kategori WHERE id_kategori = ? LIMIT 1`,
      [cleanKatId]
    );
    if (katRows.length === 0) {
      await safeRollback(conn);
      return res.status(400).json({
        message: 'Kategori yang dipilih tidak ditemukan.',
      });
    }

    // Peringatan margin negatif (harga jual di bawah modal) kecuali dikonfirmasi eksplisit
    if (hargaJualNum < hargaBeliNum && !allow_below_cost) {
      await safeRollback(conn);
      return res.status(400).json({
        belowCost: true,
        message: `Harga jual (Rp ${hargaJualNum.toLocaleString('id-ID')}) lebih rendah dari harga beli modal (Rp ${hargaBeliNum.toLocaleString('id-ID')}). Konfirmasi jika memang ingin menjual di bawah modal.`,
      });
    }

    if (!isValidFotoKemasan(foto_kemasan)) {
      await safeRollback(conn);
      return res.status(400).json({
        message: 'Format foto kemasan tidak valid. Gunakan gambar JPG/PNG/WebP (maks. 500 KB) atau URL http/https yang valid.',
      });
    }

    const rawBarcode = kode_barcode && kode_barcode.trim() ? kode_barcode.trim() : null;
    const finalBarcode =
      rawBarcode && /^0\d{12}$/.test(rawBarcode) ? rawBarcode.slice(1) : rawBarcode;

    // 1. Tolak duplikat kode_barcode dan arahkan ke barang yang sudah terdaftar
    if (finalBarcode) {
      const [dupRows] = await conn.query(
        `SELECT id_barang, nama_barang, kode_barcode, stok, satuan
         FROM barang
         WHERE kode_barcode = ? OR kode_barcode = ?
         LIMIT 1`,
        [finalBarcode, rawBarcode]
      );
      if (dupRows.length > 0) {
        const ex = dupRows[0];
        await safeRollback(conn);
        return res.status(409).json({
          duplicateBarcode: true,
          existingBarang: ex,
          message: `Barcode ${finalBarcode} sudah terdaftar untuk "${ex.nama_barang}" (SKU ${ex.id_barang}, stok ${Number(ex.stok)} ${ex.satuan}). Gunakan menu Scan Barang / Transaksi untuk menambah stok, atau edit barang tersebut.`,
        });
      }
    }

    // 2. Pastikan id_barang (SKU) unik, tidak memuat karakter khusus URL, dan tidak bentrok
    let finalId = id_barang && id_barang.trim() ? id_barang.trim() : null;
    if (finalId && /[\/\\?#%]/.test(finalId)) {
      await safeRollback(conn);
      return res.status(400).json({
        message: 'SKU barang tidak boleh mengandung karakter /, \\, ?, #, atau %.',
      });
    }
    if (!finalId) {
      finalId = await generateNextSequentialId(conn, 'barang', 'id_barang', 'BRG', 3);
    } else {
      const [idCollision] = await conn.query(
        `SELECT id_barang, nama_barang FROM barang WHERE LOWER(id_barang) = LOWER(?) LIMIT 1`,
        [finalId]
      );
      if (idCollision.length > 0) {
        if (/^(BRG|SKU)-/i.test(finalId)) {
          const basePrefix = finalId.split('-')[0].toUpperCase();
          finalId = await generateNextSequentialId(conn, 'barang', 'id_barang', basePrefix, 3);
        } else {
          let suffix = 2;
          while (true) {
            const candidate = `${finalId}-${suffix}`;
            const [cRows] = await conn.query(
              `SELECT id_barang FROM barang WHERE LOWER(id_barang) = LOWER(?) LIMIT 1`,
              [candidate]
            );
            if (cRows.length === 0) {
              finalId = candidate;
              break;
            }
            suffix++;
          }
        }
      }
    }

    await conn.query(
      `INSERT INTO barang (id_barang, kode_barcode, nama_barang, id_kategori, satuan, lokasi_penyimpanan, harga_beli, harga_jual, stok, stok_minimal, foto_kemasan)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        finalId,
        finalBarcode,
        cleanNama,
        cleanKatId,
        cleanSatuan,
        lokasi_penyimpanan || '-',
        hargaBeliNum,
        hargaJualNum,
        initialQty,
        safeStokMin,
        foto_kemasan,
      ]
    );

    // Pastikan id_pengguna valid di tabel pengguna untuk FK transaksi
    let validUserId = req.user?.id_pengguna || id_pengguna;
    if (validUserId) {
      const [uCheck] = await conn.query(`SELECT id_pengguna FROM pengguna WHERE id_pengguna = ?`, [
        validUserId,
      ]);
      if (!uCheck.length) validUserId = null;
    }
    if (!validUserId) {
      const [firstUser] = await conn.query(`SELECT id_pengguna, nama FROM pengguna LIMIT 1`);
      if (firstUser.length) {
        validUserId = firstUser[0].id_pengguna;
      }
    }

    // Bila stok awal > 0 dan ada pengguna terdaftar, catat sebagai Transaksi Barang Masuk Pertama
    if (initialQty > 0 && validUserId) {
      const id_transaksi = await generateUniqueTransaksiId(conn, '#IN', new Date());
      const resolvedSup = await resolveSupplierForBarangMasuk(conn, nama_supplier);

      await conn.query(
        `INSERT INTO transaksi (id_transaksi, tanggal, jenis_transaksi, catatan, id_pengguna, nama_petugas)
         VALUES (?, NOW(), 'Masuk', 'Stok Awal Komoditas', ?, ?)`,
        [id_transaksi, validUserId, req.user?.nama || nama_petugas]
      );

      await conn.query(
        `INSERT INTO barang_masuk (id_transaksi, id_supplier, nama_supplier)
         VALUES (?, ?, ?)`,
        [id_transaksi, resolvedSup.id_supplier, resolvedSup.nama_supplier]
      );

      await conn.query(
        `INSERT INTO detail_transaksi (id_transaksi, id_barang, jumlah, harga_beli_satuan, harga_jual_satuan)
         VALUES (?, ?, ?, ?, ?)`,
        [id_transaksi, finalId, initialQty, hargaBeliNum, hargaJualNum]
      );

      if (resolvedSup.id_supplier) {
        await syncSupplierPasokanCount(conn, resolvedSup.id_supplier);
      }
    }

    // Sinkronkan peringatan stok menipis tanpa duplikat
    await syncLowStockNotification(conn, {
      id_barang: finalId,
      nama_barang: cleanNama,
      stok: initialQty,
      stok_minimal: safeStokMin,
      satuan: cleanSatuan,
      validUserId,
    });

    await conn.commit();

    const [created] = await pool.query(
      `SELECT b.*, k.nama_kategori FROM barang b LEFT JOIN kategori k ON b.id_kategori = k.id_kategori WHERE b.id_barang = ?`,
      [finalId]
    );

    res.status(201).json({
      message: `Barang "${cleanNama}" berhasil disimpan.`,
      barang: created[0],
    });
  } catch (err) {
    await safeRollback(conn);
    if (err?.code === 'ER_NO_REFERENCED_ROW_2' || err?.errno === 1452) {
      return res.status(400).json({ message: 'Kategori yang dipilih tidak ditemukan.' });
    }
    sendServerError(res, err);
  } finally {
    conn.release();
  }
});

// UC-07: Ubah Data Barang & Harga + Catat Otomatis Selisih Penyesuaian Stok di Transaksi (Admin)
app.put('/api/barang/:id', requireAdmin, async (req, res) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const oldId = decodeURIComponent(req.params.id);
    const {
      id_barang,
      kode_barcode,
      nama_barang,
      id_kategori,
      satuan,
      lokasi_penyimpanan = '',
      harga_beli,
      harga_jual,
      stok,
      stok_minimal,
      foto_kemasan,
      expected_stok,
      allow_below_cost = false,
    } = req.body;

    const [existingRows] = await conn.query(
      `SELECT * FROM barang WHERE id_barang = ? FOR UPDATE`,
      [oldId]
    );
    if (existingRows.length === 0) {
      await safeRollback(conn);
      return res.status(404).json({ message: 'Barang tidak ditemukan.' });
    }
    const oldItem = existingRows[0];
    const targetId =
      id_barang === undefined ? oldId : String(id_barang || '').trim();
    if (!targetId) {
      await safeRollback(conn);
      return res.status(400).json({ message: 'SKU barang tidak boleh kosong.' });
    }
    if (/[\/\\?#%]/.test(targetId)) {
      await safeRollback(conn);
      return res.status(400).json({
        message: 'SKU barang tidak boleh mengandung karakter /, \\, ?, #, atau %.',
      });
    }

    const cleanNamaPut =
      nama_barang === undefined ? oldItem.nama_barang : String(nama_barang || '').trim();
    const cleanSatuanPut =
      satuan === undefined ? oldItem.satuan : String(satuan || '').trim();
    if (!cleanNamaPut || !cleanSatuanPut) {
      await safeRollback(conn);
      return res.status(400).json({ message: 'Nama barang dan satuan tidak boleh kosong.' });
    }

    // 1. Jika SKU diubah, pastikan tidak bentrok dengan barang lain
    if (targetId.toLowerCase() !== oldId.toLowerCase()) {
      const [idDup] = await conn.query(
        `SELECT id_barang, nama_barang FROM barang WHERE LOWER(id_barang) = LOWER(?) AND LOWER(id_barang) <> LOWER(?) LIMIT 1`,
        [targetId, oldId]
      );
      if (idDup.length > 0) {
        await safeRollback(conn);
        return res.status(409).json({
          message: `SKU "${targetId}" sudah dipakai oleh barang "${idDup[0].nama_barang}".`,
        });
      }
    }

    // 2. Pastikan kode_barcode tidak dipakai oleh barang lain (pertahankan lama bila tidak dikirim)
    const rawBarcode =
      kode_barcode === undefined
        ? oldItem.kode_barcode
        : kode_barcode && String(kode_barcode).trim()
        ? String(kode_barcode).trim()
        : null;
    const finalBarcode =
      rawBarcode && /^0\d{12}$/.test(rawBarcode) ? rawBarcode.slice(1) : rawBarcode;

    if (finalBarcode) {
      const [bcDup] = await conn.query(
        `SELECT id_barang, nama_barang FROM barang
         WHERE (kode_barcode = ? OR kode_barcode = ?) AND LOWER(id_barang) <> LOWER(?)
         LIMIT 1`,
        [finalBarcode, rawBarcode, oldId]
      );
      if (bcDup.length > 0) {
        await safeRollback(conn);
        return res.status(409).json({
          duplicateBarcode: true,
          existingBarang: bcDup[0],
          message: `Barcode ${finalBarcode} sudah dipakai oleh barang "${bcDup[0].nama_barang}" (${bcDup[0].id_barang}).`,
        });
      }
    }

    const hargaBeliPut =
      harga_beli === undefined ? Number(oldItem.harga_beli) : parseStrictNonNegative(harga_beli);
    const hargaJualPut =
      harga_jual === undefined ? Number(oldItem.harga_jual) : parseStrictNonNegative(harga_jual);
    const parsedStokPut =
      stok === undefined ? Number(oldItem.stok) : parseStrictNonNegative(stok);
    const stokMinPut =
      stok_minimal === undefined
        ? Number(oldItem.stok_minimal)
        : parseStrictNonNegative(stok_minimal);

    if (
      hargaBeliPut === null ||
      hargaJualPut === null ||
      parsedStokPut === null ||
      stokMinPut === null
    ) {
      await safeRollback(conn);
      return res.status(400).json({
        message: 'Harga beli, harga jual, stok, dan stok minimal wajib berupa angka dan tidak boleh bernilai negatif.',
      });
    }

    let newStok = roundQty(parsedStokPut);
    const oldStok = roundQty(oldItem.stok);
    const safeStokMinPut = roundQty(stokMinPut);

    // Validasi keberadaan id_kategori sebelum UPDATE (menutup DEF-SQA-01 tanpa bocor skema SQL)
    const cleanKatIdPut =
      id_kategori === undefined
        ? oldItem.id_kategori
        : String(id_kategori || '').trim() || 'KAT-01';
    const [katRowsPut] = await conn.query(
      `SELECT id_kategori FROM kategori WHERE id_kategori = ? LIMIT 1`,
      [cleanKatIdPut]
    );
    if (katRowsPut.length === 0) {
      await safeRollback(conn);
      return res.status(400).json({
        message: 'Kategori yang dipilih tidak ditemukan.',
      });
    }

    // Peringatan margin negatif (harga jual di bawah modal) kecuali dikonfirmasi eksplisit
    if (hargaJualPut < hargaBeliPut && !allow_below_cost) {
      await safeRollback(conn);
      return res.status(400).json({
        belowCost: true,
        message: `Harga jual (Rp ${hargaJualPut.toLocaleString('id-ID')}) lebih rendah dari harga beli modal (Rp ${hargaBeliPut.toLocaleString('id-ID')}). Konfirmasi jika memang ingin menjual di bawah modal.`,
      });
    }

    const nextFotoKemasan =
      foto_kemasan === undefined ? oldItem.foto_kemasan || '' : foto_kemasan || '';
    if (!isValidFotoKemasan(nextFotoKemasan)) {
      await safeRollback(conn);
      return res.status(400).json({
        message: 'Format foto kemasan tidak valid. Gunakan gambar JPG/PNG/WebP (maks. 500 KB) atau URL http/https yang valid.',
      });
    }

    // Proteksi stale stock: hindari menimpa transaksi pegawai yang masuk bersamaan saat form Edit terbuka
    let preservedConcurrentStok = false;
    const hasExpectedStok =
      expected_stok !== undefined &&
      expected_stok !== null &&
      expected_stok !== '' &&
      !Number.isNaN(Number(expected_stok));
    if (hasExpectedStok) {
      const expStok = roundQty(expected_stok);
      if (newStok === expStok) {
        if (oldStok !== expStok) {
          newStok = oldStok;
          preservedConcurrentStok = true;
        }
      } else if (oldStok !== expStok) {
        await safeRollback(conn);
        return res.status(409).json({
          staleStock: true,
          currentStok: oldStok,
          message: `Stok "${oldItem.nama_barang}" sudah berubah di server dari ${expStok} menjadi ${oldStok} ${cleanSatuanPut} saat form edit dibuka. Tutup lalu buka ulang form edit sebelum melakukan penyesuaian stok opname.`,
        });
      }
    }

    const diffStok = roundQty(newStok - oldStok);
    const nextLokasiPut =
      lokasi_penyimpanan === undefined
        ? oldItem.lokasi_penyimpanan || ''
        : lokasi_penyimpanan;

    // Saat mengganti SKU pada DB tanpa ON UPDATE CASCADE, nonaktifkan cek FK sementara dalam transaksi ini
    const isRenamingSku = targetId !== oldId;
    if (isRenamingSku) {
      await conn.query(`SET FOREIGN_KEY_CHECKS = 0`);
    }
    try {
      await conn.query(
        `UPDATE barang
         SET id_barang = ?, kode_barcode = ?, nama_barang = ?, id_kategori = ?, satuan = ?,
             lokasi_penyimpanan = ?, harga_beli = ?, harga_jual = ?, stok = ?, stok_minimal = ?, foto_kemasan = ?
         WHERE id_barang = ?`,
        [
          targetId,
          finalBarcode,
          cleanNamaPut,
          cleanKatIdPut,
          cleanSatuanPut,
          nextLokasiPut,
          hargaBeliPut,
          hargaJualPut,
          newStok,
          safeStokMinPut,
          nextFotoKemasan,
          oldId,
        ]
      );

      if (isRenamingSku) {
        await conn.query(`UPDATE detail_transaksi SET id_barang = ? WHERE id_barang = ?`, [
          targetId,
          oldId,
        ]);
        await conn.query(`UPDATE notifikasi SET id_barang = ? WHERE id_barang = ?`, [
          targetId,
          oldId,
        ]);
      }
    } finally {
      if (isRenamingSku) {
        try {
          await conn.query(`SET FOREIGN_KEY_CHECKS = 1`);
        } catch (_) {}
      }
    }

    // 3. Bila nilai stok diubah di Edit Barang, catat selisihnya sebagai Transaksi Penyesuaian Stok Opname
    let adjustmentInfo = '';
    if (diffStok !== 0) {
      let validUserId = req.user?.id_pengguna || null;
      if (!validUserId) {
        const [uRows] = await conn.query(`SELECT id_pengguna FROM pengguna LIMIT 1`);
        validUserId = uRows[0]?.id_pengguna || null;
      }

      if (validUserId) {
        const isMasuk = diffStok > 0;
        const absDiff = roundQty(Math.abs(diffStok));
        const id_transaksi = await generateUniqueTransaksiId(
          conn,
          isMasuk ? '#IN' : '#OUT',
          new Date()
        );
        const catatanPenyesuaian = isMasuk
          ? `Penyesuaian Stok Opname (+${absDiff} ${cleanSatuanPut})`
          : `Penyesuaian Stok Opname (-${absDiff} ${cleanSatuanPut})`;

        await conn.query(
          `INSERT INTO transaksi (id_transaksi, tanggal, jenis_transaksi, catatan, id_pengguna, nama_petugas)
           VALUES (?, NOW(), ?, ?, ?, ?)`,
          [
            id_transaksi,
            isMasuk ? 'Masuk' : 'Keluar',
            catatanPenyesuaian,
            validUserId,
            req.user?.nama || 'Admin',
          ]
        );

        if (isMasuk) {
          await conn.query(
            `INSERT INTO barang_masuk (id_transaksi, id_supplier, nama_supplier)
             VALUES (?, NULL, 'Penyesuaian Stok Opname')`,
            [id_transaksi]
          );
        } else {
          await conn.query(
            `INSERT INTO barang_keluar (id_transaksi, jenis_keluar)
             VALUES (?, 'Penyesuaian')`,
            [id_transaksi]
          );
        }

        await conn.query(
          `INSERT INTO detail_transaksi (id_transaksi, id_barang, jumlah, harga_beli_satuan, harga_jual_satuan)
           VALUES (?, ?, ?, ?, ?)`,
          [id_transaksi, targetId, absDiff, hargaBeliPut, hargaJualPut]
        );

        adjustmentInfo = ` Selisih stok (${isMasuk ? '+' : '-'}${absDiff} ${cleanSatuanPut}) tercatat di Riwayat Transaksi (${id_transaksi}).`;
      }
    }

    // 4. Sinkronkan notifikasi stok menipis (update/hapus otomatis bila stok sudah aman)
    await syncLowStockNotification(conn, {
      id_barang: targetId,
      nama_barang: cleanNamaPut,
      stok: newStok,
      stok_minimal: safeStokMinPut,
      satuan: cleanSatuanPut,
      validUserId: req.user?.id_pengguna || null,
    });

    await conn.commit();

    const [updated] = await pool.query(
      `SELECT b.*, k.nama_kategori FROM barang b LEFT JOIN kategori k ON b.id_kategori = k.id_kategori WHERE b.id_barang = ?`,
      [targetId]
    );

    res.json({
      message: `Data barang berhasil diperbarui.${adjustmentInfo}${
        preservedConcurrentStok
          ? ` (Stok tetap ${oldStok} ${cleanSatuanPut} mengikuti transaksi terbaru.)`
          : ''
      }`,
      barang: updated[0],
    });
  } catch (err) {
    await safeRollback(conn);
    if (err?.code === 'ER_NO_REFERENCED_ROW_2' || err?.errno === 1452) {
      return res.status(400).json({ message: 'Kategori yang dipilih tidak ditemukan.' });
    }
    sendServerError(res, err);
  } finally {
    conn.release();
  }
});

// UC-07: Hapus Barang (Tolak penghapusan langsung bila sudah memiliki riwayat transaksi, atau bersihkan transaksi yatim jika force=1)
app.delete('/api/barang/:id', requireAdmin, async (req, res) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const id = decodeURIComponent(req.params.id);
    const forceDelete = req.query.force === '1' || req.query.force === 'true';

    const [barangRows] = await conn.query(
      `SELECT id_barang, nama_barang, stok, satuan FROM barang WHERE id_barang = ? FOR UPDATE`,
      [id]
    );
    if (barangRows.length === 0) {
      await safeRollback(conn);
      return res.status(404).json({ message: 'Barang tidak ditemukan.' });
    }
    const item = barangRows[0];

    const [trxStats] = await conn.query(
      `SELECT
         COUNT(*) AS total_trx,
         COALESCE(SUM(CASE WHEN t.jenis_transaksi = 'Keluar' THEN 1 ELSE 0 END), 0) AS trx_keluar,
         COALESCE(SUM(CASE WHEN t.jenis_transaksi = 'Masuk' THEN 1 ELSE 0 END), 0) AS trx_masuk
       FROM detail_transaksi dt
       JOIN transaksi t ON dt.id_transaksi = t.id_transaksi
       WHERE dt.id_barang = ?`,
      [id]
    );

    const totalTrx = Number(trxStats[0]?.total_trx || 0);
    const trxKeluar = Number(trxStats[0]?.trx_keluar || 0);
    const trxMasuk = Number(trxStats[0]?.trx_masuk || 0);

    if (totalTrx > 0 && !forceDelete) {
      await safeRollback(conn);
      return res.status(409).json({
        hasTransactions: true,
        totalTrx,
        trxKeluar,
        trxMasuk,
        message: `Barang "${item.nama_barang}" (${id}) sudah memiliki ${totalTrx} riwayat transaksi (${trxMasuk} masuk, ${trxKeluar} keluar). Penghapusan ditolak agar laporan omzet penjualan masa lalu tetap akurat.`,
      });
    }

    // Jika forceDelete atau belum ada transaksi, ambil daftar id_transaksi terkait untuk pembersihan header yatim
    const [affectedTrxRows] = await conn.query(
      `SELECT DISTINCT id_transaksi FROM detail_transaksi WHERE id_barang = ?`,
      [id]
    );
    await conn.query(`DELETE FROM detail_transaksi WHERE id_barang = ?`, [id]);

    for (const r of affectedTrxRows) {
      const [rem] = await conn.query(
        `SELECT COUNT(*) AS cnt FROM detail_transaksi WHERE id_transaksi = ?`,
        [r.id_transaksi]
      );
      if (Number(rem[0]?.cnt || 0) === 0) {
        await conn.query(`DELETE FROM barang_masuk WHERE id_transaksi = ?`, [r.id_transaksi]);
        await conn.query(`DELETE FROM barang_keluar WHERE id_transaksi = ?`, [r.id_transaksi]);
        await conn.query(`DELETE FROM transaksi WHERE id_transaksi = ?`, [r.id_transaksi]);
      }
    }

    await conn.query(`DELETE FROM notifikasi WHERE id_barang = ?`, [id]);
    await conn.query(`DELETE FROM barang WHERE id_barang = ?`, [id]);
    await syncSupplierPasokanCount(conn, null, { recalcExact: true });

    const logId = generateLogId();
    await conn.query(
      `INSERT IGNORE INTO log_aktivitas (id_log, id_pengguna, waktu, aktivitas, hasil)
       VALUES (?, ?, NOW(), ?, 'BERHASIL')`,
      [
        logId,
        req.user?.id_pengguna || null,
        `Menghapus barang "${item.nama_barang}" (${id})${
          totalTrx > 0 ? ` beserta ${totalTrx} riwayat transaksinya` : ''
        }`,
      ]
    );

    await conn.commit();
    res.json({
      message:
        totalTrx > 0
          ? `Barang "${item.nama_barang}" beserta ${totalTrx} riwayat transaksinya berhasil dihapus.`
          : `Barang "${item.nama_barang}" berhasil dihapus.`,
    });
  } catch (err) {
    await safeRollback(conn);
    sendServerError(res, err);
  } finally {
    conn.release();
  }
});

// ============================================================================
// 3. KELOLA AKUN PEGAWAI (UC-08, FR-03, NFR-03)
// ============================================================================
app.get('/api/pegawai', requireAdmin, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT id_pengguna, nama, username, peran, jabatan_label, no_whatsapp, aktif, terakhir_aktif, created_at
       FROM pengguna
       ORDER BY created_at ASC`
    );
    res.json(rows.map(sanitizeUserRow));
  } catch (err) {
    sendServerError(res, err);
  }
});

app.post('/api/pegawai', requireAdmin, async (req, res) => {
  try {
    const {
      nama,
      username,
      kata_sandi_hash,
      peran = 'STAF_GUDANG',
      jabatan_label = 'Pegawai Gudang',
      no_whatsapp = '',
      aktif = 1,
    } = req.body;

    const cleanUsername = (username || '').trim().replace(/^@/, '');
    if (!nama || !cleanUsername || !kata_sandi_hash) {
      return res.status(400).json({ message: 'Nama lengkap, username, dan kata sandi wajib diisi.' });
    }
    if (String(kata_sandi_hash).trim().length < 8) {
      return res.status(400).json({ message: 'Kata sandi pegawai minimal 8 karakter.' });
    }

    const [exist] = await pool.query(`SELECT id_pengguna FROM pengguna WHERE username = ?`, [
      cleanUsername,
    ]);
    if (exist.length > 0) {
      return res.status(400).json({ message: 'Username sudah dipakai.' });
    }

    const cleanWaNew = String(no_whatsapp || '').trim();
    if (cleanWaNew) {
      const [waDup] = await pool.query(
        `SELECT id_pengguna FROM pengguna WHERE no_whatsapp = ? LIMIT 1`,
        [cleanWaNew]
      );
      if (waDup.length > 0) {
        return res.status(409).json({ message: 'Nomor WhatsApp sudah dipakai oleh akun lain.' });
      }
    }

    const prefix = peran === 'ADMIN' ? 'ADM' : 'STF';
    const id_pengguna = `${prefix}-${Date.now().toString().slice(-4)}`;
    const hashedPass = hashPassword(kata_sandi_hash);

    await pool.query(
      `INSERT INTO pengguna (id_pengguna, nama, username, kata_sandi_hash, peran, jabatan_label, no_whatsapp, aktif, terakhir_aktif)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Baru terdaftar')`,
      [
        id_pengguna,
        nama.trim(),
        cleanUsername,
        hashedPass,
        peran,
        jabatan_label,
        cleanWaNew,
        aktif ? 1 : 0,
      ]
    );

    const [created] = await pool.query(`SELECT * FROM pengguna WHERE id_pengguna = ?`, [
      id_pengguna,
    ]);
    res.status(201).json({
      message: 'Akun pegawai berhasil dibuat.',
      pegawai: sanitizeUserRow(created[0]),
    });
  } catch (err) {
    sendServerError(res, err);
  }
});

app.put('/api/pegawai/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const [existRows] = await pool.query(`SELECT * FROM pengguna WHERE id_pengguna = ? LIMIT 1`, [
      id,
    ]);
    if (existRows.length === 0) {
      return res.status(404).json({ message: 'Akun pegawai tidak ditemukan.' });
    }
    const oldUser = existRows[0];

    const { nama, username, kata_sandi_hash, peran, jabatan_label, no_whatsapp, aktif } = req.body;
    const nextNama = nama === undefined ? oldUser.nama : String(nama || '').trim();
    const nextUsername =
      username === undefined ? oldUser.username : String(username || '').trim().replace(/^@/, '');
    const nextPeran = peran === undefined ? oldUser.peran : peran;
    const nextJabatan = jabatan_label === undefined ? oldUser.jabatan_label : jabatan_label;
    const nextWa = no_whatsapp === undefined ? oldUser.no_whatsapp || '' : String(no_whatsapp || '').trim();
    const nextAktif = aktif === undefined ? (oldUser.aktif ? 1 : 0) : aktif ? 1 : 0;

    if (!nextNama || !nextUsername) {
      return res.status(400).json({ message: 'Nama lengkap dan username wajib diisi.' });
    }

    if (req.user && req.user.id_pengguna === id) {
      if (!nextAktif) {
        return res.status(400).json({
          message: 'Tidak dapat menonaktifkan akun Anda sendiri yang sedang digunakan.',
        });
      }
      if (nextPeran && nextPeran !== 'ADMIN') {
        return res.status(400).json({
          message: 'Tidak dapat mengubah peran akun Anda sendiri dari Administrator menjadi Pegawai.',
        });
      }
    }

    if (nextWa) {
      const [waDup] = await pool.query(
        `SELECT id_pengguna FROM pengguna WHERE no_whatsapp = ? AND id_pengguna <> ? LIMIT 1`,
        [nextWa, id]
      );
      if (waDup.length > 0) {
        return res.status(409).json({ message: 'Nomor WhatsApp sudah dipakai oleh akun lain.' });
      }
    }

    if (kata_sandi_hash && String(kata_sandi_hash).trim().length < 8) {
      return res.status(400).json({ message: 'Kata sandi baru minimal 8 karakter.' });
    }
    const hashedPass = kata_sandi_hash ? hashPassword(String(kata_sandi_hash).trim()) : '';
    const shouldBumpTokenVersion =
      Boolean(hashedPass) ||
      nextPeran !== oldUser.peran ||
      Boolean(nextAktif) !== Boolean(oldUser.aktif);

    await pool.query(
      `UPDATE pengguna
       SET nama = ?, username = ?, peran = ?, jabatan_label = ?, no_whatsapp = ?, aktif = ?
       ${hashedPass ? ', kata_sandi_hash = ?' : ''}
       ${shouldBumpTokenVersion ? ', token_version = token_version + 1' : ''}
       WHERE id_pengguna = ?`,
      hashedPass
        ? [nextNama, nextUsername, nextPeran, nextJabatan, nextWa, nextAktif, hashedPass, id]
        : [nextNama, nextUsername, nextPeran, nextJabatan, nextWa, nextAktif, id]
    );

    const [updated] = await pool.query(`SELECT * FROM pengguna WHERE id_pengguna = ?`, [id]);
    invalidateAuthUserCache(id);
    res.json({
      message: 'Data akun pegawai berhasil diperbarui.',
      pegawai: sanitizeUserRow(updated[0]),
    });
  } catch (err) {
    sendServerError(res, err);
  }
});

app.patch('/api/pegawai/:id/status', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { aktif } = req.body;
    if (typeof aktif !== 'boolean' && aktif !== 0 && aktif !== 1) {
      return res.status(400).json({ message: 'Nilai status aktif harus berupa boolean (true/false).' });
    }
    if (!aktif && req.user && req.user.id_pengguna === id) {
      return res.status(400).json({
        message: 'Tidak dapat menonaktifkan akun Anda sendiri yang sedang digunakan.',
      });
    }
    const [updRes] = await pool.query(`UPDATE pengguna SET aktif = ? WHERE id_pengguna = ?`, [
      aktif ? 1 : 0,
      id,
    ]);
    if (!updRes.affectedRows) {
      return res.status(404).json({ message: 'Akun pegawai tidak ditemukan.' });
    }
    invalidateAuthUserCache(id);
    res.json({ message: `Status akun berhasil diperbarui menjadi ${aktif ? 'Aktif' : 'Nonaktif'}.` });
  } catch (err) {
    sendServerError(res, err);
  }
});

app.delete('/api/pegawai/:id', requireAdmin, async (req, res) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const { id } = req.params;
    invalidateAuthUserCache(id);

    if (req.user && req.user.id_pengguna === id) {
      await safeRollback(conn);
      return res.status(400).json({
        message: 'Tidak dapat menghapus akun Anda sendiri yang sedang digunakan.',
      });
    }

    const [targetRows] = await conn.query(
      `SELECT id_pengguna, nama, username FROM pengguna WHERE id_pengguna = ? LIMIT 1`,
      [id]
    );
    if (targetRows.length === 0) {
      await safeRollback(conn);
      return res.status(404).json({ message: 'Akun pegawai tidak ditemukan.' });
    }
    const targetUser = targetRows[0];

    const forceDelete = req.query.force === '1' || req.query.force === 'true';

    // Lindungi jejak audit: jika pegawai punya riwayat transaksi, sarankan nonaktifkan akun (soft delete)
    const [trxCountRows] = await conn.query(
      `SELECT COUNT(*) AS cnt FROM transaksi WHERE id_pengguna = ?`,
      [id]
    );
    const totalTrx = Number(trxCountRows[0]?.cnt || 0);
    if (totalTrx > 0 && !forceDelete) {
      await safeRollback(conn);
      return res.status(409).json({
        hasTransactions: true,
        totalTrx,
        message: `Pegawai "${targetUser.nama}" (@${targetUser.username}) memiliki ${totalTrx} riwayat transaksi. Demi keutuhan audit, disarankan menonaktifkan akun (Nonaktif) daripada menghapus permanen.`,
      });
    }

    // Upayakan SET NULL agar id_pengguna transaksi/notifikasi tidak salah diatribusikan ke Admin;
    // bila skema SQL lama menolak NULL (NOT NULL), baru fallback ke ID Admin.
    const fallbackAdminId = req.user?.id_pengguna || null;
    try {
      await conn.query(`UPDATE transaksi SET id_pengguna = NULL WHERE id_pengguna = ?`, [id]);
    } catch (_) {
      if (fallbackAdminId) {
        await conn.query(`UPDATE transaksi SET id_pengguna = ? WHERE id_pengguna = ?`, [
          fallbackAdminId,
          id,
        ]);
      }
    }
    try {
      await conn.query(`UPDATE notifikasi SET id_admin = NULL WHERE id_admin = ?`, [id]);
    } catch (_) {
      if (fallbackAdminId) {
        await conn.query(`UPDATE notifikasi SET id_admin = ? WHERE id_admin = ?`, [
          fallbackAdminId,
          id,
        ]);
      }
    }
    await conn.query(`UPDATE log_aktivitas SET id_pengguna = NULL WHERE id_pengguna = ?`, [id]);
    await conn.query(`DELETE FROM pengguna WHERE id_pengguna = ?`, [id]);

    const logId = generateLogId();
    await conn.query(
      `INSERT IGNORE INTO log_aktivitas (id_log, id_pengguna, waktu, aktivitas, hasil)
       VALUES (?, ?, NOW(), ?, 'BERHASIL')`,
      [
        logId,
        fallbackAdminId,
        `Menghapus akun pegawai @${targetUser.username} (${targetUser.nama})`,
      ]
    );

    await conn.commit();
    res.json({ message: `Akun pegawai @${targetUser.username} (${targetUser.nama}) berhasil dihapus.` });
  } catch (err) {
    await safeRollback(conn);
    sendServerError(res, err);
  } finally {
    conn.release();
  }
});

// ============================================================================
// 4. DATA SUPPLIER (Halaman 6 UI)
// ============================================================================
app.get('/api/supplier', requireAuth, async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT
        s.*,
        CASE
          WHEN (
            SELECT COUNT(*)
            FROM barang_masuk bm
            WHERE bm.id_supplier = s.id_supplier
               OR LOWER(TRIM(bm.nama_supplier)) = LOWER(TRIM(s.nama_perusahaan))
          ) > 0 THEN (
            SELECT COUNT(DISTINCT dt.id_barang)
            FROM barang_masuk bm
            JOIN detail_transaksi dt ON bm.id_transaksi = dt.id_transaksi
            WHERE bm.id_supplier = s.id_supplier
               OR LOWER(TRIM(bm.nama_supplier)) = LOWER(TRIM(s.nama_perusahaan))
          )
          ELSE s.pasokan
        END AS pasokan_aktual
      FROM supplier s
      ORDER BY s.created_at DESC, s.id_supplier ASC
    `);
    res.json(
      rows.map((r) => ({
        ...r,
        pasokan: Number(r.pasokan_aktual ?? r.pasokan ?? 0),
      }))
    );
  } catch (err) {
    sendServerError(res, err);
  }
});

app.post('/api/supplier', requireAdmin, async (req, res) => {
  try {
    const {
      nama_perusahaan,
      kontak_pic,
      telepon = '',
      kota = '',
      pasokan = 0,
      aktif = 1,
    } = req.body;

    const cleanNamaSup = String(nama_perusahaan || '').trim();
    const cleanKontakSup = String(kontak_pic || '').trim();
    if (!cleanNamaSup || !cleanKontakSup) {
      return res.status(400).json({
        message: 'Nama perusahaan dan nama kontak wajib diisi.',
      });
    }

    const [dupSup] = await pool.query(
      `SELECT id_supplier, nama_perusahaan FROM supplier WHERE LOWER(TRIM(nama_perusahaan)) = LOWER(?) LIMIT 1`,
      [cleanNamaSup]
    );
    if (dupSup.length > 0) {
      return res.status(409).json({
        message: `Supplier "${dupSup[0].nama_perusahaan}" (${dupSup[0].id_supplier}) sudah terdaftar.`,
      });
    }

    const pasokanNum = parseStrictNonNegative(pasokan);
    if (pasokanNum === null) {
      return res.status(400).json({ message: 'Jumlah jenis barang (pasokan) harus berupa angka >= 0.' });
    }

    const id_supplier = await generateNextSequentialId(pool, 'supplier', 'id_supplier', 'SUP', 3);
    await pool.query(
      `INSERT INTO supplier (id_supplier, nama_perusahaan, kontak_pic, telepon, kota, pasokan, aktif)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        id_supplier,
        cleanNamaSup,
        cleanKontakSup,
        String(telepon ?? '').trim(),
        String(kota ?? '').trim(),
        Math.round(pasokanNum),
        aktif ? 1 : 0,
      ]
    );
    await syncSupplierPasokanCount(pool, id_supplier);

    const [created] = await pool.query(`SELECT * FROM supplier WHERE id_supplier = ?`, [
      id_supplier,
    ]);
    res.status(201).json({ message: 'Supplier berhasil ditambahkan.', supplier: created[0] });
  } catch (err) {
    sendServerError(res, err);
  }
});

app.put('/api/supplier/:id', requireAdmin, async (req, res) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const id = decodeURIComponent(req.params.id);
    const [existRows] = await conn.query(
      `SELECT * FROM supplier WHERE id_supplier = ? LIMIT 1 FOR UPDATE`,
      [id]
    );
    if (existRows.length === 0) {
      await safeRollback(conn);
      return res.status(404).json({ message: 'Supplier tidak ditemukan.' });
    }
    const oldSup = existRows[0];

    const { nama_perusahaan, kontak_pic, telepon, kota, pasokan, aktif } = req.body;
    const nextNama =
      nama_perusahaan === undefined ? oldSup.nama_perusahaan : String(nama_perusahaan || '').trim();
    const nextKontak =
      kontak_pic === undefined ? oldSup.kontak_pic : String(kontak_pic || '').trim();
    const nextTelepon =
      telepon === undefined ? oldSup.telepon || '' : String(telepon ?? '').trim();
    const nextKota =
      kota === undefined ? oldSup.kota || '' : String(kota ?? '').trim();
    const nextAktif =
      aktif === undefined ? (oldSup.aktif ? 1 : 0) : aktif ? 1 : 0;

    if (!nextNama || !nextKontak) {
      await safeRollback(conn);
      return res.status(400).json({
        message: 'Nama perusahaan dan nama kontak wajib diisi.',
      });
    }

    if (nextNama.toLowerCase() !== String(oldSup.nama_perusahaan || '').trim().toLowerCase()) {
      const [dupSup] = await conn.query(
        `SELECT id_supplier, nama_perusahaan FROM supplier
         WHERE LOWER(TRIM(nama_perusahaan)) = LOWER(?) AND id_supplier <> ?
         LIMIT 1`,
        [nextNama, id]
      );
      if (dupSup.length > 0) {
        await safeRollback(conn);
        return res.status(409).json({
          message: `Nama supplier "${dupSup[0].nama_perusahaan}" sudah digunakan oleh ${dupSup[0].id_supplier}.`,
        });
      }
    }

    const pasokanNumPut =
      pasokan === undefined ? Number(oldSup.pasokan || 0) : parseStrictNonNegative(pasokan);
    if (pasokanNumPut === null) {
      await safeRollback(conn);
      return res.status(400).json({ message: 'Jumlah jenis barang (pasokan) harus berupa angka >= 0.' });
    }

    await conn.query(
      `UPDATE supplier
       SET nama_perusahaan = ?, kontak_pic = ?, telepon = ?, kota = ?, pasokan = ?, aktif = ?
       WHERE id_supplier = ?`,
      [
        nextNama,
        nextKontak,
        nextTelepon,
        nextKota,
        Math.round(pasokanNumPut),
        nextAktif,
        id,
      ]
    );

    if (nextNama !== oldSup.nama_perusahaan) {
      await conn.query(
        `UPDATE barang_masuk
         SET nama_supplier = ?, id_supplier = ?
         WHERE id_supplier = ? OR (id_supplier IS NULL AND LOWER(TRIM(nama_supplier)) = LOWER(TRIM(?)))`,
        [nextNama, id, id, oldSup.nama_perusahaan]
      );
    }

    await conn.commit();
    const [updated] = await pool.query(`SELECT * FROM supplier WHERE id_supplier = ?`, [id]);
    res.json({ message: 'Data supplier berhasil diperbarui.', supplier: updated[0] });
  } catch (err) {
    await safeRollback(conn);
    sendServerError(res, err);
  } finally {
    conn.release();
  }
});

app.delete('/api/supplier/:id', requireAdmin, async (req, res) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const id = decodeURIComponent(req.params.id);
    const forceDelete = req.query.force === '1' || req.query.force === 'true';

    const [supRows] = await conn.query(
      `SELECT id_supplier, nama_perusahaan FROM supplier WHERE id_supplier = ? LIMIT 1 FOR UPDATE`,
      [id]
    );
    if (supRows.length === 0) {
      await safeRollback(conn);
      return res.status(404).json({ message: 'Supplier tidak ditemukan.' });
    }
    const sup = supRows[0];

    const [bmCountRows] = await conn.query(
      `SELECT COUNT(*) AS cnt FROM barang_masuk
       WHERE id_supplier = ? OR LOWER(TRIM(nama_supplier)) = LOWER(TRIM(?))`,
      [id, sup.nama_perusahaan]
    );
    const totalTrx = Number(bmCountRows[0]?.cnt || 0);
    if (totalTrx > 0 && !forceDelete) {
      await safeRollback(conn);
      return res.status(409).json({
        hasTransactions: true,
        totalTrx,
        message: `Supplier "${sup.nama_perusahaan}" (${id}) terhubung dengan ${totalTrx} riwayat barang masuk. Hapus paksa hanya akan melepas relasi ID tanpa menghilangkan catatan nama pemasok di riwayat.`,
      });
    }

    if (totalTrx > 0 && forceDelete) {
      await conn.query(`UPDATE barang_masuk SET id_supplier = NULL WHERE id_supplier = ?`, [id]);
    }

    await conn.query(`DELETE FROM supplier WHERE id_supplier = ?`, [id]);
    const logId = generateLogId();
    await conn.query(
      `INSERT IGNORE INTO log_aktivitas (id_log, id_pengguna, waktu, aktivitas, hasil)
       VALUES (?, ?, NOW(), ?, 'BERHASIL')`,
      [
        logId,
        req.user?.id_pengguna || null,
        `Menghapus supplier "${sup.nama_perusahaan}" (${id})${
          totalTrx > 0 ? ` (relasi pada ${totalTrx} riwayat barang masuk dilepas)` : ''
        }`,
      ]
    );
    await conn.commit();
    res.json({ message: `Supplier "${sup.nama_perusahaan}" berhasil dihapus.` });
  } catch (err) {
    await safeRollback(conn);
    sendServerError(res, err);
  } finally {
    conn.release();
  }
});

// ============================================================================
// 5. TRANSAKSI BARANG MASUK & KELUAR REAL MYSQL (UC-02, UC-03)
// ============================================================================
app.get('/api/transaksi', requireAuth, async (req, res) => {
  try {
    const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 500));
    const page = Math.max(1, Number(req.query.page) || 1);
    const offset =
      req.query.offset !== undefined && !Number.isNaN(Number(req.query.offset))
        ? Math.max(0, Number(req.query.offset))
        : (page - 1) * limit;

    const [[rows], [countRows]] = await Promise.all([
      pool.query(
        `
        SELECT 
          t.id_transaksi,
          t.tanggal,
          t.jenis_transaksi,
          t.catatan,
          t.id_pengguna,
          t.nama_petugas,
          dt.id_detail,
          dt.id_barang,
          b.nama_barang,
          b.satuan,
          dt.jumlah,
          dt.harga_beli_satuan,
          dt.harga_jual_satuan,
          bk.jenis_keluar,
          bm.nama_supplier
        FROM transaksi t
        JOIN detail_transaksi dt ON t.id_transaksi = dt.id_transaksi
        JOIN barang b ON dt.id_barang = b.id_barang
        LEFT JOIN barang_keluar bk ON t.id_transaksi = bk.id_transaksi
        LEFT JOIN barang_masuk bm ON t.id_transaksi = bm.id_transaksi
        ORDER BY t.tanggal DESC, dt.id_detail DESC
        LIMIT ? OFFSET ?
      `,
        [limit, offset]
      ),
      pool.query(`SELECT COUNT(*) AS total FROM detail_transaksi`),
    ]);
    const totalCount = Number(countRows[0]?.total || 0);
    res.setHeader('X-Total-Count', String(totalCount));
    res.setHeader('X-Has-More', offset + rows.length < totalCount ? 'true' : 'false');
    res.setHeader('Access-Control-Expose-Headers', 'X-Total-Count, X-Has-More');
    res.json(rows.map((r) => sanitizeTransaksiForRole(r, req.user?.peran)));
  } catch (err) {
    sendServerError(res, err);
  }
});

app.post('/api/transaksi', requireAuth, async (req, res) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const {
      jenis_transaksi, // 'Masuk' | 'Keluar'
      id_barang,
      jumlah,
      items, // Array opsional untuk transaksi multi-barang: [{ id_barang, jumlah }]
      keterangan, // 'Terjual' | 'Rusak' | 'Pajangan' | 'Pembelian'
      nama_supplier = '-',
      id_pengguna,
      nama_petugas = 'Petugas',
      tanggal,
    } = req.body;

    if (jenis_transaksi !== 'Masuk' && jenis_transaksi !== 'Keluar') {
      await safeRollback(conn);
      return res.status(400).json({
        success: false,
        message: 'Jenis transaksi harus bernilai "Masuk" atau "Keluar".',
      });
    }

    const isAdminUser = req.user?.peran === 'ADMIN';
    let dateObj = new Date();
    if (tanggal !== undefined && tanggal !== null && tanggal !== '') {
      if (!isAdminUser) {
        await safeRollback(conn);
        return res.status(403).json({
          success: false,
          message: 'Hanya Administrator yang dapat menentukan tanggal transaksi secara manual.',
        });
      }
      dateObj = new Date(tanggal);
      if (Number.isNaN(dateObj.getTime())) {
        await safeRollback(conn);
        return res.status(400).json({
          success: false,
          message: 'Format tanggal transaksi tidak valid.',
        });
      }
      if (dateObj.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
        await safeRollback(conn);
        return res.status(400).json({
          success: false,
          message: 'Tanggal transaksi tidak boleh melebihi 1 hari ke depan.',
        });
      }
    }

    const catatanFinal = String(
      keterangan || (jenis_transaksi === 'Keluar' ? 'Terjual' : 'Pembelian')
    )
      .trim()
      .slice(0, 255);

    if (
      jenis_transaksi === 'Keluar' &&
      catatanFinal === 'Penyesuaian' &&
      !isAdminUser
    ) {
      await safeRollback(conn);
      return res.status(403).json({
        success: false,
        message: 'Hanya Administrator yang dapat mencatat penyesuaian stok opname.',
      });
    }

    const rawItems =
      Array.isArray(items) && items.length > 0
        ? items
        : id_barang
        ? [{ id_barang, jumlah }]
        : [];

    if (rawItems.length === 0) {
      throw new Error('Pilih minimal 1 barang dan isi jumlah lebih dari 0.');
    }

    // Gabungkan item dengan id_barang yang sama dalam 1 faktur
    const mergedMap = new Map();
    for (const it of rawItems) {
      const code = String(it?.id_barang || '').trim();
      const qRaw = it?.jumlah;
      const q = roundQty(qRaw);
      if (!code || qRaw === null || qRaw === '' || !Number.isFinite(Number(qRaw)) || q <= 0) {
        throw new Error('Pilih barang dan isi jumlah lebih dari 0.');
      }
      mergedMap.set(code, roundQty((mergedMap.get(code) || 0) + q));
    }

    // Kunci baris barang & validasi ketersediaan stok terlebih dahulu
    const lockedItems = [];
    for (const [bId, q] of mergedMap.entries()) {
      const [barangRows] = await conn.query(
        `SELECT * FROM barang WHERE id_barang = ? FOR UPDATE`,
        [bId]
      );
      if (!barangRows.length) {
        throw new Error(`Barang (${bId}) tidak ditemukan.`);
      }
      const item = barangRows[0];
      if (jenis_transaksi === 'Keluar' && q > Number(item.stok)) {
        await safeRollback(conn);
        return res.status(400).json({
          success: false,
          message: `Stok tidak cukup. ${item.nama_barang} tinggal ${Number(item.stok)} ${item.satuan}, tidak bisa keluar ${q}.`,
        });
      }
      lockedItems.push({ item, qty: q });
    }

    // Pastikan id_pengguna valid terhadap FK tabel pengguna
    let validUserId = req.user?.id_pengguna || id_pengguna;
    if (validUserId) {
      const [uRows] = await conn.query(`SELECT id_pengguna FROM pengguna WHERE id_pengguna = ?`, [
        validUserId,
      ]);
      if (!uRows.length) validUserId = null;
    }
    if (!validUserId) {
      const [anyUser] = await conn.query(`SELECT id_pengguna FROM pengguna LIMIT 1`);
      if (!anyUser.length) {
        throw new Error('Belum ada akun pengguna.');
      }
      validUserId = anyUser[0].id_pengguna;
    }

    const prefix = jenis_transaksi === 'Masuk' ? '#IN' : '#OUT';
    const id_transaksi = await generateUniqueTransaksiId(conn, prefix, dateObj);

    await conn.query(
      `INSERT INTO transaksi (id_transaksi, tanggal, jenis_transaksi, catatan, id_pengguna, nama_petugas)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        id_transaksi,
        dateObj,
        jenis_transaksi,
        catatanFinal,
        validUserId,
        req.user?.nama || nama_petugas,
      ]
    );

    let resolvedSupplierId = null;
    if (jenis_transaksi === 'Keluar') {
      const jenisKeluarValid = ['Terjual', 'Rusak', 'Pajangan', 'Penyesuaian'].includes(catatanFinal)
        ? catatanFinal
        : 'Terjual';
      await conn.query(
        `INSERT INTO barang_keluar (id_transaksi, jenis_keluar) VALUES (?, ?)`,
        [id_transaksi, jenisKeluarValid]
      );
    } else {
      const cleanSupName = String(nama_supplier || '-').trim().slice(0, 150) || '-';
      const resolvedSup = await resolveSupplierForBarangMasuk(conn, cleanSupName);
      resolvedSupplierId = resolvedSup.id_supplier;
      await conn.query(
        `INSERT INTO barang_masuk (id_transaksi, id_supplier, nama_supplier) VALUES (?, ?, ?)`,
        [id_transaksi, resolvedSup.id_supplier, String(resolvedSup.nama_supplier || '-').slice(0, 150)]
      );
    }

    let lastNewStok = 0;
    let lastSatuan = '';
    let lastAlert = null;
    const whatsappAlerts = [];

    for (const { item, qty } of lockedItems) {
      await conn.query(
        `INSERT INTO detail_transaksi (id_transaksi, id_barang, jumlah, harga_beli_satuan, harga_jual_satuan)
         VALUES (?, ?, ?, ?, ?)`,
        [id_transaksi, item.id_barang, qty, Number(item.harga_beli), Number(item.harga_jual)]
      );

      const newStok = roundQty(
        jenis_transaksi === 'Keluar' ? Number(item.stok) - qty : Number(item.stok) + qty
      );
      lastNewStok = newStok;
      lastSatuan = item.satuan;

      await conn.query(`UPDATE barang SET stok = ? WHERE id_barang = ?`, [
        newStok,
        item.id_barang,
      ]);

      const alert = await syncLowStockNotification(conn, {
        id_barang: item.id_barang,
        nama_barang: item.nama_barang,
        stok: newStok,
        stok_minimal: Number(item.stok_minimal),
        satuan: item.satuan,
        validUserId,
      });
      if (alert) {
        lastAlert = alert;
        whatsappAlerts.push(alert);
      }
    }

    if (resolvedSupplierId) {
      await syncSupplierPasokanCount(conn, resolvedSupplierId);
    }

    await conn.commit();

    const summaryMsg =
      lockedItems.length === 1
        ? `Stok ${jenis_transaksi.toLowerCase()} tersimpan (${id_transaksi}). Sisa ${lastNewStok} ${lastSatuan}.`
        : `Transaksi ${jenis_transaksi.toLowerCase()} (${lockedItems.length} jenis barang) tersimpan (${id_transaksi}).`;

    res.status(201).json({
      success: true,
      message: summaryMsg,
      id_transaksi,
      stok_terbaru: lastNewStok,
      whatsappAlert: lastAlert,
      whatsappAlerts,
    });
  } catch (err) {
    await safeRollback(conn);
    if (err?.code || err?.errno || err?.sqlState) {
      return sendServerError(res, err, 'Transaksi gagal diproses. Silakan coba lagi.', { success: false });
    }
    res.status(400).json({ success: false, message: err.message });
  } finally {
    conn.release();
  }
});

// Batal / Koreksi Transaksi (Void) & Kembalikan Stok Otomatis (Khusus Admin)
app.delete('/api/transaksi/:id_detail', requireAdmin, async (req, res) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const paramId = decodeURIComponent(req.params.id_detail).trim();
    const isNumericDetailId = /^\d+$/.test(paramId);

    const [rows] = await conn.query(
      isNumericDetailId
        ? `SELECT dt.id_detail, dt.id_transaksi, dt.id_barang, dt.jumlah,
                  t.jenis_transaksi, t.catatan,
                  b.nama_barang, b.stok, b.stok_minimal, b.satuan
           FROM detail_transaksi dt
           JOIN transaksi t ON dt.id_transaksi = t.id_transaksi
           JOIN barang b ON dt.id_barang = b.id_barang
           WHERE dt.id_detail = ?
           FOR UPDATE`
        : `SELECT dt.id_detail, dt.id_transaksi, dt.id_barang, dt.jumlah,
                  t.jenis_transaksi, t.catatan,
                  b.nama_barang, b.stok, b.stok_minimal, b.satuan
           FROM detail_transaksi dt
           JOIN transaksi t ON dt.id_transaksi = t.id_transaksi
           JOIN barang b ON dt.id_barang = b.id_barang
           WHERE t.id_transaksi = ?
           FOR UPDATE`,
      [isNumericDetailId ? Number(paramId) : paramId]
    );

    if (rows.length === 0) {
      await safeRollback(conn);
      return res.status(404).json({
        success: false,
        message: 'Data transaksi tidak ditemukan.',
      });
    }

    // Validasi kecukupan stok untuk seluruh baris transaksi masuk terlebih dahulu
    const runningStok = new Map();
    for (const trx of rows) {
      const curStok = runningStok.has(trx.id_barang)
        ? runningStok.get(trx.id_barang)
        : roundQty(trx.stok);
      const qty = roundQty(trx.jumlah);
      if (trx.jenis_transaksi === 'Masuk' && curStok < qty) {
        await safeRollback(conn);
        return res.status(400).json({
          success: false,
          message: `Tidak bisa membatalkan transaksi masuk ini karena stok ${trx.nama_barang} saat ini (${curStok} ${trx.satuan}) lebih kecil dari jumlah masuk (${qty} ${trx.satuan}).`,
        });
      }
      const nextStok = roundQty(
        trx.jenis_transaksi === 'Keluar' ? curStok + qty : curStok - qty
      );
      runningStok.set(trx.id_barang, nextStok);
    }

    let lastRestoredStok = 0;
    const touchedTrxIds = new Set();
    for (const trx of rows) {
      const qty = roundQty(trx.jumlah);
      const restoredStok = runningStok.get(trx.id_barang);
      lastRestoredStok = restoredStok;
      touchedTrxIds.add(trx.id_transaksi);

      await conn.query(`UPDATE barang SET stok = ? WHERE id_barang = ?`, [
        restoredStok,
        trx.id_barang,
      ]);

      await conn.query(`DELETE FROM detail_transaksi WHERE id_detail = ?`, [trx.id_detail]);

      await syncLowStockNotification(conn, {
        id_barang: trx.id_barang,
        nama_barang: trx.nama_barang,
        stok: restoredStok,
        stok_minimal: Number(trx.stok_minimal),
        satuan: trx.satuan,
        validUserId: req.user?.id_pengguna || null,
      });

      const logId = generateLogId();
      await conn.query(
        `INSERT IGNORE INTO log_aktivitas (id_log, id_pengguna, waktu, aktivitas, hasil)
         VALUES (?, ?, NOW(), ?, 'BERHASIL')`,
        [
          logId,
          req.user?.id_pengguna || null,
          `Membatalkan transaksi ${trx.id_transaksi} (${trx.jenis_transaksi} ${qty} ${trx.satuan} ${trx.nama_barang}), stok kembali menjadi ${restoredStok} ${trx.satuan}`,
        ]
      );
    }

    // Bila tidak ada lagi item detail pada id_transaksi tersebut, hapus header transaksi
    for (const trxId of touchedTrxIds) {
      const [remaining] = await conn.query(
        `SELECT COUNT(*) AS cnt FROM detail_transaksi WHERE id_transaksi = ?`,
        [trxId]
      );
      if (Number(remaining[0]?.cnt || 0) === 0) {
        await conn.query(`DELETE FROM barang_masuk WHERE id_transaksi = ?`, [trxId]);
        await conn.query(`DELETE FROM barang_keluar WHERE id_transaksi = ?`, [trxId]);
        await conn.query(`DELETE FROM transaksi WHERE id_transaksi = ?`, [trxId]);
      }
    }

    await syncSupplierPasokanCount(conn, null, { recalcExact: true });
    await conn.commit();

    const firstTrx = rows[0];
    res.json({
      success: true,
      voidedCount: rows.length,
      message:
        rows.length === 1
          ? `Transaksi ${firstTrx.id_transaksi} (${firstTrx.nama_barang}) dibatalkan. Stok dikembalikan menjadi ${lastRestoredStok} ${firstTrx.satuan}.`
          : `Transaksi ${firstTrx.id_transaksi} (${rows.length} jenis barang) dibatalkan dan seluruh stok telah dikembalikan.`,
      stok_terbaru: lastRestoredStok,
    });
  } catch (err) {
    await safeRollback(conn);
    sendServerError(res, err, 'Terjadi kesalahan internal pada server.', { success: false });
  } finally {
    conn.release();
  }
});

// Kelola / Tandai Selesai Notifikasi Peringatan Stok Menipis (Khusus Admin)
app.delete('/api/notifikasi/:id', requireAdmin, async (req, res) => {
  try {
    const id = decodeURIComponent(req.params.id);
    const [delRes] = await pool.query(`DELETE FROM notifikasi WHERE id_notif = ?`, [id]);
    if (!delRes.affectedRows) {
      return res.status(404).json({ success: false, message: 'Peringatan stok tidak ditemukan.' });
    }
    res.json({ success: true, message: 'Peringatan stok ditandai selesai.' });
  } catch (err) {
    sendServerError(res, err, 'Terjadi kesalahan internal pada server.', { success: false });
  }
});

app.delete('/api/notifikasi', requireAdmin, async (req, res) => {
  try {
    await pool.query(`DELETE FROM notifikasi`);
    res.json({ success: true, message: 'Semua peringatan stok telah dibersihkan.' });
  } catch (err) {
    sendServerError(res, err, 'Terjadi kesalahan internal pada server.', { success: false });
  }
});

// ============================================================================
// 6. DASHBOARD, LAPORAN, & BOOTSTRAP PARALEL 1-REQUEST (UC-09..12)
// ============================================================================
async function buildDashboardPayload(preloadedBarangRows = null, peran = 'ADMIN') {
  const isAdmin = peran === 'ADMIN';
  const barangQueryPromise = preloadedBarangRows
    ? Promise.resolve([preloadedBarangRows])
    : pool.query(`
        SELECT b.*, k.nama_kategori
        FROM barang b
        LEFT JOIN kategori k ON b.id_kategori = k.id_kategori
        ORDER BY b.stok ASC
      `);

  const [
    [rawBarangRows],
    [kpiTrxRows],
    [komposisiRows],
    [trenRows],
    [notifikasiRows],
    [logRows],
  ] = await Promise.all([
    barangQueryPromise,
    pool.query(`
      SELECT
        COALESCE(SUM(CASE WHEN bk.jenis_keluar = 'Terjual' THEN dt.jumlah * dt.harga_jual_satuan ELSE 0 END), 0) AS total_nilai_penjualan,
        COUNT(DISTINCT CASE WHEN bk.jenis_keluar = 'Terjual' THEN t.id_transaksi END) AS total_trx_penjualan,
        COALESCE(SUM(CASE WHEN t.jenis_transaksi = 'Masuk' THEN dt.jumlah ELSE 0 END), 0) AS total_qty_masuk,
        COUNT(DISTINCT CASE WHEN t.jenis_transaksi = 'Masuk' THEN t.id_transaksi END) AS total_trx_masuk,
        COALESCE(SUM(CASE WHEN t.jenis_transaksi = 'Keluar' THEN dt.jumlah ELSE 0 END), 0) AS total_qty_keluar,
        COUNT(DISTINCT CASE WHEN t.jenis_transaksi = 'Keluar' THEN t.id_transaksi END) AS total_trx_keluar
      FROM transaksi t
      JOIN detail_transaksi dt ON t.id_transaksi = dt.id_transaksi
      LEFT JOIN barang_keluar bk ON t.id_transaksi = bk.id_transaksi
    `),
    pool.query(`
      SELECT 
        k.id_kategori,
        k.nama_kategori,
        COUNT(b.id_barang) AS jumlah_produk,
        COALESCE(SUM(b.stok), 0) AS total_stok,
        COALESCE(SUM(b.stok * b.harga_beli), 0) AS nilai_persediaan
      FROM kategori k
      LEFT JOIN barang b ON k.id_kategori = b.id_kategori
      GROUP BY k.id_kategori, k.nama_kategori
      ORDER BY nilai_persediaan DESC, jumlah_produk DESC
    `),
    isAdmin
      ? pool.query(`
          SELECT
            t.tanggal,
            (dt.jumlah * dt.harga_jual_satuan) AS nilai_penjualan
          FROM transaksi t
          JOIN barang_keluar bk ON t.id_transaksi = bk.id_transaksi
          JOIN detail_transaksi dt ON t.id_transaksi = dt.id_transaksi
          WHERE bk.jenis_keluar = 'Terjual'
          ORDER BY t.tanggal ASC
        `)
      : Promise.resolve([[]]),
    pool.query(
      `SELECT n.*, b.nama_barang,
        (
          SELECT s.telepon
          FROM barang_masuk bm
          JOIN detail_transaksi dt ON bm.id_transaksi = dt.id_transaksi
          JOIN transaksi t ON t.id_transaksi = bm.id_transaksi
          JOIN supplier s ON (bm.id_supplier = s.id_supplier OR LOWER(TRIM(bm.nama_supplier)) = LOWER(TRIM(s.nama_perusahaan)))
          WHERE dt.id_barang = n.id_barang AND s.aktif = 1 AND s.telepon <> ''
          ORDER BY t.tanggal DESC
          LIMIT 1
        ) AS supplier_telepon
       FROM notifikasi n
       LEFT JOIN barang b ON n.id_barang = b.id_barang
       ORDER BY n.waktu_kirim DESC
       LIMIT 15`
    ),
    isAdmin
      ? pool.query(`SELECT * FROM log_aktivitas ORDER BY waktu DESC LIMIT 20`)
      : Promise.resolve([[]]),
  ]);

  const barangSortedByStok = [...rawBarangRows].sort((a, b) => Number(a.stok) - Number(b.stok));
  const stokMenipis = barangSortedByStok
    .filter((b) => Number(b.stok) <= Number(b.stok_minimal))
    .map((b) => ({
      ...b,
      status_stok: Number(b.stok) <= Number(b.stok_minimal) * 0.5 ? 'Krisis' : 'Menipis',
    }));

  const totalProduk = rawBarangRows.length;
  const totalStokFisik = rawBarangRows.reduce((acc, b) => acc + Number(b.stok || 0), 0);
  const kpi = kpiTrxRows[0] || {};

  // NFR-03: Sembunyikan omzet, nilai modal persediaan (HPP), tren penjualan, & log audit dari STAF_GUDANG
  const safeKomposisi = isAdmin
    ? komposisiRows
    : komposisiRows
        .map(({ nilai_persediaan, ...rest }) => ({ ...rest, nilai_persediaan: null }))
        .sort((a, b) => Number(b.jumlah_produk) - Number(a.jumlah_produk));

  // Agregasi tren penjualan per bulan dalam zona waktu WIB (Asia/Jakarta)
  let trenPenjualan = [];
  if (isAdmin && Array.isArray(trenRows) && trenRows.length > 0) {
    const ymFmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
    });
    const labelFmt = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      month: 'short',
      year: 'numeric',
    });
    const buckets = new Map();
    for (const row of trenRows) {
      if (!row.tanggal) continue;
      const d = row.tanggal instanceof Date ? row.tanggal : new Date(row.tanggal);
      if (Number.isNaN(d.getTime())) continue;
      const ym = ymFmt.format(d).slice(0, 7);
      const label = labelFmt.format(d);
      const prev = buckets.get(ym) || { ym, label_bulan: label, total_penjualan: 0 };
      prev.total_penjualan += Number(row.nilai_penjualan || 0);
      buckets.set(ym, prev);
    }
    trenPenjualan = [...buckets.values()]
      .sort((a, b) => a.ym.localeCompare(b.ym))
      .slice(-12);
  }

  return {
    stokMenipis,
    totalProdukDb: totalProduk,
    stats: {
      totalProduk,
      totalStokFisik,
      totalNilaiPenjualan: isAdmin ? Number(kpi.total_nilai_penjualan || 0) : null,
      totalTrxPenjualan: isAdmin ? Number(kpi.total_trx_penjualan || 0) : 0,
      totalQtyMasuk: Number(kpi.total_qty_masuk || 0),
      totalTrxMasuk: Number(kpi.total_trx_masuk || 0),
      totalQtyKeluar: Number(kpi.total_qty_keluar || 0),
      totalTrxKeluar: Number(kpi.total_trx_keluar || 0),
    },
    komposisiKategori: safeKomposisi,
    trenPenjualan,
    notifikasi: notifikasiRows,
    logAktivitas: isAdmin ? logRows : [],
  };
}

async function buildLaporanPayload(preloadedBarangRows = null) {
  const stokSisaPromise = preloadedBarangRows
    ? Promise.resolve([
        [...preloadedBarangRows]
          .map((b) => ({
            ...b,
            nilai_modal: Number(b.stok || 0) * Number(b.harga_beli || 0),
            nilai_jual: Number(b.stok || 0) * Number(b.harga_jual || 0),
          }))
          .sort(
            (a, b) =>
              String(a.nama_kategori || '').localeCompare(String(b.nama_kategori || '')) ||
              String(a.nama_barang || '').localeCompare(String(b.nama_barang || ''))
          ),
      ])
    : pool.query(`
        SELECT b.*, k.nama_kategori,
               (b.stok * b.harga_beli) AS nilai_modal,
               (b.stok * b.harga_jual) AS nilai_jual
        FROM barang b
        LEFT JOIN kategori k ON b.id_kategori = k.id_kategori
        ORDER BY k.nama_kategori ASC, b.nama_barang ASC
      `);

  const [[stokSisa], [penjualan]] = await Promise.all([
    stokSisaPromise,
    pool.query(`
      SELECT 
        t.id_transaksi,
        t.tanggal,
        t.nama_petugas,
        b.id_barang,
        b.nama_barang,
        b.satuan,
        k.nama_kategori,
        bk.jenis_keluar,
        dt.jumlah,
        dt.harga_beli_satuan,
        dt.harga_jual_satuan,
        (dt.jumlah * dt.harga_jual_satuan) AS total_penjualan,
        (dt.jumlah * dt.harga_beli_satuan) AS total_modal,
        (dt.jumlah * (dt.harga_jual_satuan - dt.harga_beli_satuan)) AS laba_kotor
      FROM transaksi t
      JOIN barang_keluar bk ON t.id_transaksi = bk.id_transaksi
      JOIN detail_transaksi dt ON t.id_transaksi = dt.id_transaksi
      JOIN barang b ON dt.id_barang = b.id_barang
      LEFT JOIN kategori k ON b.id_kategori = k.id_kategori
      WHERE bk.jenis_keluar = 'Terjual'
      ORDER BY t.tanggal DESC
    `),
  ]);

  return { stokSisa, penjualan };
}

// Endpoint terpadu 1-request saat masuk ke Dashboard agar tidak memicu 7 serverless cold-start terpisah
app.get('/api/bootstrap', requireAuth, async (req, res) => {
  try {
    const isAdmin = req.user?.peran === 'ADMIN';

    const [
      [barangRows],
      [kategoriRows],
      [supplierRows],
      [transaksiRows],
      [trxCountRows],
      pegawaiRes,
    ] = await Promise.all([
      pool.query(`
        SELECT b.*, k.nama_kategori
        FROM barang b
        LEFT JOIN kategori k ON b.id_kategori = k.id_kategori
        ORDER BY b.created_at DESC, b.id_barang ASC
      `),
      pool.query(`SELECT * FROM kategori ORDER BY id_kategori ASC`),
      pool.query(`
        SELECT
          s.*,
          CASE
            WHEN (
              SELECT COUNT(*)
              FROM barang_masuk bm
              WHERE bm.id_supplier = s.id_supplier
                 OR LOWER(TRIM(bm.nama_supplier)) = LOWER(TRIM(s.nama_perusahaan))
            ) > 0 THEN (
              SELECT COUNT(DISTINCT dt.id_barang)
              FROM barang_masuk bm
              JOIN detail_transaksi dt ON bm.id_transaksi = dt.id_transaksi
              WHERE bm.id_supplier = s.id_supplier
                 OR LOWER(TRIM(bm.nama_supplier)) = LOWER(TRIM(s.nama_perusahaan))
            )
            ELSE s.pasokan
          END AS pasokan_aktual
        FROM supplier s
        ORDER BY s.created_at DESC, s.id_supplier ASC
      `),
      pool.query(`
        SELECT 
          t.id_transaksi,
          t.tanggal,
          t.jenis_transaksi,
          t.catatan,
          t.id_pengguna,
          t.nama_petugas,
          dt.id_detail,
          dt.id_barang,
          b.nama_barang,
          b.satuan,
          dt.jumlah,
          dt.harga_beli_satuan,
          dt.harga_jual_satuan,
          bk.jenis_keluar,
          bm.nama_supplier
        FROM transaksi t
        JOIN detail_transaksi dt ON t.id_transaksi = dt.id_transaksi
        JOIN barang b ON dt.id_barang = b.id_barang
        LEFT JOIN barang_keluar bk ON t.id_transaksi = bk.id_transaksi
        LEFT JOIN barang_masuk bm ON t.id_transaksi = bm.id_transaksi
        ORDER BY t.tanggal DESC, dt.id_detail DESC
        LIMIT 500 OFFSET 0
      `),
      pool.query(`SELECT COUNT(*) AS total FROM detail_transaksi`),
      isAdmin
        ? pool.query(`
            SELECT id_pengguna, nama, username, peran, jabatan_label, no_whatsapp, aktif, terakhir_aktif, created_at
            FROM pengguna
            ORDER BY created_at ASC
          `)
        : Promise.resolve([[]]),
    ]);

    const [dashboard, laporan] = await Promise.all([
      buildDashboardPayload(barangRows, req.user?.peran),
      isAdmin ? buildLaporanPayload(barangRows) : Promise.resolve({ stokSisa: [], penjualan: [] }),
    ]);

    const safeBarangRows = barangRows.map((r) => sanitizeBarangForRole(r, req.user?.peran));
    const safeTransaksiRows = transaksiRows.map((r) => sanitizeTransaksiForRole(r, req.user?.peran));
    const safeDashboard = {
      ...dashboard,
      stokMenipis: (dashboard.stokMenipis || []).map((r) =>
        sanitizeBarangForRole(r, req.user?.peran)
      ),
    };

    res.json({
      success: true,
      user: req.user,
      barang: safeBarangRows,
      kategori: kategoriRows,
      pegawai: (pegawaiRes[0] || []).map(sanitizeUserRow),
      supplier: supplierRows.map((r) => ({
        ...r,
        pasokan: Number(r.pasokan_aktual ?? r.pasokan ?? 0),
      })),
      transaksi: safeTransaksiRows,
      transaksiTotal: Number(trxCountRows[0]?.total || safeTransaksiRows.length),
      dashboard: safeDashboard,
      laporan,
    });
  } catch (err) {
    sendServerError(res, err, 'Terjadi kesalahan internal pada server.', { success: false });
  }
});

app.get('/api/dashboard', requireAuth, async (req, res) => {
  try {
    const payload = await buildDashboardPayload(null, req.user?.peran);
    res.json({
      ...payload,
      stokMenipis: (payload.stokMenipis || []).map((r) =>
        sanitizeBarangForRole(r, req.user?.peran)
      ),
    });
  } catch (err) {
    sendServerError(res, err);
  }
});

app.get('/api/laporan', requireAdmin, async (req, res) => {
  try {
    const payload = await buildLaporanPayload();
    res.json(payload);
  } catch (err) {
    sendServerError(res, err);
  }
});

// ============================================================================
// 7. JEMBATAN SCANNER HP -> LAPTOP (REAL-TIME SSE + QR CODE LOKAL)
// ============================================================================
const scannerBridgeClients = new Set();

function getLocalLanIp() {
  const ifaces = os.networkInterfaces();
  const candidates = [];
  for (const [name, list] of Object.entries(ifaces)) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) {
        const isWifi = /wi-fi|wifi|wlan/i.test(name);
        const isEthernet = /^ethernet$/i.test(name.trim());
        const isVirtual = /vethernet|virtual|vmware|vbox|docker|tailscale|loopback/i.test(name);
        const endsWithDotOne = net.address.endsWith('.1');
        candidates.push({
          address: net.address,
          score:
            (isWifi ? 30 : 0) +
            (isEthernet ? 15 : 0) +
            (net.address.startsWith('192.168.') ? 5 : 0) -
            (endsWithDotOne ? 20 : 0) -
            (isVirtual ? 40 : 0),
        });
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.address || '127.0.0.1';
}

let httpsActive = false;

function ensureLocalHttpsCert() {
  const certDir = path.resolve('server/certs');
  const keyPath = path.join(certDir, 'lan-key.pem');
  const certPath = path.join(certDir, 'lan-cert.pem');
  if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
    return {
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath),
    };
  }

  const opensslCandidates =
    process.platform === 'win32'
      ? ['C:\\Program Files\\Git\\usr\\bin\\openssl.exe', 'openssl']
      : ['/usr/bin/openssl', '/bin/openssl', 'openssl'];
  let opensslBin = null;
  for (const c of opensslCandidates) {
    if (c === 'openssl' || fs.existsSync(c)) {
      opensslBin = c;
      break;
    }
  }
  if (!opensslBin) return null;

  try {
    fs.mkdirSync(certDir, { recursive: true });
    const lanIp = getLocalLanIp();
    execSync(
      `"${opensslBin}" req -x509 -newkey rsa:2048 -nodes -sha256 -days 825 -keyout "${keyPath}" -out "${certPath}" -subj "/CN=TokoSembakoHMulyono" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:${lanIp}"`,
      {
        stdio: 'ignore',
        env: { ...process.env, MSYS_NO_PATHCONV: '1' },
      }
    );
    if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
      return {
        key: fs.readFileSync(keyPath),
        cert: fs.readFileSync(certPath),
      };
    }
  } catch (_) {}
  return null;
}

app.get('/api/scanner-bridge/info', requireAuth, async (req, res) => {
  try {
    if (req.query.rotate === '1' && req.user?.peran === 'ADMIN') {
      bridgePairingKey = crypto.randomBytes(3).toString('hex').toUpperCase();
    }
    const ip = getLocalLanIp();
    const port = req.query.port || '5173';
    const appUrl = `http://${ip}:${port}`;
    const url = `http://${ip}:${port}/?hp-scan=1&pair=${encodeURIComponent(bridgePairingKey)}`;
    const httpsAppUrl = httpsActive ? `https://${ip}:${HTTPS_PORT}` : appUrl;
    const httpsUrl = httpsActive
      ? `https://${ip}:${HTTPS_PORT}/?hp-scan=1&pair=${encodeURIComponent(bridgePairingKey)}`
      : url;
    let qrSvg = '';
    try {
      const qr = await writeBarcode(httpsUrl, {
        format: 'QRCode',
        sizeHint: 190,
        ecLevel: 'M',
      });
      qrSvg = qr?.svg || '';
    } catch (_) {}

    res.json({
      ip,
      appUrl,
      url,
      httpsActive,
      httpsPort: HTTPS_PORT,
      httpsAppUrl,
      httpsUrl,
      pairingKey: bridgePairingKey,
      qrSvg,
      connectedLaptops: scannerBridgeClients.size,
    });
  } catch (err) {
    sendServerError(res, err);
  }
});

app.post('/api/scanner-bridge/ticket', requireAuth, (req, res) => {
  const ticket = createSseTicket(req.user);
  res.json({ success: true, ticket, expiresInSec: 60 });
});

app.get('/api/scanner-bridge/stream', bridgeRateLimiter, requireAuthOrBridgePair, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`data: ${JSON.stringify({ type: 'connected' })}\n\n`);

  scannerBridgeClients.add(res);
  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch (_) {}
  }, 20000);

  req.on('close', () => {
    clearInterval(keepAlive);
    scannerBridgeClients.delete(res);
  });
});

app.post('/api/scanner-bridge/push', bridgeRateLimiter, requireAuthOrBridgePair, (req, res) => {
  const code = String(req.body?.code || '').trim();
  if (!code) {
    return res.status(400).json({ success: false, message: 'Kode barcode kosong.' });
  }
  const payload = JSON.stringify({ type: 'scan', code, time: Date.now() });
  let delivered = 0;
  for (const client of scannerBridgeClients) {
    try {
      client.write(`data: ${payload}\n\n`);
      delivered++;
    } catch (_) {
      scannerBridgeClients.delete(client);
    }
  }
  res.json({ success: true, code, delivered });
});

// Sajikan juga build produksi (dist/) agar http://<IP_WIFI>:3001 dapat langsung diakses dari HP
const distDir = path.resolve('dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    const indexHtml = path.join(distDir, 'index.html');
    if (fs.existsSync(indexHtml)) {
      return res.sendFile(indexHtml);
    }
    next();
  });
}

// Global error handler agar payload JSON rusak atau error tak terduga tidak membocorkan stack trace HTML
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400)) {
    return res.status(400).json({ success: false, message: 'Format data JSON tidak valid.' });
  }
  return sendServerError(res, err, 'Terjadi kesalahan internal pada server.', { success: false });
});

function freePortIfInUse(port) {
  if (process.platform !== 'win32') {
    return;
  }
  try {
    const netstatOut = execSync(`netstat -ano | findstr :${port}`, {
      encoding: 'utf8',
    });
    const pids = new Set();
    for (const line of netstatOut.split(/\r?\n/).filter(Boolean)) {
      if (line.includes('LISTENING')) {
        const parts = line.trim().split(/\s+/);
        const pid = Number(parts[parts.length - 1]);
        if (pid && pid !== process.pid && pid !== process.ppid) {
          pids.add(pid);
        }
      }
    }
    for (const pid of pids) {
      try {
        execSync(`taskkill /F /PID ${pid}`, { stdio: 'ignore' });
      } catch (_) {}
    }
  } catch (_) {}
}

function startHttpsLanServer(retry = 2) {
  if (process.env.DISABLE_LOCAL_HTTPS === '1') return;
  const creds = ensureLocalHttpsCert();
  if (!creds) return;
  try {
    const httpsServer = https.createServer(creds, app);
    httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
      httpsActive = true;
      const lanIp = getLocalLanIp();
      console.log(
        `🔒 Server HTTPS Kamera Live HP berjalan di https://${lanIp}:${HTTPS_PORT}`
      );
    });
    httpsServer.on('error', (err) => {
      if (err.code === 'EADDRINUSE' && retry > 0) {
        if (retry === 1) freePortIfInUse(HTTPS_PORT);
        setTimeout(() => startHttpsLanServer(retry - 1), 450);
      }
    });
  } catch (_) {}
}

function startHttpServer(retry = 2) {
  const server = app.listen(PORT, '0.0.0.0', () => {
    const lanIp = getLocalLanIp();
    console.log(`🚀 Server Backend API berjalan di http://localhost:${PORT}`);
    console.log(`📱 Akses Wi-Fi HP (Vite): http://${lanIp}:5173`);
    console.log(`📱 Akses Wi-Fi HP (Server): http://${lanIp}:${PORT}`);
    startHttpsLanServer();
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE' && retry > 0) {
      if (retry === 1) {
        console.log(`⚠️ Port ${PORT} sedang terpakai proses lama, membebaskan port ${PORT}...`);
        freePortIfInUse(PORT);
      }
      setTimeout(() => startHttpServer(retry - 1), 450);
    } else if (err.code === 'EADDRINUSE') {
      console.log(`ℹ️ Server Backend API sudah aktif berjalan di http://localhost:${PORT}`);
    } else {
      console.error('❌ Server error:', err.message);
    }
  });
}

if (!process.env.VERCEL) {
  startHttpServer();
  ensureDbReady().catch(() => {});
}

export default app;
