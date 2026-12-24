/* Acendia Impressão: início, ajustes e ligação com a loja. As telas de impressora estão em shared/ui/kit.js. */
'use strict';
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
function home() {
  const m = mood();
  $('[data-stage]').dataset.mood = m.bg;
  art($('[data-art=home]'), m.pm, m.h);
  paint($('[data-say]'), `<h1>${esc(m.h)}</h1><p>${esc(m.p)}</p>${m.b ? `<div class="acts">${m.b}</div>` : ''}`);
  $('[data-count]').textContent = S.today ? `${S.today} hoje` : '';
  jobList($('[data-jobs]'));
}

/* ------------------------------------------------------------------ ajustes */
function options() {
  const o = S.options, sw = (k, i, t, h) => `<label>${ico(i)}<span><b>${t}</b><small>${h}</small></span><input class="sw" type="checkbox" role="switch" data-opt="${k}"${o[k] ? ' checked' : ''}></label>`;
  paint($('[data-opts]'), `<div class="opts__c"><div class="set"><div class="shop">${S.logo ? `<img src="${esc(S.logo)}" alt="">` : ico('store')}<span><b>${esc(S.store || 'Loja')}</b><small>${esc(S.site.replace(/^https?:\/\//, ''))}</small></span><button class="link" data-do="panel">Abrir o painel</button></div>
    <label>${ico('pc')}<span><b>Nome deste computador</b><small>É como ele aparece no painel da loja.</small></span><input class="field" data-name maxlength="40" value="${esc(S.name)}"></label></div>
    <div class="set"><div>${ico('sync')}<span><b>Versão ${esc(S.version)}</b><small>${S.update.state === 'ready' ? `A versão ${esc(S.update.version)} está pronta. Entra sozinha de madrugada ou agora, se preferir.` : 'As versões novas chegam sozinhas.'}</small></span>${S.update.state === 'ready' ? '<button class="btn sm" data-do="restart">Atualizar agora</button>' : ''}</div><div>${ico('logout')}<span><b>Desligar desta loja</b><small>Este computador para de imprimir. Para voltar, basta um código novo.</small></span><button class="link bad" data-do="unlink">Desligar</button></div></div></div><div class="opts__c"><div class="set">${sw('autostart', 'power', 'Abrir junto com o computador', 'Liga sozinho e fica trabalhando em segundo plano.')}${sw('notify', 'bell', 'Avisar quando a impressora parar', 'Papel, tampa ou cabo: o aviso aparece no canto da tela.')}${sw('sound', 'sound', 'Som no aviso', 'Dois toques curtos.')}</div></div>`);
}
$('[data-opts]').addEventListener('change', (e) => { if (e.target.dataset.opt) act('option', { k: e.target.dataset.opt, v: e.target.checked }); if ('name' in e.target.dataset) act('rename', { name: e.target.value }); });

/* ------------------------------------------------------------------ ligar à loja */
/** A loja de um lado, este computador do outro e o fio no meio. O letreiro recebe o endereço digitado, a tela recebe o código,
    e quando a loja aceita a tomada encaixa, a vitrine acende e a impressora solta o primeiro papel. */
