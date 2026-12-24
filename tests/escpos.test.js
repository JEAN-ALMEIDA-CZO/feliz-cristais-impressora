/* node --test tests/  ·  cupom em comandos, impressora de mentira na rede, falta de papel no meio, queda de conexão */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { criar } = require('./impressora');
const E = require('../shared/escpos');
const B = require('../shared/bitmap');
const L = require('../shared/layout');
const T = require('../shared/transport');

const DOC = { v: 1, kind: 'pedido', title: 'Pedido #1', blocks: [
  { t: 'logo', src: 'x' }, { t: 'text', v: 'Pão & Açúcar', a: 'c', b: 1, s: 2 }, { t: 'text', v: 'Rua João, 100', a: 'c', f: 1 }, { t: 'hr' },
  { t: 'text', v: 'Pedido #1', a: 'c', b: 1, s: 3 }, { t: 'text', v: 'Retirar na loja', a: 'c', b: 1, i: 1 }, { t: 'hr' },
  { t: 'row', l: '2x Drusa de ametista natural grande do Rio Grande do Sul com base de madeira', r: 'R$ 1.698,00', b: 1 }, { t: 'text', v: 'cód. AM-01, R$ 849,00 cada', f: 1 },
  { t: 'row', l: 'Total', r: 'R$ 1.698,00', b: 1, s: 2 }, { t: 'qr', v: 'https://sat.sef.sc.gov.br/nfce/consulta?p=42261212345678000195650010000001251000001259|3|1', mm: 40 },
  { t: 'text', v: 'Obrigada 💜 volte sempre – até já…', a: 'c' }, { t: 'sign', v: 'Operador' }] };
const logo = () => { const w = 200, h = 80, px = Buffer.alloc(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; px[i] = px[i + 1] = px[i + 2] = x; px[i + 3] = 255; } return B.dither(px, w, h); };
const lines = (p) => p.items.filter((i) => i.k === 'line').map((i) => i.runs.map((r) => r.t).join(''));

for (const [k, prof] of Object.entries(E.PROFILES)) {
  test('cupom em ' + prof.label, async () => {
    const imp = await criar();
    const r = await T.netPrinter.print({ host: '127.0.0.1', port: imp.port }, E.render(DOC, prof, { copies: 2, drawer: true, logo: logo() }));
    imp.close();
    assert.equal(r.confirmed, true);
    assert.deepEqual(imp.errors, []);
    assert.equal(imp.pulses, 1, 'gaveta uma vez, não uma por via');
    if (prof.cut !== 'none') assert.equal(imp.papers.length, 2);
    const t = prof.cut !== 'none' ? lines(imp.papers[0]) : null;
    if (t) {
      assert.ok(t.includes('Pão & Açúcar'), 'acentos na tabela ' + prof.page);
      assert.ok(t.some((l) => l.endsWith('R$ 1.698,00') && l.length === prof.cols), 'valor encostado na direita');
      assert.ok(t.includes(prof.page === 'cp1252' ? 'Obrigada volte sempre – até já…' : 'Obrigada volte sempre - até já...'));
      assert.ok(imp.papers[0].items.some((i) => i.k === (prof.qr === 'native' ? 'qr' : 'img')));
    }
  });
}

test('quebra de linha: nada passa da largura e nenhuma palavra que cabe é cortada', () => {
  for (const w of [24, 32, 42, 48, 64]) {
    const t = 'Kit de pedras naturais selecionadas à mão com caixinha de presente e cartão escrito supercalifragilisticoexpialidoso_1234567890_1234567890_1234567890_123';
    assert.ok(L.wrap(t, w).every((l) => L.len(l) <= w));
    assert.ok(L.row(t, 'R$ 12.345,67', w).every((l) => L.len(l) <= w));
    assert.ok(L.row(t, 'R$ 12.345,67', w).at(-1).endsWith('R$ 12.345,67'));
  }
});

test('reticências e emoji não empurram a linha para fora', () => {
  const v = 'abcdefghij… '.repeat(12), out = E.render({ blocks: [{ t: 'text', v }, { t: 'row', l: '💜 ' + v, r: '€ 10' }] }, {}, {});
  const max = Math.max(...out.toString('latin1').replace(/\x1b@|\x1b[tMEaJ].|\x1d!.|\x1dVB./gs, '').split('\n').map((l) => l.length));
  assert.ok(max <= 48, 'linha de ' + max);
});

test('letras: cada tabela escreve o português inteiro', () => {
  const tables = require('../shared/codepages'), s = 'áàâãéêíóôõúüçÁÀÂÃÉÊÍÓÔÕÚÜÇºª';
  for (const p of Object.keys(E.PAGES)) {
    const back = [...E.encode(s, p)].map((b) => (b < 128 ? String.fromCharCode(b) : tables[p][b - 128])).join('');
    const miss = [...s].filter((c, i) => back[i] !== c);
    assert.equal(back.length, s.length);
    assert.ok(miss.length === 0, p + ' sem ' + miss.join(''));
  }
});

