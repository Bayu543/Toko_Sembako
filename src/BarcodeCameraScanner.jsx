import React, { useState, useEffect, useRef } from 'react';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import Quagga from '@ericblade/quagga2';
import { getStoredAuthSession } from './utils/authSession.js';
import { sanitizeSvgMarkup } from './utils/formatters.js';
import {
  Camera,
  CameraOff,
  RefreshCw,
  ImageUp,
  ScanBarcode,
  CheckCircle2,
  AlertCircle,
  Zap,
  Crosshair,
  ZoomIn,
  Volume2,
  Smartphone,
  FlipHorizontal2,
} from 'lucide-react';

prepareZXingModule({
  overrides: {
    locateFile: (path) => {
      if (path.endsWith('.wasm')) return '/zxing_reader.wasm';
      return path;
    },
  },
  fireImmediately: true,
});

// Dukung semua format barcode produk & karton grosir (tanpa ITF bebas & Codabar yang tanpa checksum)
const RETAIL_FORMATS = ['EAN13', 'UPCA', 'EAN8', 'UPCE', 'ITF14', 'Code128', 'QRCode'];
const LINEAR_RETAIL_FORMATS = ['EAN13', 'UPCA', 'EAN8', 'UPCE', 'ITF14', 'Code128'];

// Opsi presisi tinggi (3 baris identik -> langsung eksekusi instan!)
const ZXING_HIGH_CONF = {
  tryHarder: true,
  tryRotate: true,
  tryInvert: true,
  tryDownscale: true,
  tryDenoise: false,
  minLineCount: 3,
  maxNumberOfSymbols: 2,
  formats: RETAIL_FORMATS,
};

// Opsi sensitif untuk webcam laptop (minLineCount: 1 agar tetap terbaca walau hanya 1 jalur fokus!)
const ZXING_FAST_LIVE = {
  tryHarder: true,
  tryRotate: true,
  tryInvert: true,
  tryDownscale: true,
  tryDenoise: false,
  minLineCount: 1,
  maxNumberOfSymbols: 3,
  formats: RETAIL_FORMATS,
};

const ZXING_STRIP_GLOBAL = {
  tryHarder: true,
  tryRotate: false,
  tryInvert: true,
  tryDownscale: false,
  tryDenoise: false,
  binarizer: 'GlobalHistogram',
  minLineCount: 1,
  maxNumberOfSymbols: 2,
  formats: LINEAR_RETAIL_FORMATS,
};

const ZXING_STRIP_LOCAL = {
  tryHarder: true,
  tryRotate: false,
  tryInvert: true,
  tryDownscale: false,
  tryDenoise: false,
  binarizer: 'LocalAverage',
  minLineCount: 1,
  maxNumberOfSymbols: 2,
  formats: LINEAR_RETAIL_FORMATS,
};

// ============================================================================
// BUNYI "BEEP!" SCANNER KASIR (WEB AUDIO API + WAV FALLBACK)
// ============================================================================
let sharedAudioCtx = null;
let cachedBeepWavUrl = null;

function getBeepWavUrl() {
  if (cachedBeepWavUrl) return cachedBeepWavUrl;
  try {
    const sampleRate = 44100;
    const durationSec = 0.17;
    const numSamples = Math.floor(sampleRate * durationSec);
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);

    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, numSamples * 2, true);

    const freq = 2200;
    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      const env =
        t < 0.006
          ? t / 0.006
          : t > durationSec - 0.025
          ? (durationSec - t) / 0.025
          : 1.0;
      const fundamental = Math.sin(2 * Math.PI * freq * t);
      const harmonic = 0.35 * Math.sin(2 * Math.PI * freq * 2 * t);
      const sample = Math.max(-1, Math.min(1, (fundamental + harmonic) * 0.82 * env));
      view.setInt16(44 + i * 2, sample * 32767, true);
    }

    const blob = new Blob([buffer], { type: 'audio/wav' });
    cachedBeepWavUrl = URL.createObjectURL(blob);
    return cachedBeepWavUrl;
  } catch (_) {
    return null;
  }
}

export function unlockScannerAudio() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
        sharedAudioCtx = new AudioCtx();
      }
      if (sharedAudioCtx.state === 'suspended') {
        sharedAudioCtx.resume().catch(() => {});
      }
    }
    getBeepWavUrl();
  } catch (_) {}
}

if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', unlockScannerAudio, { passive: true });
  window.addEventListener('keydown', unlockScannerAudio, { passive: true });
}

export function playScannerBeep() {
  let playedWebAudio = false;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
        sharedAudioCtx = new AudioCtx();
      }
      if (sharedAudioCtx.state === 'suspended') {
        sharedAudioCtx.resume().catch(() => {});
      }

      const now = sharedAudioCtx.currentTime;
      const osc1 = sharedAudioCtx.createOscillator();
      const osc2 = sharedAudioCtx.createOscillator();
      const gain = sharedAudioCtx.createGain();

      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(2200, now);

      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(4400, now);

      gain.gain.setValueAtTime(0.01, now);
      gain.gain.linearRampToValueAtTime(0.82, now + 0.008);
      gain.gain.setValueAtTime(0.82, now + 0.145);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(sharedAudioCtx.destination);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.185);
      osc2.stop(now + 0.185);
      playedWebAudio = sharedAudioCtx.state === 'running';
    }
  } catch (_) {}

  try {
    const wavUrl = getBeepWavUrl();
    if (wavUrl && !playedWebAudio) {
      const audio = new Audio(wavUrl);
      audio.volume = 0.95;
      audio.play().catch(() => {});
    }
  } catch (_) {}
}

/**
 * Ekspansi UPC-E (8 digit yang diawali 0 atau 1) menjadi UPC-A (12 digit) untuk cek Mod-10
 */
function expandUPCEToUPCA(upce) {
  if (!/^[01]\d{7}$/.test(upce)) return null;
  const ns = upce[0];
  const d1 = upce[1];
  const d2 = upce[2];
  const d3 = upce[3];
  const d4 = upce[4];
  const d5 = upce[5];
  const d6 = upce[6];
  const check = upce[7];

  let middle = '';
  if (d6 === '0' || d6 === '1' || d6 === '2') {
    middle = `${d1}${d2}${d6}0000${d3}${d4}${d5}`;
  } else if (d6 === '3') {
    middle = `${d1}${d2}${d3}00000${d4}${d5}`;
  } else if (d6 === '4') {
    middle = `${d1}${d2}${d3}${d4}00000${d5}`;
  } else {
    middle = `${d1}${d2}${d3}${d4}${d5}0000${d6}`;
  }
  return `${ns}${middle}${check}`;
}

