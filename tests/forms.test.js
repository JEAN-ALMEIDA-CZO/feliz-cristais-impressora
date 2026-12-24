'use strict';
const test = require('node:test');
const assert = require('node:assert');
const F = require('../src/forms');
const pg = (o = {}) => { const d = { name: 'Quartzo rosa', price: '10,00', stock: '5', active: true, cat: '2', notes: 'linha 1\nlinha & 2', ...o }; return `<!doctype html><title>Editar produto · Painel Loja</title><script>var x='<form><input name="nao">'</script>
<form method="post" action="?busca=1"><input name="q"></form>
<form method="post" id="f"><input type="hidden" name="_csrf" value="${'a'.repeat(64)}"><input type="hidden" name="op" value="save"><input type="hidden" name="id" value="7">
<div class="row"><label for="n">Nome <small>como aparece</small></label><input id="n" name="name" value="${d.name.replace(/"/g, '&quot;')}"></div><label>Preço <input name="price" value='${d.price}'></label>
<input name="stock" aria-label="Estoque" value="${d.stock}"><label><input type="checkbox" name="active" value="1"${d.active ? ' checked' : ''}><span>À venda</span></label>
<select name="cat" aria-label="Categoria"><option value="1">Pedras</option><option value="2"${d.cat === '2' ? ' selected' : ''}>Incensos</option><option value="3"${d.cat === '3' ? ' selected' : ''}>Velas</option></select>
<textarea name="notes" placeholder="Observação">${d.notes.replace(/&/g, '&amp;')}</textarea><input type="file" name="foto"><button>Salvar produto</button></form>`; };
const form = (h) => F.parse(h).find((f) => f.id === 'f');
const send = (o) => { const v = F.values(form(pg())); return { ...v, ...o }; };

test('lê os campos, os nomes e o botão', () => {
  const f = form(pg());
  assert.equal(F.parse(pg()).length, 2);
  assert.equal(f.say, 'Salvar produto');
  assert.deepEqual(F.values(f), { _csrf: ['a'.repeat(64)], op: ['save'], id: ['7'], name: ['Quartzo rosa'], price: ['10,00'], stock: ['5'], active: ['1'], cat: ['2'], notes: ['linha 1\nlinha & 2'] });
  assert.equal(f.fields.find((x) => x.name === 'name').label, 'Nome');
  assert.equal(f.fields.find((x) => x.name === 'price').label, 'Preço');
  assert.equal(F.title(pg()), 'Editar produto');
});
test('o que a pessoa mudou, com o nome da opção', () => {
  assert.deepEqual(F.changes(form(pg()), send({ cat: ['3'], active: undefined })).map((c) => [c.label, c.from, c.to]), [['À venda', 'Sim', 'Não'], ['Categoria', 'Incensos', 'Velas']]);
  assert.deepEqual(F.changes(form(pg()), send({ notes: ['linha 1\r\nlinha & 2'] })), []);
});
test('junta mudanças em campos diferentes', () => {
  const r = F.merge(form(pg()), form(pg({ stock: '3', active: false })), send({ price: ['12,00'] }));
  assert.deepEqual(r.conflicts, []);
  assert.deepEqual(r.set, { stock: ['3'], active: [] });
});
test('os dois mudaram o mesmo campo: conflito, e a escolha resolve', () => {
  const b = form(pg()), n = form(pg({ price: '11,00' })), m = send({ price: ['12,00'] }), r = F.merge(b, n, m);
  assert.deepEqual(r.conflicts.map((c) => [c.label, c.base, c.mine, c.now]), [['Preço', '10,00', '12,00', '11,00']]);
  assert.deepEqual(F.merge(b, n, m, { price: { pick: 'now', now: r.conflicts[0].raw } }).set, { price: ['11,00'] });
  assert.deepEqual(F.merge(b, n, m, { price: { pick: 'mine', now: r.conflicts[0].raw } }), { set: {}, conflicts: [], kept: [] });
  assert.equal(F.merge(b, form(pg({ price: '15,00' })), m, { price: { pick: 'mine', now: r.conflicts[0].raw } }).conflicts.length, 1, 'mudou de novo: pergunta de novo');
});
test('acha o formulário certo da página', () => {
  assert.equal(F.match(F.parse(pg()), send({})).id, 'f');
  assert.equal(F.match(F.parse(pg()), { ...send({}), id: ['8'] }), null);
  assert.equal(F.match(F.parse(pg()), { zzz: ['1'], op: ['outra'] }), null);
});
test('corpo de formulário vai e volta, com arquivo', () => {
  const u = F.readBody(Buffer.from('op=save&price=10%2C00&x%5B%5D=1&x%5B%5D=2'), 'application/x-www-form-urlencoded;charset=UTF-8');
  assert.deepEqual(F.bodyValues(u), { op: ['save'], price: ['10,00'], 'x[]': ['1', '2'] });
  assert.equal(F.writeBody(F.apply(u, { price: ['11,00'], 'x[]': ['3'] })).toString(), 'op=save&price=11%2C00&x%5B%5D=3');
  const bin = Buffer.from([0, 13, 10, 45, 45, 255]), raw = Buffer.concat([Buffer.from('--XX\r\nContent-Disposition: form-data; name="nome"\r\n\r\nPão\r\n--XX\r\nContent-Disposition: form-data; name="foto"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n'), bin, Buffer.from('\r\n--XX--\r\n')]), m = F.readBody(raw, 'multipart/form-data; boundary=XX');
  assert.deepEqual(F.bodyValues(m), { nome: ['Pão'] });
  assert.ok(F.writeBody(m).equals(raw));
  assert.ok(F.writeBody(F.apply(m, { nome: ['Bolo'] })).includes(bin));
});
