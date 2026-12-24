/* A fila inteira com a loja e a impressora de mentira: chega, imprime, conta; sem papel; sem internet; programa fechado no meio; número repetido */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criar } = require('./impressora');
const { Engine } = require('../shared/engine');
const { Spool } = require('../shared/spool');
const { cleanSite } = require('../shared/store-client');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await sleep(20); } return false; };
const doc = (t, o = {}) => ({ v: 1, kind: 'pedido', title: t, code: t, drawer: false, blocks: [{ t: 'text', v: t, b: 1, s: 3, a: 'c' }, { t: 'hr' }, { t: 'row', l: 'Total', r: 'R$ 10,00' }], ...o });
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fila-'));
/** Loja de mentira: segue as regras do print_api.php (reserva por estação, done, hold, drop). */
function loja() {
  const me = { jobs: [], calls: [], down: false };
  const srv = http.createServer((q, r) => {
    let b = '';
    q.on('data', (d) => { b += d; }).on('end', () => {
      if (me.down) { r.writeHead(503); return r.end('manutenção'); }
      if (q.headers['x-print-key'] !== 'k') { r.writeHead(401); return r.end('{"ok":false}'); }
      const d = JSON.parse(b);
      me.calls.push(d);
      for (const id of d.done || []) { const j = me.jobs.find((x) => x.id === id); if (j) j.st = 'impresso'; }
      for (const [id, w] of Object.entries(d.fail || {})) { const j = me.jobs.find((x) => x.id === +id); if (j) { j.st = 'erro'; j.why = w; } }
      const drop = Object.keys(d.hold || {}).map(Number).filter((id) => !me.jobs.some((x) => x.id === id && x.st === 'imprimindo'));
      for (const [id, w] of Object.entries(d.hold || {})) { const j = me.jobs.find((x) => x.id === +id); if (j) j.why = w; }
      const out = me.jobs.filter((x) => x.st === 'pendente' || x.resend).slice(0, d.max);
      out.forEach((x) => { x.st = 'imprimindo'; x.resend = false; });
      r.end(JSON.stringify({ ok: true, jobs: out.map((x) => ({ id: x.id, role: x.role || 'caixa', copies: 1, code: x.doc.code, doc: x.doc })), drop, every: 1 }));
    });
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => { me.site = 'http://127.0.0.1:' + srv.address().port; me.close = () => { srv.closeAllConnections(); srv.close(); }; me.put = (id, d, role) => me.jobs.push({ id, doc: d, role, st: 'pendente' }); ok(me); }));
}
function motor(l, printers, d = dir()) {
  const e = new Engine({ dir: d, app: 'impressao', version: '3.0.0', station: 'T', name: 'Teste', agent: 't', logo: async () => null, driver: async () => ({ confirmed: true }) });
  e.setup({ site: l.site, key: 'k', printers });
  e.start();
  return e;
}
const P = (i, id = 'a', roles = ['caixa']) => ({ id, name: 'Epson ' + id, kind: 'net', host: '127.0.0.1', port: i.port, profile: 'epson80', roles });
const said = (i) => i.papers.map((p) => p.items.find((x) => x.k === 'line').runs[0].t);

test('chega, imprime uma vez e conta para a loja', async () => {
  const l = await loja(), i = await criar();
  l.put(1, doc('A')); l.put(2, doc('B', { drawer: true }));
  const e = motor(l, [P(i)]);
  assert.ok(await until(() => l.jobs.every((j) => j.st === 'impresso')));
  assert.deepEqual(said(i), ['A', 'B']);
  assert.equal(i.pulses, 1);
  e.stop(); i.close(); l.close();
});

test('a loja manda de novo um número já impresso: não sai duas vezes', async () => {
  const l = await loja(), i = await criar();
  l.put(7, doc('Sete'));
  const e = motor(l, [P(i)]);
  await until(() => l.jobs[0].st === 'impresso');
  l.jobs[0].resend = true;
  await until(() => l.jobs[0].st === 'imprimindo');
  assert.ok(await until(() => l.jobs[0].st === 'impresso'));
  assert.equal(i.papers.length, 1);
  e.stop(); i.close(); l.close();
});

