/* Acendia Impressão aberto de verdade, com loja e impressora de mentira.
   Uso: xvfb-run -a node tests/e2e-impressao.js [pasta das fotos]   (PW=caminho do playwright, ELECTRON=caminho do electron) */
'use strict';
const { _electron } = require(process.env.PW || 'playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criar } = require('./impressora');
const loja = require('./loja');
const shots = process.argv[2];
let bad = 0;
const ok = (c, t) => { console.log((c ? 'ok   ' : 'FALHOU ') + t); if (!c) bad++; };
const until = async (f, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await new Promise((r) => setTimeout(r, 60)); } return false; };
const doc = (t, kind, blocks, o = {}) => ({ v: 1, kind, title: t, code: t, drawer: false, blocks: [{ t: 'text', v: 'Cantina da Praça', a: 'c', b: 1, s: 2 }, { t: 'hr' }, { t: 'text', v: t, a: 'c', b: 1, s: 3 }, { t: 'hr' }, ...blocks], ...o });
const rows = [{ t: 'row', l: '2x Xis salada', r: 'R$ 58,00', b: 1 }, { t: 'row', l: '2x Coca-Cola lata', r: 'R$ 14,00', b: 1 }, { t: 'hr' }, { t: 'row', l: 'Total', r: 'R$ 72,00', b: 1, s: 2 }];

