/* A central do restaurante (src/hub.js) com uma loja de mentira: tests/salao.json é o salão e o cardápio que a loja de teste mandou de verdade */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { Vault } = require('../src/vault');
const Hub = require('../src/hub');
const C = require('../shared/mesa-core');
const LOJA = 'https://loja.test', FEITO = JSON.parse(fs.readFileSync(path.join(__dirname, 'salao.json'), 'utf8'));
const safe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from('X' + s), decryptString: (b) => b.toString().slice(1) };
const sec = () => Math.floor(Date.now() / 1000), copy = (o) => JSON.parse(JSON.stringify(o));
const wait = async (f, ms = 4000) => { const t = Date.now() + ms; while (Date.now() < t) { if (await f()) return true; await new Promise((r) => setTimeout(r, 15)); } return false; };

function mundo() {
  const m = { up: true, cut: false, st: copy(FEITO.estado), refs: new Set(), got: [], prints: [], events: [], no: {}, n: 90, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'hub-')) };
  m.st.loja.paper = 0;
  const key = crypto.randomBytes(24).toString('hex');
  const say = (d, h = {}) => new Response(JSON.stringify(d), { status: 200, headers: { 'content-type': 'application/json', ...h } });
  m.fetch = async (u, o = {}) => {
    if (!m.up) throw new TypeError('sem rede');
    const q = new URL(u), op = q.searchParams.get('op'), as = q.searchParams.get('como'), b = o.body ? JSON.parse(o.body.toString()) : {};
    if (q.pathname === '/mesa') return new Response(`<title>Mesa</title><link rel="stylesheet" href="${LOJA}/assets/css/mesa.css?v=1"><link rel="stylesheet" href="/fontes?f=0123456789abcdef&amp;v=2"><div data-mode="${/fcmesa_d/.test((o.headers || {}).Cookie || '') ? 'tablet' : 'ligar'}"></div>`, { status: 200, headers: { 'content-type': 'text/html' } });
    if (/\/(assets\/css\/mesa\.css|fontes)$/.test(q.pathname)) return new Response(`@font-face{src:url(${LOJA}/uploads/f.woff2)}`, { status: 200, headers: { 'content-type': 'text/css' } });
    if (q.pathname !== '/mesa_api') return new Response('', { status: 404 });
    if (op === 'ligar') {
      const tok = crypto.randomBytes(24).toString('hex'), d = { 1: { k: 'mesa', c: m.st.tables[1].c, n: 'Tablet' }, 2: { k: 'tela', st: 'cozinha', n: 'Cozinha' }, 3: { k: 'garcom', n: 'Rafa' } }[b.code];
      m.st.devs.push({ i: ++m.n, h: crypto.createHash('sha256').update(tok).digest('hex'), c: '', st: '', at: 0, ...d });
      return say({ ok: 1, go: '/mesa' }, { 'set-cookie': `fcmesa_d=${tok}; Path=/; Domain=loja.test; Secure; HttpOnly` });
    }
    if (as !== 'hub' && op !== 'ev') return say({ ok: 1, direto: 1 });
    if (as === 'hub') assert.match(o.headers.Cookie, new RegExp('fcmesa_d=' + key));
    if (op === 'menu') return say({ ok: 1, h: 'm1', menu: FEITO.cardapio });
    if (op === 'estado') return say({ ok: 1, now: sec(), ...m.st, v: crypto.createHash('md5').update(JSON.stringify(m.st)).digest('hex') });
    const res = b.eventos.map((e) => {
      if (m.refs.has(e.ref)) return { ref: e.ref, ok: 1, again: 1 };
      if (m.no[e.t]) return { ref: e.ref, ok: 0, error: m.no[e.t] };
      m.refs.add(e.ref); m.got.push(e); C.apply(m.st, copy(e), e.at);
      return { ref: e.ref, ok: 1, ...(e.t === 'abrir' ? { k: e.u } : {}) };
    });
    if (m.cut) { m.cut = false; m.up = false; throw new TypeError('caiu antes da resposta'); }
    return say({ ok: 1, res });
  };
  m.open = async (first) => {
    m.hub = Hub.create({ vault: new Vault(m.dir, safe), base: () => LOJA, fetch: (...a) => m.fetch(...a), print: (d, r) => { m.prints.push([r, d]); return true; }, roles: () => ['caixa', 'cozinha'], on: (e, d) => m.events.push([e, d]), addr: () => '127.0.0.1', host: '127.0.0.1', port: 18787 });
    if (first) await m.hub.link({ key, cookie: 'fcmesa_d' }); else await m.hub.start();
    m.port = +new URL(m.hub.url()).port;
    return m.hub;
  };
  m.req = (p, { cookie = '', body, h = {} } = {}) => new Promise((ok, no) => {
    const r = http.request({ host: '127.0.0.1', port: m.port, path: p, method: body ? 'POST' : 'GET', agent: false, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json', 'X-Mesa': '1' } : {}), ...h } }, (s) => { const l = []; s.on('data', (d) => l.push(d)).on('end', () => { const t = Buffer.concat(l).toString(); let j = null; try { j = JSON.parse(t); } catch (e) { /* página */ } ok({ s: s.statusCode, h: s.headers, t, j }); }); });
    r.on('error', no); if (body) r.write(JSON.stringify(body)); r.end();
  });
  m.pair = async (code) => { const r = await m.req('/mesa_api?op=ligar', { body: { code } }); m.set = r.h['set-cookie'][0]; return m.set.split(';')[0]; };
  m.send = async (cookie, como, ...evs) => (await m.req('/mesa_api?op=ev&como=' + como, { cookie, body: { eventos: evs.map((e) => ({ ref: C.uid(), at: sec(), ...e })) } })).j.res;
  m.state = async (cookie, como) => (await m.req(`/mesa_api?op=${como === 'tablet' ? 'mesa' : 'estado'}&como=${como}`, { cookie })).j;
  return m;
}
const item = (n) => FEITO.cardapio.items.find((i) => i.n.startsWith(n));
const line = (n, q = 1, u = C.uid()) => ({ u, i: item(n).i, g: 0, q, o: (item(n).o || []).flatMap((g) => g.l.slice(0, g.a).map((o) => [o.i, 1])), n: '', l: 0, al: '' });
async function salao() { const m = mundo(); await m.open(true); await wait(() => m.hub.info().menu); m.tab = await m.pair('1'); m.kds = await m.pair('2'); m.gar = await m.pair('3'); return m; }

test('abre só o que é do salão, sem levar nada do painel', async () => {
  const m = await salao();
  assert.equal((await m.req('/')).h.location, '/mesa');
  assert.ok(!/secure|domain/i.test(m.set), 'cookie vale no endereço sem cadeado: ' + m.set);
  const p = await m.req('/mesa', { cookie: m.tab });
  assert.match(p.t, /data-mode="tablet"/);
  assert.ok(!p.t.includes(LOJA), 'a página usa os arquivos daqui');
  assert.equal((await m.req('/assets/css/mesa.css?v=1')).s, 200);
  assert.equal((await m.req('/fontes?f=0123456789abcdef&v=2')).s, 200);
  for (const x of ['/dashboard/orders', '/config.php', '/fontes?f=../x', '/assets/../config.php', '/dashboard/gestor?op=dados']) assert.ok((await m.req(x, { cookie: m.gar })).s >= 400, x);
  assert.equal((await m.req('/mesa', { h: { Host: 'outro.com' } })).s, 403);
  assert.equal((await m.req('/mesa_api?op=estado&como=equipe', { cookie: m.gar })).s, 403);
  assert.equal((await m.req('/mesa_api?op=ev&como=tela', { cookie: m.kds, body: { eventos: [] }, h: { 'X-Mesa': '' } })).s, 400);
  assert.ok((await m.state(m.gar, 'garcom')).direto, 'com internet quem responde é a loja');
  await m.hub.stop(false);
});
test('sem internet: pede, prepara, leva e a loja recebe tudo uma vez, na ordem', async () => {
  const m = await salao();
  await m.req('/mesa', { cookie: m.tab });
  m.up = false;
  const l1 = line('Hambúrguer duplo'), l2 = { ...line('Refrigerante', 2), p: 0.01 }, ev = { ref: C.uid(), t: 'pedir', round: C.uid(), who: '', items: [l1, l2] };
  assert.ok((await m.send(m.tab, 'tablet', { t: 'abrir', people: 2 }))[0].ok);
  assert.equal(m.hub.isOnline(), false);
  assert.ok((await m.send(m.tab, 'tablet', ev))[0].ok);
  assert.equal((await m.send(m.tab, 'tablet', ev))[0].again, 1, 'tocar duas vezes não repete');
  let k = await m.state(m.kds, 'tela');
  assert.equal(k.items.find((i) => i.u === l1.u).s, 'fila');
  assert.equal(k.items.find((i) => i.u === l2.u).p, item('Refrigerante').p, 'preço é o do cardápio, não o que veio do aparelho');
  assert.ok((await m.send(m.kds, 'tela', { t: 'iniciar', u: [l1.u] }, { t: 'pronto', u: [l2.u] })).every((r) => r.ok));
  assert.ok((await m.send(m.gar, 'garcom', { t: 'entregar', u: [l2.u] }))[0].ok);
  assert.ok(!(await m.send(m.gar, 'garcom', { t: 'cancelar', u: [l1.u] }))[0].ok, 'garçom não tira o que a cozinha começou');
  assert.ok(!(await m.send(m.kds, 'tela', { t: 'acabou', i: 0 }))[0].ok);
  assert.match((await m.req('/mesa', { cookie: m.tab })).t, /data-mode="tablet"/, 'tela guardada');
  assert.equal(m.got.length, 0);
  m.up = true;
  assert.ok(await m.hub.settle());
  assert.deepEqual(m.got.map((e) => e.t), ['abrir', 'pedir', 'iniciar', 'pronto', 'entregar']);
  assert.deepEqual([...new Set(m.got.map((e) => /^d\d+$/.test(e.de)))], [true], 'cada toque leva quem fez');
  assert.equal(m.hub.info().left, 0);
  assert.ok((await m.state(m.kds, 'tela')).direto);
  await m.hub.stop(false);
});
test('o computador reinicia no meio da queda e nada se perde; o que fica no disco é trancado', async () => {
  const m = await salao();
  m.up = false;
  const l = line('Xis salada');
  await m.send(m.tab, 'tablet', { t: 'abrir', people: 1 }, { t: 'pedir', round: C.uid(), who: '', items: [{ ...l, n: 'sem cebola nenhuma' }] });
  await m.hub.stop(false);
  for (const f of fs.readdirSync(m.dir)) assert.ok(!/cebola nenhuma|Xis salada/.test(fs.readFileSync(path.join(m.dir, f), 'latin1')), f);
  await m.open();
  assert.equal((await m.state(m.kds, 'tela')).items.find((i) => i.u === l.u).nt, 'sem cebola nenhuma');
  m.up = true;
  assert.ok(await m.hub.settle());
  assert.equal(m.got.filter((e) => e.t === 'pedir').length, 1);
  await m.hub.stop(false);
});
test('a internet cai de novo na hora de entregar: a loja não recebe em dobro', async () => {
  const m = await salao();
  m.up = false;
  await m.send(m.tab, 'tablet', { t: 'abrir', people: 1 }, { t: 'pedir', round: C.uid(), who: '', items: [line('Batata frita')] });
  m.up = true; m.cut = true;
  await m.hub._.tick();
  assert.equal(m.hub.isOnline(), false);
  assert.equal(m.hub.info().left, 2, 'sem resposta, continua guardado');
  m.up = true;
  assert.ok(await m.hub.settle());
  assert.deepEqual(m.got.map((e) => e.t), ['abrir', 'pedir']);
  await m.hub.stop(false);
});
test('a internet cai logo depois de a loja aceitar: a cozinha e a conta não esquecem', async () => {
  const m = await salao(), k = C.uid(), l = line('Hambúrguer duplo');
  await m.hub._.tick();
  const [a] = await m.send(m.tab, 'tablet', { t: 'abrir', m: m.st.tables[1].c, u: k, people: 2 });
  assert.ok(a.ok && m.hub.isOnline());
  await m.send(m.tab, 'tablet', { t: 'pedir', k, round: C.uid(), who: '', items: [l] });
  m.up = false; // antes da próxima cópia do salão
  const s = await m.state(m.kds, 'tela');
  assert.ok(s.local && s.items.some((i) => i.u === l.u && i.k === k), 'o pedido aceito está na tela da cozinha');
  m.up = true;
  assert.ok(await m.hub.settle());
  assert.deepEqual(m.got.map((e) => e.t), ['abrir', 'pedir'], 'a loja reconhece e não repete');
  await m.hub.stop(false);
});
test('casa cheia tocando sem parar não atrasa a cópia do salão', async () => {
  const m = await salao(), end = Date.now() + 900;
  await m.hub._.tick();
  const c = m.st.tables[2].c, had = () => (m.hub._.base().calls || []).length;
  let first = 0;
  while (Date.now() < end) { await m.send(m.gar, 'garcom', { t: 'chamar', m: c, why: 'w' + Date.now(), x: '', u: C.uid() }); if (!first && had()) first = Date.now(); await new Promise((r) => setTimeout(r, 25)); }
  assert.ok(first && first < end - 300, 'a cópia andou no meio dos toques');
  await m.hub.stop(false);
});
test('o que a loja recusa fica à vista, com o motivo, e dá para tentar de novo', async () => {
  const m = await salao();
  m.up = false;
  await m.send(m.tab, 'tablet', { t: 'abrir', people: 1 }, { t: 'pedir', round: C.uid(), who: '', items: [line('Pudim')] }, { t: 'chamar', why: 'garcom', x: '', u: C.uid() });
  m.no.pedir = 'O caixa está fechado.';
  m.up = true;
  assert.ok(await m.hub.settle());
  let [r] = m.hub.info().refused;
  assert.equal(r.why, 'O caixa está fechado.');
  assert.match(r.say, /Mesa 2/);
  assert.deepEqual(m.got.map((e) => e.t), ['abrir', 'chamar'], 'o resto passa');
  assert.ok(m.events.some(([e, n]) => e === 'late' && n === 1), 'avisa a pessoa');
  delete m.no.pedir;
  m.hub.retry(r.ref);
  assert.ok(await m.hub.settle());
  assert.equal(m.hub.info().refused.length, 0);
  assert.equal(m.got.at(-1).t, 'pedir');
  await m.hub.stop(false);
});
test('quatro pessoas na mesma mesa: cada comanda com a sua conta, sem internet', async () => {
  const m = await salao(), c = m.st.tables[1].c, [k1, k2, k3] = [C.uid(), C.uid(), C.uid()], a = line('Hambúrguer duplo', 3), b = line('Refrigerante', 2), go = (...e) => m.send(m.gar, 'garcom', ...e);
  m.up = false;
  assert.ok((await go({ t: 'abrir', m: c, people: 1, u: k1 }, { t: 'abrir', m: c, n: 'Ana', add: 1, people: 1, u: k2 }, { t: 'abrir', m: c, add: 1, people: 1, u: k3 })).every((r) => r.ok));
  assert.ok(!(await go({ t: 'abrir', m: c, n: 'ana', add: 1, u: C.uid() }))[0].ok, 'nome repetido na mesa');
  assert.ok((await go({ t: 'pedir', k: k1, round: C.uid(), who: '', items: [a] }, { t: 'pedir', k: k2, round: C.uid(), who: '', items: [b] }, { t: 'pedir', k: k3, round: C.uid(), who: '', items: [line('Pudim')] })).every((r) => r.ok));
  let s = (await m.state(m.kds, 'tela')), t = (k) => s.tabs.find((x) => x.k === k);
  assert.equal(s.tabs.filter((x) => x.tb === c).length, 3);
  assert.equal(t(k2).ps, 'Ana');
  const num = t(k3).ps; assert.match(num, /^\d+$/, 'sem nome, ganha um número');
  let tb = await m.state(m.tab, 'tablet');
  assert.ok(tb.open && !tb.k && tb.tabs.length === 3, 'o tablet pergunta de quem é a comanda');
  assert.match((await m.send(m.tab, 'tablet', { t: 'pedir', round: C.uid(), who: '', items: [line('Pudim')] }))[0].error, /Escolha primeiro/);
  tb = (await m.req('/mesa_api?op=mesa&como=tablet&k=' + k2, { cookie: m.tab })).j;
  assert.equal(tb.k, k2); assert.equal(tb.items.length, 1);
  const key = (await m.req('/mesa_api?op=mesa&como=tablet&k=' + k1, { cookie: m.tab })).j.bill[0].k;
  assert.ok((await go({ t: 'passar', k: k1, to: k2, of: { [key]: 1 } }, { t: 'servico', k: k2, fee: 0 }, { t: 'garcom', k: k2, w: 7 }))[0].ok);
  assert.ok(!(await go({ t: 'servico', k: k2, fee: 40 }))[0].ok);
  s = await m.state(m.kds, 'tela');
  const p = (n) => item(n).p;
  assert.equal(C.round2(t(k1).tt), C.round2(s.items.filter((i) => i.k === k1).reduce((x, i) => x + i.q * i.p, 0)));
  assert.equal(s.items.filter((i) => i.k === k2).reduce((x, i) => x + i.q, 0), 3);
  assert.equal(t(k2).fee, 0);
  assert.ok((await go({ t: 'unir', k: k1, de: [k2, k3] }))[0].ok);
  s = await m.state(m.kds, 'tela');
  assert.equal(s.tabs.filter((x) => x.tb === c).length, 1);
  assert.ok(C.round2(t(k1).tt) >= C.round2(p('Refrigerante') * 2));
  assert.deepEqual([...new Set(s.items.filter((i) => i.k === k1).map((i) => i.w || ''))].sort(), ['', 'Ana', 'Comanda ' + num]);
  m.up = true;
  assert.ok(await m.hub.settle());
  assert.deepEqual(m.got.map((e) => e.t), ['abrir', 'abrir', 'abrir', 'pedir', 'pedir', 'pedir', 'passar', 'servico', 'garcom', 'unir']);
  assert.equal(m.hub.info().refused.length, 0);
  await m.hub.stop(false);
});
test('o garçom recebe Pix e cartão sem internet; dinheiro vai para o caixa', async () => {
  const m = mundo(); m.st.cfg.wpay = 1;
  await m.open(true); await wait(() => m.hub.info().menu); m.tab = await m.pair('1'); m.kds = await m.pair('2'); m.gar = await m.pair('3');
  const [a, b, c] = [m.st.tables[1].c, ...m.st.tables.filter((t, n) => n !== 1 && !m.st.tabs.some((x) => x.tb === t.c)).map((t) => t.c)], [k1, k2, k3] = [C.uid(), C.uid(), C.uid()], go = (...e) => m.send(m.gar, 'garcom', ...e), get = async (k) => (await m.state(m.kds, 'tela')).tabs.find((x) => x.k === k);
  const dona = (t, x) => m.hub.panel(new URL('https://loja.test/mesa_api?op=ev&como=equipe'), 'POST', { eventos: [{ ref: C.uid(), at: sec(), t, ...x }] }, { id: 5, name: 'Dona' });
  const said = (r) => JSON.parse(r.body.toString()).res[0];
  m.up = false;
  for (const [t, k] of [[b, k1], [a, k2], [c, k3]]) assert.ok((await go({ t: 'abrir', m: t, people: 2, u: k }, { t: 'pedir', k, round: C.uid(), who: '', items: [line('Hambúrguer duplo', 2)] })).every((r) => r.ok));
  const sum = C.round2(item('Hambúrguer duplo').p * 2 + line('Hambúrguer duplo').o.reduce((s, [i]) => s + item('Hambúrguer duplo').o.flatMap((g) => g.l).find((o) => o.i === i).p * 2, 0)), all = C.round2(sum + C.round2(sum * 0.1)), half = C.round2(all / 2);
  // a conta inteira no débito, no celular dele
  assert.match((await go({ t: 'fechar', k: k1, fee: 10, off: 0, pays: [{ m: 'dinheiro', v: all }] }))[0].error, /Dinheiro é no caixa/);
  assert.match((await go({ t: 'fechar', k: k1, fee: 10, off: 5, pays: [{ m: 'pix', v: all }] }))[0].error, /Desconto é no caixa/);
  assert.match((await go({ t: 'fechar', k: k1, fee: 10, off: 0, pays: [{ m: 'pix', v: half }] }))[0].error, /não fecham/);
  assert.ok((await go({ t: 'fechar', k: k1, fee: 10, off: 0, pays: [{ m: 'debito', v: all, c: 'NSU1' }] }))[0].ok);
  // metade no Pix e o resto em dinheiro, no caixa
  assert.match((await go({ t: 'caixa', k: k2, pays: [{ m: 'pix', v: all }] }))[0].error, /passa do que falta/);
  assert.match((await go({ t: 'caixa', k: k2, pays: [{ m: 'dinheiro', v: half }] }))[0].error, /Dinheiro é no caixa/);
  assert.ok((await go({ t: 'caixa', k: k2, fee: 10, pays: [{ m: 'pix', v: half, c: 'E1' }] }))[0].ok);
  let t = await get(k2);
  assert.ok(t.cx && t.cx.w === 'Rafa' && C.paid(t) === half, JSON.stringify(t));
  const tb = (await m.state(m.tab, 'tablet')); // o tablet da mesa mostra o que já foi pago
  assert.ok(tb.cx === 1 && tb.pg === half, JSON.stringify([tb.cx, tb.pg]));
  assert.ok(said(dona('conta', {})).ok === 0);
  assert.equal(JSON.parse(m.hub.panel(new URL('https://loja.test/mesa_api?op=conta&como=equipe'), 'POST', { k: k2 }, { id: 5, name: 'Dona' }).body).ok, 1);
  assert.match(JSON.stringify(m.prints.at(-1)), /Já pago.*Falta/);
  assert.match((await go({ t: 'caixa', k: k2, tira: t.pd[0].u }))[0].error, /Só quem cuida do caixa/);
  assert.match(said(dona('fechar', { k: k2, fee: 10, off: 0, pays: [{ m: 'dinheiro', v: all }] })).error, /não fecham/);
  assert.match(said(dona('soltar', { k: k2 })).error, /já tem/);
  assert.ok(said(dona('fechar', { k: k2, fee: 10, off: 0, pays: [{ m: 'dinheiro', v: C.round2(all - half), r: 500 }] })).ok);
  // mandou, trouxe de volta, mandou de novo e um pedido novo tira do caixa
  assert.ok((await go({ t: 'caixa', k: k3 }))[0].ok); assert.ok((await get(k3)).cx);
  assert.ok((await go({ t: 'caixa', k: k3, back: 1 }))[0].ok); assert.ok(!(await get(k3)).cx);
  assert.ok((await go({ t: 'caixa', k: k3 }, { t: 'pedir', k: k3, round: C.uid(), who: '', items: [line('Pudim')] })).every((r) => r.ok)); assert.ok(!(await get(k3)).cx);
  m.up = true;
  assert.ok(await m.hub.settle());
  assert.deepEqual(m.got.filter((e) => ['fechar', 'caixa'].includes(e.t)).map((e) => [e.t, e.de[0], (e.pays || []).map((p) => p.m + p.v).join('+')]), [['fechar', 'd', 'debito' + all], ['caixa', 'd', 'pix' + half], ['fechar', 'u', 'dinheiro' + C.round2(all - half)], ['caixa', 'd', ''], ['caixa', 'd', ''], ['caixa', 'd', '']]);
  assert.equal(m.hub.info().refused.length, 0);
  // celular sem usuário: só manda para o caixa
  const k4 = C.uid();
  m.st.devs.find((d) => d.k === 'garcom').lv = 0;
  m.hub.nudge(); await wait(() => false, 300);
  m.up = false;
  assert.ok((await go({ t: 'abrir', m: b, people: 1, u: k4 }, { t: 'pedir', k: k4, round: C.uid(), who: '', items: [line('Pudim')] }, { t: 'caixa', k: k4 })).every((r) => r.ok));
  assert.match((await go({ t: 'caixa', k: k4, pays: [{ m: 'pix', v: 1 }] }))[0].error, /não recebe contas/);
  assert.match((await go({ t: 'fechar', k: k4, fee: 0, off: 0, pays: [{ m: 'pix', v: 1 }] }))[0].error, /não recebe contas/);
  await m.hub.stop(false);
});
test('Wi-Fi com página de login não é internet', async () => {
  const m = await salao(), real = m.fetch;
  m.fetch = async () => new Response('<html>Entre na rede</html>', { status: 200, headers: { 'content-type': 'text/html' } });
  const r = await m.state(m.kds, 'tela');
  assert.ok(r.ok && r.local, 'responde com o salão guardado');
  assert.equal(m.hub.isOnline(), false);
  m.fetch = real;
  assert.ok(await m.hub.settle());
  await m.hub.stop(false);
});
test('Pix sem internet é igual ao da loja', () => {
  assert.equal(Hub.pixCode({ key: 'chapa@example.com', name: 'Chapa & Brasa', city: 'Itapema', value: 37.9, id: 'MESA12' }), '00020126390014br.gov.bcb.pix0117chapa@example.com520400005303986540537.905802BR5913CHAPA   BRASA6007ITAPEMA62100506MESA1263049763');
});
test('as regras do salão são as mesmas da loja', (t) => {
  const site = [process.env.SITE, path.join(__dirname, '../../feliz-cristais-site'), path.join(__dirname, '../../htdocs/feliz-cristais')].filter(Boolean).map((d) => path.join(d, 'assets/js/mesa-core.js')).find((f) => fs.existsSync(f));
  if (!site) return t.skip('a pasta da loja não está neste computador');
  const text = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
  assert.ok(text(path.join(__dirname, '../shared/mesa-core.js')) === text(site), 'copie assets/js/mesa-core.js da loja para shared/mesa-core.js');
});