test('sem papel: segura, conta o motivo para a loja e sai quando o papel volta', async () => {
  const l = await loja(), i = await criar({ paper: false }), ev = [];
  l.put(3, doc('Três'));
  const e = motor(l, [P(i)]);
  e.on('stuck', (_p, m) => ev.push(m));
  assert.ok(await until(() => l.jobs[0].why === 'Acabou o papel.'));
  assert.equal(i.papers.length, 0);
  assert.deepEqual(ev, ['Acabou o papel.']);
  i.set({ paper: true });
  assert.ok(await until(() => l.jobs[0].st === 'impresso', 8000));
  assert.deepEqual(said(i), ['Três']);
  e.stop(); i.close(); l.close();
});

test('uma impressora parada não segura a outra', async () => {
  const l = await loja(), a = await criar({ cover: true }), b = await criar();
  l.put(1, doc('Caixa')); l.put(2, doc('Xis'), 'cozinha');
  const e = motor(l, [P(a, 'a'), P(b, 'b', ['cozinha'])]);
  assert.ok(await until(() => l.jobs[1].st === 'impresso'));
  assert.equal(l.jobs[0].st, 'imprimindo');
  assert.deepEqual(said(b), ['Xis']);
  e.stop(); a.close(); b.close(); l.close();
});

test('internet cai depois de receber: imprime e conta quando volta', async () => {
  const l = await loja(), i = await criar({ paper: false });
  l.put(4, doc('Quatro'));
  const e = motor(l, [P(i)]);
  await until(() => l.jobs[0].st === 'imprimindo');
  l.down = true;
  i.set({ paper: true });
  assert.ok(await until(() => i.papers.length === 1, 8000));
  assert.equal(l.jobs[0].st, 'imprimindo');
  l.down = false;
  assert.ok(await until(() => l.jobs[0].st === 'impresso', 9000));
  e.stop(); i.close(); l.close();
});

test('programa fechado no meio: ao abrir, reimprime avisando que pode ser repetido', async () => {
  const d = dir(), s = new Spool(d);
  s.add({ id: 9, doc: doc('Nove', { drawer: true }) });
  s.set(9, { st: 'sending' });
  const l = await loja(), i = await criar();
  l.jobs.push({ id: 9, doc: doc('Nove'), st: 'imprimindo' });
  const e = motor(l, [P(i)], d);
  assert.ok(await until(() => l.jobs[0].st === 'impresso'));
  assert.match(said(i)[0], /Reenvio/);
  assert.equal(i.pulses, 0, 'gaveta não abre na repetição');
  e.stop(); i.close(); l.close();
});

test('outro computador assumiu: larga o cupom', async () => {
  const l = await loja(), i = await criar({ paper: false });
  l.put(5, doc('Cinco'));
  const e = motor(l, [P(i)]);
  await until(() => l.jobs[0].st === 'imprimindo' && e.spool.waiting().length === 1);
  l.jobs[0].st = 'impresso';
  assert.ok(await until(() => e.spool.waiting().length === 0));
  e.stop(); i.close(); l.close();
});

test('chave trocada na loja: avisa e não fica insistindo', async () => {
  const l = await loja(), i = await criar(), e = new Engine({ dir: dir(), app: 'impressao', version: '3', station: 'T', name: 'T', agent: 't', logo: async () => null });
  e.setup({ site: l.site, key: 'errada', printers: [P(i)] });
  e.start();
  assert.ok(await until(() => e.net.code === 'key'));
  e.stop(); i.close(); l.close();
});

test('arquivo da fila estragado não derruba o programa', () => {
  const d = dir();
  fs.writeFileSync(path.join(d, 'fila.json'), '{"quebrado');
  assert.equal(new Spool(d).waiting().length, 0);
});

test('endereço da loja digitado de vários jeitos', () => {
  for (const [a, b] of [['loja.acendia.com.br', 'https://loja.acendia.com.br'], [' HTTPS://loja.com/dashboard/orders ', 'HTTPS://loja.com'], ['http://loja.com.br/admin/', 'https://loja.com.br'], ['127.0.0.1:8099', 'http://127.0.0.1:8099'], ['localhost/feliz-cristais', 'http://localhost/feliz-cristais'], ['loja', ''], ['', '']]) assert.equal(cleanSite(a), b);
});
