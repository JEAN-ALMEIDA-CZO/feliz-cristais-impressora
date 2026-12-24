/**
 * Impressora de cupom de mentira, para testar sem papel: entende ESC/POS como a Epson TM-T20X, reclama do que não conhece e desenha o que saiu.
 *   const i = await criar({ silent, paper, cover, noGsr });  i.port · i.papers (cupons cortados) · i.errors · i.pulses · i.set({ paper: false })
 *   html(papel) desenha o papel do tamanho real em pontos.
 */
'use strict';
const net = require('net');
const zlib = require('zlib');
const tables = require('../shared/codepages');
const PAGE = { 2: 'cp850', 3: 'cp860', 16: 'cp1252', 19: 'cp858' };

function criar(opt = {}) {
  const st = { paper: true, cover: false, silent: false, noGsr: false, speed: 0, brand: 'EPSON', model: 'TM-T20X', dieAt: 0, ...opt };
  const me = { papers: [], errors: [], pulses: 0, bytes: 0, conns: 0, set: (o) => { Object.assign(st, o); pump(); } };
  let q = [], cur = fresh(), sock = null, fmt = init(), store = null;
  function fresh() { return { items: [], y: 0 }; }
  function init() { return { page: 'cp437', font: 0, w: 1, h: 1, bold: false, rev: false, align: 0 }; }
  const ok = () => st.paper && !st.cover;
  const reply = (...b) => { if (sock && !st.silent) sock.write(Buffer.from(b)); };
  let line = [];
  function flush() {
    const cols = line.reduce((n, s) => n + [...s.t].length * (s.font ? 9 : 12) * s.w, 0);
    if (cols > 576) me.errors.push('linha passou do papel: ' + line.map((s) => s.t).join(''));
    const h = Math.max(30, ...line.map((s) => 24 * s.h + 6));
    if (line.length) cur.items.push({ k: 'line', y: cur.y, h, align: fmt.align, runs: line });
    cur.y += h;
    line = [];
  }
  /** Consome um comando do começo da fila. false = falta byte. */
  function one() {
    const need = (n) => q.length >= n, take = (n) => q.splice(0, n);
    const c = q[0];
    if (c >= 0x20) {
      let n = 1;
      while (n < q.length && q[n] >= 0x20) n++;
      const t = take(n).map((b) => (b < 0x80 ? String.fromCharCode(b) : (tables[fmt.page] || '')[b - 128] || '?')).join('');
      line.push({ t, font: fmt.font, w: fmt.w, h: fmt.h, bold: fmt.bold, rev: fmt.rev });
      return true;
    }
    if (c === 0x0a) { take(1); flush(); return true; }
    if (c === 0x1b) {
      if (!need(2)) return false;
      const k = q[1];
      if (k === 0x40) { take(2); fmt = init(); return true; }
      if (k === 0x70) { if (!need(5)) return false; take(5); me.pulses++; return true; }
      if (!need(3)) return false;
      const n = q[2];
      if (k === 0x74) { take(3); fmt.page = PAGE[n]; if (!fmt.page) me.errors.push('tabela ' + n); return true; }
      if (k === 0x4d) { take(3); fmt.font = n & 1; return true; }
      if (k === 0x45) { take(3); fmt.bold = !!(n & 1); return true; }
      if (k === 0x61) { if (line.length) me.errors.push('ESC a no meio da linha'); take(3); fmt.align = n; return true; }
      if (k === 0x4a) { take(3); if (line.length) flush(); cur.y += n; return true; }
      if (k === 0x64) { take(3); if (line.length) flush(); cur.y += n * 30; return true; }
    }
    if (c === 0x1c && q[1] === 0x2e) { take(2); return true; }
    if (c === 0x1d) {
      if (!need(3)) return false;
      const k = q[1], n = q[2];
      if (k === 0x21) { take(3); fmt.w = (n >> 4) + 1; fmt.h = (n & 15) + 1; return true; }
      if (k === 0x42) { take(3); fmt.rev = !!(n & 1); return true; }
      if (k === 0x72) { take(3); if (!st.noGsr) reply(0); return true; }
      if (k === 0x49) { take(3); reply(0x5f, ...Buffer.from(n === 66 ? st.brand : st.model), 0); return true; }
      if ([0x68, 0x77, 0x48].includes(k)) { take(3); return true; }
      if (k === 0x6b) { if (!need(4) || !need(4 + q[3])) return false; const d = take(4 + q[3]).slice(4); cur.items.push({ k: 'bar', y: cur.y, v: Buffer.from(d).toString('latin1') }); cur.y += 110; return true; }
      if (k === 0x56) {
        if (n === 66) { if (!need(4)) return false; take(4); } else take(3);
        if (line.length) flush();
        me.papers.push({ ...cur, h: cur.y + 100, cut: true });
        cur = fresh();
        return true;
      }
      if (k === 0x76) {
        if (!need(8)) return false;
        const w = q[4] + q[5] * 256, h = q[6] + q[7] * 256;
        if (!need(8 + w * h)) return false;
        const d = take(8 + w * h).slice(8);
        if (w * 8 > 576) me.errors.push('imagem larga');
        cur.items.push({ k: 'img', y: cur.y, w: w * 8, h, align: fmt.align, d: Buffer.from(d) }); cur.y += h;
        return true;
      }
      if (k === 0x28) {
        if (!need(5)) return false;
        const len = q[3] + q[4] * 256;
        if (!need(5 + len)) return false;
        const f = take(5 + len), d = f.slice(5);
        if (f[2] === 0x4c && d[0] === 48 && d[1] === 112) {
          const w = d[6] + d[7] * 256, h = d[8] + d[9] * 256, px = d.slice(10);
          if (px.length !== Math.ceil(w / 8) * h) me.errors.push('imagem com tamanho errado');
          store = { w: Math.ceil(w / 8) * 8, h, d: Buffer.from(px) };
        } else if (f[2] === 0x4c && d[0] === 48 && d[1] === 50) { if (!store) me.errors.push('imprimiu sem imagem'); else { cur.items.push({ k: 'img', y: cur.y, align: fmt.align, ...store }); cur.y += store.h; } } else if (f[2] === 0x6b) {
          if (d[1] === 67) fmt.qr = d[2];
          else if (d[1] === 80) store = { qr: Buffer.from(d.slice(3)).toString('utf8') };
          else if (d[1] === 81) { cur.items.push({ k: 'qr', y: cur.y, align: fmt.align, v: store.qr, size: fmt.qr }); cur.y += 200; }
        } else me.errors.push('GS ( ' + f[2]);
        return true;
      }
    }
    me.errors.push('comando desconhecido ' + q.slice(0, 4).map((b) => b.toString(16)).join(' '));
    take(1);
    return true;
  }
  function pump() { while (q.length && ok()) if (!one()) break; }
  const srv = net.createServer((s) => {
    me.conns++;
    sock = s;
    s.on('error', () => {});
    s.on('data', (d) => {
      me.bytes += d.length;
      if (st.dieAt && me.bytes > st.dieAt) { st.dieAt = 0; q = []; s.destroy(); return; }
      for (let i = 0; i < d.length; i++) {
        // pergunta em tempo real: respondida na hora, mesmo parada
        if (d[i] === 0x10 && d[i + 1] === 0x04 && d[i + 2] >= 1 && d[i + 2] <= 4) {
          const n = d[i + 2];
          i += 2;
          reply(0x12 | (n === 1 ? (ok() ? 0 : 8) : n === 2 ? (st.cover ? 4 : 0) | (st.paper ? 0 : 0x20) : n === 4 ? (st.paper ? 0 : 0x6c) : 0));
          continue;
        }
        q.push(d[i]);
      }
      pump();
    });
  });
  return new Promise((r) => srv.listen(opt.port || 0, opt.host || '127.0.0.1', () => { me.port = srv.address().port; me.close = () => srv.close(); me.rest = () => q.length; r(me); }));
}

