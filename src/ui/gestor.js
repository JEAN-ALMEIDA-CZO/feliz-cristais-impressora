/* Telas do Gestor da loja que são do computador. As de impressora estão em shared/ui/kit.js. */
'use strict';
const day = (s) => { const [y, m, d] = String(s).split('-').map(Number), t = new Date(y, m - 1, d), n = new Date(); n.setHours(0, 0, 0, 0); const k = Math.round((n - t) / 864e5); return k === 0 ? 'Hoje' : k === 1 ? 'Ontem' : t.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' }).replace(/^./, (c) => c.toUpperCase()).replace('-feira', ''); };
const ago = (t) => { const n = Math.round((Date.now() - t) / 60000); return !t ? '' : n < 2 ? 'agora há pouco' : n < 60 ? `há ${n} minutos` : n < 1440 ? `há ${Math.round(n / 60)} h` : `em ${new Date(t).toLocaleDateString('pt-BR')}`; };
const size = (b) => (b > 1e9 ? (b / 1e9).toFixed(1).replace('.', ',') + ' GB' : b > 1e6 ? Math.round(b / 1e6) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB');
const many = (n, a, b) => `${n} ${n === 1 ? a : b}`;
const arrow = '<svg class="ar" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

/* ------------------------------------------------------------------ cor da loja */
function lum(c) { const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }
const dark = (c, k) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(c.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
function theme() {
  if (theme.was === S.color) return;
  theme.was = S.color;
  let b = S.color;
  for (let k = 1; 1.05 / (lum(b) + 0.05) < 4.9 && k > 0.2; k -= 0.05) b = dark(S.color, k); // botão sempre com letra branca legível
  const st = document.documentElement.style;
  for (const [k, v] of Object.entries({ loja: S.color, tinta: S.ink, brasa: b, brasa2: dark(b, 0.84), chama: b, brilho: `color-mix(in srgb, ${S.color} 13%, #fff)`, soft: `color-mix(in srgb, ${S.color} 6%, #fff)`, chao: `color-mix(in srgb, ${S.color} 34%, #fff)`, halo: `color-mix(in srgb, ${S.color} 45%, transparent)`, halo2: `color-mix(in srgb, ${S.color} 18%, transparent)` })) st.setProperty('--' + k, v);
}

/* ------------------------------------------------------------------ a loja, o computador e o caminho entre os dois */
const SCENE = `<svg class="sc" viewBox="0 0 520 300" role="img"><path class="sc-floor" d="M20 262h480"/>
  <path class="sc-way" d="M196 176C236 96 292 96 330 160"/><path class="sc-cut" d="M250 104l22 26M272 104l-22 26"/>
  <g class="sc-shop"><path class="sc-wall" d="M44 142h148v120H44z"/><path class="sc-door" d="M126 178h44v84h-44z"/><circle class="sc-knob" cx="135" cy="222" r="3.4"/><path class="sc-glass" d="M62 178h48v44H62z"/><path class="sc-item" d="M70 222v-14h12v14M88 222v-22h14v22"/><path class="sc-top" d="M50 104h136l12 38H38z"/><path class="sc-aw" d="M38 142a13.4 13.4 0 0 0 26.800 0a13.400 13.400 0 0 0 26.700 0a13.400 13.400 0 0 0 26.700 0a13.400 13.400 0 0 0 26.700 0a13.400 13.400 0 0 0 26.700 0a13.400 13.400 0 0 0 26.700 0z"/><path class="sc-str" d="M72 104l-7 38M95 104l-3.500 38M118 104v38M141 104l3.500 38M164 104l7 38"/><rect class="sc-sign" x="78" y="76" width="80" height="24" rx="7"/><path class="sc-word" d="M92 88h52"/></g>
  <g class="sc-pc"><path class="sc-foot" d="M382 240h40l8 22h-56z"/><rect class="sc-frame" x="300" y="112" width="204" height="132" rx="13"/><rect class="sc-screen" x="309" y="121" width="186" height="108" rx="6"/><path class="sc-side" d="M309 127a6 6 0 0 1 6-6h32v108h-32a6 6 0 0 1-6-6z"/><path class="sc-menu" d="M319 138h18M319 152h14M319 166h18M319 180h12"/><path class="sc-line" d="M362 142h56M362 206h84M362 194h110"/><path class="sc-bars" d="M364 182v-14M382 182v-24M400 182v-10M418 182v-19M436 182v-28M454 182v-16"/><g class="sc-ok"><circle cx="470" cy="142" r="11"/><path d="M465 142l4 4 7-8"/></g></g>
  <g class="sc-notes"><g class="n1"><rect x="330" y="82" width="40" height="28" rx="6"/><path d="M338 92h24M338 100h14"/></g><g class="n2"><rect x="376" y="76" width="40" height="34" rx="6"/><path d="M384 87h24M384 96h16"/></g><g class="n3"><rect x="422" y="84" width="40" height="26" rx="6"/><path d="M430 94h22"/></g></g>
  <g class="sc-run"><rect class="r1" x="-13" y="-10" width="26" height="20" rx="5"/><rect class="r2" x="-13" y="-10" width="26" height="20" rx="5"/><rect class="r3" x="-13" y="-10" width="26" height="20" rx="5"/></g>
  <g class="sc-bang"><circle cx="398" cy="70" r="21"/><path d="M398 59v13M398 80v.1"/></g></svg>`;
function scene(name, m) { const el = $(`[data-scene=${name}]`); if (!el.firstElementChild) el.innerHTML = SCENE; el.dataset.m = m; return el; }

/* ------------------------------------------------------------------ barra do alto */
function bar() {
  theme();
  document.title = S.store;
  document.documentElement.dataset.os = S.os;
  paint($('[data-store]'), esc(S.ready ? S.store : S.app));
  paint($('[data-logo]'), S.logo ? `<img src="${esc(S.logo)}" alt="">` : '');
  $('[data-logo]').hidden = !S.logo;
  $('[data-nav]').hidden = S.mode !== 'panel' || !S.booted;
  const q = S.queue.length, stuck = S.queue.filter((i) => i.st !== 'wait').length, chip = $('[data-chip]'), bad = S.printers.find((p) => HELP[p.state]);
  const [k, t, v] = !S.ready ? ['', '', 'home'] : stuck ? ['bad', many(stuck, 'para conferir', 'para conferir'), 'queue'] : S.hub.on && S.hub.refused.length ? ['bad', many(S.hub.refused.length, 'pedido não entrou', 'pedidos não entraram'), 'mesas'] : S.busy ? ['run', 'Enviando', 'queue'] : !S.online ? ['off', q ? `Sem internet, ${q} para enviar` : 'Sem internet', q ? 'queue' : 'home'] : S.login ? ['off', 'Falta entrar', 'panel'] : q ? ['off', `${q} para enviar`, 'queue'] : S.copy.run ? ['run', 'Fazendo a cópia', 'copy'] : S.copy.err && S.copy.on ? ['off', 'Cópia não feita', 'copy'] : S.update.state === 'ready' ? ['new', 'Versão nova', 'options'] : ['ok', 'Em dia', 'home'];
  chip.hidden = !t; chip.dataset.k = k; chip.dataset.show = v;
  paint(chip, `<i></i><span>${esc(t)}</span>`);
  const pc = $('[data-chip-print]');
  pc.hidden = !bad;
  if (bad) paint(pc, `<i></i><span>${esc(HELP[bad.state][0])}</span>`);
  pc.dataset.k = 'bad';
  const nm = $('[data-nm]'), no = S.hub.refused ? S.hub.refused.length : 0;
  $('[data-tabm]').hidden = !S.hub.can && !S.hub.on; nm.hidden = !no; nm.textContent = no; nm.dataset.bad = '1';
  const n = $('[data-n]'); n.hidden = !q; n.textContent = q; n.dataset.bad = stuck ? '1' : '';
}

/* ------------------------------------------------------------------ entrar na loja */
function enter() {
  scene('enter', 'link');
  if (enter.on) return;
  enter.on = true;
  paint($('[data-enter]'), `<h1>Traga a sua loja para este computador</h1><p>Digite o endereço dela, o mesmo que os clientes usam. Depois é só entrar com o seu e-mail e senha do painel.</p><form data-enterf><label class="lab">Endereço da loja<input class="field" name="site" autocomplete="off" spellcheck="false" inputmode="url" placeholder="sualoja.com.br" value="${esc((S.link || {}).site || '')}"></label><div data-err></div><button class="btn wide">Continuar</button></form>`);
  $('[data-enter] input').focus();
}
FORMS.enterf = async (f, v, btn) => { errIn(f, ''); btn.classList.add('busy'); btn.disabled = true; const r = await A.enter(v); btn.classList.remove('busy'); btn.disabled = false; if (r.error) errIn(f, r.error); };

/* ------------------------------------------------------------------ início */
const LOOK = [['produtos', 'Produtos', 'produto', 'produtos'], ['clientes', 'Clientes', 'cliente', 'clientes'], ['pedidos', 'Pedidos abertos', 'pedido', 'pedidos'], ['agenda', 'Agenda', 'horário', 'horários'], ['contas', 'Contas', 'conta', 'contas']];
function hmood() {
  const q = S.queue.length, stuck = S.queue.filter((i) => i.st !== 'wait').length;
  if (stuck) return ['bad', 'stop', many(stuck, 'alteração precisa de você', 'alterações precisam de você'), 'A loja mudou enquanto você estava sem internet, ou não aceitou o que foi salvo. Nada foi apagado.', '<button class="btn" data-go="queue">Resolver</button>'];
  if (S.busy) return ['run', '', 'Enviando para a loja', many(q, 'alteração a caminho.', 'alterações a caminho.'), ''];
  if (!S.online) return ['off', 'calm', 'Sem internet, pode continuar', q ? `${many(q, 'alteração guardada', 'alterações guardadas')} neste computador. ${q === 1 ? 'Vai' : 'Vão'} para a loja quando a conexão voltar.` : 'Os cadastros estão neste computador. O que você salvar vai para a loja quando a conexão voltar.', '<button class="btn" data-show="panel">Voltar ao painel</button>'];
  if (S.login) return ['off', 'calm', 'Falta entrar no painel', 'Com o login feito, os avisos chegam aqui e os cadastros ficam guardados para quando faltar internet.', '<button class="btn" data-show="panel">Entrar</button>'];
  if (q) return ['run', '', many(q, 'alteração para enviar', 'alterações para enviar'), 'Já vai para a loja.', '<button class="btn" data-do="syncNow">Enviar agora</button>'];
  return ['ok', '', 'Loja e computador em dia', S.data.at ? `Cadastros guardados ${ago(S.data.at)}. Se a internet cair, você continua trabalhando.` : 'Estou guardando os cadastros neste computador para quando faltar internet.', ''];
}
function ghome() {
  const [m, bg, h, p, b] = hmood(), c = S.copy, last = c.last;
  scene('home', m).firstElementChild.setAttribute('aria-label', h);
  $('[data-hstage]').dataset.mood = bg;
  paint($('[data-hsay]'), `<h1>${esc(h)}</h1><p>${esc(p)}</p>${b ? `<div class="acts">${b}</div>` : ''}`);
  const list = LOOK.filter(([k]) => S.data.counts[k] !== undefined), bad = S.printers.find((x) => HELP[x.state]);
  paint($('[data-gside]'), `<div class="set rows"><h2>Guardado neste computador</h2>${list.map(([k, t, a, z]) => `<button data-look="${k}"><b>${t}</b><small>${S.data.counts[k] ? many(S.data.counts[k].toLocaleString('pt-BR'), a, z) : 'Nada por enquanto'}</small>${arrow}</button>`).join('') || '<div class="none slim"><p>Os produtos, clientes e pedidos aparecem aqui depois que você entrar no painel.</p></div>'}</div>
    <div class="set rows"><button data-go="copy"><b>Cópia da loja</b><small${c.on && c.err ? ' class="warn"' : ''}>${!c.on ? 'Ainda não ligada' : c.run ? 'Fazendo agora' : c.err ? esc(c.err) : last ? `${day(last.day)}, conferida` : 'A primeira sai em instantes'}</small>${arrow}</button>
    <button data-go="printers"><b>Impressora</b><small${bad ? ' class="warn"' : ''}>${!S.printers.length ? 'Nenhuma neste computador' : bad ? esc(HELP[bad.state][0]) : S.today ? `${cups(S.today)} hoje` : 'Pronta para imprimir'}</small>${arrow}</button></div>`);
}

/* ------------------------------------------------------------------ para enviar */
const QS = { wait: ['Espera a internet', ''], conflict: ['Escolha o que vale', 'bad'], refused: ['A loja não aceitou', 'bad'], unsure: ['Confira se gravou', 'bad'], other: ['De outra pessoa', 'bad'] };
const at = (t) => { const d = new Date(t); return (d.toDateString() === new Date().toDateString() ? 'hoje' : d.toLocaleDateString('pt-BR').slice(0, 5)) + ' às ' + d.toLocaleTimeString('pt-BR').slice(0, 5); };
function qitem(i) {
  const [w, k] = QS[i.st], what = i.st === 'conflict' ? '' : i.what.length ? `<dl class="chg">${i.what.map((c) => `<div><dt>${esc(c.label)}</dt><dd><s>${esc(c.from)}</s><b>${esc(c.to)}</b></dd></div>`).join('')}</dl>` : '';
  const pick = i.st === 'conflict' ? `<form data-pick="${esc(i.id)}">${i.conflicts.map((c) => `<fieldset class="duo"><legend>${esc(c.label)}<small>Antes era ${esc(c.base)}</small></legend><label><input type="radio" name="${esc(c.name)}" value="mine" required><span><small>Você pôs aqui</small><b>${esc(c.mine)}</b></span></label><label><input type="radio" name="${esc(c.name)}" value="now"><span><small>Está na loja agora</small><b>${esc(c.now)}</b></span></label></fieldset>`).join('')}<div class="acts"><button class="btn">Guardar a escolha</button><button type="button" class="btn alt" data-do="qdrop" data-id="${esc(i.id)}">Deixar como está na loja</button></div></form>` : '';
  const acts = { refused: `<button class="btn" data-do="qopen" data-id="${i.id}">Abrir a tela</button><button class="btn alt" data-do="qretry" data-id="${i.id}">Tentar de novo</button><button class="btn alt" data-do="qdrop" data-id="${i.id}">Descartar</button>`, unsure: `<button class="btn" data-do="qopen" data-id="${i.id}">Abrir a tela</button><button class="btn alt" data-do="qretry" data-id="${i.id}">Não gravou, enviar</button><button class="btn alt" data-do="qdrop" data-id="${i.id}" data-ok="1">Já está certo</button>`, other: `<button class="btn" data-do="qretry" data-id="${i.id}">Enviar com o meu usuário</button><button class="btn alt" data-do="qdrop" data-id="${i.id}">Descartar</button>`, wait: `<button class="link bad" data-do="qdrop" data-id="${i.id}">Descartar</button>` }[i.st];
  return `<article class="qi" data-st="${i.st}"><header><div><h2>${esc(i.name || i.title)}</h2><small>${esc([i.name ? i.title : '', at(i.at), i.user].filter(Boolean).join(', '))}</small></div><span class="tag2 ${k}">${w}</span></header>${i.error ? `<p class="why">${esc(i.error)}</p>` : ''}${what}${pick}${acts ? `<div class="acts">${acts}</div>` : ''}</article>`;
}
function queue() {
  const box = $('[data-qlist]'), n = S.queue.length;
  $('[data-syncbtn]').hidden = !S.queue.some((i) => i.st === 'wait') || S.busy;
  if (box.contains(document.activeElement) && document.activeElement.type === 'radio' && box._n === n) return; // no meio de uma escolha
  box._n = n;
  paint(box, n ? S.queue.map(qitem).join('') : `<div class="none big"><svg viewBox="0 0 200 130" aria-hidden="true"><path class="tr-b" d="M38 76l18-34h88l18 34v34a8 8 0 0 1-8 8H46a8 8 0 0 1-8-8z"/><path class="tr-l" d="M38 76h38a24 18 0 0 0 48 0h38"/><g class="tr-ok"><circle cx="100" cy="36" r="20"/><path d="M91 36l7 7 12-14"/></g></svg><b>Nada para enviar</b><p>Tudo o que foi salvo já está na loja.</p></div>`);
}

/* ------------------------------------------------------------------ restaurante sem internet */
const HALL = `<svg class="hl" viewBox="0 0 640 380" role="img" aria-label="O computador da loja ligado ao tablet da mesa e à cozinha">
  <path class="hl-f" d="M24 338h592"/>
  <path class="hl-w w1" d="M270 236C226 214 214 208 184 222"/><path class="hl-w w2" d="M372 226C416 206 432 200 466 204"/><path class="hl-w up" d="M320 142V92"/><path class="hl-x" d="M307 104l26 26M333 104l-26 26"/>
  <g class="hl-shop"><path class="a" d="M270 40h100v42H270z"/><path class="b" d="M262 40l12-24h92l12 24z"/><path class="c" d="M262 40a10 10 0 0 0 19.300 0a10 10 0 0 0 19.300 0a10 10 0 0 0 19.400 0a10 10 0 0 0 19.300 0a10 10 0 0 0 19.300 0a10 10 0 0 0 19.400 0z"/><path class="d" d="M330 54h22v28h-22zM286 56h30v14h-30z"/></g>
  <g class="hl-pc"><path class="g" d="M298 290h44l9 26h-62z"/><path class="o" d="M224 316h192v22H224z"/><path class="top" d="M214 306h212v12H214z"/><rect class="k" x="232" y="148" width="176" height="144" rx="14"/><rect class="s" x="242" y="158" width="156" height="118" rx="7"/><path class="m" d="M242 165a7 7 0 0 1 7-7h22v118h-22a7 7 0 0 1-7-7z"/>
    <g class="t"><rect x="284" y="172" width="28" height="24" rx="6"/><rect class="on" x="320" y="172" width="28" height="24" rx="6"/><rect x="356" y="172" width="28" height="24" rx="6"/><rect class="on" x="284" y="204" width="28" height="24" rx="6"/><rect x="320" y="204" width="28" height="24" rx="6"/><rect class="on" x="356" y="204" width="28" height="24" rx="6"/><path d="M284 244h64M284 258h40"/></g></g>
  <g class="hl-table"><path class="l" d="M112 262v76M88 338h48"/><path class="o" d="M36 254h152a6 6 0 0 1 0 12H36a6 6 0 0 1 0-12z"/><g class="tb"><path class="st" d="M132 254l-10-14"/><rect class="k" x="84" y="180" width="92" height="68" rx="9" transform="rotate(-6 130 214)"/><g transform="rotate(-6 130 214)"><rect class="s" x="91" y="187" width="78" height="54" rx="4"/><circle class="p" cx="110" cy="207" r="11"/><path class="i" d="M128 201h32M128 211h20"/><rect class="q" x="98" y="226" width="64" height="9" rx="4"/></g></g><path class="cup" d="M50 226h22l-3 28H53z"/><path class="cu2" d="M52 237h18l-2 17H54z"/><path class="str" d="M62 226l6-20"/></g>
  <g class="hl-kit"><path class="hood" d="M490 86h76l22 40H468z"/><path class="hood2" d="M508 56h40v30h-40z"/><rect class="k" x="472" y="146" width="112" height="78" rx="9"/><rect class="s2" x="480" y="154" width="96" height="62" rx="4"/><g class="tk"><rect class="t1" x="486" y="160" width="26" height="50" rx="4"/><rect class="t2" x="516" y="160" width="26" height="50" rx="4"/><rect class="t3" x="546" y="160" width="26" height="50" rx="4"/><path d="M491 169h16M491 178h11M491 187h16M521 169h16M521 178h11M551 169h16M551 178h11M551 187h14"/></g><path class="o" d="M448 286h160v52H448z"/><path class="top" d="M440 276h176v12H440z"/><g class="pan"><path class="pn" d="M500 262h56v14h-56z"/><path class="hd" d="M556 266h28"/><path class="steam" d="M514 252c0-8 7-8 7-16M534 252c0-8 7-8 7-16"/></g></g>
  <g class="hl-go"><circle class="g1" r="7"/><circle class="g2" r="7"/></g></svg>`;
const KD = { Tablet: '<rect x="4" y="5" width="16" height="13" rx="2.500"/><path d="M10.500 15.500h3"/>', Celular: '<rect x="7" y="3" width="10" height="18" rx="2.500"/><path d="M11 18h2"/>', Cozinha: '<path d="M5 11h14v5a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM3 11h18M9 7c0-1.500 1.200-1.500 1.200-3M13.500 7c0-1.500 1.200-1.500 1.200-3"/>' };
const HERR = { port: ['Outro programa está usando este lugar', 'Feche o aplicativo e abra de novo. Se continuar, reinicie o computador.'], other: ['Outro computador assumiu', 'O restaurante sem internet foi ligado em outro computador da loja. Só um cuida do salão por vez.'], off: ['O pedido na mesa está desligado', 'Ligue de novo em Mais ferramentas, no painel da loja.'] };
function hallSay() {
  const h = S.hub, a = h.near;
  if (h.err) return ['bad', 'stop', ...HERR[h.err], h.err === 'other' ? '<button class="btn" data-do="hubOn">Usar este computador</button>' : ''];
  if (!h.url) return ['off', 'calm', 'Este computador está sem rede', 'Ligue o cabo ou o Wi-Fi da loja. Não precisa ter internet, só a rede.', ''];
  if (!h.online) return ['off', 'calm', 'Sem internet, o salão continua', h.wait ? `${many(h.wait, 'pedido ou conta guardado', 'pedidos e contas guardados')} neste computador. A loja recebe tudo, na ordem, quando a conexão voltar.` : 'Mesas, cozinha e garçons seguem por este computador.', ''];
  if (!a) return ['on', '', 'Agora, abra nos aparelhos', 'No navegador do tablet, da tela da cozinha e do celular do garçom, digite este endereço. Todos precisam estar no Wi-Fi da loja.', ''];
  return ['on', '', 'O salão não para sem internet', `${many(a, 'aparelho usa', 'aparelhos usam')} este computador. Se a conexão cair, eles continuam pedindo.`, ''];
}
function mesas() {
  const h = S.hub, box = $('[data-mesas]');
  if (!h.on) {
    const no = !S.online ? 'Para ligar, este computador precisa de internet. Depois ele funciona sem ela.' : h.can !== 2 ? 'Peça para quem cuida de Mesas e cardápio entrar neste computador.' : '';
    paint(box, `<div class="cp"><div class="stage cp__art hall" data-m="off">${HALL}</div><div class="setup__box"><h1>O restaurante continua quando a internet cai</h1><p>Este computador passa a atender os tablets das mesas, a cozinha e os celulares do garçom. Pedido, preparo e conta seguem pelo Wi-Fi da loja, e tudo vai para o sistema quando a conexão voltar.</p>${no ? `<p class="note">${no}</p>` : ''}<div class="acts"><button class="btn wide" data-do="hubOn"${no ? ' disabled' : ''}>Ligar neste computador</button></div></div></div>`);
    return;
  }
  const [m, mood, t, p, b] = hallSay(), addr = h.url.replace('http://', '');
  const late = h.refused.map((r) => `<article class="qi" data-st="refused"><header><div><h2>${esc(r.say)}</h2><small>${esc([at(r.at), r.by].filter(Boolean).join(', '))}</small></div><span class="tag2 bad">Não entrou na loja</span></header><p class="why">${esc(r.why)}</p><div class="acts"><button class="btn sm" data-do="hubRetry" data-ref="${esc(r.ref)}">Tentar de novo</button><button class="btn alt sm" data-do="hubDrop" data-ref="${esc(r.ref)}">Já resolvi</button></div></article>`).join('');
  const devs = h.devs.slice().sort((x, y) => y.at - x.at || x.n.localeCompare(y.n, 'pt-BR', { numeric: true })).map((d) => { const on = d.at > Date.now() - 90000; return `<li${on ? ' class="on"' : ''}><i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${KD[d.k] || KD.Tablet}</svg></i><span><b>${esc(d.n)}</b><small>${on ? 'Ligado agora' : d.at ? 'Visto ' + ago(d.at) : 'Ainda não abriu aqui'}</small></span></li>`; }).join('');
  paint(box, `<div class="cp on hl-on"><div class="stage" data-mood="${mood}"><div class="stage__art cp__art hall" data-m="${m}">${HALL}</div><div class="stage__say"><h1>${esc(t)}</h1><p>${esc(p)}</p>${b ? `<div class="acts">${b}</div>` : ''}${h.url && !h.err ? `<div class="addr">${h.qr ? `<svg viewBox="-2 -2 ${h.qr.n + 4} ${h.qr.n + 4}" role="img" aria-label="QR Code do endereço" shape-rendering="crispEdges"><path d="${h.qr.d}"/></svg>` : ''}<div><b>${esc(addr)}</b><small>${h.was ? `O endereço mudou: antes era ${esc(h.was)}. Abra o novo nos aparelhos e peça ao técnico da internet para fixar o endereço deste computador.` : 'Digite no navegador ou aponte a câmera.'}</small>${h.was ? '<button class="link" data-do="hubMoved">Já troquei nos aparelhos</button>' : ''}</div></div>` : ''}</div></div>
    <div class="side hl-side">${late ? `<div class="hl-late">${late}</div>` : ''}<div class="side__h"><h2>Aparelhos do salão</h2><span>${h.devs.length ? `${h.near} de ${h.devs.length}` : ''}</span></div>${devs ? `<ul class="hl-devs">${devs}</ul>` : '<div class="none slim"><p>Nenhum aparelho ligado. No painel, abra Mesas e cardápio, Tablets e telas, para gerar o código de cada um.</p></div>'}
    <p class="hl-tip">${h.near ? 'Deixe este computador ligado durante o atendimento.' : 'Se o Windows perguntar, toque em Permitir acesso. Sem isso os aparelhos não chegam até aqui.'}</p><button class="link" data-do="hubOff">Desligar o restaurante sem internet</button></div></div>`);
}

/* ------------------------------------------------------------------ cópia da loja */
const CASE = '<svg class="cs" viewBox="0 0 320 230" role="img" aria-label="Caixa com a cópia da loja"><path class="cs-f" d="M28 208h264"/><g class="cs-in"><rect class="c3" x="112" y="60" width="96" height="70" rx="8"/><path class="c3l" d="M126 78h50M126 92h68M126 106h36"/><rect class="c2" x="92" y="44" width="64" height="84" rx="8"/><path class="c2l" d="M104 104l14-18 12 14 8-9 10 13zM136 66a5 5 0 1 1 0 .1"/></g><path class="cs-b" d="M70 116h180v82a10 10 0 0 1-10 10H80a10 10 0 0 1-10-10z"/><path class="cs-e" d="M62 104h196a6 6 0 0 1 6 6v16H56v-16a6 6 0 0 1 6-6z"/><g class="cs-k"><path d="M147 158v-9a13 13 0 0 1 26 0v9"/><rect x="138" y="157" width="44" height="33" rx="8"/><circle cx="160" cy="171" r="4"/><path d="M160 174v7"/></g></svg>';
let chosen = '';
function copyView() {
  const c = S.copy, box = $('[data-copy]');
  if (!c.on) {
    if (box._k === 'form' + S.can + S.login) return;
    box._k = 'form' + S.can + S.login; box._h = null;
    paint(box, `<div class="cp"><div class="stage cp__art" data-m="off">${CASE}</div><div class="setup__box"><h1>Uma cópia da loja com você</h1><p>Todo dia guardo neste computador ou num pendrive os cadastros, pedidos, financeiro, fotos e o XML das notas. Vai tudo trancado com uma senha sua.</p>${S.can ? `<form data-copyf><div class="lab">Onde guardar<button type="button" class="field folder" data-do="cdir"><span data-dir>${chosen ? esc(chosen) : 'Escolher a pasta ou o pendrive'}</span></button></div><label class="lab">Senha da cópia<input class="field" type="password" name="pass" autocomplete="new-password" minlength="8"></label><label class="lab">Repita a senha<input class="field" type="password" name="again" autocomplete="new-password"></label><p class="note">Anote essa senha fora do computador. Sem ela ninguém abre a cópia, nem a Acendia.</p><div data-err></div><button class="btn wide">Ligar a cópia</button></form>` : `<div class="flow"><p class="note">${S.login ? 'Entre no painel com o usuário do dono da loja para ligar a cópia.' : 'Só o dono da loja liga a cópia. Peça para ele entrar no painel neste computador.'}</p><button class="btn" data-show="panel">Abrir o painel</button></div>`}</div></div>`);
    return;
  }
  box._k = 'on';
  const r = c.run, last = c.last, pct = r ? Math.round((r.step === 'fotos' ? 0.6 * r.n / Math.max(1, r.of) : r.step === 'dados' ? 0.6 + 0.35 * r.n / Math.max(1, r.of) : 0.97) * 100) : 0;
  const [h, p] = r ? ['Fazendo a cópia', { fotos: `Fotos: ${r.n} de ${r.of}`, dados: 'Buscando os dados da loja', conferir: 'Abrindo a cópia para conferir' }[r.step]] : !c.here ? ['Não acho a pasta da cópia', 'Se ela fica num pendrive, conecte e toque em Fazer agora. As cópias antigas estão nele.'] : c.err ? ['A cópia não foi feita', c.err] : last ? [`Cópia de ${day(last.day).toLowerCase()}, conferida`, `${last.rows.toLocaleString('pt-BR')} registros e ${many(last.files.toLocaleString('pt-BR'), 'arquivo', 'arquivos')}. Abri depois de gravar e está tudo lá.${last.missing ? ` ${many(last.missing, 'foto não baixou', 'fotos não baixaram')}; tento de novo na próxima.` : ''}`] : ['Falta a primeira cópia', 'Ela sai assim que a internet e o login estiverem prontos.'];
  paint(box, `<div class="cp on"><div class="stage" data-mood="${!r && (c.err || !c.here) ? 'stop' : ''}"><div class="stage__art cp__art" data-m="${r ? 'run' : c.err || !c.here ? 'bad' : last ? 'ok' : 'off'}">${CASE}</div><div class="stage__say"><h1>${esc(h)}</h1><p>${esc(p)}</p>${r ? `<div class="meter"><i style="width:${pct}%"></i></div>` : '<div class="acts"><button class="btn" data-do="cnow">Fazer agora</button><button class="btn alt" data-do="cshow">Ver a pasta</button></div>'}</div></div>
    <div class="side"><div class="side__h"><h2>Cópias guardadas</h2><span>${c.list.length ? size(c.list.reduce((n, x) => n + x.size, 0)) : ''}</span></div><div class="days">${c.list.map((x) => `<button class="dayb" data-do="copen" data-day="${x.day}"><b>${day(x.day)}</b><small>${size(x.size)}</small><em>Abrir</em></button>`).join('') || '<div class="none slim"><p>As cópias aparecem aqui: as 7 últimas e uma por semana do último mês.</p></div>'}</div><p class="path">${esc(c.dir)}</p><button class="link bad" data-do="coff">Desligar a cópia</button></div></div>`);
}
FORMS.copyf = async (f, v, btn) => {
  errIn(f, '');
  if (v.pass !== v.again) return errIn(f, 'As duas senhas estão diferentes.');
  btn.classList.add('busy'); btn.disabled = true;
  const r = await A.copySet({ dir: chosen, pass: v.pass });
  btn.classList.remove('busy'); btn.disabled = false;
  if (r.error) errIn(f, r.error); else { chosen = ''; f.reset(); }
};
FORMS.openc = async (f, v, btn) => { errIn(f, ''); btn.classList.add('busy'); btn.disabled = true; const r = await A.copyOpen({ day: f.dataset.openc, pass: v.pass }); btn.classList.remove('busy'); btn.disabled = false; if (r.error) return errIn(f, r.error); if (r.ok) { dlgClose(); toast(`Aberta: ${many(r.sheets, 'planilha', 'planilhas')}, ${many(r.files, 'foto', 'fotos')} e ${many(r.xml, 'nota', 'notas')}.`); } };

/* ------------------------------------------------------------------ impressora e ajustes */
const kitPrinters = VIEWS.printers;
function gprinters() {
  const has = S.printers.length, box = $('[data-plist]');
  $('[data-addp]').hidden = !has; $('[data-pside]').hidden = !has;
  if (!has) { box.dataset.ids = ''; box._h = null; if (!box.querySelector('.np')) box.innerHTML = `<div class="np"><div class="stage np__a" data-art></div><div class="np__s"><h2>Qual impressora fica neste computador?</h2><p>De cupom ou de folha, no cabo ou na rede. Eu procuro, mando um teste e deixo ajustada.</p><button class="btn" data-do="new">Procurar impressora</button></div></div>`; art($('[data-art]', box), 'none'); return; }
  kitPrinters();
  jobList($('[data-jobs]'));
  $('[data-flip]').textContent = S.paused ? 'Voltar a imprimir' : 'Pausar';
}
function goptions() {
  const o = S.options, sw = (k, t, h) => `<label><span><b>${t}</b><small>${h}</small></span><input class="sw" type="checkbox" role="switch" data-opt="${k}"${o[k] ? ' checked' : ''}></label>`;
  paint($('[data-opts]'), `<div class="opts__c"><div class="set"><div class="shop">${S.logo ? `<img src="${esc(S.logo)}" alt="">` : ''}<span><b>${esc(S.store)}</b><small>${esc(S.site.replace(/^https?:\/\//, ''))}</small></span><button class="link" data-do="leave">Trocar de loja</button></div><label><span><b>Nome deste computador</b><small>É como ele aparece no painel.</small></span><input class="field" data-name maxlength="40" value="${esc(S.name)}"></label></div>
    <div class="set">${sw('autostart', 'Abrir junto com o computador', 'Fica ao lado do relógio, avisando e imprimindo.')}${sw('notify', 'Avisar na tela', 'Pedido novo, cliente no atendimento e impressora parada.')}${sw('sound', 'Tocar um som nos avisos', 'Vale para os avisos deste computador.')}</div></div>
    <div class="opts__c"><div class="set"><div><span><b>Versão ${esc(S.version)}</b><small>${S.update.state === 'ready' ? `A versão ${esc(S.update.version)} está pronta. Entra sozinha de madrugada ou agora, se preferir.` : 'As versões novas chegam sozinhas.'}</small></span>${S.update.state === 'ready' ? '<button class="btn sm" data-do="restart">Atualizar agora</button>' : ''}</div><div><span><b>Guardado neste computador</b><small>${many(S.data.pages, 'tela', 'telas')} e os cadastros, trancados na sua conta do ${S.os === 'darwin' ? 'Mac' : 'Windows'}.</small></span></div></div>
    <div class="set dev"><div><span><b>Feito por Jean Almeida</b><small>Fale com quem criou o aplicativo.</small></span><button class="btn alt sm" data-dev="whatsapp">WhatsApp</button></div><div class="links"><button class="link" data-dev="instagram">Instagram</button><button class="link" data-dev="linkedin">LinkedIn</button><button class="link" data-dev="github">GitHub</button><button class="link" data-dev="portfolio">Portfólio</button></div></div></div>`);
}
$('[data-opts]').addEventListener('change', (e) => { if (e.target.dataset.opt) act('option', { k: e.target.dataset.opt, v: e.target.checked }); if ('name' in e.target.dataset) act('rename', { name: e.target.value }); });

/* ------------------------------------------------------------------ cliques */
FORMS.pick = async (f, v) => { const r = await act('resolve', { id: f.dataset.pick, picks: v }); if (r.ok) toast('Escolha guardada.'); document.activeElement.blur(); };
Object.assign(DO, {
  async hubOn(b) { const r = await act('hubOn', {}, b); if (r.ok) toast('Ligado. Agora abra o endereço nos aparelhos.'); },
  hubOff() { confirmDlg('Desligar o restaurante sem internet?', 'Os aparelhos ligados por este endereço param. Para continuar usando, abra neles o endereço da loja.', 'Desligar', 'hubOff2'); }, async hubOff2() { await act('hubOff'); dlgClose(); },
  hubDrop: (b) => act('hubDrop', { ref: b.dataset.ref }, b), hubRetry: (b) => act('hubRetry', { ref: b.dataset.ref }, b), hubMoved: () => act('hubMoved'),
  syncNow: (b) => act('sync', {}, b), flip: () => act('pause', { on: !S.paused }),
  qopen: (b) => act('item', { id: b.dataset.id }), qretry: (b) => act('retry', { id: b.dataset.id }, b),
  qdrop(b) { const i = S.queue.find((x) => x.id === b.dataset.id); if (b.dataset.ok) return act('discard', { id: i.id }); confirmDlg('Descartar esta alteração?', `O que foi salvo em ${esc(i.name || i.title)} ${at(i.at)} não vai para a loja. Não dá para recuperar depois.`, 'Descartar', 'qdrop2'); dlg.dataset.id = i.id; },
  async qdrop2() { await act('discard', { id: dlg.dataset.id }); dlgClose(); },
  async cdir() { const r = await act('copyDir'); if (r.dir) { chosen = r.dir; $('[data-dir]').textContent = r.dir; } },
  cnow: (b) => act('copyNow', {}, b), cshow: () => act('copyShow'),
  copen(b) { dlgOpen(`<h2 id="dlg-t">Abrir a cópia de ${day(b.dataset.day).toLowerCase()}</h2><p>Crio uma pasta com planilhas, fotos e o XML das notas, para usar fora do sistema. Ela fica sem senha: guarde bem.</p><form class="flow" data-openc="${esc(b.dataset.day)}"><label class="lab">Senha da cópia<input class="field" type="password" name="pass" autocomplete="off"></label><div data-err></div><button class="btn wide">Escolher onde abrir</button></form>`); $('input', dlg).focus(); },
  coff() { confirmDlg('Desligar a cópia?', 'As cópias que já estão na pasta continuam lá e abrem com a mesma senha.', 'Desligar', 'coff2'); }, async coff2() { await act('copyOff'); dlgClose(); },
  leave() { confirmDlg('Trocar de loja?', 'Você sai do painel desta loja neste computador. As impressoras precisam ser escolhidas de novo.', 'Trocar', 'leave2'); }, async leave2() { const r = await act('leave'); dlgClose(); if (r.ok) enter.on = false; },
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.show) act('show', { v: b.dataset.show });
  if (b.dataset.to) act('nav', { to: b.dataset.to });
  if (b.dataset.look) act('look', { k: b.dataset.look });
  if (b.dataset.dev) act('dev', { k: b.dataset.dev });
  if (b.dataset.go && S.mode === 'gestor') act('show', { v: b.dataset.go });
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !dlg.open && S && S.ready && S.mode === 'gestor') act('show', { v: 'panel' }); });

/* ------------------------------------------------------------------ */
Object.assign(VIEWS, { top: bar, home: ghome, queue, mesas, copy: copyView, printers: gprinters, options: goptions, enter, load() { paint($('[data-loadlogo]'), S.logo ? `<img src="${esc(S.logo)}" alt="">` : `<b>${esc(S.store)}</b>`); } });
let asked = '';
function place() {
  document.body.dataset.mode = !S.ready ? 'enter' : S.mode;
  const want = !S.ready ? 'enter' : S.mode === 'panel' ? 'load' : S.view;
  if (view === 'setup' && S.mode === 'gestor' && asked === want) return followTest(); // conferindo o papel
  asked = want;
  if (view !== want) { go(want); const t = $('.tabs [aria-current]'); if (t) t.scrollIntoView({ inline: 'center', block: 'nearest' }); } else draw();
}
A.on('state', (s) => { const l = JSON.stringify(s.link) !== JSON.stringify(S && S.link); S = s; if (l) enter.on = false; bar(); place(); });
A.on('nav', (n) => { $('[data-to=back]').disabled = !n.back; });
A.get().then((s) => { S = s; bar(); place(); });
