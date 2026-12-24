/**
 * Acendia Impressão: o programa que fica no computador da impressora.
 * Ligado à loja por um código, recebe o que ela manda (pedido, cupom fiscal, comanda, caixa) e imprime em comandos diretos na térmica.
 * O motor (fila, impressoras, conversa com a loja) está em ../shared e é o mesmo do Gestor da loja.
 */
'use strict';
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, Notification, shell, safeStorage, net: enet } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const E = require('../shared/escpos');
const T = require('../shared/transport');
const bmp = require('../shared/bitmap');
const { page } = require('../shared/dochtml');
const { Engine } = require('../shared/engine');
const { StoreClient, cleanSite } = require('../shared/store-client');
const { writeSafe, read } = require('../shared/spool');

const NAME = 'Acendia Impressão', SCHEME = 'acendia-impressao', DEV = !app.isPackaged;
app.setName(NAME);
app.setPath('userData', process.env.ACENDIA_DADOS || path.join(app.getPath('appData'), 'Acendia Impressao'));
if (process.platform === 'win32') app.setAppUserModelId('br.com.acendia.impressao');
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const dataDir = app.getPath('userData'), CONFIG = path.join(dataDir, 'config.json');
let config = { site: '', key: '', store: '', logo: '', roles: [], paper: 80, name: '', station: '', printers: [], autostart: true, notify: true, sound: true, ...read(CONFIG, {}) };
let win = null, tray = null, engine = null, link = null, quitting = false, update = { state: 'none', version: '' }, scanning = null;
if (!config.station) config.station = crypto.randomUUID();
if (!config.name) config.name = os.hostname().replace(/\.local$/, '').slice(0, 40);

const save = () => { fs.mkdirSync(dataDir, { recursive: true }); writeSafe(CONFIG, config); };
/** A chave da loja fica trancada com a conta do Windows ou do Mac. */
const lock = (v) => (v && safeStorage.isEncryptionAvailable() ? 'enc:' + safeStorage.encryptString(v).toString('base64') : v);
const unlock = (v) => { try { return String(v || '').startsWith('enc:') ? safeStorage.decryptString(Buffer.from(v.slice(4), 'base64')) : v || ''; } catch (e) { return ''; } };
const asset = (n) => path.join(__dirname, 'assets', n);
const send = (ch, d) => { if (win && !win.isDestroyed()) win.webContents.send(ch, d); };

/* ------------------------------------------------------------------ motor */
/** Logo da loja em pontos: baixa uma vez, guarda no computador e reduz para a largura do papel. */
async function logo(src, maxW, maxH) {
  const file = path.join(dataDir, 'logo-' + crypto.createHash('sha1').update(src).digest('hex').slice(0, 16));
  let raw;
  try {
    const r = await enet.fetch(src, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('logo');
    raw = Buffer.from(await r.arrayBuffer());
    if (raw.length > 4e6) throw new Error('logo');
    fs.writeFileSync(file, raw);
  } catch (e) { raw = fs.readFileSync(file); } // sem internet: a cópia guardada
  let img = nativeImage.createFromBuffer(raw);
  if (img.isEmpty()) img = await rasterize(raw); // WebP e SVG o nativeImage não lê
  const s = img.getSize(), { w, h } = bmp.fit(s.width, s.height, maxW, maxH), px = img.resize({ width: w, height: h, quality: 'best' });
  return bmp.dither(px.toBitmap({ scaleFactor: 1 }), w, h, { bgra: true });
}
async function rasterize(raw) {
  const head = raw.subarray(0, 300).toString('latin1'), type = /<svg/i.test(head) ? 'image/svg+xml' : head.startsWith('RIFF') ? 'image/webp' : 'image/png';
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, partition: 'impressao-tmp' } });
  try {
    await w.loadURL('data:text/html,<meta charset=utf-8>');
    const url = await w.webContents.executeJavaScript(`(async()=>{const i=new Image();i.src=${JSON.stringify(`data:${type};base64,${raw.toString('base64')}`)};await i.decode();const k=Math.min(1,900/Math.max(i.naturalWidth||600,i.naturalHeight||600)),c=document.createElement('canvas');c.width=Math.round((i.naturalWidth||600)*k);c.height=Math.round((i.naturalHeight||600)*k);c.getContext('2d').drawImage(i,0,0,c.width,c.height);return c.toDataURL('image/png')})()`, true);
    return nativeImage.createFromDataURL(url);
  } finally { w.destroy(); }
}
function startEngine() {
  engine = new Engine({ dir: path.join(dataDir, 'fila'), app: 'impressao', version: app.getVersion(), station: config.station, name: config.name, agent: `AcendiaImpressao/${app.getVersion()}`, logo, driver: require('../shared/driver-print') });
  engine.paused = !!config.paused;
  let t = null;
  engine.on('change', () => { clearTimeout(t); t = setTimeout(() => { send('state', state()); drawTray(); }, 60); });
  engine.on('printed', (j, p) => send('printed', { id: j.id, printer: p.id }));
  engine.on('stuck', (p, msg) => { say(p.name, msg + ' O cupom está guardado e sai quando resolver.'); send('sound', 'stuck'); });
  engine.on('back', (p) => send('back', p.id));
  engine.setup({ site: config.site, key: unlock(config.key), printers: config.printers });
  if (config.site) engine.start();
  refreshStore();
}
function say(title, body) {
  if (!config.notify || !Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: asset('icon.png'), silent: !config.sound });
  n.on('click', openWindow);
  n.show();
}
/** Nome, logo e lugares da loja podem mudar: confere ao abrir e de hora em hora. */
async function refreshStore() {
  if (!config.site || !config.key) return;
  try { setStore((await engine.client.config()).config || {}); } catch (e) { /* sem internet: fica o que já tinha */ }
}
function setStore(c) {
  if (!c.store) return;
  Object.assign(config, { store: c.store, logo: c.logo || '', roles: c.roles || [], paper: c.paper || 80 });
  save();
  engine.emit('change');
}

