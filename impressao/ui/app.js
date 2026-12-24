/* Telas do Acendia Impressão. A tela só mostra o estado que o programa manda e pede ações: não fala com a loja nem com a impressora. */
'use strict';
const $ = (s, r = document) => r.querySelector(s), A = window.acendia;
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let S = null, view = '', step = '', cur = null, founds = [], hunting = false, sentPrinter = null, known = new Set(), first = true;

const ICO = {
  pedido: '<path d="M6 8h12l-1 12H7zM9 8a3 3 0 0 1 6 0"/>', nota: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>', cozinha: '<path d="M7 3v7a2 2 0 0 0 4 0V3M9 12v9M16 3c-2 2-2 8 0 9v9"/>', bar: '<path d="M5 4h14l-7 8zM12 12v8M8 20h8"/>', conta: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 9h6M9 13h3"/>',
  caixa: '<path d="M4 10h16v10H4zM7 10V5h7v5M10 15h4"/>', a4: '<path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6"/>', teste: '<path d="M5 13l4 4L19 7"/>', net: '<path d="M4 9a12 12 0 0 1 16 0M7 12.5a7.5 7.5 0 0 1 10 0M10 16a3 3 0 0 1 4 0M12 19.5v.01"/>', usb: '<path d="M8 3h8v6H8zM6 9h12v5a6 6 0 0 1-12 0zM12 20v2"/>', sheet: '<path d="M7 9V3h10v6M7 17H4V9h16v8h-3M7 14h10v7H7z"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
};
const ico = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICO[k] || ICO.pedido}</svg>`;
const hhmm = (t) => { const d = new Date(t); return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString('pt-BR').slice(0, 5) : d.toLocaleDateString('pt-BR').slice(0, 5); };
const cups = (n) => `${n} ${n === 1 ? 'cupom' : 'cupons'}`;
/** Só troca o HTML quando mudou: não perde o foco nem reinicia animação. */
const paint = (el, html) => { if (el && el._h !== html) { el._h = html; el.innerHTML = html; } };
let artN = 0;
function art(el, mood, label = '') {
  if (!el.firstElementChild) { const id = 'cut' + ++artN; el.innerHTML = $('#t-printer').innerHTML.replaceAll('CUT', id); }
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

/* ------------------------------------------------------------------ início */
const HELP = {
  paper: ['Acabou o papel', 'Coloque uma bobina nova. Nada se perde: os cupons estão guardados e saem assim que o papel entrar.'], cover: ['A tampa está aberta', 'Feche a tampa até ouvir o clique. A impressão continua sozinha.'],
  cutter: ['A guilhotina travou', 'Desligue a impressora, abra a tampa, tire o pedaço de papel preso e ligue de novo.'], offline: ['Não encontro a impressora', 'Veja se ela está ligada e com o cabo firme. Os cupons estão guardados e saem quando ela voltar.'],
  error: ['A impressora parou', 'Desligue, espere dez segundos e ligue de novo. Os cupons estão guardados.'],
};
function mood() {
  const bad = S.printers.find((p) => HELP[p.state]);
  if (!S.printers.length) return { pm: 'none', bg: 'calm', h: 'Falta escolher a impressora', p: 'Os cupons esperam até você escolher por onde eles saem.', b: '<button class="btn" data-do="new">Escolher impressora</button>' };
  if (S.paused) return { pm: 'paused', bg: 'calm', h: 'Impressão pausada', p: S.waiting ? `${cups(S.waiting)} esperando. ${S.waiting === 1 ? 'Sai' : 'Saem'} quando você voltar.` : 'O que a loja mandar fica guardado até você voltar.', b: '<button class="btn" data-do="play">Voltar a imprimir</button>' };
  if (bad) { const m = S.printers.length > 1; return { pm: bad.state, bg: 'stop', h: HELP[bad.state][0], p: (m ? `Na impressora ${bad.name}. ` : '') + HELP[bad.state][1], b: S.waiting ? `<span class="btn alt" style="pointer-events:none">${cups(S.waiting)} esperando</span>` : '' }; }
  if (S.net.code === 'key') return { pm: 'ok', bg: 'stop', h: 'Ligue este computador de novo', p: S.net.msg, b: '<button class="btn" data-do="relink">Digitar o código</button>' };
  if (S.jobs.some((j) => j.st === 'sending')) return { pm: 'printing', bg: '', h: 'Imprimindo', p: (S.jobs.find((j) => j.st === 'sending') || {}).title || '', b: '' };
  if (S.net.on === false) return { pm: 'ok', bg: 'calm', h: 'Sem conexão com a loja', p: 'Assim que a internet voltar, os cupons que ficaram esperando na loja saem aqui.', b: '' };
  return { pm: 'ok', bg: '', h: 'Pronta para imprimir', p: S.today ? `${cups(S.today)} ${S.today === 1 ? 'saiu' : 'saíram'} hoje. O próximo sai sozinho.` : 'O que a loja mandar sai aqui sozinho. Pode fechar esta janela: eu continuo trabalhando.', b: '<button class="btn alt" data-do="pause">Pausar</button>' };
}
const WORD = { wait: 'Esperando', sending: 'Imprimindo agora', fail: 'Não saiu' };
function home() {
  const m = mood();
  $('[data-stage]').dataset.mood = m.bg;
  art($('[data-art=home]'), m.pm, m.h);
  paint($('[data-say]'), `<h1>${esc(m.h)}</h1><p>${esc(m.p)}</p>${m.b ? `<div class="acts">${m.b}</div>` : ''}`);
  $('[data-count]').textContent = S.today ? `${S.today} hoje` : '';
  const role = Object.fromEntries(S.roles.map((r) => [r.id, r.name])), many = S.printers.length > 1;
  paint($('[data-jobs]'), S.jobs.length ? S.jobs.map((j) => {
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

/* ------------------------------------------------------------------ ajustes */
function options() {
  const o = S.options, sw = (k, t, h) => `<label><span><b>${t}</b><small>${h}</small></span><input class="sw" type="checkbox" role="switch" data-opt="${k}"${o[k] ? ' checked' : ''}></label>`;
  paint($('[data-opts]'), `<div class="opts__c"><div class="set"><div class="shop">${S.logo ? `<img src="${esc(S.logo)}" alt="">` : ''}<span><b>${esc(S.store || 'Loja')}</b><small>${esc(S.site.replace(/^https?:\/\//, ''))}</small></span><button class="link" data-do="panel">Abrir o painel</button></div>
    <label><span><b>Nome deste computador</b><small>É como ele aparece no painel da loja.</small></span><input class="field" data-name maxlength="40" value="${esc(S.name)}"></label></div>
    <div class="set"><div><span><b>Versão ${esc(S.version)}</b><small>${S.update.state === 'ready' ? `A versão ${esc(S.update.version)} está pronta. Entra sozinha de madrugada ou agora, se preferir.` : 'As versões novas chegam sozinhas.'}</small></span>${S.update.state === 'ready' ? '<button class="btn sm" data-do="restart">Atualizar agora</button>' : ''}</div><div><span><b>Desligar desta loja</b><small>Este computador para de imprimir. Para voltar, basta um código novo.</small></span><button class="link bad" data-do="unlink">Desligar</button></div></div></div><div class="opts__c"><div class="set">${sw('autostart', 'Abrir junto com o computador', 'Liga sozinho e fica trabalhando em segundo plano.')}${sw('notify', 'Avisar quando a impressora parar', 'Papel, tampa ou cabo: o aviso aparece no canto da tela.')}${sw('sound', 'Som no aviso', 'Dois toques curtos.')}</div></div>`);
}
$('[data-opts]').addEventListener('change', (e) => { if (e.target.dataset.opt) act('option', { k: e.target.dataset.opt, v: e.target.checked }); if ('name' in e.target.dataset) act('rename', { name: e.target.value }); });

/* ------------------------------------------------------------------ começar */
const STEPS = [['code', 'Ligar à loja'], ['find', 'Achar a impressora'], ['test', 'Conferir o papel']];
function setup(s, extra = {}) {
  step = s;
  const i = STEPS.findIndex((x) => x[0] === (['fix', 'nothing'].includes(s) ? 'test' : s));
  paint($('[data-steps]'), STEPS.map(([, t], n) => `<li class="${n < i ? 'was' : n === i ? 'now' : ''}"${n === i ? ' aria-current="step"' : ''}>${t}</li>`).join(''));
  const box = $('[data-setup]'), set = (html) => { box._h = null; paint(box, html); const f = $('input:not([value=""]):placeholder-shown,input.field', box); f && f.focus({ preventScroll: true }); };
  const scene = $('[data-art=setup]');
  if (s === 'code') {
    art(scene, 'offline');
    const l = S.link;
    set(`<h1>${l ? 'Ligar este computador?' : 'Vamos ligar este computador à sua loja'}</h1><p>${l ? `Ele vai imprimir os pedidos, notas e comandas de <b>${esc(l.site.replace(/^https?:\/\//, ''))}</b>.` : 'No painel da loja, abra Impressão e toque em Ligar um computador. Vai aparecer um código de 6 números.'}</p>
      <form data-pair><label class="lab"${l ? ' hidden' : ''}>Endereço da loja<input class="field" name="site" autocomplete="off" spellcheck="false" placeholder="sualoja.com.br" value="${esc(l ? l.site : S.site || '')}"></label><label class="lab"${l ? ' hidden' : ''}>Código<input class="field code" name="code" inputmode="numeric" autocomplete="off" maxlength="7" placeholder="000000" value="${esc(l ? l.code : '')}"></label><div data-err></div><button class="btn wide">Ligar</button>${l ? '<button type="button" class="link" data-do="other">Agora não</button>' : ''}</form>`);
  }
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
    paint(box, list.map((p) => `<button class="found" data-found="${founds.indexOf(p)}"${p.known ? ' disabled' : ''}><i>${ico(p.kind === 'net' ? 'net' : p.kind === 'driver' ? 'sheet' : 'usb')}</i><span><b>${esc(p.name)}</b><small>${esc(p.sub)}</small></span>${p.known ? '<em>Já na lista</em>' : p.thermal ? '<em>De cupom</em>' : ''}</button>`).join('') || (hunting ? '' : '<div class="none" style="min-height:130px"><b>Nenhuma apareceu</b><p>Veja se ela está ligada e com o cabo firme. Na primeira vez no cabo USB, instale o programa que vem com ela.</p></div>'));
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
const DO = {
  new() { dlgOpen('<h2 id="dlg-t">Adicionar impressora</h2><p>Toque na impressora quando ela aparecer. Eu mando um cupom de teste na hora.</p><div class="flow"><div class="hunt" data-hunt></div><div class="founds" data-founds></div><div class="more"><button class="link" data-do="ip">Digitar o endereço de rede</button><button class="link" data-do="hunt">Procurar de novo</button></div></div>'); drawFounds(); hunt(); },
  hunt, close: dlgClose, pause: () => act('pause', { on: true }), play: () => act('pause', { on: false }), panel: () => act('openPanel'), restart: () => act('restart'),
  relink() { go('setup'); setup('code'); },
  async other() { await act('forgetLink'); S = await A.get(); S.ready ? go('home') : setup('code'); },
  test: async (b) => { const r = await act('test', { id: b.closest('[data-p]').dataset.p }, b); if (r.ok) toast('Cupom de teste enviado.'); },
  edit: (b) => editPrinter(b.closest('[data-p]').dataset.p),
  good() { cur = null; go(S.printers.length > 1 ? 'printers' : 'home'); toast('Tudo certo. Os cupons da loja já saem aqui.'); },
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
  unlink() { confirmDlg('Desligar desta loja?', 'Este computador para de imprimir até você digitar um código novo.', 'Desligar', 'unlink2'); }, async unlink2() { await act('unlink'); dlgClose(); S = await A.get(); go('setup'); setup('code'); },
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
  if ('pair' in f.dataset) { errIn(f, ''); btn.classList.add('busy'); btn.disabled = true; const r = await A.pair(v); btn.classList.remove('busy'); btn.disabled = false; if (r.error) return errIn(f, r.error); S = await A.get(); if (S.printers.length) go('home'); else setup('find'); }
  if ('ip' in f.dataset) { errIn(f, ''); btn.classList.add('busy'); btn.disabled = true; const r = await A.probe(v); btn.classList.remove('busy'); btn.disabled = false; if (r.error) return errIn(f, r.error); choose(r.printer); }
  if ('sheet' in f.dataset) { const r = await act('adjust', { id: cur, accent: v.accent === undefined ? -1 : +v.accent, width: v.width === undefined ? -1 : +v.width, qr: +v.qr }); if (r.ok) tryPrint(); }
  if (f.dataset.edit) { await act('edit', { id: f.dataset.edit, name: v.name, profile: v.profile, cut: v.cut, ...(v.gav !== undefined ? { drawer: v.gav !== 'n', pin: v.gav === '1' } : {}) }); dlgClose(); }
});
document.addEventListener('input', (e) => { if (e.target.name === 'code') { const n = e.target.value.replace(/\D/g, '').slice(0, 6); e.target.value = n; if (n.length === 6 && $('[name=site]').value.trim()) e.target.form.requestSubmit(); } });
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.isComposing || e.keyCode === 229)) e.preventDefault(); });

/* ------------------------------------------------------------------ */
function go(v) {
  view = v;
  document.body.dataset.view = v;
  document.querySelectorAll('.view').forEach((x) => x.classList.toggle('on', x.dataset.v === v));
  document.querySelectorAll('[data-go]').forEach((x) => (x.dataset.go === v ? x.setAttribute('aria-current', 'page') : x.removeAttribute('aria-current')));
  draw();
}
function draw() {
  if (!S) return;
  const n = S.net, c = S.paused || n.on === null ? 'warn' : n.on ? 'ok' : 'bad';
  paint($('[data-net]'), S.ready ? `<span class="dot ${c}"></span><b title="${esc(n.msg || S.store)}">${esc(S.store)}</b>` : '');
  if (view === 'home') home();
  if (view === 'printers') printers();
  if (view === 'options') options();
}
A.on('state', (s) => {
  const link = s.link && JSON.stringify(s.link) !== JSON.stringify(S && S.link);
  S = s;
  if (link) { go('setup'); setup('code'); return; }
  if (view === 'setup' && step === 'test' && sentPrinter) { const p = S.printers.find((x) => x.id === sentPrinter), a = $('[data-art=setup]'); if (p) art(a, HELP[p.state] ? p.state : S.jobs.some((j) => j.st === 'sending') ? 'printing' : 'ok'); }
  draw();
});
A.on('sound', () => S && S.options.sound && beep());
A.get().then((s) => { S = s; if (!s.ready || s.link) { go('setup'); setup('code'); } else go('home'); });
