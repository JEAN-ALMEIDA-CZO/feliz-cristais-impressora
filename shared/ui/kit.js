/* Telas de impressora, iguais no Acendia Impressão e no Gestor da loja. A tela só mostra o estado que o programa manda e pede ações:
   não fala com a loja nem com a impressora. Cada programa declara as telas dele em VIEWS (nome → função que desenha). */
'use strict';
const $ = (s, r = document) => r.querySelector(s), A = window.acendia;
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let S = null, view = '', step = '', cur = null, founds = [], hunting = false, sentPrinter = null, known = new Set(), first = true;

/* Ícones: o mesmo dicionário do site (icons.js). WHO é de quem é a tela: a Acendia ou o ramo da loja. */
let WHO = 'acendia';
const kitOf = () => ICONS.kit[WHO] || ICONS.kit.generico;
const ICO = { pedido: 'bag', nota: 'receipt', cozinha: 'cutlery', bar: 'cup', conta: 'bill', caixa: 'cash', a4: 'doc', teste: 'check', net: 'wifi', sheet: 'printer', x: 'close' };
const seal = ([x, y, z], c = 'im') => `<path class="${c}" fill-rule="evenodd" transform="translate(${x - z / 2} ${y - z / 2}) scale(${z / 100})" d="${ICONS.mark[kitOf()[0]]}"/>`;
/** Linha com o símbolo: menus, botões e listas. */
const ico = (k, w = 1.75) => { const [d, m, a, f, s] = ICONS.line[ICO[k] || k] || ICONS.line.bag; return `<svg class="ico" viewBox="0 0 24 24" stroke-width="${w}" aria-hidden="true">${d ? `<path d="${d}"/>` : ''}${a ? `<path class="is" d="${a}"/>` : ''}${f ? `<path class="im" d="${f}"/>` : ''}${s ? `<path class="in" d="${s}"/>` : ''}${m ? seal(m) : ''}</svg>`; };
/** Desenho cheio dentro da forma da marca: atalhos e escolhas grandes. */
let tileN = 0;
const tile = (k) => {
  const [form, [cx, cy, box]] = ICONS.shape[kitOf()[1]], h = box / 2, g = 'tl' + ++tileN;
  return `<svg class="tile" viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="ta"/><stop offset="1" class="tk"/></linearGradient></defs>${form.replace('url(#G)', `url(#${g})`)}<g transform="translate(${cx - h} ${cy - h}) scale(${box / 32})">${ICONS.solid[ICO[k] || k] || ICONS.solid.printer}</g></svg>`;
};
/** Botões da página que só dizem o nome do ícone (data-ico). Roda de novo quando a loja muda de ramo. */
function icons(who) { if (who && who === WHO) return; WHO = who || WHO; document.querySelectorAll('[data-ico]').forEach((b) => { const o = $(':scope > .ico', b); if (o) o.remove(); b.insertAdjacentHTML('afterbegin', ico(b.dataset.ico)); }); }
icons();
const hhmm = (t) => { const d = new Date(t); return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString('pt-BR').slice(0, 5) : d.toLocaleDateString('pt-BR').slice(0, 5); };
const cups = (n) => `${n} ${n === 1 ? 'cupom' : 'cupons'}`;
/** Só troca o HTML quando mudou: não perde o foco nem reinicia animação. */
const paint = (el, html) => { if (el && el._h !== html) { el._h = html; el.innerHTML = html; } };
let artN = 0;
function art(el, mood, label = '') {
  if (!$(':scope > .pr', el)) { const id = 'cut' + ++artN; el.innerHTML = $('#t-printer').innerHTML.replaceAll('CUT', id); }
  if (el.dataset.pm !== mood) el.dataset.pm = mood;
  $('.pr', el).setAttribute('aria-label', label || 'Impressora de cupom');
}
let toastT;
const toast = (t) => { const e = $('[data-toast]'); e.textContent = t; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 3800); };
async function act(name, args, btn) {
  if (btn) { btn.disabled = true; btn.classList.add('busy'); }
  const r = (await A[name](args || {})) || {};
  if (btn) { btn.disabled = false; btn.classList.remove('busy'); }
  if (r.error) toast(r.error);
  return r;
}
/** Dois tons curtos: a impressora parou. */
function beep() {
  try {
    const c = new AudioContext(), t = c.currentTime;
    [660, 494].forEach((f, i) => { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0, t + i * .18); g.gain.linearRampToValueAtTime(.16, t + i * .18 + .02); g.gain.exponentialRampToValueAtTime(.001, t + i * .18 + .3); o.connect(g).connect(c.destination); o.start(t + i * .18); o.stop(t + i * .18 + .32); });
    setTimeout(() => c.close(), 900);
  } catch (e) { /* sem som */ }
}

