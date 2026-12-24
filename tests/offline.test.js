/* A fila do Gestor com uma loja de mentira que segue as regras de includes/gestor.php */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Vault } = require('../src/vault');
const { create } = require('../src/offline');
const B = 'https://loja.test', E = B + '/dashboard/crud?e=products&id=7';
const safe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from('X' + s), decryptString: (b) => b.toString().slice(1) };
const enc = (o) => Buffer.from(new URLSearchParams(o).toString());

function mundo(dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gestor-'))) {
  const m = { up: true, db: { price: '10,00', stock: '5' }, csrf: 'a'.repeat(64), user: { id: 1, name: 'Ana' }, refs: new Map(), posts: [], events: [], refuse: '', cut: false, dir };
  const html = () => `<title>Editar produto · Painel</title><form method="post"><input type="hidden" name="_csrf" value="${m.csrf}"><input type="hidden" name="op" value="save"><input type="hidden" name="id" value="7"><label>Preço <input name="price" value="${m.db.price}"></label><label>Estoque <input name="stock" value="${m.db.stock}"></label><button>Salvar</button></form>`;
  const say = (d, c = 200) => new Response(JSON.stringify(d), { status: c, headers: { 'content-type': 'application/json' } });
  m.fetch = async (u, o = {}) => {
    if (!m.up) throw new TypeError('sem rede');
    const url = new URL(u), op = url.searchParams.get('op');
    if (url.pathname.endsWith('gestor.php')) {
      if (op === 'marca') return say({ ok: true });
      if (!m.user) return say({ ok: false, login: true }, 401);
      if (op === 'sessao') return say({ ok: true, user: m.user, csrf: m.csrf });
      if (op === 'telas') return say({ ok: true, pages: [[E, 'Produto']] });
      if (op === 'dados') return say({ ok: true, v: 'v1', data: { produtos: [{ id: 7, n: 'Quartzo', c: 'Q7', g: 'Pedras', v: 10, p: null, q: 5, on: 1 }] } });
    }
    if (o.method === 'POST') {
      const ref = o.headers['X-Gestor-Ref'], d = new URLSearchParams(o.body.toString());
      if (m.refs.has(ref)) return say({ ok: true, dup: true });
      if (d.get('_csrf') !== m.csrf) return say({ ok: false, refused: true, error: 'sessão expirou' });
      if (m.refuse) return say({ ok: false, refused: true, error: m.refuse });
      m.posts.push(Object.fromEntries(d)); m.refs.set(ref, 1); m.db.price = d.get('price'); m.db.stock = d.get('stock');
      if (m.cut) { m.cut = false; m.up = false; throw new TypeError('caiu antes da resposta'); }
      return say({ ok: true });
    }
    return new Response(html(), { status: 200, headers: { 'content-type': 'text/html' } });
  };
  m.open = () => { m.g = create({ vault: new Vault(dir, safe), base: () => B, fetch: (...a) => m.fetch(...a), handle: (f) => { m.answer = f; }, brand: () => ({ store: 'Loja', color: '#224466' }), on: (e, d) => m.events.push([e, d]) }); return m.g; };
  /** A pessoa salva o formulário na tela guardada */
  m.save = (o, h = {}) => m.answer(new Request(E, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html', 'x-ref': '1', ...h }, body: enc({ _csrf: m.csrf, op: 'save', id: '7', price: '10,00', stock: '5', ...o }) }));
  return m;
}
const wait = async (f, ms = 3000) => { const t = Date.now() + ms; while (Date.now() < t) { if (f()) return true; await new Promise((r) => setTimeout(r, 15)); } return false; };
/** Request não deixa pôr referer: a fila usa o próprio endereço, que aqui é a página do formulário */
async function pronto() { const m = mundo(), g = m.open(); await g.refresh(); m.up = false; await g.check(); assert.equal(g.isOnline(), false); return [m, g]; }

test('guarda telas e cadastros, tudo trancado', async () => {
  const [m, g] = await pronto();
  const r = await m.answer(new Request(E));
  assert.match(await r.text(), /value="10,00"/);
  assert.equal(g.info().counts.produtos, 1);
  for (const f of fs.readdirSync(m.dir)) assert.ok(!/Quartzo|10,00/.test(fs.readFileSync(path.join(m.dir, f), 'latin1')), f);
  g.close();
});
test('salva sem internet, mostra o que mudou e envia uma vez quando volta', async () => {
  const [m, g] = await pronto();
  assert.equal((await m.save({ price: '12,00' })).status, 303);
  assert.deepEqual(g.list()[0].what, [{ label: 'Preço', from: '10,00', to: '12,00' }]);
  assert.equal(g.list()[0].title, 'Editar produto');
  assert.deepEqual(g.edits(E)[0].price, ['12,00']);
  m.up = true; await g.check();
  assert.ok(await wait(() => g.pending() === 0));
  assert.equal(m.posts.length, 1);
  assert.equal(m.db.price, '12,00');
  g.close();
});
test('a internet cai antes da confirmação: reenvia com o mesmo número e não grava duas vezes', async () => {
  const [m, g] = await pronto();
  await m.save({ price: '13,00' });
  m.up = true; m.cut = true; await g.check();
  assert.ok(await wait(() => !g.isOnline()));
  assert.equal(g.pending(), 1);
  m.up = true; await g.check();
  assert.ok(await wait(() => g.pending() === 0));
  assert.equal(m.posts.length, 1);
  g.close();
});
test('fila sobrevive ao fechar o programa e à troca de sessão', async () => {
  const [m, g] = await pronto();
  await m.save({ price: '14,00' });
  g.close();
  m.csrf = 'b'.repeat(64);
  m.up = true;
  const g2 = m.open();
  assert.equal(g2.pending(), 1);
  await g2.sync();
  assert.equal(g2.pending(), 0);
  assert.equal(m.db.price, '14,00');
  g2.close();
});
test('mudaram campos diferentes: junta os dois', async () => {
  const [m, g] = await pronto();
  await m.save({ price: '15,00' });
  m.db.stock = '2';
  m.up = true; await g.check();
  assert.ok(await wait(() => g.pending() === 0));
  assert.deepEqual(m.db, { price: '15,00', stock: '2' });
  g.close();
});
test('mudaram o mesmo campo: para, mostra os dois valores e segue a escolha', async () => {
  for (const [pick, end] of [['mine', '16,00'], ['now', '11,00']]) {
    const [m, g] = await pronto();
    await m.save({ price: '16,00' });
    m.db.price = '11,00';
    m.up = true; await g.check();
    assert.ok(await wait(() => g.stuck() === 1));
    assert.equal(m.posts.length, 0);
    assert.deepEqual(g.list()[0].conflicts, [{ name: 'price', label: 'Preço', base: '10,00', mine: '16,00', now: '11,00' }]);
    g.resolve(g.list()[0].id, { price: pick });
    assert.ok(await wait(() => g.pending() === 0));
    assert.equal(m.db.price, end);
    g.close();
  }
});
test('a loja recusa: fica na lista com o motivo e segura a próxima da mesma tela', async () => {
  const [m, g] = await pronto();
  await m.save({ price: 'abc' }); await m.save({ price: '18,00' });
  m.refuse = 'Preço inválido.';
  m.up = true; await g.check();
  assert.ok(await wait(() => g.stuck() === 1));
  assert.deepEqual(g.list().map((i) => [i.st, i.error]), [['refused', 'Preço inválido.'], ['wait', '']]);
  m.refuse = '';
  g.discard(g.list()[0].id);
  assert.ok(await wait(() => g.pending() === 0));
  assert.equal(m.db.price, '18,00');
  g.close();
});
test('sem login ou com outra pessoa: espera', async () => {
  const [m, g] = await pronto();
  await m.save({ price: '19,00' });
  m.user = null; m.up = true; await g.check();
  assert.ok(await wait(() => g.needLogin()));
  assert.equal(g.pending(), 1);
  m.user = { id: 2, name: 'Bia' };
  await g.sync();
  assert.deepEqual([g.list()[0].st, g.list()[0].error], ['other', 'Feito por Ana.']);
  g.retry(g.list()[0].id);
  assert.ok(await wait(() => g.pending() === 0));
  g.close();
});
test('nota, pagamento e login não entram na fila; o PDV cuida da fila dele', async () => {
  const [m, g] = await pronto();
  const post = (p, h = {}) => m.answer(new Request(B + p, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...h }, body: 'op=x' }));
  assert.match(await (await post('/dashboard/notas', { accept: 'text/html' })).text(), /só funciona com internet/);
  assert.equal((await post('/dashboard/ai_api')).status, 503);
  assert.equal((await post('/dashboard/balcao?op=offline')).type, 'error');
  assert.equal((await post('/dashboard/crm_api')).status, 202);
  assert.equal(g.pending(), 1);
  g.close();
});
test('consulta os cadastros guardados', async () => {
  const [m, g] = await pronto();
  assert.match(await (await m.answer(new Request(B + '/__gestor/produtos?q=quartzo q7'))).text(), /Quartzo[\s\S]*R\$ 10,00/);
  assert.match(await (await m.answer(new Request(B + '/__gestor/produtos?q=zzz'))).text(), /Nada encontrado/);
  assert.match(await (await m.answer(new Request(B + '/dashboard/estoque', { headers: { accept: 'text/html' } }))).text(), /não está guardada[\s\S]*__gestor\/produtos" aria-current/);
  g.close();
});
