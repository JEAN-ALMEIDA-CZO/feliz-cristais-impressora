/**
 * Imagem para a impressora térmica: cada ponto é preto ou branco.
 * Bitmap = { w, h, data } com 1 bit por ponto, linhas completas em bytes, bit 1 = preto.
 */
'use strict';
const qrcode = require('./qrcode-lib');

const blank = (w, h) => ({ w, h, data: Buffer.alloc(Math.ceil(w / 8) * h) });
const set = (b, x, y) => { b.data[y * Math.ceil(b.w / 8) + (x >> 3)] |= 0x80 >> (x & 7); };
const get = (b, x, y) => (b.data[y * Math.ceil(b.w / 8) + (x >> 3)] >> (7 - (x & 7))) & 1;

/** Foto ou logo (pixels RGBA ou BGRA) em pontos, espalhando o erro (Floyd-Steinberg). Transparente vira branco. */
function dither(px, w, h, { bgra = false } = {}) {
  const g = new Float32Array(w * h), out = blank(w, h);
  let min = 255, max = 0;
  for (let i = 0; i < w * h; i++) {
    const a = px[i * 4 + 3] / 255, r = px[i * 4 + (bgra ? 2 : 0)], b = px[i * 4 + (bgra ? 0 : 2)];
    g[i] = (0.299 * r + 0.587 * px[i * 4 + 1] + 0.114 * b) * a + 255 * (1 - a);
    if (g[i] < min) min = g[i];
    if (g[i] > max) max = g[i];
  }
  if (max - min < 8 && min > 200) return out; // imagem toda clara: nada para imprimir
  const k = max - min > 24 ? 255 / (max - min) : 1; // usa toda a escala: logo clara não some no papel
  for (let i = 0; i < g.length; i++) g[i] = max - min > 24 ? (g[i] - min) * k : g[i];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x, old = g[i], v = old < 128 ? 0 : 255, e = old - v;
      if (!v) set(out, x, y);
      if (x + 1 < w) g[i + 1] += e * 7 / 16;
      if (y + 1 < h) {
        if (x > 0) g[i + w - 1] += e * 3 / 16;
        g[i + w] += e * 5 / 16;
        if (x + 1 < w) g[i + w + 1] += e / 16;
      }
    }
  }
  return out;
}

/** Tamanho que cabe na caixa sem deformar nem aumentar demais. */
function fit(w, h, maxW, maxH) {
  const k = Math.min(maxW / w, maxH / h, 3);
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** Quantos quadradinhos tem o QR Code deste texto. */
function qrMake(text) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q;
}

/** Quadradinhos de tamanho inteiro (borda nítida), o mais perto possível de mm. Mínimo de 3 pontos: menor que isso o celular não lê. */
function qrModule(count, mm, dotsMm, maxDots) {
  const cap = Math.floor(maxDots / (count + 8));
  return Math.max(1, Math.min(cap, Math.max(3, Math.min(16, Math.round((mm * dotsMm) / count)))));
}

/** QR Code já em pontos. Leva 2 quadradinhos de margem; o resto da margem que o leitor precisa é o próprio papel em volta. */
function qrBitmap(text, mm, dotsMm, maxDots) {
  const q = qrMake(text), n = q.getModuleCount(), m = qrModule(n, mm, dotsMm, maxDots), pad = 2 * m, side = n * m + pad * 2, b = blank(side, side);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) set(b, pad + c * m + x, pad + r * m + y);
  return b;
}

module.exports = { blank, set, get, dither, fit, qrMake, qrModule, qrBitmap };
