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
  const o = S.options, sw = (k, t, h) => `<label><span><b>${t}</b><small>${h}</small></span><input class="sw" type="checkbox" role="switch" data-opt="${k}"${o[k] ? ' checked' : ''}></label>`;
  paint($('[data-opts]'), `<div class="opts__c"><div class="set"><div class="shop">${S.logo ? `<img src="${esc(S.logo)}" alt="">` : ''}<span><b>${esc(S.store || 'Loja')}</b><small>${esc(S.site.replace(/^https?:\/\//, ''))}</small></span><button class="link" data-do="panel">Abrir o painel</button></div>
    <label><span><b>Nome deste computador</b><small>É como ele aparece no painel da loja.</small></span><input class="field" data-name maxlength="40" value="${esc(S.name)}"></label></div>
    <div class="set"><div><span><b>Versão ${esc(S.version)}</b><small>${S.update.state === 'ready' ? `A versão ${esc(S.update.version)} está pronta. Entra sozinha de madrugada ou agora, se preferir.` : 'As versões novas chegam sozinhas.'}</small></span>${S.update.state === 'ready' ? '<button class="btn sm" data-do="restart">Atualizar agora</button>' : ''}</div><div><span><b>Desligar desta loja</b><small>Este computador para de imprimir. Para voltar, basta um código novo.</small></span><button class="link bad" data-do="unlink">Desligar</button></div></div></div><div class="opts__c"><div class="set">${sw('autostart', 'Abrir junto com o computador', 'Liga sozinho e fica trabalhando em segundo plano.')}${sw('notify', 'Avisar quando a impressora parar', 'Papel, tampa ou cabo: o aviso aparece no canto da tela.')}${sw('sound', 'Som no aviso', 'Dois toques curtos.')}</div></div>`);
}
$('[data-opts]').addEventListener('change', (e) => { if (e.target.dataset.opt) act('option', { k: e.target.dataset.opt, v: e.target.checked }); if ('name' in e.target.dataset) act('rename', { name: e.target.value }); });

/* ------------------------------------------------------------------ ligar à loja */
SETUP.steps.unshift(['code', 'Ligar à loja']);
SETUP.after = () => (S.printers.length > 1 ? 'printers' : 'home');
SETUP.code = (scene, set) => {
    art(scene, 'offline');
    const l = S.link;
    set(`<h1>${l ? 'Ligar este computador?' : 'Vamos ligar este computador à sua loja'}</h1><p>${l ? `Ele vai imprimir os pedidos, notas e comandas de <b>${esc(l.site.replace(/^https?:\/\//, ''))}</b>.` : 'No painel da loja, abra Impressão e toque em Ligar um computador. Vai aparecer um código de 6 números.'}</p>
      <form data-pair><label class="lab"${l ? ' hidden' : ''}>Endereço da loja<input class="field" name="site" autocomplete="off" spellcheck="false" placeholder="sualoja.com.br" value="${esc(l ? l.site : S.site || '')}"></label><label class="lab"${l ? ' hidden' : ''}>Código<input class="field code" name="code" inputmode="numeric" autocomplete="off" maxlength="7" placeholder="000000" value="${esc(l ? l.code : '')}"></label><div data-err></div><button class="btn wide">Ligar</button>${l ? '<button type="button" class="link" data-do="other">Agora não</button>' : ''}</form>`);
};
Object.assign(DO, {
  panel: () => act('openPanel'),
  relink() { go('setup'); setup('code'); },
  async other() { await act('forgetLink'); S = await A.get(); S.ready ? go('home') : setup('code'); },
  unlink() { confirmDlg('Desligar desta loja?', 'Este computador para de imprimir até você digitar um código novo.', 'Desligar', 'unlink2'); }, async unlink2() { await act('unlink'); dlgClose(); S = await A.get(); go('setup'); setup('code'); },
});
FORMS.pair = async (f, v, btn) => { errIn(f, ''); btn.classList.add('busy'); btn.disabled = true; const r = await A.pair(v); btn.classList.remove('busy'); btn.disabled = false; if (r.error) return errIn(f, r.error); S = await A.get(); if (S.printers.length) go('home'); else setup('find'); };
document.addEventListener('input', (e) => { if (e.target.name === 'code') { const n = e.target.value.replace(/\D/g, '').slice(0, 6); e.target.value = n; if (n.length === 6 && $('[name=site]').value.trim()) e.target.form.requestSubmit(); } });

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
