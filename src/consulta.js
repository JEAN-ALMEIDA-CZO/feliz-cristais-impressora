/**
 * Páginas do próprio Gestor quando não há internet, com o nome e a cor da loja: consultar produtos, clientes, pedidos abertos, agenda e
 * contas guardados no computador, e avisar quando a tela pedida não está guardada. Sem script: funcionam só com links e busca.
 */
'use strict';
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (v) => (v == null ? '' : (+v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' '));
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const dt = (s, h) => { const m = /^(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d:\d\d))?/.exec(s || ''); return m ? `${m[3]}/${m[2]}${h && m[4] ? ' às ' + m[4] : ''}` : ''; };
const ago = (t, now) => { const n = Math.round((now - t) / 60000); return !t ? 'ainda não guardados' : n < 2 ? 'de agora há pouco' : n < 60 ? `de ${n} minutos atrás` : n < 1440 ? `de ${Math.round(n / 60)} h atrás` : `de ${new Date(t).toLocaleDateString('pt-BR')}`; };
const hex = (c, or) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : or);
/** Texto claro ou escuro em cima da cor da loja. */
const ink = (c) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.36 ? '#1d1d22' : '#fff'; };

const TOPICS = {
  pedidos: ['Pedidos abertos', (p) => [p.c + ' ' + p.n, `${p.s}, ${dt(p.d, 1)}`, money(p.t), p.pg ? 'Pago' : 'A receber'], (p) => `${p.f ? `<p>Telefone ${esc(p.f)}</p>` : ''}${p.a ? `<p>Entregar em ${esc(p.a)}</p>` : ''}<ul>${p.i.map((i) => `<li><span>${esc(i.q)}x ${esc(i.n)}${i.o ? `<small>${esc(i.o)}</small>` : ''}</span><b>${money(i.t)}</b></li>`).join('')}</ul>${p.o ? `<p>${esc(p.o)}</p>` : ''}`, (p) => [p.c, p.n, p.f, ...p.i.map((i) => i.n)]],
  produtos: ['Produtos', (p) => [p.n, [p.c && 'cód. ' + p.c, p.g].filter(Boolean).join(', '), money(p.p != null ? p.p : p.v), p.q == null ? '' : p.q > 0 ? `${(+p.q).toLocaleString('pt-BR')} em estoque` : 'Sem estoque'], null, (p) => [p.n, p.c, p.g]],
  clientes: ['Clientes', (c) => [c.n, c.e || c.a, c.f, ''], (c) => (c.a || c.o ? `${c.a ? `<p>${esc(c.a)}</p>` : ''}${c.o ? `<p>${esc(c.o)}</p>` : ''}` : ''), (c) => [c.n, c.f, String(c.f).replace(/\D/g, ''), c.e]],
  agenda: ['Agenda', (b) => [b.n, [b.s, b.p].filter(Boolean).join(' com '), dt(b.d, 1), b.f], (b) => (b.o ? `<p>${esc(b.o)}</p>` : ''), (b) => [b.n, b.s, b.p, b.f]],
  contas: ['Contas', (c) => [c.n, c.w, money(c.v), (c.k === 'receber' ? 'Receber ' : 'Pagar ') + dt(c.d)], null, (c) => [c.n, c.w]],
};
const MAX = 120;