/* ------------------------------------------------------------------ cupons */
const HELP = {
  paper: ['Acabou o papel', 'Coloque uma bobina nova. Nada se perde: os cupons estão guardados e saem assim que o papel entrar.'], cover: ['A tampa está aberta', 'Feche a tampa até ouvir o clique. A impressão continua sozinha.'],
  cutter: ['A guilhotina travou', 'Desligue a impressora, abra a tampa, tire o pedaço de papel preso e ligue de novo.'], offline: ['Não encontro a impressora', 'Veja se ela está ligada e com o cabo firme. Os cupons estão guardados e saem quando ela voltar.'],
  error: ['A impressora parou', 'Desligue, espere dez segundos e ligue de novo. Os cupons estão guardados.'],
};
const WORD = { wait: 'Esperando', sending: 'Imprimindo agora', fail: 'Não saiu' };
/** Lista dos últimos cupons, do mais novo para o mais antigo. */
function jobList(box) {
  const role = Object.fromEntries(S.roles.map((r) => [r.id, r.name])), many = S.printers.length > 1;
  paint(box, S.jobs.length ? S.jobs.map((j) => {
    const fresh = !first && !known.has(j.id);
    known.add(j.id);
    const sub = j.st === 'done' ? [many ? role[j.role] : '', j.copies > 1 ? `${j.copies} vias` : ''].filter(Boolean).join(', ') || 'Impresso' : [WORD[j.st], j.err].filter(Boolean).join('. ');
    return `<button class="job${fresh ? ' in' : ''}" data-job="${esc(j.id)}" data-st="${j.st}"><i>${ico(j.kind === 'gaveta' ? 'caixa' : ICO[j.kind] ? j.kind : 'pedido')}</i><span><b>${esc(j.title || j.code || 'Cupom')}</b><small>${esc(sub)}</small></span><time>${hhmm(j.doneAt || j.at)}</time></button>`;
  }).join('') : '<div class="none"><b>Nenhum cupom ainda</b><p>Pedidos, notas e comandas da loja aparecem aqui conforme saem.</p></div>');
  first = false;
}

/* ------------------------------------------------------------------ impressoras */
const NICE = { ok: 'Pronta', '': 'Pronta', printing: 'Imprimindo' };
function printers() {
  const box = $('[data-plist]'), ids = S.printers.map((p) => p.id).join();
  if (box.dataset.ids !== ids) {
    box.dataset.ids = ids;
    box.innerHTML = S.printers.map((p) => `<article class="pcard" data-p="${esc(p.id)}"><div class="pcard__w"><div class="pcard__a" data-art></div><div class="pcard__b"><div><h2></h2><div class="st"></div></div><fieldset class="roles"><legend>Imprime</legend></fieldset><div class="acts"><button class="btn alt sm" data-do="test">Imprimir teste</button><button class="btn alt sm" data-do="edit">Ajustar</button></div></div></div></article>`).join('') || '<div class="none"><b>Nenhuma impressora escolhida</b><p>Ligue a impressora e toque em Adicionar.</p></div>';
  }
  for (const p of S.printers) {
    const c = $(`[data-p="${CSS.escape(p.id)}"]`, box), a = $('[data-art]', c), busy = S.jobs.some((j) => j.st === 'sending') && p.busy;
    art(a, busy ? 'printing' : p.kind === 'driver' ? 'ok' : p.state || 'ok', p.name);
    a.dataset.mood = HELP[p.state] ? 'stop' : '';
    $('h2', c).textContent = p.name;
    paint($('.st', c), `<span class="dot ${HELP[p.state] ? 'bad' : 'ok'}"></span>${esc(HELP[p.state] ? HELP[p.state][0] : busy ? 'Imprimindo' : NICE[p.state] || 'Pronta')}, ${esc(p.kind === 'net' ? 'na rede' : p.kind === 'driver' ? 'pelo driver' : 'no cabo')}`);
    paint($('.roles', c), '<legend>Imprime</legend>' + S.roles.filter((r) => (r.id === 'a4') === (p.kind === 'driver') || (p.kind === 'driver' && r.id !== 'a4')).map((r) => `<label class="chip"><input type="checkbox" value="${esc(r.id)}"${p.roles.includes(r.id) ? ' checked' : ''}><span>${esc(r.name)}</span></label>`).join(''));
  }
}
$('[data-plist]').addEventListener('change', (e) => { const c = e.target.closest('[data-p]'); if (c) act('edit', { id: c.dataset.p, roles: [...c.querySelectorAll('.roles input:checked')].map((i) => i.value) }); });

