/**
 * Cupom em blocos (o JSON que a loja manda) para os comandos da impressora térmica (ESC/POS).
 *
 * Referência: manual da Epson TM-T20X e a lista de comandos ESC/POS da Epson. As outras marcas (Elgin, Bematech, Daruma, Tanca,
 * Control iD, Sweda e as sem marca) seguem o mesmo padrão com pequenas diferenças, que ficam no perfil:
 *   cols/colsB  letras por linha na letra normal e na pequena     dots  pontos na largura do papel (203 por polegada)
 *   page        tabela de letras: nome e número no comando ESC t  cn    desliga o modo de letras chinesas
 *   qr          'native' a impressora desenha · 'image' vai como imagem      img  'gs(L' (Epson atuais) · 'gsv0' (todas)
 *   cut         'feed' avança até a faca e corta · 'simple' avança 5 linhas e corta · 'none' sem guilhotina
 */
'use strict';
const tables = require('./codepages');
const { wrap, row } = require('./layout');
const bmp = require('./bitmap');

const ESC = 0x1b, GS = 0x1d, FS = 0x1c, DLE = 0x10, EOT = 0x04, LF = 0x0a;
const DOTS_MM = 8; // 203 dpi

const PAGES = { cp1252: 16, cp850: 2, cp860: 3, cp858: 19 };
const PROFILES = {
  epson80: { label: 'Epson TM-T20X, TM-T20, TM-T88', paper: 80, cols: 48, colsB: 64, dots: 576, page: 'cp1252', pageId: 16, cn: false, qr: 'native', img: 'gs(L', cut: 'feed' },
  comum80: { label: 'Outra marca, papel de 80 mm', paper: 80, cols: 48, colsB: 64, dots: 576, page: 'cp850', pageId: 2, cn: false, qr: 'image', img: 'gsv0', cut: 'feed' },
  comum58: { label: 'Papel de 58 mm', paper: 58, cols: 32, colsB: 42, dots: 384, page: 'cp850', pageId: 2, cn: false, qr: 'image', img: 'gsv0', cut: 'none' },
};
const FIX = { '–': '-', '—': '-', '−': '-', '‘': "'", '’': "'", '“': '"', '”': '"', '…': '...', '•': '*', '\u00a0': ' ', '\u202f': ' ', '×': 'x', '→': '>', '✓': 'v', '€': 'EUR' };

/** Texto só com letras que a impressora tem: a que falta vira a mais parecida e emoji some. Vem antes de quebrar a linha, porque pode mudar o tamanho. */
function clean(text, page) {
  const t = tables[page] || tables.cp850;
  let out = '';
  for (const ch of String(text)) {
    const c = ch.codePointAt(0);
    if (ch === '\n' || (c >= 0x20 && c < 0x7f) || (c > 0x7f && ch !== '\ufffd' && ch !== '\u00a0' && t.includes(ch))) out += ch;
    else out += FIX[ch] !== undefined ? FIX[ch] : ch.normalize('NFD').replace(/[^\x20-\x7e]/g, '');
  }
  return out;
}
const encode = (text, page) => Buffer.from([...clean(text, page)].map((ch) => (ch.charCodeAt(0) < 0x80 ? ch.charCodeAt(0) : 128 + (tables[page] || tables.cp850).indexOf(ch))));

/** Imagem de pontos. gs(L guarda e imprime (Epson); gsv0 é o comando antigo, que todas as marcas aceitam. */
function image(b, how) {
  const bytes = Math.ceil(b.w / 8), parts = [];
  const step = how === 'gs(L' ? Math.max(1, Math.floor(60000 / bytes)) : 256; // pedaços que cabem no comando e na memória da impressora
  for (let y = 0; y < b.h; y += step) {
    const h = Math.min(step, b.h - y), d = b.data.subarray(y * bytes, (y + h) * bytes);
    if (how === 'gs(L') {
      const n = d.length + 10;
      parts.push(Buffer.from([GS, 0x28, 0x4c, n & 255, n >> 8, 48, 112, 48, 1, 1, 49, b.w & 255, b.w >> 8, h & 255, h >> 8]), d, Buffer.from([GS, 0x28, 0x4c, 2, 0, 48, 50]));
    } else parts.push(Buffer.from([GS, 0x76, 0x30, 0, bytes & 255, bytes >> 8, h & 255, h >> 8]), d);
  }
  return Buffer.concat(parts);
}