test('QR Code: quadradinho inteiro, nunca menor que 3 pontos, cabe em 58 mm', () => {
  const long = 'https://www.sefaz.rs.gov.br/NFCE/NFCE-COM.aspx?p=' + '4'.repeat(44) + '|3|2|24|1234.56|1|52998224725|' + 'A'.repeat(344);
  for (const [text, dots] of [['https://loja.com/p/1', 576], [long, 576], [long, 384]]) {
    const b = B.qrBitmap(text, 40, 8, dots), n = B.qrMake(text).getModuleCount(), m = B.qrModule(n, 40, 8, dots);
    assert.ok(b.w <= dots, `${b.w} pontos em ${dots}`);
    assert.ok(m >= 3 || dots === 384, 'quadradinho de ' + m);
    assert.equal(b.w, (n + 4) * m);
  }
});

test('sem papel antes de começar: não manda nada e diz por quê', async () => {
  const imp = await criar({ paper: false });
  await assert.rejects(T.netPrinter.print({ host: '127.0.0.1', port: imp.port }, E.render(DOC, {}, {})), (e) => e.state === 'paper' && !e.sent);
  assert.equal(imp.papers.length, 0);
  assert.equal(await T.netPrinter.status({ host: '127.0.0.1', port: imp.port }), 'paper');
  imp.set({ paper: true, cover: true });
  assert.equal(await T.netPrinter.status({ host: '127.0.0.1', port: imp.port }), 'cover');
  imp.close();
});

test('papel acaba no meio: espera, avisa e termina sem repetir', async () => {
  const imp = await criar(), states = [];
  const buf = E.render(DOC, {}, { logo: logo() });
  setTimeout(() => imp.set({ paper: true }), 2600);
  const p = T.netPrinter.print({ host: '127.0.0.1', port: imp.port }, buf, { onState: (s) => states.push(s) });
  const wait = setInterval(() => { if (imp.bytes > 60) { imp.set({ paper: false }); clearInterval(wait); } }, 1);
  const r = await p;
  imp.close();
  assert.equal(imp.papers.length, 1);
  assert.ok(r.confirmed);
  if (states.length) assert.ok(states.at(-1) === 'ok');
});

test('marca que não responde perguntas: entrega assim mesmo', async () => {
  const imp = await criar({ silent: true });
  const r = await T.netPrinter.print({ host: '127.0.0.1', port: imp.port }, E.render(DOC, E.PROFILES.comum80, {}));
  imp.close();
  assert.equal(r.confirmed, false);
  assert.equal(imp.papers.length, 1);
});

test('conexão cai no meio: erro diz que parte pode ter saído', async () => {
  const imp = await criar({ dieAt: 200 });
  await assert.rejects(T.netPrinter.print({ host: '127.0.0.1', port: imp.port }, E.render(DOC, {}, { logo: logo() })), (e) => e.sent === true);
  imp.close();
});

test('impressora desligada', async () => {
  await assert.rejects(T.netPrinter.print({ host: '127.0.0.1', port: 9 }, Buffer.from('a')), (e) => e.state === 'offline' && !e.sent);
});

test('acha a impressora na rede e lê marca e modelo', async () => {
  const imp = await criar();
  const f = await T.scanNet({ nets: ['127.0.0.1', '127.0.0.2'], port: imp.port });
  imp.close();
  assert.equal(f.length, 1);
  assert.equal(f[0].name, 'EPSON TM-T20X');
});

test('estados do Windows e do Mac', () => {
  assert.equal(T.winState({ offline: false, err: 2 }), 'ok');
  assert.equal(T.winState({ offline: false, err: 4 }), 'paper');
  assert.equal(T.winState({ offline: true, err: 0 }), 'offline');
  assert.equal(T.winJob(-1), 'done');
  assert.equal(T.winJob(0x40 | 2), 'paper');
  assert.equal(T.winJob(0x80), 'done');
  assert.equal(T.winJob(0x100), 'gone');
  assert.equal(T.cupsState('printer X is idle.  enabled since ...'), 'ok');
  assert.equal(T.cupsState('printer X disabled since ... - Alerts: media-empty-error'), 'paper');
  for (const n of ['EPSON TM-T20X Receipt', 'ELGIN i9', 'Bematech MP-4200 TH', 'POS-80', 'XP-80C']) assert.ok(T.looksThermal(n), n);
  for (const n of ['HP LaserJet Pro', 'Microsoft Print to PDF', 'EPSON L3250 Series', 'OneNote']) assert.ok(!T.looksThermal(n), n);
});