/* ------------------------------------------------------------------ o que a tela vê (a chave nunca vai) */
const state = () => ({
  ...engine.snapshot(), ready: !!(config.site && config.key), site: config.site, store: config.store, logo: config.logo, roles: config.roles.length ? config.roles : [{ id: 'caixa', name: 'Caixa' }, { id: 'a4', name: 'Folha A4' }],
  paper: config.paper, name: config.name, version: app.getVersion(), update, link, os: process.platform,
  options: { autostart: config.autostart, notify: config.notify, sound: config.sound }, profiles: Object.entries(E.PROFILES).map(([id, p]) => ({ id, label: p.label })),
});
const str = (v, n = 120) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const byId = (id) => config.printers.find((p) => p.id === id);
const sameQueue = (a, b) => (a.kind === 'net' && b.kind === 'net' ? a.host === b.host && a.port === b.port : a.kind !== 'net' && b.kind !== 'net' && a.queue === b.queue);
function apply() { save(); engine.setup({ site: config.site, key: unlock(config.key), printers: config.printers }); engine.kick(); engine.watch(); }

const api = {
  get: () => state(),
  async pair({ site, code }) {
    const s = cleanSite(site), c = str(code, 20).replace(/\D/g, '');
    if (!s) return { error: 'Confira o endereço da loja. Exemplo: sualoja.com.br' };
    if (c.length !== 6) return { error: 'O código tem 6 números.' };
    try {
      const r = await new StoreClient({ site: s, agent: 'AcendiaImpressao/' + app.getVersion() }).pair(c, config.name);
      config.site = cleanSite((r.config || {}).site) || s;
      config.key = lock(r.key);
      link = null;
      setStore(r.config || {});
      apply();
      engine.start();
      return { ok: true };
    } catch (e) { return { error: e.message }; }
  },
  /** Procura no sistema e na rede. Cada achado chega na hora pelo evento 'found'. */
  async scan() {
    if (scanning) return scanning;
    const list = [], add = (p) => { const x = { ...p, known: config.printers.some((k) => sameQueue(k, p)) }; if (!list.some((y) => sameQueue(y, x))) { list.push(x); send('found', x); } };
    scanning = (async () => {
      const sys = await T.systemPrinter.list().catch(() => []);
      for (const q of sys) {
        const all = `${q.queue} ${q.driver} ${q.port}`, thermal = T.looksThermal(all);
        if (/onenote|xps|fax|print to pdf|save as pdf|anydesk|adobe pdf|pdf24|send to/i.test(all)) continue;
        add({ kind: thermal ? 'system' : 'driver', queue: q.queue, name: q.queue, sub: thermal ? 'Neste computador, por cabo' : 'Impressora de folha', thermal, state: q.state, profile: T.looksEpson(all) ? 'epson80' : config.paper === 58 || /58/.test(q.queue) ? 'comum58' : 'comum80', main: q.main });
      }
      await T.scanNet({ nets: process.env.ACENDIA_REDE ? process.env.ACENDIA_REDE.split(',') : null, port: +process.env.ACENDIA_PORTA || 9100, onFound: (f) => add({ kind: 'net', host: f.host, port: f.port, name: f.name || 'Impressora na rede', sub: 'Na rede, ' + f.host, thermal: f.answers, state: f.state, profile: f.name && !T.looksEpson(f.name) ? 'comum80' : 'epson80' }) });
      return list;
    })();
    try { return await scanning; } finally { scanning = null; }
  },
  async probe({ host }) {
    const m = /^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{2,5}))?$/.exec(str(host, 40));
    if (!m) return { error: 'O endereço tem 4 números, como 192.168.0.50.' };
    const f = await T.netPrinter.identify(m[1], +(m[2] || 9100), 2500);
    return f ? { ok: true, printer: { kind: 'net', host: f.host, port: f.port, name: f.name || 'Impressora na rede', sub: 'Na rede, ' + f.host, thermal: f.answers, state: f.state, profile: f.name && !T.looksEpson(f.name) ? 'comum80' : 'epson80' } } : { error: 'Nada respondeu neste endereço. Confira se a impressora está ligada e na mesma rede.' };
  },
  add(p) {
    const n = { id: crypto.randomUUID().slice(0, 8), name: str(p.name, 40) || 'Impressora', kind: ['net', 'system', 'driver'].includes(p.kind) ? p.kind : 'system', host: str(p.host, 60), port: +p.port || 9100, queue: str(p.queue, 200), profile: E.PROFILES[p.profile] ? p.profile : 'comum80', adjust: null, drawer: true, pin: 0, roles: [] };
    const had = config.printers.find((x) => sameQueue(x, n));
    if (had) return { ok: true, id: had.id };
    const free = state().roles.map((r) => r.id).filter((r) => !config.printers.some((x) => x.roles.includes(r)));
    n.roles = n.kind === 'driver' && !p.roll ? ['a4'].filter((r) => free.includes(r)) : config.printers.some((x) => x.roles.includes('caixa')) ? [] : ['caixa'];
    config.printers.push(n);
    apply();
    return { ok: true, id: n.id };
  },
  edit({ id, ...v }) {
    const p = byId(id);
    if (!p) return { error: 'Esta impressora não está mais na lista.' };
    if (v.name !== undefined) p.name = str(v.name, 40) || p.name;
    if (E.PROFILES[v.profile]) { if (v.profile !== p.profile) p.adjust = null; p.profile = v.profile; }
    if (v.drawer !== undefined) p.drawer = !!v.drawer;
    if (v.pin !== undefined) p.pin = v.pin ? 1 : 0;
    if (v.kind && p.kind !== 'net' && ['system', 'driver'].includes(v.kind)) p.kind = v.kind;
    if (v.cut && p.kind !== 'driver') p.adjust = { ...(p.adjust || {}), cut: ['feed', 'simple', 'none'].includes(v.cut) ? v.cut : 'feed' };
    if (Array.isArray(v.roles)) {
      p.roles = state().roles.map((r) => r.id).filter((r) => v.roles.includes(r) && (r !== 'a4' || p.kind === 'driver'));
      for (const o of config.printers) if (o !== p) o.roles = o.roles.filter((r) => !p.roles.includes(r)); // cada lugar tem uma impressora
    }
    apply();
    return { ok: true };
  },
  /** Respostas da folha de ajuste: número da linha de acento, letra da largura e número do QR. */
  adjust({ id, accent, width, qr }) {
    const p = byId(id), a = E.ACCENTS[accent], w = E.WIDTHS[width];
    if (!p || !a || !w) return { error: 'Escolha uma opção em cada parte.' };
    const native = qr === 0;
    p.adjust = { ...(p.adjust || {}), ...a, ...w, qr: native ? 'native' : 'image', img: 'gsv0', paper: w.cols < 40 ? 58 : 80 };
    if (w.cols < 40) p.profile = 'comum58';
    apply();
    return { ok: true };
  },
  remove({ id }) { config.printers = config.printers.filter((p) => p.id !== id); apply(); return { ok: true }; },
  test({ id }) {
    const p = byId(id);
    if (!p) return { error: 'Esta impressora não está mais na lista.' };
    return { ok: true, job: engine.local(testDoc(p), { role: p.roles[0] || 'caixa', printer: p.id, code: 'Teste' }) };
  },
  async sheet({ id }) {
    const p = byId(id);
    if (!p || p.kind === 'driver') return { error: 'Esta impressora não usa a folha de ajuste.' };
    try { await engine.lock(p, () => (p.kind === 'net' ? T.netPrinter : T.systemPrinter).print(p, E.calibration(), { title: 'Folha de ajuste', stop: () => quitting })); return { ok: true }; } catch (e) { return { error: e.message }; }
  },
  async openDrawer({ id }) {
    const p = byId(id);
    if (!p || p.kind === 'driver') return { error: 'Esta impressora não abre a gaveta.' };
    try { await engine.lock(p, () => (p.kind === 'net' ? T.netPrinter : T.systemPrinter).print(p, E.drawer(p.pin), { title: 'Gaveta' })); return { ok: true }; } catch (e) { return { error: e.message }; }
  },
  again: ({ id }) => ({ ok: engine.again(str(id, 40)) }),
  cancel: ({ id }) => { engine.cancel(str(id, 40)); return { ok: true }; },
  preview: ({ id }) => { const j = engine.spool.get(str(id, 40)); return j ? { html: j.html || (j.doc ? page(j.doc, { paper: config.paper }) : ''), a4: !!j.html } : null; },
  pause: ({ on }) => { config.paused = engine.paused = !!on; save(); engine.kick(0); engine.emit('change'); return { ok: true }; },
  option({ k, v }) {
    if (!['autostart', 'notify', 'sound'].includes(k)) return { error: 'Ajuste desconhecido.' };
    config[k] = !!v; save(); if (k === 'autostart') autostart(); engine.emit('change');
    return { ok: true };
  },
  rename({ name }) { config.name = str(name, 40) || config.name; save(); engine.setup({ site: config.site, key: unlock(config.key), printers: config.printers, name: config.name }); engine.kick(); return { ok: true }; },
  /** Desliga este computador da loja. As impressoras ficam escolhidas para quando ligar de novo. */
  unlink() { engine.stop(); Object.assign(config, { site: '', key: '', store: '', logo: '' }); save(); engine.setup({ site: '', key: '', printers: config.printers }); engine.net = { on: null, msg: '', at: 0, code: '' }; engine.emit('change'); return { ok: true }; },
  forgetLink() { link = null; return { ok: true }; },
  openPanel() { if (config.site) shell.openExternal(config.site + '/dashboard/impressao'); return { ok: true }; },
  restart() { if (update.state === 'ready') { quitting = true; engine.stop(); require('electron-updater').autoUpdater.quitAndInstall(true, true); } return { ok: true }; },
};
for (const [k, fn] of Object.entries(api)) ipcMain.handle('ai:' + k, async (e, a) => {
  if (!win || e.sender !== win.webContents) return null;
  try { return await fn(a && typeof a === 'object' ? a : {}); } catch (err) { return { error: 'Não deu certo: ' + err.message }; }
});