function isValidGS1Mod10(code) {
  if (!/^\d+$/.test(code)) return false;
  const len = code.length;
  if (len !== 14 && len !== 13 && len !== 12 && len !== 8) return false;
  if (/^(\d)\1+$/.test(code)) return false;

  let sum = 0;
  for (let i = 0; i < len - 1; i++) {
    const digit = code.charCodeAt(i) - 48;
    const weight = (len - 1 - i) % 2 === 1 ? 3 : 1;
    sum += digit * weight;
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  if (checkDigit === code.charCodeAt(len - 1) - 48) return true;

  // Bila 8 digit adalah UPC-E (diawali 0 atau 1), cek Mod-10 pada bentuk 12 digit UPC-A-nya
  if (len === 8 && (code[0] === '0' || code[0] === '1')) {
    const expanded = expandUPCEToUPCA(code);
    if (expanded) return isValidGS1Mod10(expanded);
  }
  return false;
}

function normalizeRetailBarcode(rawCode) {
  const c = (rawCode || '').trim();
  // Kanonisasi EAN-13 yang diawali '0' (misal 0089686... Indomie) menjadi 12 digit UPC-A standar (089686...)
  if (/^0\d{12}$/.test(c) && isValidGS1Mod10(c)) {
    return c.slice(1);
  }
  return c;
}

function isPlausibleBarcode(rawCode) {
  const code = (rawCode || '').trim();
  if (!code || code.length < 4) return false;
  if (/^\d+$/.test(code)) {
    if (code.length === 14 || code.length === 13 || code.length === 12 || code.length === 8) {
      return isValidGS1Mod10(code);
    }
    return false;
  }
  return /^[A-Za-z0-9\-_/.:]+$/.test(code);
}

// ============================================================================
// ENGINE KHUSUS WEBCAM BURAM / JARAK DEKAT / PANTULAN PLASTIK / BOTOL MELENGKUNG:
// Continuous Grayscale Correlation + 5-Scale Landweber Deconvolution (EAN-13, UPC-A, EAN-8)
// Tidak memakai thresholding hitam-putih kaku sehingga tetap akurat walau blur berat!
// ============================================================================
const EAN_L_BITS = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
const EAN_G_BITS = ['0100111','0110011','0011011','0100001','0011101','0111001','0000101','0010001','0001001','0010111'];
const EAN_R_BITS = ['1110010','1100110','1101100','1000010','1011100','1001110','1010000','1000100','1001000','1110100'];
const EAN_PARITY_MAP = {
  LLLLLL: 0, LLGLGG: 1, LLGGLG: 2, LLGGGL: 3, LGLLGG: 4,
  LGGLLG: 5, LGGGLL: 6, LGLGLG: 7, LGLGGL: 8, LGGLGL: 9,
};

function makeZeroMeanUnitVecs(bitStrings) {
  return bitStrings.map((s) => {
    const v = new Float32Array(7);
    let mean = 0;
    for (let i = 0; i < 7; i++) {
      v[i] = s[i] === '1' ? 1 : -1;
      mean += v[i];
    }
    mean /= 7;
    let norm = 0;
    for (let i = 0; i < 7; i++) {
      v[i] -= mean;
      norm += v[i] * v[i];
    }
    norm = Math.sqrt(norm);
    for (let i = 0; i < 7; i++) v[i] /= norm;
    return v;
  });
}

const EAN_L_VEC = makeZeroMeanUnitVecs(EAN_L_BITS);
const EAN_G_VEC = makeZeroMeanUnitVecs(EAN_G_BITS);
const EAN_R_VEC = makeZeroMeanUnitVecs(EAN_R_BITS);

function buildModuleWarpTable(numMods, sinFactor) {
  const u0 = new Float32Array(numMods);
  const u1 = new Float32Array(numMods);
  const asinF = sinFactor > 0 ? Math.asin(sinFactor) : 0;
  for (let m = 0; m < numMods; m++) {
    const a = m / numMods;
    const b = (m + 1) / numMods;
    if (sinFactor <= 0) {
      u0[m] = a;
      u1[m] = b;
    } else {
      u0[m] = (Math.sin((2 * a - 1) * asinF) / sinFactor + 1) * 0.5;
      u1[m] = (Math.sin((2 * b - 1) * asinF) / sinFactor + 1) * 0.5;
    }
  }
  return { u0, u1 };
}

const EAN_WARPS_95 = [buildModuleWarpTable(95, 0), buildModuleWarpTable(95, 0.85)];
const EAN_WARPS_67 = [buildModuleWarpTable(67, 0)];
const DECONV_KERNELS = [0.0, 1.3, 2.6, 4.4, 6.4].map((sigma) => {
  if (sigma <= 0.1) return null;
  const rad = Math.max(1, Math.ceil(sigma * 2.5));
  const k = new Float32Array(rad * 2 + 1);
  let sum = 0;
  for (let i = -rad; i <= rad; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    k[i + rad] = v;
    sum += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  return { rad, k };
});

function decodeBlurryEAN1D(imgData, numBands = 11) {
  const { width: sw, height: sh, data: sdata } = imgData;
  if (sw < 90 || sh < 20) return null;

  const raw = new Float32Array(sw);
  const norm = new Float32Array(sw);
  const est = new Float32Array(sw);
  const conv = new Float32Array(sw);
  const darkness = new Float32Array(sw);
  const pref = new Float64Array(sw + 1);
  const mods = new Float32Array(95);

  const prefAt = (x) => {
    if (x <= 0) return 0;
    if (x >= sw) return pref[sw];
    const xi = Math.floor(x);
    return pref[xi] + (x - xi) * darkness[xi];
  };
  const spanAvg = (a, b) => (b > a + 1e-4 ? (prefAt(b) - prefAt(a)) / (b - a) : 0);

  const matchDigit7 = (offset, vecTable) => {
    let mean = 0;
    for (let i = 0; i < 7; i++) mean += mods[offset + i];
    mean /= 7;
    const t0 = mods[offset] - mean;
    const t1 = mods[offset + 1] - mean;
    const t2 = mods[offset + 2] - mean;
    const t3 = mods[offset + 3] - mean;
    const t4 = mods[offset + 4] - mean;
    const t5 = mods[offset + 5] - mean;
    const t6 = mods[offset + 6] - mean;
    const normSq = t0*t0 + t1*t1 + t2*t2 + t3*t3 + t4*t4 + t5*t5 + t6*t6;
    if (normSq < 0.015) return { digit: -1, score: 0 };
    const invNorm = 1 / Math.sqrt(normSq);

    let bestD = -1;
    let bestScore = -1;
    for (let d = 0; d < 10; d++) {
      const v = vecTable[d];
      const dot = (t0*v[0] + t1*v[1] + t2*v[2] + t3*v[3] + t4*v[4] + t5*v[5] + t6*v[6]) * invNorm;
      if (dot > bestScore) {
        bestScore = dot;
        bestD = d;
      }
    }
    return { digit: bestD, score: bestScore };
  };

  const tryDecode95 = (xL, xR) => {
    const totalW = xR - xL;
    if (totalW < 68) return null;
    const modW = totalW / 95;

    for (let wIdx = 0; wIdx < EAN_WARPS_95.length; wIdx++) {
      const { u0, u1 } = EAN_WARPS_95[wIdx];
      const m0 = spanAvg(xL + u0[0] * totalW, xL + u1[0] * totalW);
      const m1 = spanAvg(xL + u0[1] * totalW, xL + u1[1] * totalW);
      const m2 = spanAvg(xL + u0[2] * totalW, xL + u1[2] * totalW);
      const m45 = spanAvg(xL + u0[45] * totalW, xL + u1[45] * totalW);
      const m46 = spanAvg(xL + u0[46] * totalW, xL + u1[46] * totalW);
      const m47 = spanAvg(xL + u0[47] * totalW, xL + u1[47] * totalW);
      const m48 = spanAvg(xL + u0[48] * totalW, xL + u1[48] * totalW);
      const m49 = spanAvg(xL + u0[49] * totalW, xL + u1[49] * totalW);
      const m92 = spanAvg(xL + u0[92] * totalW, xL + u1[92] * totalW);
      const m93 = spanAvg(xL + u0[93] * totalW, xL + u1[93] * totalW);
      const m94 = spanAvg(xL + u0[94] * totalW, xL + u1[94] * totalW);

      const gBlack = (m0 + m2 + m46 + m48 + m92 + m94) / 6;
      const gWhite = (m1 + m45 + m47 + m49 + m93) / 5;
      if (gBlack - gWhite < 0.20) continue;

      const qLeft = spanAvg(xL - 4.0 * modW, xL - 0.6 * modW);
      const qRight = spanAvg(xR + 0.6 * modW, xR + 4.0 * modW);
      const maxQuiet = gWhite + 0.44 * (gBlack - gWhite);
      if (qLeft > maxQuiet || qRight > maxQuiet) continue;

      for (let m = 0; m < 95; m++) {
        mods[m] = spanAvg(xL + u0[m] * totalW, xL + u1[m] * totalW);
      }

      for (let dir = 0; dir < 2; dir++) {
        if (dir === 1) {
          for (let i = 0; i < 47; i++) {
            const t = mods[i];
            mods[i] = mods[94 - i];
            mods[94 - i] = t;
          }
        }

        let parityStr = '';
        let leftDigits = '';
        let rightDigits = '';
        let sumScore = 0;
        let ok = true;

        for (let i = 0; i < 6; i++) {
          const off = 3 + i * 7;
          const mL = matchDigit7(off, EAN_L_VEC);
          const mG = matchDigit7(off, EAN_G_VEC);
          const best = mL.score >= mG.score ? { ...mL, p: 'L' } : { ...mG, p: 'G' };
          if (best.score < 0.70) {
            ok = false;
            break;
          }
          parityStr += best.p;
          leftDigits += best.digit;
          sumScore += best.score;
        }

        if (ok && EAN_PARITY_MAP[parityStr] !== undefined) {
          for (let i = 0; i < 6; i++) {
            const off = 50 + i * 7;
            const mR = matchDigit7(off, EAN_R_VEC);
            if (mR.score < 0.70) {
              ok = false;
              break;
            }
            rightDigits += mR.digit;
            sumScore += mR.score;
          }
          if (ok) {
            const avgScore = sumScore / 12;
            const full13 = `${EAN_PARITY_MAP[parityStr]}${leftDigits}${rightDigits}`;
            if (avgScore >= 0.82 && isValidGS1Mod10(full13)) {
              return { code: normalizeRetailBarcode(full13), avgScore };
            }
          }
        }
      }
    }
    return null;
  };

  const tryDecode67 = (xL, xR) => {
    const totalW = xR - xL;
    if (totalW < 54) return null;
    const modW = totalW / 67;
    const { u0, u1 } = EAN_WARPS_67[0];

    const m0 = spanAvg(xL + u0[0] * totalW, xL + u1[0] * totalW);
    const m1 = spanAvg(xL + u0[1] * totalW, xL + u1[1] * totalW);
    const m2 = spanAvg(xL + u0[2] * totalW, xL + u1[2] * totalW);
    const m31 = spanAvg(xL + u0[31] * totalW, xL + u1[31] * totalW);
    const m32 = spanAvg(xL + u0[32] * totalW, xL + u1[32] * totalW);
    const m33 = spanAvg(xL + u0[33] * totalW, xL + u1[33] * totalW);
    const m34 = spanAvg(xL + u0[34] * totalW, xL + u1[34] * totalW);
    const m35 = spanAvg(xL + u0[35] * totalW, xL + u1[35] * totalW);
    const m64 = spanAvg(xL + u0[64] * totalW, xL + u1[64] * totalW);
    const m65 = spanAvg(xL + u0[65] * totalW, xL + u1[65] * totalW);
    const m66 = spanAvg(xL + u0[66] * totalW, xL + u1[66] * totalW);

    const gBlack = (m0 + m2 + m32 + m34 + m64 + m66) / 6;
    const gWhite = (m1 + m31 + m33 + m35 + m65) / 5;
    if (gBlack - gWhite < 0.28) return null;

    const qLeft = spanAvg(xL - 4.0 * modW, xL - 0.6 * modW);
    const qRight = spanAvg(xR + 0.6 * modW, xR + 4.0 * modW);
    if (qLeft > gWhite + 0.35 * (gBlack - gWhite) || qRight > gWhite + 0.35 * (gBlack - gWhite)) {
      return null;
    }

    for (let m = 0; m < 67; m++) {
      mods[m] = spanAvg(xL + u0[m] * totalW, xL + u1[m] * totalW);
    }

    for (let dir = 0; dir < 2; dir++) {
      if (dir === 1) {
        for (let i = 0; i < 33; i++) {
          const t = mods[i];
          mods[i] = mods[66 - i];
          mods[66 - i] = t;
        }
      }
      let leftD = '';
      let rightD = '';
      let sumScore = 0;
      let ok = true;
      for (let i = 0; i < 4; i++) {
        const mL = matchDigit7(3 + i * 7, EAN_L_VEC);
        if (mL.score < 0.75) {
          ok = false;
          break;
        }
        leftD += mL.digit;
        sumScore += mL.score;
      }
      if (!ok) continue;
      for (let i = 0; i < 4; i++) {
        const mR = matchDigit7(36 + i * 7, EAN_R_VEC);
        if (mR.score < 0.75) {
          ok = false;
          break;
        }
        rightD += mR.digit;
        sumScore += mR.score;
      }
      if (ok) {
        const avgScore = sumScore / 8;
        const full8 = leftD + rightD;
        if (avgScore >= 0.85 && isValidGS1Mod10(full8)) {
          return { code: full8, avgScore };
        }
      }
    }
    return null;
  };

  const voteCounts = new Map();
  const bandHalf = Math.max(3, Math.floor(sh * 0.025));

  for (let bi = 0; bi < numBands; bi++) {
    const yc = Math.floor(sh * (0.14 + (0.72 * bi) / Math.max(1, numBands - 1)));
    const y0 = Math.max(0, yc - bandHalf);
    const y1 = Math.min(sh - 1, yc + bandHalf);
    const yCnt = y1 - y0 + 1;

    for (let x = 0; x < sw; x++) {
      let s = 0;
      for (let y = y0; y <= y1; y++) {
        const idx = (y * sw + x) * 4;
        s += 0.299 * sdata[idx] + 0.587 * sdata[idx + 1] + 0.114 * sdata[idx + 2];
      }
      raw[x] = s / yCnt;
    }

    const envRad = Math.max(24, Math.round(sw * 0.038));
    let activePixels = 0;
    for (let x = 0; x < sw; x++) {
      const a = x - envRad < 0 ? 0 : x - envRad;
      const b = x + envRad >= sw ? sw - 1 : x + envRad;
      let lMin = 255;
      let lMax = 0;
      for (let i = a; i <= b; i++) {
        const v = raw[i];
        if (v < lMin) lMin = v;
        if (v > lMax) lMax = v;
      }
      const span = lMax - lMin;
      if (span >= 10) {
        norm[x] = ((raw[x] - lMin) / span) * 255;
        activePixels++;
      } else {
        norm[x] = 255;
      }
    }
    if (activePixels < 60) continue;

    for (const kern of DECONV_KERNELS) {
      if (!kern) {
        est.set(norm);
      } else {
        est.set(norm);
        const { rad, k } = kern;
        for (let it = 0; it < 7; it++) {
          for (let x = 0; x < sw; x++) {
            let s = 0;
            for (let j = -rad; j <= rad; j++) {
              const xx = x + j < 0 ? 0 : x + j >= sw ? sw - 1 : x + j;
              s += est[xx] * k[j + rad];
            }
            conv[x] = s;
          }
          for (let x = 0; x < sw; x++) {
            const v = est[x] + 1.45 * (norm[x] - conv[x]);
            est[x] = v < 0 ? 0 : v > 255 ? 255 : v;
          }
        }
      }

      pref[0] = 0;
      for (let x = 0; x < sw; x++) {
        const d = 1 - est[x] / 255;
        darkness[x] = d;
        pref[x + 1] = pref[x] + d;
      }

      const leftEdges = [];
      const rightEdges = [];
      for (let x = 12; x < sw - 12; x++) {
        const qDark = (pref[x - 2] - pref[x - 9]) / 7;
        const midL = Math.max(0.42, 0.5 * (qDark + Math.max(darkness[x], darkness[x + 1])));
        if (darkness[x - 1] < midL && darkness[x] >= midL && darkness[x] - qDark >= 0.24) {
          let rMin = 255;
          let rMax = 0;
          let rSum = 0;
          for (let q = x - 9; q <= x - 3; q++) {
            const rv = raw[q];
            if (rv < rMin) rMin = rv;
            if (rv > rMax) rMax = rv;
            rSum += rv;
          }
          if (rMax - rMin < 38 && rSum / 7 > raw[x + 1] + 5) {
            const frac = (midL - darkness[x - 1]) / Math.max(0.01, darkness[x] - darkness[x - 1]);
            leftEdges.push(x - 1 + Math.max(0, Math.min(1, frac)));
            if (leftEdges.length >= 22) break;
          }
        }
      }
      for (let x = sw - 13; x >= 12; x--) {
        const qDark = (pref[x + 9] - pref[x + 2]) / 7;
        const midR = Math.max(0.42, 0.5 * (qDark + Math.max(darkness[x], darkness[x - 1])));
        if (darkness[x] >= midR && darkness[x + 1] < midR && darkness[x] - qDark >= 0.24) {
          let rMin = 255;
          let rMax = 0;
          let rSum = 0;
          for (let q = x + 3; q <= x + 9; q++) {
            const rv = raw[q];
            if (rv < rMin) rMin = rv;
            if (rv > rMax) rMax = rv;
            rSum += rv;
          }
          if (rMax - rMin < 38 && rSum / 7 > raw[x - 1] + 5) {
            const frac = (darkness[x] - midR) / Math.max(0.01, darkness[x] - darkness[x + 1]);
            rightEdges.push(x + Math.max(0, Math.min(1, frac)));
            if (rightEdges.length >= 22) break;
          }
        }
      }

      for (let li = 0; li < leftEdges.length; li++) {
        const eL = leftEdges[li];
        for (let ri = 0; ri < rightEdges.length; ri++) {
          const eR = rightEdges[ri];
          const spanW = eR - eL;
          if (spanW < 54 || spanW > sw * 0.94) continue;

          const mApprox = spanW / 95;
          let matched = false;
          for (const dL of [0, -0.35 * mApprox, 0.35 * mApprox]) {
            if (matched) break;
            for (const dR of [0, 0.35 * mApprox, -0.35 * mApprox]) {
              const hit =
                tryDecode95(eL + dL, eR + dR) ||
                (dL === 0 && dR === 0 ? tryDecode67(eL, eR) : null);
              if (hit) {
                const prev = voteCounts.get(hit.code) || { count: 0, bestScore: 0 };
                prev.count += 1;
                if (hit.avgScore > prev.bestScore) prev.bestScore = hit.avgScore;
                voteCounts.set(hit.code, prev);
                if (prev.count >= 3 && prev.bestScore >= 0.88) {
                  return { code: hit.code, confidence: prev.bestScore, hits: prev.count };
                }
                matched = true;
                break;
              }
            }
          }
        }
      }
    }
  }

  if (voteCounts.size > 0) {
    const sorted = [...voteCounts.entries()].sort(
      (a, b) => b[1].count * b[1].bestScore - a[1].count * a[1].bestScore
    );
    const [bestCode, meta] = sorted[0];
    if (meta.count >= 2 || meta.bestScore >= 0.91) {
      return { code: bestCode, confidence: meta.bestScore, hits: meta.count };
    }
  }
  return null;
}

function measureFrameQuality(imgData) {
  const { width, height, data } = imgData;
  const yStart = Math.floor(height * 0.35);
  const yEnd = Math.floor(height * 0.65);
  const xStart = Math.floor(width * 0.2);
  const xEnd = Math.floor(width * 0.8);

  let sumBrightness = 0;
  let sumEdge = 0;
  let strongEdges = 0;
  let samples = 0;

  for (let y = yStart; y < yEnd; y += 4) {
    const rowOff = y * width * 4;
    let prevG = 0;
    for (let x = xStart; x < xEnd; x += 2) {
      const idx = rowOff + x * 4;
      const g = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      sumBrightness += g;
      if (x > xStart) {
        const diff = Math.abs(g - prevG);
        sumEdge += diff;
        if (diff > 24) strongEdges++;
      }
      prevG = g;
      samples++;
    }
  }

  const avgBrightness = samples > 0 ? sumBrightness / samples : 128;
  const avgEdge = samples > 0 ? sumEdge / samples : 0;
  const edgeRatio = samples > 0 ? strongEdges / samples : 0;

  if (avgBrightness < 45) {
    return { status: 'dark', label: 'Kurang cahaya — arahkan ke lampu/layar' };
  }
  if (avgEdge < 6.8 && edgeRatio < 0.035) {
    return {
      status: 'blur',
      label: 'Gambar buram — mundurkan ke 20–30 cm atau pakai "Scan lewat HP"',
    };
  }
  return { status: 'sharp', label: 'Fokus kamera siap — arahkan barcode ke kotak' };
}

/**
 * Quagga2 dengan batas error realistis untuk webcam laptop ruangan (avgError <= 0.18, maxError <= 0.34)
 * dan timeout 550ms agar tidak pernah membuat loop kamera macet.
 */
function decodeWithQuagga2Balanced(canvas, patchSize = 'medium') {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (!settled) {
        settled = true;
        clearTimeout(guardTimer);
        resolve(val);
      }
    };
    const guardTimer = setTimeout(() => finish(null), 550);

    try {
      const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
      const p = Quagga.decodeSingle(
        {
          src: dataUrl,
          numOfWorkers: 0,
          inputStream: {
            size: Math.min(800, Math.max(520, canvas.width)),
          },
          locator: {
            patchSize,
            halfSample: false,
          },
          decoder: {
            readers: ['ean_reader', 'upc_reader', 'ean_8_reader', 'code_128_reader'],
            multiple: false,
          },
          locate: true,
        },
        (result) => {
          const codeResult = result?.codeResult;
          const code = (codeResult?.code || '').trim();
          if (!code || !isPlausibleBarcode(code)) {
            finish(null);
            return;
          }

          const errors = (codeResult.decodedCodes || [])
            .map((dc) => dc.error)
            .filter((e) => typeof e === 'number' && !Number.isNaN(e));

          if (errors.length < 6) {
            finish(null);
            return;
          }

          const avgError = errors.reduce((a, b) => a + b, 0) / errors.length;
          const maxError = Math.max(...errors);
          if (avgError > 0.18 || maxError > 0.34) {
            finish(null);
            return;
          }

          finish({ code, avgError });
        }
      );
      if (p && typeof p.catch === 'function') {
        p.catch(() => finish(null));
      }
    } catch (_) {
      finish(null);
    }
  });
}