(async () => {
  const l = await loja(), i = await criar({ id: ['EPSON', 'TM-T20X'] }), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-')), errs = [];
  const open = async (args = []) => {
    const app = await _electron.launch({ executablePath: process.env.ELECTRON, args: ['--no-sandbox', path.join(__dirname, '..', 'impressao', 'main.js'), ...args], env: { ...process.env, ACENDIA_DADOS: dir, ACENDIA_REDE: '127.0.0.1', ACENDIA_PORTA: String(i.port) } });
    const w = await app.firstWindow();
    w.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    w.on('pageerror', (e) => errs.push(String(e)));
    await w.waitForSelector('.view.on', { timeout: 9000 });
    return [app, w];
  };
  let [app, w] = await open();
  const foto = async (n) => { if (shots) { await w.waitForTimeout(500); await w.screenshot({ path: path.join(shots, `ai-${n}.png`) }); } };
  const says = (t) => w.getByText(t, { exact: false }).first().waitFor({ timeout: 9000 }).then(() => true, () => false);

  // ligar por código
  await foto('1-codigo');
  await w.fill('[name=site]', l.site);
  await w.fill('[name=code]', '999999');
  ok(await says('Código errado ou vencido'), 'código errado avisa');
  await foto('2-errado');
  await w.fill('[name=code]', '');
  await w.fill('[name=code]', '123456');
  ok(await says('Ligue a impressora'), 'código certo liga e vai para a impressora');
  ok(!/"key":"k"/.test(fs.readFileSync(path.join(dir, 'config.json'), 'utf8')) || process.platform === 'linux', 'chave guardada trancada');
  ok(await says('EPSON TM-T20X'), 'acha a impressora na rede pelo nome');
  await foto('3-achou');
  await w.click('.found');
  ok(await says('Olhe o papel'), 'pede para conferir o papel');
  ok(await until(() => i.papers.length === 1), 'teste saiu no papel');
  await foto('4-teste');
  await w.click('[data-do=wrong]');
  ok(await says('Qual saiu certo'), 'folha de ajuste');
  ok(await until(() => i.papers.length === 2), 'folha de ajuste saiu no papel');
  await foto('5-ajuste');
  for (const [n, v] of [['accent', 2], ['width', 0], ['qr', 0]]) await w.check(`[name=${n}][value="${v}"]`, { force: true });
  await w.click('[data-sheet] .btn');
  ok(await until(() => i.papers.length === 3), 'testa de novo com o ajuste');
  await w.click('[data-do=good]');
  ok(await says('Pronta para imprimir'), 'início pronto');

  // cupons da loja
  l.put(1, doc('Pedido CP-0141', 'pedido', rows));
  l.put(2, doc('Mesa 7', 'cozinha', [{ t: 'text', v: '2x Xis salada', b: 1, s: 3 }]), 'cozinha');
  l.put(3, doc('NFC-e 88', 'nota', [...rows, { t: 'qr', v: 'https://sat.sef.sc.gov.br/nfce?p=1', mm: 40 }]));
  ok(await until(() => l.jobs.every((j) => j.st === 'impresso')), 'pedido, comanda e nota saíram');
  ok(await until(async () => (await w.locator('.job').count()) >= 5), 'cupons aparecem na lista');
  await foto('6-inicio');
  await w.click('.job >> nth=0');
  await w.waitForSelector('.see iframe');
  await foto('7-cupom');
  const before = i.papers.length;
  await w.click('[data-do=again]');
  ok(await until(() => i.papers.length === before + 1), 'imprimir de novo');

  // sem papel e a volta
  i.set({ paper: false });
  l.put(4, doc('Pedido CP-0142', 'pedido', rows));
  ok(await says('Acabou o papel'), 'avisa que acabou o papel');
  ok(await until(() => /papel/.test(l.jobs[3].why || '')), 'a loja fica sabendo');
  await foto('8-papel');
  i.set({ paper: true });
  ok(await until(() => l.jobs[3].st === 'impresso', 12000), 'papel voltou: sai sozinho');

  // pausar
  await w.click('[data-do=pause]');
  l.put(5, doc('Pedido CP-0143', 'pedido', rows));
  ok(await says('Impressão pausada'), 'pausada');
  await w.waitForTimeout(1500);
  ok(l.jobs[4].st === 'pendente', 'pausada não puxa cupom');
  await foto('9-pausa');
  await w.click('[data-do=play]');
  ok(await until(() => l.jobs[4].st === 'impresso'), 'voltou a imprimir');

  // impressoras e ajustes
  await w.click('[data-go=printers]');
  await w.locator('.pcard .chip:has-text("Cozinha") input').check({ force: true });
  await w.waitForTimeout(300);
  ok(JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8')).printers[0].roles.join() === 'caixa,cozinha', 'lugar guardado');
  await foto('10-impressoras');
  await w.click('[data-do=edit]');
  await foto('11-ajustar');
  const pulses = i.pulses;
  await w.click('[data-do=drawer]');
  ok(await until(() => i.pulses === pulses + 1), 'gaveta abre pelo programa');
  await w.click('.dlg [data-do=close]');
  await w.click('[data-go=options]');
  await foto('12-ajustes');

  // fechar e abrir: continua ligado, sem repetir
  const n = i.papers.length;
  await app.evaluate(({ app: a }) => a.quit()).catch(() => {});
  await app.close().catch(() => {});
  [app, w] = await open();
  ok(await until(async () => (await w.getAttribute('body', 'data-view')) === 'home'), 'abre direto no início');
  await w.waitForTimeout(1500);
  ok(i.papers.length === n, 'nada se repete ao abrir de novo');
  l.down = true;
  ok(await says('Sem conexão com a loja'), 'mostra que a loja caiu');
  await foto('13-sem-conexao');
  l.down = false;
  ok(await says('Pronta para imprimir'), 'e que voltou');
  if (shots) {
    for (const [x, y] of [[720, 540], [1500, 900]]) {
      await app.evaluate(({ BrowserWindow }, [a, b]) => BrowserWindow.getAllWindows()[0].setContentSize(a, b), [x, y]);
      for (const v of ['home', 'printers', 'options']) { await w.click(`[data-go=${v}]`); await foto(`t${x}-${v}`); }
    }
  }
  const wide = await w.evaluate(() => [...document.querySelectorAll('.view')].filter((v) => v.scrollWidth > v.clientWidth + 1).map((v) => v.dataset.v));
  ok(!wide.length, 'sem rolagem de lado ' + wide);

  // endereço do painel: só preenche, não liga sozinho
  l.code = '654321';
  await app.evaluate(({ app: a }, u) => a.emit('second-instance', {}, ['x', u]), `acendia-impressao://ligar?loja=${encodeURIComponent(l.site)}&codigo=654321`);
  ok(await says('Ligar este computador?'), 'botão do painel pede confirmação');
  ok(l.code === '654321', 'e não liga sozinho');
  await foto('14-link');
  ok(!errs.length, 'sem erro no console ' + errs.slice(0, 3).join(' | '));
  await app.evaluate(({ app: a }) => a.quit()).catch(() => {});
  await app.close().catch(() => {});
  i.close();
  l.close();
  console.log(bad ? `${bad} falha(s)` : 'Tudo certo');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('PAROU', e.message.slice(0, 600)); process.exit(2); });