function png(w, h, bits) {
  const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length); o.write(t, 4, 'latin1'); d.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + d.length)), 8 + d.length); return o; };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 1; ih[9] = 0;
  const row = w / 8, raw = Buffer.alloc((row + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < row; x++) raw[y * (row + 1) + 1 + x] = bits[y * row + x] ^ 0xff;
  return 'data:image/png;base64,' + Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}

/** O papel em HTML, ponto por ponto. */
function html(paper, dots = 576) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;'), qr = require('../shared/bitmap').qrBitmap;
  const at = (a) => (a === 1 ? 'left:50%;transform:translateX(-50%)' : a === 2 ? 'right:0' : 'left:0');
  return `<div style="position:relative;width:${dots}px;height:${paper.h}px;background:#fff;color:#000;margin:20px;padding:0;font-family:'DejaVu Sans Mono',monospace">` + paper.items.map((i) => {
    if (i.k === 'line') return `<div style="position:absolute;top:${i.y}px;height:${i.h}px;white-space:pre;display:flex;${at(i.align)}">` + i.runs.map((r) => { const cw = r.font ? 9 : 12, n = [...r.t].length; return `<span style="display:block;width:${n * cw * r.w}px;height:${24 * r.h}px;${r.rev ? 'background:#000;color:#fff;' : ''}overflow:hidden"><span style="display:block;transform-origin:0 0;transform:scale(${r.w * (r.font ? 0.75 : 1)},${r.h * (r.font ? 0.72 : 1)});font-size:19.93px;line-height:24px;${r.bold ? 'font-weight:700' : ''}">${esc(r.t)}</span></span>`; }).join('') + '</div>';
    if (i.k === 'img') return `<img style="position:absolute;top:${i.y}px;image-rendering:pixelated;${at(i.align)}" src="${png(i.w, i.h, i.d)}">`;
    if (i.k === 'qr') { const b = qr(i.v, 30, 8, 576); return `<img style="position:absolute;top:${i.y}px;height:200px;image-rendering:pixelated;${at(i.align)}" src="${png(Math.ceil(b.w / 8) * 8, b.h, b.data)}">`; }
    return `<div style="position:absolute;top:${i.y}px;left:0;right:0;text-align:center">|||| ${esc(i.v)} ||||</div>`;
  }).join('') + '</div>';
}
module.exports = { criar, html, png };