const LINK = `<svg class="lk" viewBox="0 0 420 392" role="img" aria-label="A loja e este computador, ligados por um fio">
  <path class="lk-floor" d="M18 184h216M14 380h392"/>
  <path class="lk-w1" d="M196 166C232 166 214 128 246 128"/><path class="lk-w2" d="M322 128C372 128 406 146 406 190C406 226 404 258 388 270"/><path class="lk-run r1" d="M196 166C232 166 214 128 246 128H300C372 128 406 146 406 190C406 226 404 258 388 270"/>
  <g class="lk-shop"><path class="wall" d="M44 88h152v96H44z"/><path class="glass" d="M58 116h70v50H58z"/><path class="item" d="M68 166v-20h14v20zM88 166v-30a8 8 0 0 1 16 0v30zM110 166v-14h11v14z"/><path class="sill" d="M54 166h78"/><path class="door" d="M142 116h40v68h-40z"/><path class="pane" d="M149 124h26v32h-26z"/><circle class="knob" cx="175" cy="164" r="2.6"/>
    <path class="aw" d="M48 56h144l14 34v4a14.330 14.330 0 0 1-28.660 0a14.330 14.330 0 0 1-28.670 0a14.330 14.330 0 0 1-28.670 0a14.330 14.330 0 0 1-28.670 0a14.330 14.330 0 0 1-28.670 0a14.330 14.330 0 0 1-28.660 0v-4z"/><path class="aw2" d="M72 56h24l-5.330 34v4a14.330 14.330 0 0 1-28.670 0v-4zM120 56h24l5.330 34v4a14.330 14.330 0 0 1-28.670 0v-4zM168 56h24l14 34v4a14.330 14.330 0 0 1-28.660 0v-4z"/>
    <path class="post" d="M96 46v12M144 46v12"/><rect class="sign" data-sign x="70" y="20" width="100" height="27" rx="8"/><text class="name" data-name x="120" y="38.500" text-anchor="middle">sua loja</text></g>
  <g class="lk-plug"><path class="pins" d="M300 121h-16M300 128h-16M300 135h-16"/><path class="head" d="M322 123h-4v-2a5 5 0 0 0-5-5h-9a5 5 0 0 0-5 5v14a5 5 0 0 0 5 5h9a5 5 0 0 0 5-5v-2h4a5 5 0 0 0 0-10z"/></g>
  <path class="lk-sock" d="M246 123h4v-1a7 7 0 0 1 7-7h13a4 4 0 0 1 4 4v18a4 4 0 0 1-4 4h-13a7 7 0 0 1-7-7v-1h-4a5 5 0 0 1 0-10z"/><path class="lk-sp" d="M284 104v-9M273 107l-6-6M295 107l6-6"/>
  <path class="lk-foot" d="M268 344h44l8 36h-60z"/><rect class="lk-frame" x="186" y="214" width="208" height="134" rx="13"/><rect class="lk-scr" x="195" y="223" width="190" height="112" rx="6"/><path class="lk-l1" d="M209 241h58"/>
  <g class="lk-code">${[0, 1, 2, 3, 4, 5].map((i) => `<g data-d="${i}"><rect x="${207 + i * 28.4}" y="256" width="24" height="34" rx="6"/><text x="${219 + i * 28.4}" y="280" text-anchor="middle"></text></g>`).join('')}</g><path class="lk-l2" d="M209 311h162"/><path class="lk-l3" d="M209 311h162"/>
  <g class="lk-pr" data-pr></g></svg>`;
function link(box, m) {
  if (!$('.lk', box)) {
    box.innerHTML = LINK.replace(/(\.\d)\d0\b/g, '$1');
    const g = $('[data-pr]', box);
    art(g, 'none');
    const p = $('.pr', g); // a impressora entra menor, no mesmo balcão
    for (const [k, v] of Object.entries({ x: 14, y: 264, width: 160, height: 134 })) p.setAttribute(k, v);
    p.removeAttribute('role'); p.removeAttribute('aria-label');
  }
  box.dataset.m = m;
  return box;
}
/** O que a pessoa digita aparece no desenho. */
function linkType() {
  const box = $('[data-art=setup]'), f = $('[data-pair]');
  if (!f || !$('.lk', box)) return;
  const n = (f.site.value.trim().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0] || 'sua loja').slice(0, 40), t = $('[data-name]', box), z = Math.min(13, 200 / (n.length * 0.56)), w = Math.max(84, n.length * z * 0.56 + 26);
  t.textContent = n; t.style.fontSize = z + 'px';
  $('[data-sign]', box).setAttribute('width', w); $('[data-sign]', box).setAttribute('x', Math.max(6, 120 - w / 2)); t.setAttribute('x', Math.max(6, 120 - w / 2) + w / 2);
  const c = f.code.value.replace(/\D/g, '');
  box.querySelectorAll('[data-d]').forEach((g, i) => { g.classList.toggle('on', i < c.length); g.classList.toggle('now', i === c.length); $('text', g).textContent = c[i] || ''; });
}