function testDoc(p) {
  const d = new Date();
  return {
    v: 1, kind: 'teste', title: 'Teste da impressora', code: 'Teste', drawer: false, blocks: [
      config.logo ? { t: 'logo', src: config.logo } : null, { t: 'text', v: config.store || 'Acendia', a: 'c', b: 1, s: 2 }, { t: 'text', v: `${p.name}, ${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR').slice(0, 5)}`, a: 'c', f: 1 }, { t: 'hr' },
      { t: 'text', v: 'Teste da impressora', a: 'c', b: 1, s: 3 }, { t: 'text', v: 'Retirar na loja', a: 'c', b: 1, i: 1 }, { t: 'hr' },
      { t: 'row', l: '1x Pão de açúcar com maçã', r: 'R$ 12,90', b: 1 }, { t: 'text', v: 'acentos: á à â ã é ê í ó ô õ ú ç', f: 1 }, { t: 'row', l: '2x Café', r: 'R$ 9,80', b: 1 }, { t: 'hr' }, { t: 'row', l: 'Total', r: 'R$ 22,70', b: 1, s: 2 }, { t: 'hr' },
      { t: 'qr', v: config.site || 'https://acendia.com.br', mm: 30 }, { t: 'text', v: 'Aponte a câmera do celular: abre a sua loja', a: 'c', f: 1 },
    ].filter(Boolean),
  };
}