/* ------------------------------------------------------------------ começar */
/** Passos para começar. O programa que tem uma etapa antes (ligar à loja) a declara em SETUP.steps e SETUP.code. */
const SETUP = { steps: [['find', 'Achar a impressora'], ['test', 'Conferir o papel']], code: null };
function setup(s, extra = {}) {
  step = s;
  const i = SETUP.steps.findIndex((x) => x[0] === (['fix', 'nothing'].includes(s) ? 'test' : s));
  paint($('[data-steps]'), SETUP.steps.map(([, t], n) => `<li class="${n < i ? 'was' : n === i ? 'now' : ''}"${n === i ? ' aria-current="step"' : ''}>${t}</li>`).join(''));
  const box = $('[data-setup]'), set = (html) => { box._h = null; paint(box, html); const f = $('input:not([value=""]):placeholder-shown,input.field', box); f && f.focus({ preventScroll: true }); };
  const scene = $('[data-art=setup]');
  if (s === 'code') SETUP.code(scene, set);
  if (s === 'find') {
    art(scene, 'hunt');
    set('<h1>Ligue a impressora</h1><p>Procuro nos cabos deste computador e na rede da loja. Toque na sua quando ela aparecer.</p><div class="flow"><div class="hunt" data-hunt></div><div class="founds" data-founds></div><div class="more"><button class="link" data-do="ip">Digitar o endereço de rede</button><button class="link" data-do="hunt">Procurar de novo</button></div></div>');
    hunt();
  }
  if (s === 'test') {
    const p = S.printers.find((x) => x.id === cur) || {};
    art(scene, 'printing');
    set(`<h1>Olhe o papel</h1><p>Mandei um cupom de teste para ${esc(p.name || 'a impressora')}. Confira se os acentos estão certos, se nada passou da borda e se o papel foi cortado.</p><div class="flow ask"><button class="btn" data-do="good">Saiu certo</button><button class="btn alt" data-do="wrong">Saiu com defeito</button><button class="btn alt" data-do="nothing">Não saiu nada</button></div>`);
  }
  if (s === 'nothing') { art(scene, 'offline'); set(`<h1>Vamos achar o motivo</h1><p>${esc(extra.msg)}</p><div class="flow ask"><button class="btn" data-do="retest">Tentar de novo</button>${extra.sys ? `<button class="btn alt" data-do="swap">Tentar de outro jeito</button>` : ''}<button class="btn alt" data-do="back">Escolher outra impressora</button></div>`); }
  if (s === 'fix') { art(scene, 'ok'); set(sheetForm()); }
}
const sheetForm = () => `<h1>Qual saiu certo?</h1><p>Saiu uma folha com três partes. Marque a que ficou perfeita em cada uma.</p><form data-sheet><fieldset class="pick"><legend>1. Acentos: qual linha está sem letra trocada?</legend><div class="roles">${[1, 2, 3, 4, 5, 6, 7].map((n, i) => `<label class="chip"><input type="radio" name="accent" value="${i}"><span>${n}</span></label>`).join('')}</div></fieldset>
  <fieldset class="pick"><legend>2. Largura: qual a primeira letra que aparece nas duas pontas da mesma linha?</legend><div class="roles">${['A', 'B', 'C'].map((n, i) => `<label class="chip"><input type="radio" name="width" value="${i}"><span>${n}</span></label>`).join('')}</div></fieldset>
  <fieldset class="pick"><legend>3. QR code: qual a câmera do celular leu?</legend><div class="roles"><label class="chip"><input type="radio" name="qr" value="0"><span>O 1</span></label><label class="chip"><input type="radio" name="qr" value="1" checked><span>O 2 ou os dois</span></label></div></fieldset><button class="btn wide">Guardar e testar</button></form>`;
