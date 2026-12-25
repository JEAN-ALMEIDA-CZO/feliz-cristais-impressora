/* Restaurante sem internet, do começo ao fim: o Gestor de verdade, um tablet, a cozinha e o celular do garçom em navegadores de verdade,
   e a internet da loja caindo no meio do atendimento.
   Uso: LOJA=http://127.0.0.1:8097 LOGIN=… SENHA=… xvfb-run -a node tests/e2e-restaurante.js [pasta das fotos]   (PW=playwright, ELECTRON=electron)
   Precisa de uma loja de teste com o pedido na mesa ligado, a mesa 12 livre e itens no cardápio. */
'use strict';
const { _electron, chromium } = require(process.env.PW || 'playwright');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const shots = process.argv[2], LOJA = new URL(process.env.LOJA || 'http://127.0.0.1:8097'), PORTA = 8791;
let bad = 0;
const ok = (c, t, x) => { console.log((c ? 'ok   ' : 'FALHOU ') + t + (c || x === undefined ? '' : ' ' + JSON.stringify(x).slice(0, 400))); if (!c) bad++; return c; };
const until = async (f, ms = 9000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await f()) return true; } catch (e) { /* ainda não */ } await new Promise((r) => setTimeout(r, 90)); } return false; };

function rede() {
  const m = { up: true, socks: new Set() };
  const srv = () => net.createServer((c) => { const u = net.connect(LOJA.port || 80, LOJA.hostname); for (const x of [c, u]) { m.socks.add(x); x.on('error', () => {}); x.on('close', () => { m.socks.delete(x); c.destroy(); u.destroy(); }); } c.pipe(u); u.pipe(c); });
  let s = srv();
  m.start = () => new Promise((r) => s.listen(m.port || 0, '127.0.0.1', () => { m.port = s.address().port; m.up = true; r(m); }));
  m.cut = () => new Promise((r) => { m.up = false; s.close(() => { s = srv(); r(); }); for (const x of m.socks) x.destroy(); });
  return m.start();
}

