/** O mesmo cupom em HTML: prévia na tela e impressora que só aceita o driver do sistema. Espelha pdoc_body() e pdoc_css() do site. */
'use strict';
const { qrMake } = require('./bitmap');

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nl = (v) => esc(v).replace(/\n/g, '<br>');
const cls = (b, c = '') => `class="${[c, b.a === 'c' ? 'c' : b.a === 'r' ? 'r' : '', b.b ? 'b' : '', b.f ? 'f' : '', b.s ? 's' + b.s : ''].filter(Boolean).join(' ')}"`;
function qrSvg(text) {
  const q = qrMake(String(text)), n = q.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 2} ${r + 2}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n + 4} ${n + 4}"><path d="${d}"/></svg>`;
}
function body(doc) {
  return (doc.blocks || []).map((b) => {
    switch (b.t) {
      case 'text': return `<div ${cls(b)}>${b.i ? `<span class="tag">${nl(b.v)}</span>` : nl(b.v)}</div>`;
      case 'row': return `<div ${cls(b, 'row')}><span>${nl(b.l)}</span><span>${nl(b.r)}</span></div>`;
      case 'hr': return '<div class="hr"></div>';
      case 'gap': return `<div style="height:${Math.min(20, b.n || 1) * 4}mm"></div>`;
      case 'logo': return /^(https?:|data:image\/)/i.test(b.src || '') ? `<img class="logo" src="${esc(b.src)}" alt="">` : '';
      case 'qr': return `<div class="qr" style="width:${+b.mm || 30}mm">${qrSvg(b.v)}</div>`;
      case 'bar': return `<div class="c b">${esc(b.v)}</div>`;
      case 'sign': return `<div class="sign">${esc(b.v)}</div>`;
      default: return '';
    }
  }).join('');
}
const css = (paper) => {
  const s = paper === 58;
  return `@page{size:${paper}mm auto;margin:0}*{box-sizing:border-box}html,body{margin:0;background:#fff;color:#000}.pg{width:${paper}mm;max-width:100%;padding:4mm ${s ? 2 : 3.5}mm 6mm;font:${s ? 10 : 12}px/1.36 Arial,Helvetica,sans-serif;overflow-wrap:anywhere;break-after:page}.pg:last-child{break-after:auto}`
    + '.c{text-align:center}.r{text-align:right}.b{font-weight:700}.f{font-size:.88em}.s2{font-size:1.28em;line-height:1.25}.s3{font-size:1.6em;line-height:1.2}.hr{border-top:1px dashed #000;margin:2mm 0}'
    + '.row{display:flex;justify-content:space-between;align-items:end;gap:3mm;font-variant-numeric:tabular-nums}.row span:last-child{flex:none;max-width:62%;text-align:right}'
    + `.tag{display:inline-block;margin:1mm 0 0;padding:.6mm 2.4mm;border:1.4px solid #000}.logo{display:block;width:auto;height:auto;max-width:${s ? 30 : 42}mm;max-height:${s ? 14 : 18}mm;margin:0 auto 2mm;object-fit:contain;filter:grayscale(1) contrast(1.35)}`
    + '.qr{max-width:100%;margin:1.5mm auto}.qr svg{display:block;width:100%;height:auto;shape-rendering:crispEdges}.sign{margin-top:13mm;padding-top:1mm;border-top:1px solid #000;text-align:center;font-size:.92em}';
};
const page = (doc, { paper = 80, copies = 1, again = false } = {}) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http: data:; style-src 'unsafe-inline'"><title>${esc(doc.title)}</title><style>${css(paper)}</style></head><body>${`<div class="pg">${again ? '<div class="c b"><span class="tag">Reenvio: confira se já saiu</span></div>' : ''}${body(doc)}</div>`.repeat(Math.max(1, Math.min(5, copies)))}</body></html>`;

module.exports = { page, body, css, esc };
