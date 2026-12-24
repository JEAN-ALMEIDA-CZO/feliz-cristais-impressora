/* Gestor da loja aberto de verdade contra uma loja de teste (servidor local do site), com a internet caindo de propósito.
   Uso: LOJA=http://127.0.0.1:8099 LOGIN=… SENHA=… xvfb-run -a node tests/e2e-gestor.js [pasta das fotos]   (PW=playwright, ELECTRON=electron)
   Mexe só na loja de teste: muda o preço de um produto e devolve no fim. */
'use strict';
const { _electron } = require(process.env.PW || 'playwright');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { criar } = require('./impressora');
const shots = process.argv[2], only = (process.env.SO || '').split(',').filter(Boolean), LOJA = new URL(process.env.LOJA || 'http://127.0.0.1:8099');
let bad = 0;
const ok = (c, t) => { console.log((c ? 'ok   ' : 'FALHOU ') + t); if (!c) bad++; return c; };
const until = async (f, ms = 9000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await f()) return true; } catch (e) { /* ainda não */ } await new Promise((r) => setTimeout(r, 80)); } return false; };

/** A internet: um caminho até a loja que pode ser cortado. */
function rede() {
  const m = { up: true, socks: new Set() };
  const srv = () => net.createServer((c) => { const u = net.connect(LOJA.port || 80, LOJA.hostname); for (const x of [c, u]) { m.socks.add(x); x.on('error', () => {}); x.on('close', () => { m.socks.delete(x); c.destroy(); u.destroy(); }); } c.pipe(u); u.pipe(c); });
  let s = srv();
  m.start = () => new Promise((r) => s.listen(m.port || 0, '127.0.0.1', () => { m.port = s.address().port; m.up = true; r(m); }));
  m.cut = () => new Promise((r) => { m.up = false; s.close(() => { s = srv(); r(); }); for (const x of m.socks) x.destroy(); });
  return m.start();
}