async function hunt() {
  if (hunting) return;
  hunting = true;
  founds = [];
  drawFounds();
  await A.scan();
  hunting = false;
  drawFounds();
}
function drawFounds() {
  document.querySelectorAll('[data-founds]').forEach((box) => {
    const h = $('[data-hunt]', box.parentNode);
    if (h) h.hidden = !hunting;
    const list = [...founds].sort((a, b) => (b.thermal ? 1 : 0) - (a.thermal ? 1 : 0));
    paint(box, list.map((p) => `<button class="found" data-found="${founds.indexOf(p)}"${p.known ? ' disabled' : ''}><i>${tile(p.kind === 'net' ? 'net' : p.kind === 'driver' ? 'sheet' : 'usb')}</i><span><b>${esc(p.name)}</b><small>${esc(p.sub)}</small></span>${p.known ? '<em>Já na lista</em>' : p.thermal ? '<em>De cupom</em>' : ''}</button>`).join('') || (hunting ? '' : '<div class="none" style="min-height:130px"><b>Nenhuma apareceu</b><p>Veja se ela está ligada e com o cabo firme. Na primeira vez no cabo USB, instale o programa que vem com ela.</p></div>'));
  });
}
A.on('found', (p) => { founds.push(p); drawFounds(); });
async function choose(p, btn) {
  const r = await act('add', p, btn);
  if (!r.id) return;
  cur = r.id;
  S = await A.get();
  dlgClose();
  await tryPrint();
}
async function tryPrint() { const r = await act('test', { id: cur }); if (r.ok) { sentPrinter = cur; go('setup'); setup('test'); } }