function shell(brand, title, body, on = '') {
  const c = hex(brand.color, '#4B2E6B');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · ${esc(brand.store || 'Loja')}</title><style>
*{box-sizing:border-box}body{margin:0;background:#f5f4f2;color:#1d1d22;font:16px/1.5 -apple-system,"Segoe UI",system-ui,sans-serif}.w{max-width:940px;margin:0 auto;padding:28px 22px 70px}
header{display:flex;align-items:center;gap:14px;margin-bottom:22px}header img{width:46px;height:46px;border-radius:13px;object-fit:contain;background:#fff}h1{margin:0;font-size:27px;letter-spacing:-.02em;line-height:1.15}header p,.m{margin:2px 0 0;color:#6a6873}
nav{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 18px}nav a,.b{display:inline-flex;align-items:center;min-height:44px;padding:0 18px;border:0;border-radius:13px;background:#fff;color:inherit;font:600 15px/1 inherit;font-family:inherit;text-decoration:none;box-shadow:0 0 0 1px #e4e2de;cursor:pointer}nav a:hover{background:#faf9f7}nav a[aria-current],.b{background:${c};color:${ink(c)};box-shadow:none}
form{display:flex;gap:8px;margin:0 0 16px}input{flex:1;min-width:0;min-height:48px;padding:0 16px;border:1px solid #d9d6d0;border-radius:14px;background:#fff;font:inherit}input:focus{outline:3px solid ${c}44;border-color:${c}}
.l{border-radius:20px;background:#fff;box-shadow:0 0 0 1px #e8e6e1;overflow:hidden}.i{padding:14px 20px}.i+.i{border-top:1px solid #efedea}.i>div,.i summary{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 18px;list-style:none}.i summary{cursor:pointer}.i summary::-webkit-details-marker{display:none}.i b{font-weight:600;overflow-wrap:anywhere}.i small{display:block;color:#6a6873;font-size:14px}.i .r{text-align:right;font-variant-numeric:tabular-nums}
.i ul{margin:12px 0 4px;padding:0;list-style:none}.i li{display:flex;justify-content:space-between;gap:16px;padding:7px 0;border-top:1px dashed #e4e2de}.i details p{margin:10px 0 0;color:#4b4954}.e{padding:46px 24px;border-radius:22px;background:#fff;text-align:center;box-shadow:0 0 0 1px #e8e6e1}.e h2{margin:16px 0 6px;font-size:23px}.e p{max-width:46ch;margin:0 auto 20px;color:#5f5d68}
.off{width:96px;height:72px}.off path{fill:none;stroke:${c};stroke-width:7;stroke-linecap:round}.off .a{animation:f 2.4s infinite}.off .a2{animation-delay:.25s}.off .a3{animation-delay:.5s}@keyframes f{0%,20%{opacity:.18}50%,75%{opacity:1}100%{opacity:.18}}@media(prefers-reduced-motion:reduce){.off path{animation:none!important}}
</style></head><body><div class="w"><header>${brand.logo ? `<img src="${esc(brand.logo)}" alt="">` : ''}<div><h1>${esc(title)}</h1>${on}</div></header>${body}</div></body></html>`;
}
const wifi = '<svg class="off" viewBox="0 0 96 72" aria-hidden="true"><path class="a a3" d="M10 26a54 54 0 0 1 76 0"/><path class="a a2" d="M24 42a34 34 0 0 1 48 0"/><path class="a" d="M38 57a14 14 0 0 1 20 0"/></svg>';
const tabs = (data, cur) => `<nav>${Object.entries(TOPICS).filter(([k]) => data.data[k]).map(([k, t]) => `<a href="/__gestor/${k}"${k === cur ? ' aria-current="page"' : ''}>${t[0]}</a>`).join('')}</nav>`;

function rows(k, list) {
  const [, row, more] = TOPICS[k];
  return `<div class="l">${list.map((x) => { const [a, b, c, d] = row(x).map(esc), m = more && more(x), top = `<b>${a}</b><span class="r">${c}</span><small>${b}</small><small class="r">${d}</small>`; return `<div class="i">${m ? `<details><summary>${top}</summary>${m}</details>` : `<div>${top}</div>`}</div>`; }).join('')}</div>`;
}
function page(u, { data, brand, now }) {
  const k = u.pathname.split('/')[2] || Object.keys(TOPICS).find((t) => data.data[t]) || 'produtos', t = TOPICS[k];
  if (!t || !data.data[k]) return shell(brand, 'Sem internet', `<div class="e">${wifi}<h2>Nada guardado ainda</h2><p>Entre no painel com internet uma vez. O Gestor guarda sozinho os produtos, clientes, pedidos abertos, agenda e contas.</p></div>`);
  const q = u.searchParams.get('q') || '', words = norm(q).split(/\s+/).filter(Boolean), all = data.data[k], hit = words.length ? all.filter((x) => { const s = norm(t[3](x).join(' ')); return words.every((w) => s.includes(w)); }) : all;
  return shell(brand, t[0], `${tabs(data, k)}<form action="/__gestor/${k}"><input name="q" value="${esc(q)}" placeholder="Procurar em ${esc(t[0].toLowerCase())}" aria-label="Procurar" autofocus><button class="b">Procurar</button></form>${hit.length ? rows(k, hit.slice(0, MAX)) : `<div class="e"><h2>Nada encontrado</h2><p>Procure por outra palavra.</p></div>`}${hit.length > MAX ? `<p class="m">Mostrando ${MAX} de ${hit.length.toLocaleString('pt-BR')}. Procure pelo nome para achar mais rápido.</p>` : ''}`, `<p>Sem internet. Dados ${ago(data.at, now)}.</p>`);
}
/** Tela que não está guardada: oferece o cadastro mais próximo. */
function missing(u, x) {
  const p = u.pathname + u.search, k = /order|pedido|retirad|entrega/.test(p) ? 'pedidos' : /product|produt|estoque|preco/.test(p) ? 'produtos' : /crm|lead|client/.test(p) ? 'clientes' : /agenda/.test(p) ? 'agenda' : /financ|conta|titul/.test(p) ? 'contas' : '';
  const has = Object.keys(x.data.data).length;
  return shell(x.brand, 'Sem internet', `<div class="e">${wifi}<h2>Esta tela não está guardada</h2><p>${has ? 'Dá para consultar aqui o que está no computador. Quando a internet voltar, a tela abre sozinha.' : 'Quando a internet voltar, ela abre sozinha.'}</p>${has ? tabs(x.data, k).replace('<nav>', '<nav style="justify-content:center;margin:0">') : ''}</div>`, `<p>${has ? `Dados ${ago(x.data.at, x.now)}.` : 'Nada guardado neste computador ainda.'}</p>`);
}
const live = (back, { brand, why = '' }) => shell(brand, 'Precisa de internet', `<div class="e">${wifi}<h2>Isto só funciona com internet</h2><p>${esc(why || 'Nota fiscal, pagamento, etiqueta de envio e login falam com outros serviços na hora. Nada foi enviado: tente de novo quando a conexão voltar.')}</p><a class="b" href="${esc(back)}">Voltar</a></div>`);

module.exports = { page, missing, live, shell, esc, ink, hex, ago };
