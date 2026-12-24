'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const B = require('../src/backup');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'copia-'));
function loja(o = {}) {
  const s = { hits: [], photo: Buffer.from('FOTO'.repeat(500)), rows: 2300, ...o };
  s.fetch = async (u) => {
    const url = new URL(u), t = url.searchParams.get('t'), de = +url.searchParams.get('de') || 0, say = (d, c = 200) => new Response(JSON.stringify(d), { status: c });
    s.hits.push(url.pathname + url.search);
    if (s.drop && s.hits.length > s.drop) throw new TypeError('sem rede');
    if (!url.pathname.endsWith('gestor.php')) return s.lost === url.pathname ? new Response('', { status: 404 }) : new Response(s.photo);
    if (!t) return say({ ok: true, store: 'Pão & Cia', site: 'https://x', made: '2026-12-24T03:00:00-03:00', schema: 70, tables: ['products', 'orders', 'fiscal_docs'], files: [['uploads/a b.webp', 2000, 1], ['uploads/x/c.png', 2000, 2]] });
    if (t === 'products') { const r = Array.from({ length: Math.min(1000, s.rows - de) }, (_, i) => ({ id: de + i + 1, name: `Pão "${de + i}"; com\nlinha`, price: '=1+1' })); return say({ ok: true, rows: r, next: r.length < 1000 ? null : de + 1000 }); }
    if (t === 'fiscal_docs') return say({ ok: true, rows: [{ id: 1, chave: '4226', xml: '<NFe>ç</NFe>' }], next: null });
    return say({ ok: true, rows: [], next: null });
  };
  return s;
}
test('faz, confere, abre com a senha e repete sem baixar as fotos de novo', async () => {
  const dir = tmp(), key = await B.newKey('minha senha ção'), s = loja(), o = { dir, key, base: 'https://x', fetch: s.fetch };
  const r = await B.run({ ...o, day: '2026-12-23' });
  assert.deepEqual([r.rows, r.files, r.missing, r.checked], [2301, 2, 0, true]);
  for (const f of [B.list(dir)[0].file, ...fs.readdirSync(path.join(dir, 'arquivos')).map((x) => path.join(dir, 'arquivos', x))]) assert.ok(!/FOTO|P.o &|NFe/.test(fs.readFileSync(f, 'latin1').slice(300)), 'nada legível');
  const n = s.hits.filter((h) => /uploads/.test(h)).length;
  await B.run({ ...o, day: '2026-12-24' });
  assert.equal(s.hits.filter((h) => /uploads/.test(h)).length, n);
  await assert.rejects(B.check(B.list(dir)[0].file, { pass: 'errada' }), /senha não abre/);
  const to = tmp(), x = await B.extract(B.list(dir)[0].file, { pass: 'minha senha ção' }, to);
  assert.deepEqual([x.store, x.rows, x.files, x.lost, x.xml], ['Pão & Cia', 2301, 2, 0, 1]);
  assert.match(fs.readFileSync(path.join(x.dir, 'planilhas', 'produtos.csv'), 'utf8'), /^\ufeffid;name;price\r\n1;"Pão ""0""; com\nlinha";'=1\+1\r\n/);
  assert.ok(fs.readFileSync(path.join(x.dir, 'fotos', 'a b.webp')).equals(s.photo));
  assert.equal(fs.readFileSync(path.join(x.dir, 'notas', '4226.xml'), 'utf8'), '<NFe>ç</NFe>');
  await assert.rejects(B.extract(B.list(dir)[0].file, { pass: 'minha senha ção' }, to), /já existe/);
});
test('cópia cortada ou alterada é descoberta', async () => {
  const dir = tmp(), key = await B.newKey('abc'), s = loja({ rows: 50 });
  await B.run({ dir, key, base: 'https://x', fetch: s.fetch });
  const f = B.list(dir)[0].file, d = fs.readFileSync(f);
  fs.writeFileSync(f, d.subarray(0, d.length - 40));
  await assert.rejects(B.check(f, key));
  const e = Buffer.from(d); e[d.length - 60] ^= 1;
  fs.writeFileSync(f, e);
  await assert.rejects(B.check(f, key));
});
test('internet cai no meio: a cópia de ontem continua inteira e não fica arquivo pela metade', async () => {
  const dir = tmp(), key = await B.newKey('abc'), s = loja();
  await B.run({ dir, key, base: 'https://x', fetch: s.fetch, day: '2026-12-23' });
  s.drop = s.hits.length + 2;
  await assert.rejects(B.run({ dir, key, base: 'https://x', fetch: s.fetch, day: '2026-12-24' }), /internet caiu/);
  assert.deepEqual(B.list(dir).map((x) => x.day), ['2026-12-23']);
  assert.equal(fs.readdirSync(dir).length, 2);
  await B.check(B.list(dir)[0].file, key);
});
test('foto que falhou não impede a cópia, pasta sumida avisa', async () => {
  const dir = tmp(), key = await B.newKey('abc'), s = loja({ rows: 3, lost: '/uploads/x/c.png' });
  assert.equal((await B.run({ dir, key, base: 'https://x', fetch: s.fetch })).missing, 1);
  await assert.rejects(B.run({ dir: dir + '/nao', key, base: 'https://x', fetch: s.fetch }), /pendrive/);
});
test('ficam 7 diárias e 4 semanais', () => {
  const all = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2026, 11, 24 - i, 12)).toISOString().slice(0, 10)), k = B.keepList(all);
  assert.equal(k.length, 11);
  assert.deepEqual(k.slice(0, 8), [...all.slice(0, 7), '2026-12-13']);
  assert.deepEqual(k.slice(8), ['2026-12-06', '2026-11-29', '2026-11-22']);
  assert.deepEqual(B.keepList(k), k, 'rodar de novo não muda');
});