/* ------------------------------------------------------------------ conversas */
const dlg = $('[data-dlg]');
function dlgOpen(html) { dlg.innerHTML = `<button class="dlg__x" data-do="close" aria-label="Fechar">${ico('x')}</button>${html}`; if (!dlg.open) dlg.showModal(); }
const dlgClose = () => dlg.open && dlg.close();
dlg.addEventListener('click', (e) => { if (e.target === dlg) dlgClose(); });
async function openJob(id) {
  const j = S.jobs.find((x) => x.id === id), r = j && (await A.preview({ id }));
  if (!j) return;
  dlgOpen(`<h2 id="dlg-t">${esc(j.title || j.code)}</h2><p>${esc(j.st === 'done' ? `Impresso às ${hhmm(j.doneAt)}` : [WORD[j.st], j.err].filter(Boolean).join('. '))}</p><div class="flow">${r && r.html ? `<div class="see${r.a4 ? ' a4' : ''}"><iframe sandbox="" title="Cupom"></iframe></div>` : ''}<div class="acts" style="margin:0">${j.can && j.st !== 'wait' && j.st !== 'sending' ? `<button class="btn" data-do="again" data-id="${esc(id)}">Imprimir de novo</button>` : ''}${j.st === 'wait' ? `<button class="btn alt" data-do="cancel" data-id="${esc(id)}">Não imprimir</button>` : ''}</div></div>`);
  if (r && r.html) $('iframe', dlg).srcdoc = r.html;
}
function editPrinter(id) {
  const p = S.printers.find((x) => x.id === id), cut = (p.adjust && p.adjust.cut) || (p.profile === 'comum58' ? 'none' : 'feed'), seg = (n, v, list) => `<div class="roles">${list.map(([k, l]) => `<label class="chip"><input type="radio" name="${n}" value="${k}"${String(v) === String(k) ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
  dlgOpen(`<h2 id="dlg-t">Ajustar impressora</h2><form class="flow" data-edit="${esc(id)}"><label class="lab">Nome<input class="field" name="name" maxlength="40" value="${esc(p.name)}"></label>
    ${p.kind === 'driver' ? '' : `<label class="lab">Modelo<select class="field" name="profile">${S.profiles.map((x) => `<option value="${x.id}"${x.id === p.profile ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>
    <fieldset class="pick"><legend>Corte do papel</legend>${seg('cut', cut, [['feed', 'Corta sozinha'], ['simple', 'Corta em cima do texto'], ['none', 'Não corta']])}</fieldset>
    <fieldset class="pick"><legend>Gaveta de dinheiro</legend>${seg('gav', p.drawer === false ? 'n' : p.pin, [['n', 'Não tem'], [0, 'Ligada na impressora'], [1, 'Segunda saída']])}</fieldset>`}
    <div class="acts" style="margin:0"><button class="btn">Guardar</button>${p.kind === 'driver' ? '' : `<button type="button" class="btn alt" data-do="sheet" data-id="${esc(id)}">Folha de ajuste</button><button type="button" class="btn alt" data-do="drawer" data-id="${esc(id)}">Abrir a gaveta</button>`}</div><div><button type="button" class="link bad" data-do="remove" data-id="${esc(id)}">Tirar esta impressora</button></div></form>`);
}
const confirmDlg = (h, p, ok, what) => dlgOpen(`<h2 id="dlg-t">${h}</h2><p>${p}</p><div class="flow"><div class="acts" style="margin:0"><button class="btn" data-do="${what}">${ok}</button><button class="btn alt" data-do="close">Voltar</button></div></div>`);

/* ------------------------------------------------------------------ cliques */
const FORMS = {}; // formulários só deste programa: nome → função(form, valores, botão)
const DO = {
  new() { dlgOpen('<h2 id="dlg-t">Adicionar impressora</h2><p>Toque na impressora quando ela aparecer. Eu mando um cupom de teste na hora.</p><div class="flow"><div class="hunt" data-hunt></div><div class="founds" data-founds></div><div class="more"><button class="link" data-do="ip">Digitar o endereço de rede</button><button class="link" data-do="hunt">Procurar de novo</button></div></div>'); drawFounds(); hunt(); },
  hunt, close: dlgClose, pause: () => act('pause', { on: true }), play: () => act('pause', { on: false }), restart: () => act('restart'),
  test: async (b) => { const r = await act('test', { id: b.closest('[data-p]').dataset.p }, b); if (r.ok) toast('Cupom de teste enviado.'); },
  edit: (b) => editPrinter(b.closest('[data-p]').dataset.p),
  good() { cur = null; go(SETUP.after ? SETUP.after() : 'printers'); toast('Tudo certo. Os cupons da loja já saem aqui.'); },
  async wrong(b) { const p = S.printers.find((x) => x.id === cur); if (p.kind === 'driver') { setup('nothing', { msg: 'Pelo driver, o tamanho do papel e o corte são escolhidos nas preferências da impressora no computador. Se ela for de cupom, dá para falar direto com ela.', sys: true }); return; } const r = await act('sheet', { id: cur }, b); if (r.ok) setup('fix'); },
  nothing() { const p = S.printers.find((x) => x.id === cur) || {}, h = HELP[p.state]; setup('nothing', { msg: h ? `${h[0]}. ${h[1]}` : p.kind === 'net' ? 'Ela respondeu, mas o papel não andou. Desligue e ligue a impressora e tente de novo.' : 'O computador aceitou o cupom, mas a impressora não reagiu. Confira o cabo e se ela está ligada. Se continuar, tente de outro jeito.', sys: p.kind !== 'net' }); },
  retest: tryPrint, back() { act('remove', { id: cur }); cur = null; setup('find'); },
  async swap() { const p = S.printers.find((x) => x.id === cur); await act('edit', { id: cur, kind: p.kind === 'driver' ? 'system' : 'driver' }); S = await A.get(); tryPrint(); },
  ip() { dlgOpen('<h2 id="dlg-t">Endereço da impressora</h2><p>Desligue a impressora, segure o botão de avançar o papel e ligue: ela imprime uma folha com o endereço (IP Address).</p><form class="flow" data-ip><input class="field" name="host" placeholder="192.168.0.50" inputmode="decimal" autocomplete="off" aria-label="Endereço de rede"><div data-err></div><button class="btn">Procurar</button></form>'); $('input', dlg).focus(); },
  async again(b) { await act('again', { id: b.dataset.id }); dlgClose(); }, async cancel(b) { await act('cancel', { id: b.dataset.id }); dlgClose(); },
  async sheet(b) { cur = b.dataset.id; const r = await act('sheet', { id: cur }, b); if (r.ok) { dlgClose(); go('setup'); setup('fix'); } },
  async drawer(b) { await act('openDrawer', { id: b.dataset.id }, b); },
  remove(b) { const id = b.dataset.id, p = S.printers.find((x) => x.id === id); confirmDlg('Tirar esta impressora?', `O que saía em ${esc(p.name)} passa para a impressora do caixa.`, 'Tirar', 'remove2'); dlg.dataset.id = id; },
  async remove2() { await act('remove', { id: dlg.dataset.id }); dlgClose(); },
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.go) go(b.dataset.go);
  if (b.dataset.job) openJob(b.dataset.job);
  if (b.dataset.found) choose(founds[+b.dataset.found], b);
  if (b.dataset.do && DO[b.dataset.do]) DO[b.dataset.do](b);
});
const errIn = (f, t) => { const e = $('[data-err]', f); e.innerHTML = t ? `<div class="err" role="alert">${esc(t)}</div>` : ''; };
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, v = Object.fromEntries(new FormData(f)), btn = $('.btn', f);
  for (const k of Object.keys(FORMS)) if (k in f.dataset) return FORMS[k](f, v, btn);
  if ('ip' in f.dataset) { errIn(f, ''); btn.classList.add('busy'); btn.disabled = true; const r = await A.probe(v); btn.classList.remove('busy'); btn.disabled = false; if (r.error) return errIn(f, r.error); choose(r.printer); }
  if ('sheet' in f.dataset) { const r = await act('adjust', { id: cur, accent: v.accent === undefined ? -1 : +v.accent, width: v.width === undefined ? -1 : +v.width, qr: +v.qr }); if (r.ok) tryPrint(); }
  if (f.dataset.edit) { await act('edit', { id: f.dataset.edit, name: v.name, profile: v.profile, cut: v.cut, ...(v.gav !== undefined ? { drawer: v.gav !== 'n', pin: v.gav === '1' } : {}) }); dlgClose(); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.isComposing || e.keyCode === 229)) e.preventDefault(); });

/* ------------------------------------------------------------------ */
const VIEWS = { printers };
function go(v) {
  view = v;
  document.body.dataset.view = v;
  document.querySelectorAll('.view').forEach((x) => x.classList.toggle('on', x.dataset.v === v));
  document.querySelectorAll('[data-go]').forEach((x) => (x.dataset.go === v ? x.setAttribute('aria-current', 'page') : x.removeAttribute('aria-current')));
  draw();
}
function draw() { if (S) { if (VIEWS.top) VIEWS.top(); if (VIEWS[view]) VIEWS[view](); } }
/** Na conferência do papel, o desenho acompanha a impressora de verdade. */
function followTest() { if (view === 'setup' && step === 'test' && sentPrinter) { const p = S.printers.find((x) => x.id === sentPrinter), a = $('[data-art=setup]'); if (p) art(a, HELP[p.state] ? p.state : S.jobs.some((j) => j.st === 'sending') ? 'printing' : 'ok'); } }
A.on('sound', () => S && S.options.sound && beep());