/* ------------------------------------------------------------------ janela, bandeja, início com o computador */
function openWindow() {
  if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return; }
  const b = config.bounds || {};
  win = new BrowserWindow({
    width: b.width || 1040, height: b.height || 720, minWidth: 720, minHeight: 540, show: false, title: NAME, icon: asset('icon.png'), backgroundColor: '#FAF9F7', autoHideMenuBar: true,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  if (process.platform !== 'darwin') win.setMenu(null);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.on('close', (e) => {
    const { width, height } = win.getBounds();
    config.bounds = { width, height };
    save();
    if (quitting || !config.site) return; // antes de ligar à loja, fechar é fechar
    e.preventDefault();
    win.hide();
    if (!config.saidTray) { config.saidTray = true; save(); say('Continuo imprimindo', process.platform === 'darwin' ? 'O Acendia Impressão fica na barra do alto.' : 'O Acendia Impressão fica ao lado do relógio.'); }
  });
  win.on('closed', () => { win = null; });
}
function drawTray() {
  if (!tray) return;
  const s = engine.snapshot(), bad = s.printers.find((p) => p.msg), off = !config.site ? 'Ainda não ligado a uma loja' : s.paused ? 'Pausado' : s.net.on === false ? s.net.msg : bad ? `${bad.name}: ${bad.msg}` : '';
  const key = [off, s.waiting, s.paused, config.store].join('|');
  if (tray.key === key) return;
  tray.key = key;
  tray.setImage(trayIcon(off ? 'off' : 'on'));
  tray.setToolTip(`${NAME}\n${off || 'Pronto para imprimir'}`.slice(0, 120));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: off || `Pronto. ${s.today} ${s.today === 1 ? 'cupom' : 'cupons'} hoje`, enabled: false }, ...(s.waiting ? [{ label: `${s.waiting} esperando para imprimir`, enabled: false }] : []), { type: 'separator' },
    { label: 'Abrir', click: openWindow }, { label: s.paused ? 'Voltar a imprimir' : 'Pausar a impressão', enabled: !!config.site, click: () => api.pause({ on: !engine.paused }) }, { type: 'separator' },
    { label: 'Fechar de vez', click: () => { quitting = true; app.quit(); } },
  ]));
}
const trayIcon = (k) => { const i = nativeImage.createFromPath(asset(process.platform === 'darwin' ? 'trayTemplate.png' : k === 'on' ? 'tray.png' : 'tray-off.png')); if (process.platform === 'darwin') i.setTemplateImage(true); return i; };
function autostart() { if (!DEV) app.setLoginItemSettings({ openAtLogin: !!config.autostart, openAsHidden: true, args: ['--oculto'] }); }