function buildGentleSuperRes2x(srcImageData) {
  const sw = srcImageData.width;
  const sh = srcImageData.height;
  const sdata = srcImageData.data;

  const padX = 24;
  const upW = sw * 2;
  const outW = upW + padX * 2;
  const outH = Math.min(sh, 300);
  const yStart = Math.max(0, Math.floor((sh - outH) / 2));

  const out = new Uint8ClampedArray(outW * outH * 4);
  out.fill(255);

  const gray = new Float32Array(sw);
  const deconv = new Float32Array(sw);

  for (let y = 0; y < outH; y++) {
    const syCenter = yStart + y;
    const sy0 = Math.max(0, syCenter - 2);
    const sy1 = Math.min(sh - 1, syCenter + 2);
    const vCnt = sy1 - sy0 + 1;

    for (let x = 0; x < sw; x++) {
      let s = 0;
      for (let sy = sy0; sy <= sy1; sy++) {
        const idx = (sy * sw + x) * 4;
        s += 0.299 * sdata[idx] + 0.587 * sdata[idx + 1] + 0.114 * sdata[idx + 2];
      }
      gray[x] = s / vCnt;
    }

    for (let x = 0; x < sw; x++) {
      const nb = 0.5 * (gray[Math.max(0, x - 1)] + gray[Math.min(sw - 1, x + 1)]);
      deconv[x] = Math.max(0, Math.min(255, gray[x] + 1.55 * (gray[x] - nb)));
    }

    const rowOff = y * outW * 4;
    for (let x = 0; x < sw; x++) {
      const v0 = deconv[x];
      const v1 = 0.5 * (v0 + deconv[Math.min(sw - 1, x + 1)]);
      const i0 = rowOff + (padX + x * 2) * 4;
      out[i0] = v0;
      out[i0 + 1] = v0;
      out[i0 + 2] = v0;
      out[i0 + 3] = 255;
      out[i0 + 4] = v1;
      out[i0 + 5] = v1;
      out[i0 + 6] = v1;
      out[i0 + 7] = 255;
    }
  }

  return new ImageData(out, outW, outH);
}