(async () => {
  const r = await rede(), site = `http://127.0.0.1:${r.port}`, i = await criar({}), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-')), usb = fs.mkdtempSync(path.join(os.tmpdir(), 'usb-')), out = fs.mkdtempSync(path.join(os.tmpdir(), 'aberta-')), errs = [];
  let app, w;
  const launch = async (d = dir) => {
    app = await _electron.launch({ executablePath: process.env.ELECTRON, args: ['--no-sandbox', path.join(__dirname, '..')], env: { ...process.env, GESTOR_DADOS: d, GESTOR_ABRIR: out, ACENDIA_REDE: '127.0.0.1', ACENDIA_PORTA: String(i.port), NODE_ENV: 'test' } });
    await until(() => (w = app.windows().find((x) => x.url().startsWith('file:'))));
    w.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    w.on('pageerror', (e) => errs.push(String(e)));
    await w.waitForSelector('.view.on', { timeout: 9000 });
  };
  /** O painel é uma segunda página dentro da mesma janela: conversa direto com ela pelo processo principal. */
  const P = (code) => app.evaluate(({ webContents }, [c, s]) => { const x = webContents.getAllWebContents().find((y) => y.getURL().startsWith(s)); return x ? x.executeJavaScript(c, true) : null; }, [code, site]);
  const purl = () => app.evaluate(({ webContents }, s) => (webContents.getAllWebContents().find((y) => y.getURL().startsWith(s)) || { getURL: () => '' }).getURL(), site);
  const load = async (p) => { await app.evaluate(({ webContents }, [u, s]) => webContents.getAllWebContents().find((y) => y.getURL().startsWith(s)).loadURL(u).catch(() => {}), [site + p, site]); await new Promise((x) => setTimeout(x, 250)); };
  const S = () => w.evaluate(() => window.acendia.get());
  const says = (t, ms = 9000) => w.getByText(t, { exact: false }).first().waitFor({ timeout: ms }).then(() => true, () => false);
  const view = (v) => w.evaluate((x) => window.acendia.show({ v: x }), v);
  const foto = async (n, tela = false) => { if (!shots) return; await w.waitForTimeout(550); if (tela) { const b = await app.evaluate(async ({ BrowserWindow, webContents }, s) => { const x = webContents.getAllWebContents().find((y) => y.getURL().startsWith(s)); const im = await x.capturePage(); return im.toPNG().toString('base64'); }, site); fs.writeFileSync(path.join(shots, `gl-${n}.png`), Buffer.from(b, 'base64')); } else await w.screenshot({ path: path.join(shots, `gl-${n}.png`) }); };
  const click = (sel) => w.locator(sel).first().click({ timeout: 6000 });
  const submit = `(()=>{const f=document.querySelector('[name=price],[name=price_value]').form;f.requestSubmit([...f.elements].find(x=>x.type==='submit'));return 1})()`;
  const price = () => P(`(document.querySelector('[name=price],[name=price_value]')||{}).value`);
  const setPrice = (v) => P(`(()=>{const e=document.querySelector('[name=price],[name=price_value]');e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('input',{bubbles:true}));return 1})()`);

  try {
    await launch();
    // entrar
    ok(await says('Traga a sua loja'), 'primeira vez pede o endereço da loja');
    await foto('1-entrar');
    await w.fill('[name=site]', 'nao existe');
    await click('[data-enterf] .btn');
    ok(await says('Confira o endereço'), 'endereço errado avisa');
    await w.fill('[name=site]', site + '/dashboard/x');
    await click('[data-enterf] .btn');
    ok(await until(async () => /\/login/.test(await purl())), 'endereço certo abre o login do painel');
    ok((await S()).store.length > 1 && (await S()).color[0] === '#', 'nome e cor da loja na barra');
    await until(() => P(`!!document.querySelector('[name=password]')`));
    await foto('2-login', true);
    await P(`(()=>{document.querySelector('[name=email]').value=${JSON.stringify(process.env.LOGIN)};document.querySelector('[name=password]').value=${JSON.stringify(process.env.SENHA)};const f=document.querySelector('[name=password]').form;f.requestSubmit();return 1})()`);
    ok(await until(async () => (await purl()) && !/\/login/.test(await purl())), 'entra no painel');
    ok(await until(async () => (await S()).data.counts.produtos > 0, 20000), 'guarda os cadastros depois do login');
    ok(await until(async () => (await S()).alerts !== null && !(await S()).login), 'avisos ligados');
    await foto('3-painel', true);
    await view('home');
    ok(await says('Loja e computador em dia'), 'início em dia');
    await foto('4-inicio');

    // sem internet
    const page = await P(`fetch('/dashboard/produtos?v=ativos').then(r=>r.text()).then(t=>new DOMParser().parseFromString(t,'text/html').querySelector('a[href*="a=form&id="]').getAttribute('href'))`);
    await view('panel');
    await load(page);
    ok(await until(async () => !!(await price())), 'abre o cadastro de um produto');
    const was = await price();
    await until(async () => (await S()).data.pages > 3);
    await new Promise((x) => setTimeout(x, 900));
    await setPrice('77,10');
    await r.cut(); // o aplicativo ainda não sabe
    await P(submit).catch(() => {});
    ok(await until(async () => (await S()).queue.length === 1 && !(await S()).online), 'caiu na hora de salvar: vai para a fila');
    ok((await S()).queue[0] && (await S()).queue[0].st === 'wait' && (await S()).queue[0].what.some((c) => c.to === '77,10'), 'fila mostra o que mudou');
    ok(await until(async () => (await price()) === '77,10'), 'a tela reabre com o valor novo');
    ok(await until(() => P(`[...document.querySelectorAll('link[rel=stylesheet]')].length>3&&[...document.querySelectorAll('link[rel=stylesheet]')].every(l=>l.sheet)&&getComputedStyle(document.body).fontFamily!=='Times New Roman'`), 5000), 'a tela guardada abre inteira, com estilo');
    await foto('5-painel-sem-internet', true);
    await load('/__gestor/produtos');
    ok(/Dados /.test(await P('document.body.innerText')) && (await P(`document.querySelectorAll('.i').length`)) > 5, 'consulta os produtos guardados');
    await foto('6-consulta', true);
    await load('/dashboard/notas-que-nao-existe');
    ok(/não está guardada/.test(await P('document.body.innerText')), 'tela não guardada explica e oferece os cadastros');
    await view('home');
    ok(await says('Sem internet, pode continuar'), 'início mostra sem internet');
    await foto('7-inicio-sem-internet');
    await view('queue');
    ok(await says('77,10'), 'lista do que falta enviar');
    await foto('8-fila');
    // fecha e abre sem internet
    await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
    await launch();
    ok(await until(async () => (await S()).queue.length === 1), 'a fila continua depois de fechar');
    ok(await until(async () => (await S()).booted && !(await S()).online), 'abre sem internet com a tela guardada');
    await r.start();
    ok(await until(async () => (await S()).online && !(await S()).queue.length, 16000), 'a internet volta e envia sozinho');
    await load(page);
    ok(await until(async () => (await price()) === '77,10'), 'a loja gravou');

    // os dois lados mudaram
    await new Promise((x) => setTimeout(x, 700));
    await r.cut();
    await app.evaluate(() => 0);
    await load(page);
    await until(async () => !(await S()).online);
    await until(async () => !!(await price()));
    await setPrice('80,00');
    await P(submit).catch(() => {});
    ok(await until(async () => (await S()).queue.length === 1), 'salva de novo sem internet');
    await outra(page, '65,00');
    await r.start();
    ok(await until(async () => (await S()).queue.some((q) => q.st === 'conflict'), 16000), 'a loja mudou o mesmo preço: espera a escolha');
    await view('queue');
    ok(await says('Está na loja agora') && await says('65,00'), 'mostra os dois valores');
    await foto('9-conflito');
    await w.locator('.duo input[value=mine]').first().check({ force: true });
    await click('[data-pick] .btn');
    ok(await until(async () => !(await S()).queue.length), 'escolhido, envia');
    await view('panel');
    await load(page);
    ok(await until(async () => (await price()) === '80,00'), 'vale o que a pessoa escolheu');
    await view('queue');
    await foto('10-fila-vazia');

    // cópia
    await view('copy');
    ok(await says('Uma cópia da loja com você'), 'explica a cópia');
    await foto('11-copia');
    await app.evaluate(({ dialog }, d) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] }); }, usb);
    await click('[data-do=cdir]');
    await w.fill('[data-copyf] [name=pass]', 'curta');
    await w.fill('[data-copyf] [name=again]', 'curto');
    await w.evaluate(() => document.querySelector('[data-copyf]').noValidate = true);
    await click('[data-copyf] .btn');
    ok(await says('senhas estão diferentes'), 'confere a senha repetida');
    await w.fill('[data-copyf] [name=pass]', 'senha da copia 1');
    await w.fill('[data-copyf] [name=again]', 'senha da copia 1');
    await click('[data-copyf] .btn');
    ok(await until(async () => ((await S()).copy.last || {}).checked, 45000), 'cópia feita e conferida');
    if ((await S()).copy.err) console.log('     erro:', (await S()).copy.err);
    await foto('12-copia-feita');
    await click('[data-do=copen]');
    await w.fill('[data-openc] [name=pass]', 'errada12');
    await click('[data-openc] .btn');
    ok(await says('A senha não abre'), 'senha errada não abre');
    await foto('13-abrir-copia');
    await w.fill('[data-openc] [name=pass]', 'senha da copia 1');
    await click('[data-openc] .btn');
    ok(await until(() => fs.readdirSync(out).length === 1 && fs.existsSync(path.join(out, fs.readdirSync(out)[0], 'planilhas', 'produtos.csv')), 30000), 'abre em planilhas e fotos');
    await until(() => w.evaluate(() => !document.querySelector('dialog[open]')), 20000);

    // impressora
    await view('printers');
    ok(await says('Qual impressora fica'), 'sem impressora explica');
    await foto('14-sem-impressora');
    await click('.np [data-do=new]');
    ok(await until(() => w.locator('.found').count()), 'acha a impressora');
    await click('.found');
    ok(await until(() => i.papers.length === 1, 14000), 'liga à loja sozinho e imprime o teste');
    await foto('15-teste');
    await click('[data-do=good]');
    ok(await says('Cupons'), 'lista de cupons');
    await foto('16-impressora');
    i.set({ paper: false });
    await w.locator('[data-plist] [data-do=test]').first().click();
    ok(await until(async () => (await S()).printers[0].state === 'paper'), 'sem papel aparece na barra');
    await foto('17-sem-papel');
    i.set({ paper: true });
    ok(await until(() => i.papers.length === 2), 'papel volta e imprime');
    await view('options');
    await foto('18-ajustes');
    for (const [n, x, y] of [['420', 420, 760], ['820', 820, 700]]) { await app.evaluate(({ BrowserWindow }, [a, b]) => BrowserWindow.getAllWindows()[0].setContentSize(a, b), [x, y]); for (const v of ['home', 'copy', 'printers', 'options', 'queue']) { await view(v); await w.waitForTimeout(350); const o = await w.evaluate(() => { const e = document.querySelector('.view.on'); return e.scrollWidth - e.clientWidth; }); if (o > 1) ok(false, `${v} em ${n}: passa ${o}px para o lado`); await foto(`m${n}-${v}`); } }
    ok(true, 'telas estreitas sem rolar para o lado');
    // devolve o preço
    await view('panel');
    await load(page);
    await until(async () => !!(await price()));
    await setPrice(was);
    await P(submit).catch(() => {});
    await new Promise((x) => setTimeout(x, 1200));
    ok(!errs.length, 'sem erro no console' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
    await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});

    // quem vem da versão 2
    const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'gl2-'));
    fs.writeFileSync(path.join(d2, 'config.json'), JSON.stringify({ site, key: 'chave-velha', printer: 'EPSON TM-T20', copies: 1, every: 5, autostart: true, notify: true, printOn: true, alerts: true, sound: false }));
    fs.mkdirSync(path.join(d2, 'offline', 'arquivos'), { recursive: true });
    fs.writeFileSync(path.join(d2, 'offline', 'carga.json'), JSON.stringify([{ id: 'x', url: site + '/dashboard/crm', method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html' }, body: Buffer.from('op=x').toString('base64'), at: Date.now() - 6e4, page: site + '/dashboard/crm' }]));
    await launch(d2);
    const s2 = await S();
    ok(s2.printers.length === 1 && s2.printers[0].kind === 'driver' && s2.options.sound === false && s2.queue.length === 1, 'versão 2: impressora, ajustes e fila continuam');
    ok(!fs.existsSync(path.join(d2, 'offline')), 'cópia antiga aberta sai do disco');
    await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
  } catch (e) { bad++; console.log('PAROU', e.message.split('\n').slice(0, 4).join(' ')); await foto('erro').catch(() => {}); try { console.log(JSON.stringify({ ...(await S()), logo: '', jobs: 0 }).slice(0, 900)); } catch (x) { /* fechou */ } }
  try { await app.close(); } catch (e) { /* já fechou */ }
  console.log(bad ? `${bad} problema(s)` : 'Tudo certo');
  process.exit(bad ? 1 : 0);

  /** Outra pessoa muda o preço direto na loja, por outro computador. */
  async function outra(p, v) {
    const jar = {}, f = async (u, o = {}) => { const x = await fetch(LOJA.origin + u, { redirect: 'manual', ...o, headers: { cookie: Object.entries(jar).map(([k, c]) => k + '=' + c).join('; '), ...(o.headers || {}) } }); for (const c of x.headers.getSetCookie()) { const [k, ...z] = c.split(';')[0].split('='); jar[k] = z.join('='); } return x; };
    const F = require('../src/forms'), form = { 'content-type': 'application/x-www-form-urlencoded' }, lg = F.parse(await (await f('/dashboard/login')).text()).find((x) => x.fields.some((y) => y.name === 'password')), lv = Object.fromEntries(Object.entries(F.values(lg)).map(([k, x]) => [k, x[0]]));
    await f('/dashboard/login', { method: 'POST', headers: form, body: new URLSearchParams({ ...lv, email: process.env.LOGIN, password: process.env.SENHA }).toString() });
    const pf = F.parse(await (await f(p)).text()).find((x) => x.fields.some((y) => /^price(_value)?$/.test(y.name))), b = new URLSearchParams();
    for (const [k, x] of Object.entries(F.values(pf))) for (const y of x) b.append(k, /^price(_value)?$/.test(k) ? v : y);
    const x = await f(p, { method: 'POST', headers: form, body: b.toString() });
    if (x.status >= 400) console.log('     outra pessoa: resposta', x.status);
  }
})();