SETUP.steps.unshift(['code', 'Ligar à loja']);
SETUP.after = () => (S.printers.length > 1 ? 'printers' : 'home');
SETUP.code = (scene, set) => {
    link(scene, 'wait');
    const l = S.link;
    set(`<h1>${l ? 'Ligar este computador?' : 'Vamos ligar este computador à sua loja'}</h1><p>${l ? `Ele vai imprimir os pedidos, notas e comandas de <b>${esc(l.site.replace(/^https?:\/\//, ''))}</b>.` : 'No painel da loja, abra Impressão e toque em Ligar um computador. Vai aparecer um código de 6 números.'}</p>
      <form data-pair><label class="lab"${l ? ' hidden' : ''}>Endereço da loja<input class="field" name="site" autocomplete="off" spellcheck="false" placeholder="sualoja.com.br" value="${esc(l ? l.site : S.site || '')}"></label><label class="lab"${l ? ' hidden' : ''}>Código<input class="field code" name="code" inputmode="numeric" autocomplete="off" maxlength="7" placeholder="000000" value="${esc(l ? l.code : '')}"></label><div data-err></div><button class="btn wide">Ligar</button>${l ? '<button type="button" class="link" data-do="other">Agora não</button>' : ''}</form>`);
    linkType();
};
Object.assign(DO, {
  panel: () => act('openPanel'),
  relink() { go('setup'); setup('code'); },
  async other() { await act('forgetLink'); S = await A.get(); S.ready ? go('home') : setup('code'); },
  unlink() { confirmDlg('Desligar desta loja?', 'Este computador para de imprimir até você digitar um código novo.', 'Desligar', 'unlink2'); }, async unlink2() { await act('unlink'); dlgClose(); S = await A.get(); go('setup'); setup('code'); },
});
FORMS.pair = async (f, v, btn) => { errIn(f, ''); btn.classList.add('busy'); btn.disabled = true; const r = await A.pair(v); btn.classList.remove('busy'); btn.disabled = false; const box = $('[data-art=setup]');
  if (r.error) { link(box, 'wait'); void box.offsetWidth; link(box, 'bad'); return errIn(f, r.error); }
  btn.disabled = true; btn.textContent = 'Ligado'; link(box, 'on'); art($('[data-pr]', box), 'printing');
  await new Promise((ok) => setTimeout(ok, matchMedia('(prefers-reduced-motion: reduce)').matches ? 300 : 1700));
  S = await A.get(); if (S.printers.length) go('home'); else setup('find'); };
document.addEventListener('input', (e) => { if (e.target.closest('[data-pair]')) setTimeout(linkType); if (e.target.name === 'code') { const n = e.target.value.replace(/\D/g, '').slice(0, 6); e.target.value = n; if (n.length === 6 && $('[name=site]').value.trim()) e.target.form.requestSubmit(); } });

/* ------------------------------------------------------------------ */
Object.assign(VIEWS, { home, options, top() {
  const n = S.net, c = S.paused || n.on === null ? 'warn' : n.on ? 'ok' : 'bad';
  paint($('[data-net]'), S.ready ? `<span class="dot ${c}"></span><b title="${esc(n.msg || S.store)}">${esc(S.store)}</b>` : '');
} });
A.on('state', (s) => {
  const link = s.link && JSON.stringify(s.link) !== JSON.stringify(S && S.link);
  S = s;
  if (link) { go('setup'); setup('code'); return; }
  followTest();
  draw();
});
A.get().then((s) => { S = s; if (!s.ready || s.link) { go('setup'); setup('code'); } else go('home'); });