function buildGentleAntiGlareImage(srcImageData, scaleX = 1.0, sharpAmount = 2.4, envRad = 18) {
  const sw = srcImageData.width;
  const sh = srcImageData.height;
  const sdata = srcImageData.data;

  const padX = 28;
  const dw = Math.max(180, Math.round(sw * scaleX));
  const outW = dw + padX * 2;
  const outH = Math.min(sh, 300);
  const yStart = Math.max(0, Math.floor((sh - outH) / 2));

  const out = new Uint8ClampedArray(outW * outH * 4);
  out.fill(255);

  const rowGray = new Float32Array(dw);
  const prefix = new Float64Array(dw + 1);
  const invScale = sw / dw;
  const sharpRad = 2;

  for (let y = 0; y < outH; y++) {
    const syCenter = yStart + y;
    const sy0 = Math.max(0, syCenter - 2);
    const sy1 = Math.min(sh - 1, syCenter + 2);

    prefix[0] = 0;
    for (let x = 0; x < dw; x++) {
      const sx0 = Math.floor(x * invScale);
      const sx1 = Math.min(sw - 1, Math.max(sx0, Math.floor((x + 1) * invScale) - 1));
      let sumG = 0;
      let count = 0;
      for (let sy = sy0; sy <= sy1; sy++) {
        const rowBase = sy * sw;
        for (let sx = sx0; sx <= sx1; sx++) {
          const idx = (rowBase + sx) * 4;
          sumG += 0.299 * sdata[idx] + 0.587 * sdata[idx + 1] + 0.114 * sdata[idx + 2];
          count++;
        }
      }
      const g = sumG / count;
      rowGray[x] = g;
      prefix[x + 1] = prefix[x] + g;
    }

    const outRowOffset = y * outW * 4;
    for (let x = 0; x < dw; x++) {
      const aE = Math.max(0, x - envRad);
      const bE = Math.min(dw - 1, x + envRad);
      let lMin = 255;
      let lMax = 0;
      for (let k = aE; k <= bE; k++) {
        const v = rowGray[k];
        if (v < lMin) lMin = v;
        if (v > lMax) lMax = v;
      }
      const span = lMax - lMin;
      if (span < 14) continue;

      const aS = Math.max(0, x - sharpRad);
      const bS = Math.min(dw - 1, x + sharpRad);
      const meanS = (prefix[bS + 1] - prefix[aS]) / (bS - aS + 1);

      const sharp = Math.max(
        lMin,
        Math.min(lMax, rowGray[x] + sharpAmount * (rowGray[x] - meanS))
      );
      const v = ((sharp - lMin) / span) * 255;

      const oIdx = outRowOffset + (x + padX) * 4;
      out[oIdx] = v;
      out[oIdx + 1] = v;
      out[oIdx + 2] = v;
      out[oIdx + 3] = 255;
    }
  }

  return new ImageData(out, outW, outH);
}

const ZOOM_LEVELS = [1, 1.5, 2, 2.5];