(async () => {
  const r = await rede(), site = `http://127.0.0.1:${r.port}`, hub = `http://127.0.0.1:${PORTA}`, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gr-')), errs = [];
  const app = await _electron.launch({ executablePath: process.env.ELECTRON, args: ['--no-sandbox', path.join(__dirname, '..')], env: { ...process.env, GESTOR_DADOS: dir, GESTOR_REDE: '127.0.0.1', GESTOR_PORTA: String(PORTA), NODE_ENV: 'test' } });
  let w, b;
  await until(() => (w = app.windows().find((x) => x.url().startsWith('file:'))));
  w.on('console', (m) => m.type() === 'error' && errs.push('gestor: ' + m.text()));
  w.on('pageerror', (e) => errs.push('gestor: ' + e));
  await w.waitForSelector('.view.on', { timeout: 9000 });
  const P = (code) => app.evaluate(({ webContents }, [c, s]) => { const x = webContents.getAllWebContents().find((y) => y.getURL().startsWith(s)); return x ? x.executeJavaScript(c, true) : null; }, [code, site]);
  const load = async (p) => { await app.evaluate(({ webContents }, [u, s]) => webContents.getAllWebContents().find((y) => y.getURL().startsWith(s)).loadURL(u).catch(() => {}), [site + p, site]); await new Promise((x) => setTimeout(x, 250)); };
  const S = () => w.evaluate(() => window.acendia.get());
  const says = (t, ms = 9000) => w.getByText(t, { exact: false }).first().waitFor({ timeout: ms }).then(() => true, () => false);
  const view = (v) => w.evaluate((x) => window.acendia.show({ v: x }), v);
  const foto = async (n, p = w) => { if (!shots) return; await p.waitForTimeout(600); await p.screenshot({ path: path.join(shots, `gr-${n}.png`) }); };
  try {
    await w.fill('[name=site]', site);
    await w.locator('[data-enterf] .btn').click();
    await until(() => P(`!!document.querySelector('[name=password]')`));
    await P(`(()=>{document.querySelector('[name=email]').value=${JSON.stringify(process.env.LOGIN)};document.querySelector('[name=password]').value=${JSON.stringify(process.env.SENHA)};document.querySelector('[name=password]').form.requestSubmit();return 1})()`);
    ok(await until(async () => (await S()).hub.can === 2, 15000), 'entrou no painel e o Gestor viu o módulo do restaurante');
    await view('mesas');
    ok(await says('O restaurante continua quando a internet cai'), 'tela do restaurante');
    await foto('1-desligado');
    await w.locator('[data-do=hubOn]').click();
    ok(await says('Agora, abra nos aparelhos'), 'ligou com um toque e mostra o endereço', (await S()).hub);
    await foto('2-ligado');

    // aparelhos: código do painel, digitado no próprio aparelho
    const code = async (f) => (await P(`fetch('/dashboard/mesas',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(Object.assign({_csrf:(document.querySelector('[name=_csrf]')||{}).value||document.querySelector('meta[name=csrf]').content,op:'ligar'},${JSON.stringify(f)}))}).then(r=>r.json())`));
    await load('/dashboard/mesas?aba=telas');
    await until(() => P(`!!document.querySelector('[data-mesa]')`));
    const m12 = await P(`[...document.querySelectorAll('[data-mesa]')].filter(b=>/12/.test(b.textContent)).map(b=>b.dataset.mesa)[0]`);
    b = await chromium.launch();
    const open = async (n, vp, more = {}) => { const c = await b.newContext({ viewport: vp, ...more }), p = await c.newPage(); p.on('pageerror', (e) => errs.push(n + ': ' + e)); p.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_|when fetching the script/.test(m.text()) && errs.push(n + ': ' + m.text())); return p; };
    const tab = await open('tablet', { width: 1180, height: 820 }, { hasTouch: true }), kds = await open('cozinha', { width: 1366, height: 768 }), gar = await open('garçom', { width: 390, height: 844 }, { hasTouch: true, isMobile: true });
    const pair = async (p, f) => { const c = await code(f); if (!c || !c.code) throw new Error('sem código ' + JSON.stringify(c)); await p.goto(hub); await p.locator('.keys').waitFor({ timeout: 9000 }); for (const x of c.code.replace(/\D/g, '')) await p.locator(`.keys [data-k="${x}"]`).click(); return c; };
    const c1 = await pair(tab, { kind: 'mesa', mesa: m12 });
    ok(c1.site === `127.0.0.1:${PORTA}`, 'o painel já manda abrir pelo endereço deste computador', c1);
    ok(await until(() => tab.evaluate(() => !!document.querySelector('#attract .att, .cat'))), 'tablet abre o cardápio pelo computador');
    await pair(kds, { kind: 'tela', station: '*' });
    ok(await until(() => kds.evaluate(() => /cozinha/.test(location.pathname) && !!document.querySelector('#kd > *'))), 'cozinha abre pelo computador');
    await pair(gar, { kind: 'garcom', nome: 'Rafa' });
    ok(await until(() => gar.evaluate(() => /salao/.test(location.pathname) && !document.querySelector('.sl-wait'))), 'celular do garçom abre pelo computador');
    await load('/dashboard/salao');
    await until(() => P(`!document.querySelector('.sl-wait')`));
    await new Promise((x) => setTimeout(x, 1500));
    await view('mesas');
    ok(await until(async () => (await S()).hub.near === 3, 12000), 'os três aparelhos aparecem ligados', (await S()).hub.devs);
    await foto('3-aparelhos');

    // a internet cai
    await r.cut();
    ok(await until(async () => !(await S()).hub.online, 12000), 'percebe a queda');
    ok(await says('Sem internet, o salão continua'), 'avisa que o salão continua');
    if (await tab.locator('#attract [data-a=enter]').count()) await tab.locator('#attract [data-a=enter]').first().click();
    await tab.waitForTimeout(600);
    const add = async (name) => { await tab.locator('.it', { hasText: name }).first().click(); await tab.locator('dialog #put').waitFor(); for (const g of await tab.locator('dialog .og').all()) if (await g.locator('.rq').count()) await g.locator('button').first().click(); await tab.locator('dialog #put').click(); await tab.waitForTimeout(450); };
    await add('Hambúrguer duplo');
    await add('Refrigerante');
    await tab.locator('#side [data-a=send], .cartsh [data-a=send]').first().click();
    await tab.locator('dialog [data-p="2"]').click();
    ok(await until(() => tab.evaluate(() => /Hambúrguer/.test(document.getElementById('main').innerText) && document.querySelectorAll('.prog li').length >= 2)), 'tablet pede sem internet e vê o andamento');
    await foto('4-tablet', tab);
    ok(await until(() => kds.evaluate(() => /Mesa 12/.test(document.body.innerText) && /Hambúrguer/.test(document.body.innerText))), 'o pedido chega à cozinha sem internet');
    await foto('5-cozinha', kds);
    ok(await until(() => gar.evaluate(() => /12/.test(document.body.innerText))), 'garçom vê a mesa aberta');
    // cozinha: o refrigerante sai primeiro; garçom leva
    await kds.evaluate(() => { const S = JSON.parse(localStorage.getItem('mesa:tela:st')); const u = S.items.filter((i) => S.tabs.find((t) => t.k === i.k && t.n === 'Mesa 12')); window.__u = u.map((i) => [i.u, i.n]); });
    const items = await kds.evaluate(() => window.__u);
    const press = await kds.evaluate((n) => { const el = [...document.querySelectorAll('[data-u]')].find((x) => n.includes((x.dataset.u || '').split(' ')[0])); if (el) el.click(); return !!el; }, items.map((i) => i[0]));
    ok(press, 'cozinha toca no pedido');
    ok(await until(async () => (await S()).hub.wait >= 2), 'toques guardados neste computador', (await S()).hub);
    await foto('6-sem-internet');
    // o garçom recebe metade no Pix e manda o resto para o caixa, tudo sem internet
    await gar.locator('.pos-tabs [data-k=mapa]').click();
    await gar.locator('#sl-map .tb[aria-label^="Mesa 12,"]').click();
    await gar.locator('#sl-pn [data-a=bill]:visible').first().click();
    await gar.locator('#bl .seg button').nth(1).click();
    await gar.locator('#bl [data-a=pay]').click();
    ok(!await gar.locator('.pay [data-m=dinheiro]').count(), 'garçom não recebe dinheiro');
    await gar.locator('.py li').nth(0).locator('[data-m=pix]').click();
    await gar.locator('.py li').nth(1).locator('[data-m=caixa]').click();
    if (await gar.locator('[data-code=pix]').count()) await gar.fill('[data-code=pix]', 'E1');
    await foto('6a-garcom', gar);
    await gar.locator('.pay .go').click();
    const noCaixa = (s) => { const t = s.tabs.find((x) => x.n === 'Mesa 12' && !x.end); return !!t && !!t.cx && (t.pd || []).length === 1 && t.pd[0].m === 'pix'; };
    const agora = () => gar.evaluate(() => fetch('/mesa_api?op=estado&como=garcom', { headers: { 'X-Mesa': '1' } }).then((x) => x.text())), no12 = async () => { const d = JSON.parse(await agora()); return d.tabs ? d.tabs.filter((x) => x.n === 'Mesa 12').map((x) => ({ cx: x.cx, pd: x.pd })) : d; };
    ok(await until(async () => noCaixa(JSON.parse(await agora()))), 'a conta foi para o caixa com a parte já paga', await no12().catch((e) => e.message));
    ok(!(await gar.locator('.ks-toast.err, .ks-toast.bad').count()), 'sem recusa no celular do garçom');
    // o painel deste computador recebe a conta
    await view('panel');
    await load('/dashboard/salao');
    ok(await until(() => P(`!!document.querySelector('[aria-label^="Mesa 12, aberta"]')`), 12000), 'salão do painel mostra a mesa sem internet');
    await foto('6b-painel');

    // volta
    await r.start();
    ok(await until(async () => { const h = (await S()).hub; return h.online && !h.left; }, 25000), 'voltou: a loja recebeu tudo', (await S()).hub);
    ok(!(await S()).hub.refused.length, 'nada recusado', (await S()).hub.refused);
    ok(await until(async () => (await P(`fetch('/mesa_api?op=estado&como=equipe').then(r=>r.json()).then(s=>s.tabs.some(t=>t.n==='Mesa 12')&&s.items.filter(i=>/Hambúrguer duplo|Refrigerante/.test(i.n)&&s.tabs.find(t=>t.k===i.k&&t.n==='Mesa 12')).length)`)) >= 2, 15000), 'o pedido está na loja');
    ok(await P(`fetch('/mesa_api?op=estado&como=equipe').then(r=>r.json()).then(${noCaixa})`), 'e a parte recebida pelo garçom também');
    ok(await until(() => tab.evaluate(() => !document.querySelector('#net').innerText), 15000), 'tablet segue normal');
    await view('mesas');
    await foto('7-voltou');
    for (const [W, H] of [[1024, 700], [760, 900]]) { await app.evaluate(({ BrowserWindow }, [x, y]) => BrowserWindow.getAllWindows()[0].setContentSize(x, y), [W, H]); await foto(`8-${W}`); ok(await w.evaluate(() => { const v = document.querySelector('.view.on'); return v.scrollWidth <= v.clientWidth + 1; }), `sem rolagem de lado em ${W}`); }
    ok(!errs.length, 'sem erros de console', errs);
  } catch (e) { bad++; console.log('FALHOU', e.message.slice(0, 600)); await foto('erro').catch(() => {}); }
  if (b) await b.close();
  await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
  await r.cut();
  console.log(bad ? bad + ' falhas' : 'Tudo certo');
  process.exit(bad ? 1 : 0);
})();
