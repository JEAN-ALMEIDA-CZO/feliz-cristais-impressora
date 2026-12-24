/**
 * Acendia Impressão: o programa que fica no computador da impressora.
 * Ligado à loja por um código, recebe o que ela manda (pedido, cupom fiscal, comanda, caixa) e imprime em comandos diretos na térmica.
 * O motor (fila, impressoras, conversa com a loja) está em ../shared e é o mesmo do Gestor da loja.
 */
'use strict';
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, Notification, shell, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const makeDesk = require('../shared/desk');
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
let win = null, tray = null, engine = null, link = null, quitting = false, update = { state: 'none', version: '' };
if (!config.station) config.station = crypto.randomUUID();
if (!config.name) config.name = os.hostname().replace(/\.local$/, '').slice(0, 40);

const save = () => { fs.mkdirSync(dataDir, { recursive: true }); writeSafe(CONFIG, config); };
/** A chave da loja fica trancada com a conta do Windows ou do Mac. */
const lock = (v) => (v && safeStorage.isEncryptionAvailable() ? 'enc:' + safeStorage.encryptString(v).toString('base64') : v);
const unlock = (v) => { try { return String(v || '').startsWith('enc:') ? safeStorage.decryptString(Buffer.from(v.slice(4), 'base64')) : v || ''; } catch (e) { return ''; } };
const asset = (n) => path.join(__dirname, 'assets', n);
const send = (ch, d) => { if (win && !win.isDestroyed()) win.webContents.send(ch, d); };

/* ------------------------------------------------------------------ motor */
function startEngine() {
  engine = new Engine({ dir: path.join(dataDir, 'fila'), app: 'impressao', version: app.getVersion(), station: config.station, name: config.name, agent: `AcendiaImpressao/${app.getVersion()}`, logo: require('../shared/logo')(dataDir), driver: require('../shared/driver-print') });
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
  options: { autostart: config.autostart, notify: config.notify, sound: config.sound }, profiles: makeDesk.profiles(),
});
const { str } = makeDesk;
function apply() { save(); engine.setup({ site: config.site, key: unlock(config.key), printers: config.printers }); engine.kick(); engine.watch(); }

const desk = makeDesk({ config, engine: () => engine, roles: () => state().roles, apply, found: (p) => send('found', p), quitting: () => quitting });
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
  ...desk,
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