export default function BarcodeCameraScanner({
  onDetected,
  autoStart = false,
  compact = false,
  enablePhoneBridge = true,
  autoStopOnDetect = false,
  paused = false,
  preferNativePhoto = false,
}) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const flushTimerRef = useRef(null);
  const busyRef = useRef(false);
  const nativeDetectorRef = useRef(null);
  const fileInputRef = useRef(null);
  const lastConfirmedRef = useRef({ code: '', time: 0 });
  const voteMapRef = useRef(new Map());
  const onDetectedRef = useRef(onDetected);
  const frameCounterRef = useRef(0);
  const zoomRef = useRef(1);
  const mirrorModeRef = useRef(false);
  const wasScanningBeforePauseRef = useRef(false);
  const cameraReqIdRef = useRef(0);

  const isLanHttpMode =
    typeof window !== 'undefined' &&
    (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia);
  const useNativePhotoMode = preferNativePhoto || isLanHttpMode;

  const [isScanning, setIsScanning] = useState(false);
  const [cameras, setCameras] = useState([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [facingMode, setFacingMode] = useState('environment');
  const [zoomLevel, setZoomLevel] = useState(1);
  const [mirrorMode, setMirrorMode] = useState(false);
  const [hasHardwareZoom, setHasHardwareZoom] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [hasTorch, setHasTorch] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [cameraResLabel, setCameraResLabel] = useState('');
  const [qualityStatus, setQualityStatus] = useState({
    status: 'sharp',
    label: 'Arahkan barcode ke kamera',
  });
  const [lastScannedCode, setLastScannedCode] = useState('');

  const [showPhoneBridge, setShowPhoneBridge] = useState(false);
  const [phoneBridgeInfo, setPhoneBridgeInfo] = useState(null);

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  useEffect(() => {
    if (paused && isScanning) {
      wasScanningBeforePauseRef.current = true;
      stopCamera();
    } else if (!paused && !isScanning && wasScanningBeforePauseRef.current) {
      wasScanningBeforePauseRef.current = false;
      startCamera();
    }
  }, [paused, isScanning]);

  useEffect(() => {
    if (!enablePhoneBridge || paused || typeof EventSource === 'undefined') return;
    let es = null;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const session = getStoredAuthSession();
        if (!session?.token || cancelled) return;
        let ticket = '';
        const ticketRes = await fetch('/api/scanner-bridge/ticket', {
          method: 'POST',
          headers: { Authorization: `Bearer ${session.token}` },
        });
        if (ticketRes.ok) {
          const ticketData = await ticketRes.json();
          ticket = ticketData?.ticket || '';
        }
        if (!ticket || cancelled) return;
        const streamUrl = `/api/scanner-bridge/stream?ticket=${encodeURIComponent(ticket)}`;
        es = new EventSource(streamUrl);
        es.onmessage = (evt) => {
          try {
            const msg = JSON.parse(evt.data);
            if (msg && msg.type === 'scan' && msg.code) {
              finalizeConfirmedCode(msg.code, { fromPhoneBridge: true });
            }
          } catch (_) {}
        };
      } catch (_) {}
    }, 80);
    return () => {
      cancelled = true;
      clearTimeout(t);
      if (es) es.close();
    };
  }, [enablePhoneBridge, paused]);

  useEffect(() => {
    if ('BarcodeDetector' in window) {
      try {
        nativeDetectorRef.current = new window.BarcodeDetector({
          formats: ['ean_13', 'upc_a', 'ean_8', 'upc_e', 'itf', 'code_128', 'qr_code'],
        });
      } catch (_) {
        nativeDetectorRef.current = null;
      }
    }
    loadCameras();
    let initTimer = null;
    if (autoStart && !paused && !isLanHttpMode) {
      initTimer = setTimeout(() => {
        startCamera();
      }, 60);
    }
    return () => {
      if (initTimer) clearTimeout(initTimer);
      stopCamera();
    };
  }, []);

  const loadCameras = async () => {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
      const allDevices = await navigator.mediaDevices.enumerateDevices();
      const videoDevices = allDevices.filter((d) => d.kind === 'videoinput');
      setCameras(videoDevices);
      if (videoDevices.length > 0 && !selectedCameraId) {
        const backCam = videoDevices.find((d) =>
          /back|rear|belakang|environment/i.test(d.label)
        );
        setSelectedCameraId(backCam ? backCam.deviceId : videoDevices[0].deviceId);
      }
    } catch (_) {}
  };

  const finalizeConfirmedCode = (cleanCode, { fromPhoneBridge = false } = {}) => {
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }

    const now = Date.now();
    if (
      lastConfirmedRef.current.code === cleanCode &&
      now - lastConfirmedRef.current.time < 2200
    ) {
      return true;
    }
    lastConfirmedRef.current = { code: cleanCode, time: now };
    voteMapRef.current.clear();

    playScannerBeep();
    setLastScannedCode(cleanCode);
    setQualityStatus({
      status: 'sharp',
      label: fromPhoneBridge
        ? `Diterima dari HP: ${cleanCode}`
        : `Terbaca: ${cleanCode}`,
    });
    setCameraError('');

    if (autoStopOnDetect && streamRef.current && !fromPhoneBridge) {
      stopCamera();
    }

    if (onDetectedRef.current) {
      onDetectedRef.current(cleanCode);
    }
    return true;
  };

  /**
   * Smart 450ms Collector:
   * 1) Bila pembacaan presisi tinggi (Native / ZXing 3-line / 2x vote sama persis) -> EKSEKUSI INSTAN (0ms)!
   * 2) Bila webcam buram dan hanya sempat terbaca 1x oleh ZXing / Quagga valid Mod-10 -> tunggu 450ms
   *    untuk memberi kesempatan frame lebih tajam mengungguli, lalu PASTI DIEKSEKUSI (tidak pernah macet/diam!).
   */
  const submitCandidateVote = (rawText, { weight = 1, source = 'zxing' } = {}) => {
    const rawTrimmed = (rawText || '').trim();
    if (!isPlausibleBarcode(rawTrimmed)) return false;
    const cleanCode = normalizeRetailBarcode(rawTrimmed);

    const now = Date.now();
    if (now - lastConfirmedRef.current.time < 1800) {
      return false;
    }

    for (const [k, v] of voteMapRef.current.entries()) {
      if (now - v.lastTime > 2500) {
        voteMapRef.current.delete(k);
      }
    }

    // Bonus skor untuk panjang barcode ritel utama (12/13 digit) & prefix produk Indonesia/Asia
    const isRetailPrefix =
      cleanCode.length >= 12 &&
      /^(899|888|885|955|089|890|880|69|49|45|471|978)/.test(cleanCode);
    const effectiveWeight = weight + (isRetailPrefix ? 0.35 : 0);

    const prev = voteMapRef.current.get(cleanCode) || {
      score: 0,
      hits: 0,
      lastTime: now,
      source,
    };
    prev.score += effectiveWeight;
    prev.hits += 1;
    prev.lastTime = now;
    voteMapRef.current.set(cleanCode, prev);

    // Eksekusi instan bila hits >= 2 ATAU high-confidence (score >= 2.0)
    if (prev.hits >= 2 || prev.score >= 2.0) {
      return finalizeConfirmedCode(cleanCode);
    }

    setQualityStatus({
      status: 'sharp',
      label: `Mendeteksi ${cleanCode}... mengunci fokus`,
    });

    // Jaminan PASTI EKSEKUSI setelah 380ms (memilih kandidat skor tertinggi di jendela 380ms)
    if (!flushTimerRef.current) {
      flushTimerRef.current = setTimeout(() => {
        flushTimerRef.current = null;
        if (voteMapRef.current.size === 0) return;
        const sortedCandidates = [...voteMapRef.current.entries()].sort(
          (a, b) => b[1].score - a[1].score
        );
        const [bestCode, bestMeta] = sortedCandidates[0];
        if (
          bestCode.length === 8 &&
          !bestCode.startsWith('899') &&
          bestMeta.hits < 2 &&
          bestMeta.source.startsWith('quagga')
        ) {
          voteMapRef.current.delete(bestCode);
          return;
        }
        finalizeConfirmedCode(bestCode);
      }, 380);
    }

    return false;
  };

  const tryDecodeZXing = async (
    imgData,
    options = ZXING_FAST_LIVE,
    { weight = 1.2, source = 'zxing' } = {}
  ) => {
    try {
      const results = await readBarcodes(imgData, options);
      if (results && results.length > 0) {
        const sorted = [...results].sort(
          (a, b) => (b.text?.length || 0) - (a.text?.length || 0)
        );
        for (const r of sorted) {
          if (r.text && submitCandidateVote(r.text, { weight, source })) {
            return true;
          }
        }
      }
    } catch (_) {}
    return false;
  };

  const drawFrameToCanvas = (
    video,
    ctx,
    canvas,
    {
      fullFrame = false,
      cropRatioW = 0.85,
      cropRatioH = 0.56,
      maxNativeW = 1024,
      maxNativeH = 540,
      angleDeg = 0,
      padWhite = 20,
    } = {}
  ) => {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const activeZoom = zoomRef.current || 1;
    const isMirrored = mirrorModeRef.current;

    let sw = vw;
    let sh = vh;
    let sx = 0;
    let sy = 0;

    if (!fullFrame || activeZoom > 1) {
      const effW = fullFrame ? 1 / activeZoom : Math.min(1, cropRatioW / activeZoom);
      const effH = fullFrame ? 1 / activeZoom : Math.min(1, cropRatioH / activeZoom);
      sw = Math.max(120, Math.min(maxNativeW, Math.floor(vw * effW)));
      sh = Math.max(90, Math.min(maxNativeH, Math.floor(vh * effH)));
      sx = Math.floor((vw - sw) / 2);
      sy = Math.floor((vh - sh) / 2);
    }

    const is90 = Math.abs(angleDeg) === 90;
    const drawW = is90 ? sh : sw;
    const drawH = is90 ? sw : sh;
    const outW = drawW + padWhite * 2;
    const outH = drawH + padWhite * 2;

    canvas.width = outW;
    canvas.height = outH;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);

    ctx.save();
    ctx.translate(outW / 2, outH / 2);
    if (isMirrored) ctx.scale(-1, 1);
    if (angleDeg !== 0) ctx.rotate((angleDeg * Math.PI) / 180);
    ctx.drawImage(video, sx, sy, sw, sh, -sw / 2, -sh / 2, sw, sh);
    ctx.restore();

    return ctx.getImageData(0, 0, outW, outH);
  };

  const decodeCurrentVideoFrame = async (deepMode = false) => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState < 2 || !video.videoWidth) return false;

    // 1. Native Browser BarcodeDetector (eksekusi instan!)
    if (nativeDetectorRef.current && !mirrorModeRef.current) {
      try {
        const nativeResults = await nativeDetectorRef.current.detect(video);
        if (nativeResults && nativeResults.length > 0) {
          const sorted = [...nativeResults].sort(
            (a, b) => (b.rawValue?.length || 0) - (a.rawValue?.length || 0)
          );
          for (const nr of sorted) {
            if (nr.rawValue) {
              const w = nr.rawValue.length >= 12 ? 2.2 : 1.2;
              if (submitCandidateVote(nr.rawValue, { weight: w, source: 'native' })) {
                return true;
              }
            }
          }
        }
      } catch (_) {}
    }

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;

    frameCounterRef.current += 1;
    const hasPendingCandidate = voteMapRef.current.size > 0;
    const step = hasPendingCandidate ? frameCounterRef.current % 2 : frameCounterRef.current % 5;

    if (!hasPendingCandidate && (deepMode || frameCounterRef.current % 6 === 1)) {
      const qCrop = drawFrameToCanvas(video, ctx, canvas, {
        cropRatioW: 0.6,
        cropRatioH: 0.4,
        maxNativeW: 480,
        maxNativeH: 240,
        padWhite: 0,
      });
      setQualityStatus(measureFrameQuality(qCrop));
    }

    // PASS 0: Full Un-Cropped Frame + Continuous Correlation Blur Decoder (peka untuk blur/dekat/jauh)
    if (deepMode || step === 0) {
      const fullImg = drawFrameToCanvas(video, ctx, canvas, {
        fullFrame: true,
        padWhite: 20,
      });
      if (await tryDecodeZXing(fullImg, ZXING_HIGH_CONF, { weight: 2.2, source: 'zxing-3line' })) {
        return true;
      }
      if (await tryDecodeZXing(fullImg, ZXING_FAST_LIVE, { weight: 1.3, source: 'zxing-full' })) {
        return true;
      }
      const corrFull = decodeBlurryEAN1D(fullImg, deepMode ? 13 : 9);
      if (corrFull) {
        const w = corrFull.hits >= 3 && corrFull.confidence >= 0.90 ? 2.1 : 1.35;
        if (submitCandidateVote(corrFull.code, { weight: w, source: 'corr-deconv' })) {
          return true;
        }
      }
    }

    // PASS 1: Center 1:1 + SuperRes 2x (sangat peka untuk barcode kecil jarak 15–35 cm)
    if (deepMode || step === 1) {
      const tight = drawFrameToCanvas(video, ctx, canvas, {
        cropRatioW: 0.68,
        cropRatioH: 0.56,
        maxNativeW: 640,
        maxNativeH: 320,
        padWhite: 14,
      });
      const superRes = buildGentleSuperRes2x(tight);
      if (await tryDecodeZXing(superRes, ZXING_STRIP_LOCAL, { weight: 1.3, source: 'zxing-sr-loc' })) {
        return true;
      }
      if (await tryDecodeZXing(superRes, ZXING_STRIP_GLOBAL, { weight: 1.2, source: 'zxing-sr' })) {
        return true;
      }
      const corrSuper = decodeBlurryEAN1D(superRes, 7);
      if (corrSuper) {
        const w = corrSuper.hits >= 3 && corrSuper.confidence >= 0.90 ? 2.1 : 1.35;
        if (submitCandidateVote(corrSuper.code, { weight: w, source: 'corr-sr' })) {
          return true;
        }
      }
    }

    // PASS 2: Engine Quagga2 Balanced + Correlation Center Crop
    if (deepMode || step === 2) {
      const midCrop = drawFrameToCanvas(video, ctx, canvas, {
        cropRatioW: 0.90,
        cropRatioH: 0.66,
        maxNativeW: 1024,
        maxNativeH: 440,
        padWhite: 16,
      });
      const corrMid = decodeBlurryEAN1D(midCrop, 11);
      if (corrMid) {
        const w = corrMid.hits >= 3 && corrMid.confidence >= 0.90 ? 2.1 : 1.35;
        if (submitCandidateVote(corrMid.code, { weight: w, source: 'corr-mid' })) {
          return true;
        }
      }
      const qHit = await decodeWithQuagga2Balanced(canvas, 'medium');
      if (qHit) {
        const w = qHit.avgError <= 0.11 ? 2.0 : 1.1;
        if (submitCandidateVote(qHit.code, { weight: w, source: 'quagga-med' })) {
          return true;
        }
      }
    }

    // PASS 3: Anti-Glare Linear 1.0x & 0.55x (kemasan plastik berkilau / jarak dekat)
    if (deepMode || step === 3) {
      const center = drawFrameToCanvas(video, ctx, canvas, {
        cropRatioW: 0.88,
        cropRatioH: 0.62,
        maxNativeW: 960,
        maxNativeH: 400,
        padWhite: 24,
      });
      const antiGlare1x = buildGentleAntiGlareImage(center, 1.0, 2.4, 24);
      if (await tryDecodeZXing(antiGlare1x, ZXING_STRIP_LOCAL, { weight: 1.25, source: 'zxing-ag1' })) {
        return true;
      }
      const antiGlareClose = buildGentleAntiGlareImage(center, 0.55, 2.8, 20);
      if (await tryDecodeZXing(antiGlareClose, ZXING_STRIP_LOCAL, { weight: 1.25, source: 'zxing-ag2' })) {
        return true;
      }
    }

    // PASS 4: Rotasi Kemiringan (±15°), Vertikal (90°), & Quagga2 Large Patch
    if (deepMode || step === 4) {
      const tiltAngle = frameCounterRef.current % 10 < 5 ? 15 : -15;
      const tilted = drawFrameToCanvas(video, ctx, canvas, {
        cropRatioW: 0.86,
        cropRatioH: 0.64,
        maxNativeW: 820,
        maxNativeH: 400,
        angleDeg: tiltAngle,
        padWhite: 20,
      });
      if (await tryDecodeZXing(tilted, ZXING_FAST_LIVE, { weight: 1.25, source: 'zxing-tilt' })) {
        return true;
      }
      const corrTilt = decodeBlurryEAN1D(tilted, 7);
      if (corrTilt) {
        if (submitCandidateVote(corrTilt.code, { weight: 1.35, source: 'corr-tilt' })) {
          return true;
        }
      }

      const vertical90 = drawFrameToCanvas(video, ctx, canvas, {
        cropRatioW: 0.58,
        cropRatioH: 0.90,
        maxNativeW: 520,
        maxNativeH: 680,
        angleDeg: 90,
        padWhite: 20,
      });
      if (await tryDecodeZXing(vertical90, ZXING_FAST_LIVE, { weight: 1.25, source: 'zxing-vert' })) {
        return true;
      }
      const corrVert = decodeBlurryEAN1D(vertical90, 7);
      if (corrVert) {
        if (submitCandidateVote(corrVert.code, { weight: 1.35, source: 'corr-vert' })) {
          return true;
        }
      }

      drawFrameToCanvas(video, ctx, canvas, {
        fullFrame: true,
        padWhite: 16,
      });
      const qLarge = await decodeWithQuagga2Balanced(canvas, 'large');
      if (qLarge) {
        const w = qLarge.avgError <= 0.11 ? 2.0 : 1.1;
        if (submitCandidateVote(qLarge.code, { weight: w, source: 'quagga-large' })) {
          return true;
        }
      }
    }

    return false;
  };

  const triggerCameraAutofocus = async () => {
    if (!streamRef.current) return;
    try {
      const track = streamRef.current.getVideoTracks()[0];
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      if (caps.focusMode) {
        if (caps.focusMode.includes('single-shot')) {
          await track.applyConstraints({ advanced: [{ focusMode: 'single-shot' }] });
        }
        if (caps.focusMode.includes('continuous')) {
          setTimeout(async () => {
            try {
              await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
            } catch (_) {}
          }, 250);
        }
      }
    } catch (_) {}
  };

  const applyCameraZoom = async (nextZoom) => {
    unlockScannerAudio();
    zoomRef.current = nextZoom;
    setZoomLevel(nextZoom);
    if (!streamRef.current) return;
    try {
      const track = streamRef.current.getVideoTracks()[0];
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      if (caps && caps.zoom) {
        const minZ = caps.zoom.min || 1;
        const maxZ = caps.zoom.max || 1;
        const clamped = Math.max(minZ, Math.min(maxZ, nextZoom));
        await track.applyConstraints({ advanced: [{ zoom: clamped }] });
      }
    } catch (_) {}
  };

  const startCamera = async (overrideDeviceId, overrideFacingMode) => {
    unlockScannerAudio();
    setCameraError('');
    voteMapRef.current.clear();
    lastConfirmedRef.current = { code: '', time: 0 };
    await stopCamera();
    const myReqId = ++cameraReqIdRef.current;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      fileInputRef.current?.click();
      return;
    }

    const camId =
      overrideDeviceId !== undefined ? overrideDeviceId : selectedCameraId;
    const targetFacing = overrideFacingMode || facingMode;

    const constraintCandidates = camId
      ? [
          {
            video: {
              deviceId: { exact: camId },
              width: { ideal: 1280 },
              height: { ideal: 720 },
              advanced: [{ focusMode: 'continuous' }],
            },
            audio: false,
          },
          {
            video: { deviceId: { exact: camId } },
            audio: false,
          },
        ]
      : [
          {
            video: {
              facingMode: { ideal: targetFacing },
              width: { ideal: 1280 },
              height: { ideal: 720 },
              advanced: [{ focusMode: 'continuous' }],
            },
            audio: false,
          },
          {
            video: { facingMode: targetFacing },
            audio: false,
          },
          { video: true, audio: false },
        ];

    let stream = null;
    for (const constraints of constraintCandidates) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        if (stream) break;
      } catch (_) {}
    }

    if (myReqId !== cameraReqIdRef.current) {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      return;
    }

    if (!stream) {
      setCameraError(
        'Kamera tidak bisa dibuka. Pastikan tidak dipakai aplikasi lain, izinkan akses kamera, atau pakai "Scan lewat HP" / "Dari foto".'
      );
      return;
    }

    streamRef.current = stream;

    try {
      const track = stream.getVideoTracks()[0];
      const settings = track.getSettings ? track.getSettings() : {};
      if (settings.width && settings.height) {
        setCameraResLabel(`${settings.width}×${settings.height}`);
      }
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      setHasTorch(Boolean(caps && caps.torch));
      setHasHardwareZoom(Boolean(caps && caps.zoom && caps.zoom.max > 1));

      const advConstraints = [];
      if (caps && caps.focusMode && caps.focusMode.includes('continuous')) {
        advConstraints.push({ focusMode: 'continuous' });
      }
      if (caps && caps.sharpness && typeof caps.sharpness.max === 'number') {
        const boostSharp = Math.min(
          caps.sharpness.max,
          (caps.sharpness.min || 0) + (caps.sharpness.max - (caps.sharpness.min || 0)) * 0.65
        );
        advConstraints.push({ sharpness: boostSharp });
      }
      if (caps && caps.zoom && zoomRef.current > 1) {
        const clamped = Math.max(caps.zoom.min || 1, Math.min(caps.zoom.max || 1, zoomRef.current));
        advConstraints.push({ zoom: clamped });
      }
      if (advConstraints.length > 0) {
        await track.applyConstraints({ advanced: advConstraints });
      }
    } catch (_) {
      setHasTorch(false);
      setHasHardwareZoom(false);
    }

    if (myReqId !== cameraReqIdRef.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      videoRef.current.setAttribute('playsinline', 'true');
      try {
        await videoRef.current.play();
      } catch (_) {}
      if (myReqId !== cameraReqIdRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      if (videoRef.current && videoRef.current.videoWidth && videoRef.current.videoHeight) {
        setCameraResLabel(`${videoRef.current.videoWidth}×${videoRef.current.videoHeight}`);
      }
    }

    setIsScanning(true);
    setQualityStatus({
      status: 'sharp',
      label: 'Kamera aktif — arahkan barcode ke dalam kotak',
    });
    loadCameras();

    timerRef.current = setInterval(async () => {
      if (busyRef.current) return;
      busyRef.current = true;
      try {
        await decodeCurrentVideoFrame(false);
      } finally {
        busyRef.current = false;
      }
    }, 65);
  };

  const stopCamera = async () => {
    cameraReqIdRef.current += 1;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsScanning(false);
    setTorchOn(false);
    setHasTorch(false);
    setHasHardwareZoom(false);
    setCameraResLabel('');
    voteMapRef.current.clear();
  };

  const handleToggleTorch = async () => {
    if (!streamRef.current) return;
    try {
      const track = streamRef.current.getVideoTracks()[0];
      const next = !torchOn;
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch (_) {}
  };

  const handleSwitchCamera = async () => {
    unlockScannerAudio();
    if (cameras.length > 1) {
      const currIdx = cameras.findIndex((c) => c.deviceId === selectedCameraId);
      const nextCam = cameras[(currIdx + 1) % cameras.length];
      setSelectedCameraId(nextCam.deviceId);
      if (isScanning) {
        await startCamera(nextCam.deviceId);
      }
    } else {
      const nextMode = facingMode === 'environment' ? 'user' : 'environment';
      setFacingMode(nextMode);
      if (isScanning) {
        await startCamera('', nextMode);
      }
    }
  };

  const handleManualSnapshotScan = async () => {
    unlockScannerAudio();
    if (!isScanning) return;
    setQualityStatus({ status: 'sharp', label: 'Memindai mendalam seluruh sudut...' });
    await triggerCameraAutofocus();
    await decodeCurrentVideoFrame(true);
    // Bila ada kandidat yang tertangkap di voteMapRef, langsung eksekusi sekarang juga!
    if (voteMapRef.current.size > 0) {
      const [bestCode] = [...voteMapRef.current.entries()].sort(
        (a, b) => b[1].score - a[1].score
      )[0];
      finalizeConfirmedCode(bestCode);
    } else {
      setQualityStatus({
        status: 'blur',
        label: 'Garis barcode belum terbaca. Mundurkan ke 20–25 cm atau klik "Scan lewat HP".',
      });
    }
  };

  const handleTogglePhoneBridge = async () => {
    unlockScannerAudio();
    if (showPhoneBridge) {
      setShowPhoneBridge(false);
      return;
    }
    setShowPhoneBridge(true);
    try {
      const port = window.location.port || '5173';
      const res = await fetch(`/api/scanner-bridge/info?port=${encodeURIComponent(port)}`);
      if (res.ok) {
        setPhoneBridgeInfo(await res.json());
      }
    } catch (_) {}
  };

  const handleFileScan = async (e) => {
    unlockScannerAudio();
    const file = e.target.files?.[0];
    if (!file) return;
    setCameraError('');
    setQualityStatus({ status: 'sharp', label: 'Membaca foto barcode...' });

    try {
      const fileVotes = new Map();
      const addFileVote = (raw, weight = 1) => {
        const rawTrim = (raw || '').trim();
        if (!isPlausibleBarcode(rawTrim)) return;
        const c = normalizeRetailBarcode(rawTrim);
        const lenBonus = c.length >= 12 ? weight : weight * 0.65;
        fileVotes.set(c, (fileVotes.get(c) || 0) + lenBonus);
      };

      try {
        const directRes = await readBarcodes(file, ZXING_FAST_LIVE);
        for (const r of directRes || []) addFileVote(r.text, 2.5);
      } catch (_) {}

      const imgBitmap = await createImageBitmap(file);
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d', { willReadFrequently: true });

        for (const maxDim of [1400, 900, 600]) {
          const scale = Math.min(1, maxDim / Math.max(imgBitmap.width, imgBitmap.height));
          const w = Math.max(120, Math.round(imgBitmap.width * scale));
          const h = Math.max(120, Math.round(imgBitmap.height * scale));
          const pad = 24;
          canvas.width = w + pad * 2;
          canvas.height = h + pad * 2;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(imgBitmap, pad, pad, w, h);

          const rawData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          try {
            const zRaw = await readBarcodes(rawData, ZXING_FAST_LIVE);
            for (const r of zRaw || []) addFileVote(r.text, 2);
          } catch (_) {}

          const corrPhoto = decodeBlurryEAN1D(rawData, 15);
          if (corrPhoto) addFileVote(corrPhoto.code, 2.4);

          const qMed = await decodeWithQuagga2Balanced(canvas, 'medium');
          if (qMed) addFileVote(qMed.code, qMed.avgError <= 0.11 ? 2 : 1.2);

          const srData = buildGentleSuperRes2x(rawData);
          try {
            const zSr = await readBarcodes(srData, ZXING_STRIP_GLOBAL);
            for (const r of zSr || []) addFileVote(r.text, 1.5);
          } catch (_) {}

          const agData = buildGentleAntiGlareImage(rawData, 1.0, 2.4, 18);
          try {
            const zAg = await readBarcodes(agData, ZXING_STRIP_GLOBAL);
            for (const r of zAg || []) addFileVote(r.text, 1.5);
          } catch (_) {}

          if (nativeDetectorRef.current) {
            try {
              const nativeRes = await nativeDetectorRef.current.detect(canvas);
              for (const nr of nativeRes || []) addFileVote(nr.rawValue, 2.5);
            } catch (_) {}
          }
        }
      }

      if (fileVotes.size > 0) {
        const best = [...fileVotes.entries()].sort((a, b) => b[1] - a[1])[0][0];
        finalizeConfirmedCode(best);
        return;
      }

      setCameraError(
        'Barcode di foto belum terbaca jelas. Foto dari jarak ~15 cm dengan cahaya terang agar seluruh angka terlihat tajam.'
      );
    } catch (_) {
      setCameraError('Foto gagal dibaca. Coba lagi.');
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  return (
    <div className={`scanner ${compact ? 'scanner-compact' : ''}`}>
      <div className="scanner-toolbar">
        <div className="scanner-buttons">
          {useNativePhotoMode && (
            <>
              <button
                type="button"
                className="scan-btn scan-btn-primary"
                onClick={() => {
                  unlockScannerAudio();
                  fileInputRef.current?.click();
                }}
                title="Buka kamera autofokus HP langsung untuk foto barcode"
              >
                <Camera size={15} />
                <span>Potret Barcode (Kamera HP)</span>
              </button>
              {isLanHttpMode && (
                <button
                  type="button"
                  className="scan-btn"
                  onClick={() => {
                    const host = window.location.hostname;
                    const httpsPort = phoneBridgeInfo?.httpsPort || 3443;
                    const target = `https://${host}:${httpsPort}${window.location.pathname}${window.location.search}`;
                    window.location.href = target;
                  }}
                  title="Buka mode HTTPS agar kamera video live streaming autofokus HP menyala otomatis"
                >
                  <Zap size={14} />
                  <span>Kamera Live (HTTPS)</span>
                </button>
              )}
            </>
          )}

          {!isScanning ? (
            !isLanHttpMode && (
              <button
                type="button"
                className={`scan-btn ${useNativePhotoMode ? '' : 'scan-btn-primary'}`}
                onClick={() => startCamera()}
              >
                <Camera size={14} />
                <span>{useNativePhotoMode ? 'Kamera langsung' : 'Buka kamera'}</span>
              </button>
            )
          ) : (
            <>
              <button type="button" className="scan-btn" onClick={stopCamera}>
                <CameraOff size={14} />
                <span>Tutup kamera</span>
              </button>
              <button
                type="button"
                className="scan-btn scan-btn-primary"
                onClick={handleManualSnapshotScan}
                title="Fokuskan ulang dan langsung eksekusi pembacaan barcode"
              >
                <Crosshair size={14} />
                <span>Fokus &amp; Baca</span>
              </button>
            </>
          )}

          <button type="button" className="scan-btn" onClick={handleSwitchCamera}>
            <RefreshCw size={13} />
            <span>Ganti kamera</span>
          </button>

          {isScanning && (
            <>
              <div className="scan-zoom-group" title="Perbesar kamera agar tidak perlu menempelkan barang terlalu dekat">
                <ZoomIn size={13} />
                {ZOOM_LEVELS.map((z) => (
                  <button
                    key={z}
                    type="button"
                    className={`scan-zoom-btn ${zoomLevel === z ? 'active' : ''}`}
                    onClick={() => applyCameraZoom(z)}
                  >
                    {z}x
                  </button>
                ))}
              </div>

              <button
                type="button"
                className={`scan-btn ${mirrorMode ? 'is-on' : ''}`}
                onClick={() => {
                  const next = !mirrorMode;
                  mirrorModeRef.current = next;
                  setMirrorMode(next);
                  voteMapRef.current.clear();
                }}
                title="Aktifkan hanya jika gambar webcam Anda terbalik kiri-kanan"
              >
                <FlipHorizontal2 size={13} />
                <span>Cermin</span>
              </button>
            </>
          )}

          {hasTorch && isScanning && (
            <button
              type="button"
              className={`scan-btn ${torchOn ? 'is-on' : ''}`}
              onClick={handleToggleTorch}
            >
              <Zap size={13} />
              <span>{torchOn ? 'Senter nyala' : 'Senter'}</span>
            </button>
          )}

          {!useNativePhotoMode && (
            <button
              type="button"
              className="scan-btn"
              onClick={() => {
                unlockScannerAudio();
                fileInputRef.current?.click();
              }}
              title="Potret barcode pakai kamera HP atau pilih foto"
            >
              <ImageUp size={14} />
              <span>Dari foto</span>
            </button>
          )}

          {enablePhoneBridge && (
            <button
              type="button"
              className={`scan-btn ${showPhoneBridge ? 'is-on' : ''}`}
              onClick={handleTogglePhoneBridge}
              title="Pakai kamera autofokus HP sebagai scanner nirkabel ke laptop ini"
            >
              <Smartphone size={14} />
              <span>Scan lewat HP</span>
            </button>
          )}

          <button
            type="button"
            className="scan-btn"
            onClick={() => {
              unlockScannerAudio();
              playScannerBeep();
            }}
            title="Tes bunyi beep scanner"
          >
            <Volume2 size={14} />
            <span>Tes bunyi</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFileScan}
            style={{ display: 'none' }}
          />
        </div>

        {cameras.length > 1 && (
          <select
            className="scan-camera-select"
            value={selectedCameraId}
            onChange={async (e) => {
              const newId = e.target.value;
              setSelectedCameraId(newId);
              if (isScanning) {
                await startCamera(newId);
              }
            }}
          >
            {cameras.map((cam, idx) => (
              <option key={cam.deviceId} value={cam.deviceId}>
                {cam.label || `Kamera ${idx + 1}`}
              </option>
            ))}
          </select>
        )}
      </div>

      {showPhoneBridge && (
        <div className="phone-bridge-panel">
          {phoneBridgeInfo?.qrSvg && (
            <div
              className="phone-bridge-qr"
              dangerouslySetInnerHTML={{ __html: sanitizeSvgMarkup(phoneBridgeInfo.qrSvg) }}
            />
          )}
          <div className="phone-bridge-info">
            <div
              className="phone-bridge-title"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 6,
              }}
            >
              <span>Akses di HP via Wi-Fi &amp; Kamera Live HTTPS</span>
              {phoneBridgeInfo?.pairingKey && (
                <span
                  className="mono"
                  style={{
                    fontSize: 12,
                    padding: '2px 8px',
                    background: 'var(--primary-soft)',
                    color: 'var(--primary-dark)',
                    border: '1px solid var(--border)',
                    borderRadius: 4,
                  }}
                  title="Kode keamanan pairing scanner HP ke laptop ini"
                >
                  Kode Pairing: <strong>{phoneBridgeInfo.pairingKey}</strong>
                </span>
              )}
            </div>
            <p>
              Scan QR di samping (otomatis menyertakan Kode Pairing) untuk membuka <strong>Kamera Live Streaming HTTPS</strong> di HP:
            </p>
            <div className="phone-bridge-url mono">
              {phoneBridgeInfo?.httpsUrl || phoneBridgeInfo?.url || 'Memuat alamat Wi-Fi lokal...'}
            </div>
            <p style={{ marginTop: 6 }}>
              Website penuh di HP (HTTPS Kamera Live / HTTP):
            </p>
            <div className="phone-bridge-url mono">
              {phoneBridgeInfo?.httpsAppUrl || phoneBridgeInfo?.appUrl || 'Memuat alamat Wi-Fi lokal...'}
              {phoneBridgeInfo?.appUrl && phoneBridgeInfo?.httpsAppUrl !== phoneBridgeInfo?.appUrl
                ? `  |  ${phoneBridgeInfo.appUrl}`
                : ''}
            </div>
            <small>
              Pada mode HTTPS (<code>:3443</code>), klik <strong>Advanced &rarr; Proceed</strong> satu kali di browser HP agar kamera video *live streaming* autofokus HP menyala langsung secara *real-time*.
            </small>
          </div>
        </div>
      )}

      <div
        className="scanner-view"
        onClick={
          isScanning
            ? handleManualSnapshotScan
            : useNativePhotoMode
            ? () => {
                unlockScannerAudio();
                fileInputRef.current?.click();
              }
            : undefined
        }
        style={{ cursor: isScanning || useNativePhotoMode ? 'pointer' : 'default' }}
        title={
          isScanning
            ? 'Klik layar kamera untuk fokus & pindai ulang'
            : useNativePhotoMode
            ? 'Ketuk untuk memotret barcode pakai kamera autofokus HP'
            : undefined
        }
      >
        <video
          ref={videoRef}
          muted
          playsInline
          style={{
            display: isScanning ? 'block' : 'none',
            transform:
              `${mirrorMode ? 'scaleX(-1) ' : ''}${
                !hasHardwareZoom && zoomLevel > 1 ? `scale(${zoomLevel})` : ''
              }`.trim() || 'none',
            transformOrigin: 'center center',
            transition: 'transform 0.15s ease',
          }}
        />
        <canvas ref={canvasRef} style={{ display: 'none' }} />

        {isScanning && (
          <div className="scanner-overlay">
            <div className="scanner-frame">
              <div className="scanner-line" />
            </div>
            <div className={`scanner-hint scanner-hint-${qualityStatus.status}`}>
              {cameraResLabel ? `${cameraResLabel} · ` : ''}
              {qualityStatus.label}
            </div>
          </div>
        )}

        {!isScanning && (
          <div className="scanner-idle">
            <ScanBarcode size={30} />
            <span>{useNativePhotoMode ? 'Siap Memindai dengan Kamera HP' : 'Kamera belum aktif'}</span>
            <small>
              {useNativePhotoMode
                ? 'Ketuk kotak ini atau tombol hijau "Potret Barcode (Kamera HP)" di atas untuk langsung memotret barcode pakai autofokus HP.'
                : 'Klik "Buka kamera". Bila webcam laptop buram di jarak dekat, gunakan tombol "Scan lewat HP".'}
            </small>
          </div>
        )}
      </div>

      {lastScannedCode && (
        <div className="scanner-msg scanner-msg-ok">
          <CheckCircle2 size={14} />
          <span>
            Terbaca: <strong>{lastScannedCode}</strong>
          </span>
        </div>
      )}

      {cameraError && (
        <div className="scanner-msg scanner-msg-err">
          <AlertCircle size={14} />
          <span>{cameraError}</span>
        </div>
      )}
    </div>
  );
}