/** QR Code desenhado pela própria impressora (modelo 2, correção M). */
function qrNative(text, size) {
  const d = Buffer.from(text, 'utf8'), n = d.length + 3, fn = (...a) => Buffer.from([GS, 0x28, 0x6b, ...a]);
  return Buffer.concat([fn(4, 0, 49, 65, 50, 0), fn(3, 0, 49, 67, size), fn(3, 0, 49, 69, 49), fn(n & 255, n >> 8, 49, 80, 48), d, fn(3, 0, 49, 81, 48)]);
}

/** Código de barras CODE128 com o texto embaixo. */
function code128(text) {
  const d = Buffer.from('{B' + String(text).replace(/[^\x20-\x7e]/g, '').replace(/\{/g, '{{').slice(0, 60), 'latin1');
  return Buffer.concat([Buffer.from([GS, 0x68, 80, GS, 0x77, 2, GS, 0x48, 2, GS, 0x6b, 73, d.length]), d, Buffer.from([LF])]);
}

/** Pulso que abre a gaveta: 50 ms no pino 2 (ou no 5). */
const drawer = (pin = 0) => Buffer.from([ESC, 0x70, pin === 5 || pin === 1 ? 1 : 0, 25, 250]);
/** Pergunta de estado em tempo real: 1 impressora, 2 por que parou, 3 erro, 4 papel. */
const ask = (n) => Buffer.from([DLE, EOT, n]);

/** O que as quatro respostas de estado querem dizer. null = resposta que não é de estado. */
function readStatus(r) {
  const fixed = (b) => b !== undefined && (b & 0x93) === 0x12; // bits fixos da resposta: sem eles, não é estado
  if (![1, 2, 3, 4].some((n) => fixed(r[n]))) return null;
  const on = (n, bit) => fixed(r[n]) && (r[n] & bit) !== 0;
  if (on(2, 0x04)) return 'cover';
  if (on(4, 0x60) || on(2, 0x20)) return 'paper';
  if (on(3, 0x08)) return 'cutter';
  if (on(3, 0x20) || on(3, 0x40) || on(2, 0x40)) return 'error';
  if (on(1, 0x08)) return 'offline';
  return 'ok';
}

/**
 * O cupom inteiro. o: copies, drawer (bool), pin, logo (Bitmap ou null), again (escreve que pode ser repetido).
 * Cada via sai com o próprio corte. A gaveta abre antes de imprimir, para o troco não esperar.
 */
function render(doc, profile, o = {}) {
  const p = { ...PROFILES.epson80, ...profile }, out = [], put = (...a) => out.push(...a.map((x) => (Buffer.isBuffer(x) ? x : Buffer.from(x))));
  const say = (t) => encode(t, p.page), fix = (t) => clean(t, p.page);
  const init = () => { put([ESC, 0x40]); if (p.cn) put([FS, 0x2e]); put([ESC, 0x74, p.pageId]); };
  const style = (b) => {
    const s = b.s || 1, small = b.f && s === 1;
    put([ESC, 0x4d, small ? 1 : 0], [GS, 0x21, s === 3 ? 0x11 : s === 2 ? 0x01 : 0], [ESC, 0x45, b.b ? 1 : 0]);
    return small ? p.colsB : s === 3 ? Math.floor(p.cols / 2) : p.cols;
  };
  const plain = () => put([ESC, 0x4d, 0], [GS, 0x21, 0], [ESC, 0x45, 0], [ESC, 0x61, 0]);
  const line = (t) => put(say(t), [LF]);

  if (o.drawer) put(drawer(o.pin));
  const blocks = doc.blocks || [];
  if (!blocks.length) return Buffer.concat(out); // só gaveta
  for (let c = 0; c < Math.max(1, o.copies || 1); c++) {
    init();
    if (o.again) { put([ESC, 0x61, 1], [GS, 0x42, 1]); line(' Reenvio: confira se já saiu '); put([GS, 0x42, 0], [ESC, 0x61, 0]); }
    for (const b of blocks) {
      switch (b.t) {
        case 'hr': line('-'.repeat(p.cols)); break;
        case 'gap': put([ESC, 0x64, Math.max(1, Math.min(20, b.n || 1))]); break;
        case 'text': {
          const w = style(b);
          put([ESC, 0x61, b.a === 'c' ? 1 : b.a === 'r' ? 2 : 0]);
          if (b.i) { put([GS, 0x42, 1]); for (const l of wrap(fix(b.v), w - 2)) line(' ' + l + ' '); put([GS, 0x42, 0]); } else for (const l of wrap(fix(b.v), w)) line(l);
          plain();
          break;
        }
        case 'row': { const w = style(b); for (const l of row(fix(b.l), fix(b.r), w)) line(l); plain(); break; }
        case 'logo': if (o.logo && o.logo.w <= p.dots) put([ESC, 0x61, 1], image(o.logo, p.img), [ESC, 0x61, 0], [ESC, 0x4a, 14]); break;
        case 'qr': {
          put([ESC, 0x61, 1]);
          if (p.qr === 'native') put(qrNative(b.v, bmp.qrModule(bmp.qrMake(b.v).getModuleCount(), b.mm || 30, DOTS_MM, p.dots)), [ESC, 0x4a, 14]); else put(image(bmp.qrBitmap(b.v, b.mm || 30, DOTS_MM, p.dots), p.img), [ESC, 0x4a, 14]);
          put([ESC, 0x61, 0]);
          break;
        }
        case 'bar': put([ESC, 0x61, 1], code128(b.v), [ESC, 0x61, 0]); break;
        case 'sign': put([ESC, 0x64, 3]); line('_'.repeat(p.cols)); put([ESC, 0x61, 1]); for (const l of wrap(fix(b.v), p.cols)) line(l); put([ESC, 0x61, 0]); break;
      }
    }
    if (p.cut === 'feed') put([LF], [GS, 0x56, 66, 0]); else if (p.cut === 'simple') put([ESC, 0x64, 5], [GS, 0x56, 1]); else put([ESC, 0x64, 5]);
  }
  return Buffer.concat(out);
}

/**
 * Folha de ajuste para impressora de outra marca: sai uma vez só e a pessoa diz qual linha ficou certa.
 * ACCENTS e WIDTHS estão na mesma ordem dos números impressos.
 */
const ACCENTS = [{ page: 'cp850', pageId: 2 }, { page: 'cp860', pageId: 3 }, { page: 'cp1252', pageId: 16 }, { page: 'cp858', pageId: 19 }, { page: 'cp850', pageId: 2, cn: true }, { page: 'cp860', pageId: 3, cn: true }, { page: 'cp1252', pageId: 16, cn: true }]
  .map((x) => ({ cn: false, ...x }));
const WIDTHS = [{ cols: 48, colsB: 64, dots: 576 }, { cols: 42, colsB: 56, dots: 504 }, { cols: 32, colsB: 42, dots: 384 }];
function calibration() {
  const out = [], put = (...a) => out.push(...a.map((x) => (Buffer.isBuffer(x) ? x : Buffer.from(x)))), line = (t) => put(Buffer.from(t, 'latin1'), [LF]);
  const head = (t) => put([ESC, 0x45, 1], Buffer.from(t + '\n', 'latin1'), [ESC, 0x45, 0]);
  put([ESC, 0x40]);
  head('1. ACENTOS');
  ACCENTS.forEach((a, i) => { put([ESC, 0x40]); if (a.cn) put([FS, 0x2e]); put([ESC, 0x74, a.pageId], Buffer.from(` ${i + 1}  `), encode('Pão, açaí, você, José', a.page), [LF]); });
  put([ESC, 0x40], [LF]);
  head('2. LARGURA');
  WIDTHS.forEach((w, i) => { const l = String.fromCharCode(65 + i); line(l + '-'.repeat(w.cols - 2) + l); });
  put([LF]);
  head('3. QR CODE');
  line(' O de cima e o 1, o de baixo e o 2.');
  put([ESC, 0x61, 1], qrNative('https://acendia.com.br/', 4), [LF], image(bmp.qrBitmap('https://acendia.com.br/', 18, DOTS_MM, 384), 'gsv0'), [ESC, 0x61, 0], [LF]);
  put([GS, 0x56, 66, 0]);
  return Buffer.concat(out);
}

module.exports = { PROFILES, PAGES, ACCENTS, WIDTHS, calibration, DOTS_MM, clean, encode, render, image, drawer, ask, readStatus, qrNative };