/* ------------------------------------------------------------------ botão "Abrir no programa" do painel: acendia-impressao://ligar?loja=…&codigo=… */
function openLink(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== SCHEME + ':' || (u.hostname || u.pathname.replace(/\//g, '')) !== 'ligar') return;
    const site = cleanSite(u.searchParams.get('loja')), code = str(u.searchParams.get('codigo'), 12).replace(/\D/g, '').slice(0, 6);
    if (site && code.length === 6) { link = { site, code }; openWindow(); send('state', state()); } // só preenche a tela: quem liga é a pessoa
  } catch (e) { /* endereço que não é nosso */ }
}
const linkIn = (argv) => argv.find((a) => a.startsWith(SCHEME + '://'));

/* ------------------------------------------------------------------ versões novas: baixam sozinhas e entram quando não tem nada imprimindo */
function updates() {
  if (DEV) return;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', (i) => { update = { state: 'ready', version: i.version }; engine.emit('change'); });
  autoUpdater.on('error', () => {});
  const look = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(look, 15000);
  setInterval(look, 4 * 3600e3);
  setInterval(() => { const h = new Date().getHours(); if (update.state === 'ready' && h >= 2 && h < 6 && !engine.spool.waiting().length && !(win && win.isVisible())) api.restart(); }, 6e5); // loja fechada
}

/* ------------------------------------------------------------------ */
if (process.defaultApp && process.argv.length >= 2) app.setAsDefaultProtocolClient(SCHEME, process.execPath, [path.resolve(process.argv[1])]); else app.setAsDefaultProtocolClient(SCHEME);
app.on('open-url', (e, url) => { e.preventDefault(); app.whenReady().then(() => openLink(url)); });
app.on('second-instance', (_e, argv) => { const l = linkIn(argv); l ? openLink(l) : openWindow(); });
app.on('activate', openWindow);
app.on('window-all-closed', () => { if (!config.site) app.quit(); });
app.on('before-quit', () => { quitting = true; if (engine) engine.stop(); });
app.whenReady().then(() => {
  save();
  startEngine();
  tray = new Tray(trayIcon('on'));
  tray.on('click', openWindow);
  drawTray();
  autostart();
  updates();
  setInterval(refreshStore, 3600e3);
  const l = linkIn(process.argv);
  if (l) openLink(l); else if (!process.argv.includes('--oculto') || !config.site) openWindow();
});
