/**
 * Gestor da loja: o painel da loja no computador, com o nome, a logo e a cor dela.
 *   Uma janela só: a barra do alto é do aplicativo, embaixo fica o painel. Pela barra se chega ao que é do computador (o que falta enviar,
 *   cópia local, impressora e ajustes).
 *   Sem internet      offline.js responde com o que está guardado e segura as alterações numa fila; consulta.js mostra os cadastros
 *   Restaurante       hub.js: tablets, cozinha e celulares do garçom passam por este computador e continuam sem internet
 *   Cópia da loja     backup.js, todo dia, na pasta ou no pendrive que a pessoa escolher
 *   Impressão         ../shared, o mesmo motor do Acendia Impressão
 * O mesmo código sai com dois nomes: Feliz Cristais Gestão (package.json) e Gestor da loja (gestor/electron-builder.json).
 */
'use strict';
const { app, BrowserWindow, WebContentsView, Tray, Menu, ipcMain, nativeImage, Notification, shell, dialog, session, safeStorage, powerSaveBlocker } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const PKG = require('../package.json');
const { Vault } = require('./vault');
const Offline = require('./offline');
const Hub = require('./hub');
const Backup = require('./backup');
const legacy = require('./legacy');
const inPage = require('./page');
const { ink, hex } = require('./consulta');
const makeDesk = require('../shared/desk');
const makeLogo = require('../shared/logo');
const { Engine } = require('../shared/engine');
const { StoreClient, cleanSite } = require('../shared/store-client');
const { writeSafe, read } = require('../shared/spool');
const { qrMake } = require('../shared/bitmap');
const { str } = makeDesk;

const ID = PKG.gestor || {}, NAME = PKG.productName, DEV = !app.isPackaged, SCHEME = 'gestor-loja', PART = 'persist:painel', BAR = 46, MAC = process.platform === 'darwin';
app.setName(NAME);
app.setPath('userData', process.env.GESTOR_DADOS || path.join(app.getPath('appData'), ID.dir || NAME));
if (process.platform === 'win32') app.setAppUserModelId(ID.id);
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const dataDir = app.getPath('userData'), CONFIG = path.join(dataDir, 'config.json');
const lock = (v) => (v && safeStorage.isEncryptionAvailable() ? 'enc:' + safeStorage.encryptString(v).toString('base64') : v);
const unlock = (v) => { try { return String(v || '').startsWith('enc:') ? safeStorage.decryptString(Buffer.from(v.slice(4), 'base64')) : v || ''; } catch (e) { return ''; } };
const NEW = { v: 3, site: '', key: '', store: '', logo: '', color: '', panel: '', roles: [], paper: 80, name: os.hostname().replace(/\.local$/, '').slice(0, 40), station: '', printers: [], autostart: true, notify: true, sound: true };
let config = { ...NEW }, win = null, panel = null, tray = null, off = null, hub = null, engine = null, desk = null, quitting = false, mode = 'panel', view = 'home', link = null, last = null;
let update = { state: 'none', version: '' }, alerts = { on: null, n: 0, last: -1 }, copy = { run: null, err: '', at: 0 }, vault = null, appIcon = null, booted = false, drawT = null;

const save = () => { fs.mkdirSync(dataDir, { recursive: true }); writeSafe(CONFIG, config); };
const asset = (n) => path.join(__dirname, 'assets', n);
const send = (ch, d) => { if (win && !win.isDestroyed()) win.webContents.send(ch, d); };
const redraw = () => { clearTimeout(drawT); drawT = setTimeout(() => { send('state', state()); drawTray(); }, 60); };
const mine = (u) => { try { return new URL(u).origin === new URL(config.site).origin; } catch (e) { return false; } };
const inPanel = (u) => { try { return mine(u) && /\/(dashboard|admin|__gestor)(\/|$)/.test(new URL(u).pathname); } catch (e) { return false; } };

/* ------------------------------------------------------------------ a loja */
function ses() {
  const s = session.fromPartition(PART);
  if (s.ready) return s;
  s.ready = true;
  // o nome do produto sai daqui: com acento ("Gestão") o cabeçalho fica inválido e, sem internet, nenhum arquivo da tela abre
  s.setUserAgent(s.getUserAgent().replace(/(like Gecko\) ).*?(?=Chrome\/)/, '$1').replace(/Electron\/\S+\s?/, '').replace(/[^\x20-\x7e]/g, '').trim() + ` FCGestao/${app.getVersion()}`);
  const perms = ['clipboard-sanitized-write', 'fullscreen', 'media'];
  s.setPermissionRequestHandler((wc, p, cb) => cb(perms.includes(p) && mine(wc.getURL()))); // os avisos são do aplicativo, a página não pede
  s.setPermissionCheckHandler((_wc, p, from) => perms.includes(p) && mine(from));
  s.cookies.on('changed', (_e, c, _why, gone) => { // o login continua ao fechar o aplicativo, pelas mesmas 12 horas do servidor
    if (gone || !c.session || !c.name.startsWith('fcsess') || !config.site) return;
    s.cookies.set({ url: config.site, name: c.name, value: c.value, path: c.path, domain: c.hostOnly ? undefined : c.domain, httpOnly: c.httpOnly, secure: c.secure, sameSite: c.sameSite, expirationDate: Math.floor(Date.now() / 1000) + 43200 }).then(() => s.cookies.flushStore()).catch(() => {});
  });
  s.clearStorageData({ storages: ['serviceworkers', 'cachestorage'] }).catch(() => {}); // quem cuida do que fica guardado é o aplicativo
  const all = { urls: ['http://*/*', 'https://*/*'] }, posts = new Map();
  s.webRequest.onBeforeRequest(all, (d, cb) => { if (d.method === 'POST' && /Frame$/.test(d.resourceType) && mine(d.url)) { posts.set(d.id, { url: d.url, data: d.uploadData || [], page: (panel && panel.webContents.getURL()) || d.url }); if (posts.size > 20) posts.delete(posts.keys().next().value); } cb({}); });
  s.webRequest.onBeforeSendHeaders(all, (d, cb) => { const p = posts.get(d.id); if (p) p.type = d.requestHeaders['Content-Type'] || ''; cb({ requestHeaders: d.requestHeaders }); });
  s.webRequest.onCompleted(all, (d) => { posts.delete(d.id); if (off) off.seen(d); if (hub && d.method === 'POST' && d.statusCode === 200 && mine(d.url)) hub.nudge(); });
  s.webRequest.onErrorOccurred(all, (d) => {
    const p = posts.get(d.id);
    posts.delete(d.id);
    if (!off || !mine(d.url) || /ABORTED|BLOCKED/.test(d.error)) return;
    if (p) rescue(p, d.error); else off.check();
  });
  return s;
}
/** A internet caiu no instante em que a pessoa salvou: o que ela digitou vai para a fila em vez de se perder. */
async function rescue(p, error) {
  const never = /DISCONNECTED|NAME_NOT_RESOLVED|REFUSED|ADDRESS_|CONNECTION_TIMED_OUT|PROXY|TUNNEL/.test(error); // nem chegou a sair do computador
  if (!never && !/RESET|CLOSED|EMPTY_RESPONSE|TIMED_OUT|NETWORK_CHANGED|FAILED/.test(error)) return;
  const parts = [];
  for (const d of p.data) parts.push(d.bytes ? d.bytes : d.file ? fs.readFileSync(d.file) : d.blobUUID ? await ses().getBlobData(d.blobUUID) : Buffer.alloc(0));
  off.add({ url: p.url, headers: { 'content-type': p.type, accept: 'text/html' }, body: Buffer.concat(parts), page: p.page, nav: true, unsure: !never });
  last = p.page;
  off.lost();
}
const web = (u, o = {}) => ses().fetch(u, { ...o, bypassCustomProtocolHandlers: true });

function openStore() {
  ses();
  vault = new Vault(path.join(dataDir, 'guardado', crypto.createHash('sha1').update(new URL(config.site).origin + new URL(config.site).pathname).digest('hex').slice(0, 12)), safeStorage);
  off = Offline.create({
    vault, base: () => config.site, fetch: web, brand: () => ({ store: config.store, color: config.color, logo: config.logo }),
    handle(fn) { for (const k of ['http', 'https']) { try { if (fn) ses().protocol.handle(k, fn); else ses().protocol.unhandle(k); } catch (e) { /* já estava assim */ } } },
    on: happened, mesa: (u, m, b, who) => (hub ? hub.panel(u, m, b, who) : null), settle: () => (hub ? hub.settle() : null),
  });
  openHub();
  const old = path.join(dataDir, 'offline'); // versão 2
  if (fs.existsSync(old)) { legacy.importQueue(old, off.add); legacy.clear(old); }
  if (!config.icon) brand(); else setIcon(config.icon);
}
/* ------------------------------------------------------------------ restaurante sem internet */
let awake = null, qr = { url: '', d: '', n: 0 };
function openHub() {
  hub = Hub.create({
    vault, base: () => config.site, fetch: (u, o) => fetch(u, { ...o, headers: { ...o.headers, 'User-Agent': `GestorLoja/${app.getVersion()} FCGestao` } }), // sem o login do painel: só o aparelho de cada um
    roles: () => (engine && !engine.stopped ? [...new Set(config.printers.flatMap((p) => p.roles))] : []),
    print: (doc, role) => !!(engine && !engine.stopped && engine.printerFor({ role }) && engine.local(doc, { role })), port: +process.env.GESTOR_PORTA || undefined, addr: process.env.GESTOR_REDE ? () => process.env.GESTOR_REDE : undefined,
    on(ev, d) {
      if (ev === 'net' && !d && off) off.check();
      if (ev === 'late') say('Precisa de você', `${d} ${d === 1 ? 'toque do salão não entrou' : 'toques do salão não entraram'} na loja. Abra para resolver.`, () => show('mesas'));
      redraw();
    },
  });
  hub.start();
}
function qrOf(url) {
  if (url && qr.url !== url) { const q = qrMake(url), n = q.getModuleCount(); let d = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`; qr = { url, d, n }; }
  return url ? { d: qr.d, n: qr.n } : null;
}
/** Computador dormindo deixa o salão sem resposta. */
function stayAwake(on) { if (on && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension'); if (!on && awake !== null) { powerSaveBlocker.stop(awake); awake = null; } }

async function happened(ev, d) {
  redraw();
  if (ev === 'net') {
    if (!d && hub) hub.lost();
    layout();
    if (!d) { tell('Sem internet', 'Pode continuar. O que você salvar fica neste computador e vai para a loja quando a conexão voltar.'); } else quiet();
  }
  if (ev === 'queued') { const t = { title: d.unsure ? 'Confira esta alteração' : 'Guardado neste computador', text: d.unsure ? 'A internet caiu bem na hora de salvar.' : 'Vai para a loja quando a internet voltar.', type: d.unsure ? 'warn' : 'queued', duration: 6000 }; if (d.nav && panel) panel.webContents.once('did-finish-load', () => setTimeout(() => run(inPage.toast(t)), 250)); else run(inPage.toast(t)); }
  if (ev === 'synced' && (d.sent || d.stuck)) {
    if (d.sent) tell('A loja recebeu', `${d.sent} ${d.sent === 1 ? 'alteração feita' : 'alterações feitas'} sem internet já ${d.sent === 1 ? 'está' : 'estão'} na loja.`, 'sync');
    if (d.stuck) say('Precisa de você', `${d.stuck} ${d.stuck === 1 ? 'alteração não entrou' : 'alterações não entraram'} na loja. Abra para resolver.`, () => show('queue'));
    quiet();
  }
  if (ev === 'who') { if (d.logo !== undefined) setBrand(d); poll(); }
}
/** Avisa dentro do painel; se ele não estiver na frente, avisa pelo computador. */
function tell(title, text, type = 'offline') { if (win && win.isFocused() && mode === 'panel') run(inPage.toast({ title, text, type, duration: 7000 })); else say(title, text); }
const run = (code) => (panel && !panel.webContents.isDestroyed() ? panel.webContents.executeJavaScript(code).catch(() => null) : Promise.resolve(null));
/** Mostra os dados novos, sem apagar o que a pessoa está digitando. */
async function quiet() { if (panel && inPanel(panel.webContents.getURL()) && !(await run(inPage.dirty()))) panel.webContents.reload(); }

async function brand() { try { const d = await (await web(config.site + '/admin/gestor.php?op=marca', { cache: 'no-store', signal: AbortSignal.timeout(12000) })).json(); if (d.ok) setBrand(d); return d; } catch (e) { return null; } }
async function setBrand(d) {
  const color = hex(d.color, '#4B2E6B'), was = config.brandKey, seg = /^[a-z]{2,20}$/.test(d.seg || '') ? d.seg : '', key = [d.store, d.logo, d.icon, color, seg].join('|');
  if (was === key) return;
  Object.assign(config, { store: str(d.store, 80), color, seg, panel: d.panel || '', login: d.login || '' });
  const pic = async (u) => { try { const r = await web(u, { signal: AbortSignal.timeout(12000) }), b = Buffer.from(await r.arrayBuffer()); return r.ok && b.length < 1.5e6 && /^image\//.test(r.headers.get('content-type') || '') ? `data:${r.headers.get('content-type').split(';')[0]};base64,${b.toString('base64')}` : null; } catch (e) { return null; } };
  const [logo, icon] = await Promise.all([d.logo ? pic(d.logo) : '', d.icon ? pic(d.icon) : '']);
  if (logo !== null) config.logo = logo;
  if (icon) { config.icon = icon; setIcon(icon); }
  if (logo !== null && icon !== null) config.brandKey = key; // faltou alguma imagem: tenta na próxima vez
  save();
  paintBar();
  redraw();
}

/* ------------------------------------------------------------------ janela */
/** Ícone da loja na janela e ao lado do relógio, com um ponto quando há algo a ver. */
function setIcon(url) { const i = nativeImage.createFromDataURL(url || ''); if (i.isEmpty()) return; appIcon = i; if (win && !win.isDestroyed() && !MAC) win.setIcon(i); drawTray(true); }
const icon = () => appIcon || nativeImage.createFromPath(asset(ID.id === 'br.com.acendia.gestor' ? 'loja/icon.png' : 'icon.png'));
function dotted(size, color) {
  const img = nativeImage.createEmpty();
  for (const k of [1, 2]) {
    const s = size * k, one = icon().resize({ width: s, height: s, quality: 'best' }), b = Buffer.from(one.toBitmap({ scaleFactor: 1 }));
    if (color) { const r = s * 0.27, c = s - r - 0.5; for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const d = Math.hypot(x - c, y - c); if (d <= r) b.set(d > r - k ? [255, 255, 255, 255] : color, (y * s + x) * 4); } }
    img.addRepresentation({ scaleFactor: k, width: s, height: s, buffer: nativeImage.createFromBitmap(b, { width: s, height: s }).toPNG() });
  }
  return img;
}
const barColor = () => hex(config.color, ID.id === 'br.com.acendia.gestor' ? '#B5532E' : '#4B2E6B');
function paintBar() { if (win && !win.isDestroyed() && process.platform === 'win32') win.setTitleBarOverlay({ color: barColor(), symbolColor: ink(barColor()), height: BAR }); }
function openWindow() {
  if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return; }
  const b = config.bounds || {};
  win = new BrowserWindow({
    width: b.width || 1360, height: b.height || 880, minWidth: 420, minHeight: 480, show: false, title: config.store || NAME, icon: icon(), backgroundColor: '#ffffff', autoHideMenuBar: true,
    titleBarStyle: MAC ? 'hiddenInset' : process.platform === 'win32' ? 'hidden' : 'default', ...(process.platform === 'win32' ? { titleBarOverlay: { color: barColor(), symbolColor: ink(barColor()), height: BAR } } : {}), ...(MAC ? { trafficLightPosition: { x: 16, y: 16 } } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  if (b.max) win.maximize();
  if (!MAC) win.setMenu(null);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  keys(win.webContents);
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.on('resize', layout);
  win.on('enter-full-screen', layout);
  win.on('leave-full-screen', layout);
  win.on('focus', () => { win.flashFrame(false); poll(); if (mode === 'panel' && panel) panel.webContents.focus(); });
  win.on('close', (e) => {
    if (!win.isMaximized()) { const { width, height } = win.getBounds(); config.bounds = { width, height }; } else config.bounds = { ...(config.bounds || {}), max: true };
    save();
    if (quitting || !config.site) return;
    e.preventDefault();
    win.hide();
    if (!config.saidTray) { config.saidTray = true; save(); say('Continuo aqui', `Avisos e impressão seguem funcionando. Para abrir, clique no ícone ${MAC ? 'na barra do alto' : 'ao lado do relógio'}.`); }
  });
  win.on('closed', () => { win = null; panel = null; });
  if (config.site) openPanel();
}
function layout() {
  if (!win || win.isDestroyed() || !panel) return;
  const [w, h] = win.getContentSize(), bar = win.isFullScreen() && (!off || off.isOnline()) ? 0 : BAR;
  panel.setBounds({ x: 0, y: bar, width: w, height: Math.max(0, h - bar) });
  panel.setVisible(mode === 'panel' && booted);
}
/** Mostra o painel ou uma tela do computador (home, queue, copy, printers, options). */
function show(v) {
  openWindow();
  mode = v === 'panel' ? 'panel' : 'gestor';
  if (mode === 'gestor') view = v;
  layout();
  redraw();
  if (win) (mode === 'panel' && panel ? panel.webContents : win.webContents).focus();
}
function openPanel(target) {
  if (!config.site) { openWindow(); return; }
  const url = target ? new URL(target, config.site + '/').href : config.panel || config.site + '/admin/';
  if (!win || win.isDestroyed()) { last = url; openWindow(); return; }
  if (panel) { if (target) panel.webContents.loadURL(url); show('panel'); return; }
  const go = last || url;
  last = null;
  panel = new WebContentsView({ webPreferences: { partition: PART, contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
  const wc = panel.webContents;
  panel.setBackgroundColor('#ffffff');
  wc.setUserAgent(ses().getUserAgent());
  win.contentView.addChildView(panel);
  booted = false;
  layout();
  guard(wc);
  keys(wc);
  let retry = null;
  const ready = () => { if (!booted) { booted = true; layout(); redraw(); } };
  wc.on('dom-ready', ready);
  wc.on('did-finish-load', async () => {
    if (off && !off.isOnline()) { const e = off.edits(wc.getURL()); if (e.length) run(inPage.refill(e)); }
    if (off && off.isOnline() && off.needLogin() && inPanel(wc.getURL()) && !/\/login/.test(wc.getURL())) { await off.session().catch(() => {}); off.sync(); } // acabou de entrar
    send('nav', { back: wc.navigationHistory.canGoBack() });
  });
  wc.on('did-fail-load', (_e, code, _d, url2, main) => {
    if (!main || code === -3) return;
    clearTimeout(retry);
    const page = last || (inPanel(url2) ? url2 : url);
    last = null;
    off.failed(code);
    retry = setTimeout(() => panel && !wc.isDestroyed() && wc.loadURL(page), off.isOnline() ? 15000 : 200);
  });
  wc.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') setTimeout(() => !wc.isDestroyed() && wc.reload(), 800); });
  wc.on('will-prevent-unload', (e) => { if (dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Sair sem salvar', 'Ficar na tela'], defaultId: 1, cancelId: 1, message: 'Sair desta tela?', detail: 'O que você digitou e não salvou se perde.' }) === 0) e.preventDefault(); });
  wc.on('page-title-updated', (_e, t) => win && win.setTitle(t || config.store || NAME));
  wc.on('enter-html-full-screen', layout);
  wc.on('leave-html-full-screen', layout);
  wc.loadURL(go);
  mode = 'panel';
}
/** O que é de fora da loja abre no navegador. Conversa do WhatsApp vai direto para o WhatsApp Web, que já fica conectado nele. */
function openOut(u) {
  if (!/^(https?:|mailto:|tel:)/.test(u)) return;
  try {
    const x = new URL(u), h = x.hostname.replace(/^www\./, ''), wa = h === 'wa.me' ? x.pathname.replace(/\D/g, '') : h === 'api.whatsapp.com' || (h === 'whatsapp.com' && x.pathname.startsWith('/send')) ? (x.searchParams.get('phone') || '').replace(/\D/g, '') : null;
    if (wa !== null) u = 'https://web.whatsapp.com/send?' + (wa ? 'phone=' + wa + '&' : '') + 'text=' + encodeURIComponent(x.searchParams.get('text') || '');
  } catch (e) { /* vai como veio */ }
  shell.openExternal(u);
}
function guard(wc) {
  const child = () => { const w = BrowserWindow.fromWebContents(wc); return w && w !== win ? w : null; };
  const out = (e, u) => {
    if (mine(u) || !/^(https?:|mailto:|tel:)/.test(u)) return;
    e.preventDefault();
    openOut(u);
    const w = child();
    if (w && !mine(wc.getURL())) setTimeout(() => !w.isDestroyed() && w.close(), 50); // janela aberta só para redirecionar
  };
  wc.on('will-navigate', out);
  wc.on('will-redirect', out);
  wc.setWindowOpenHandler(({ url: u }) => {
    if (inPanel(u) || u === 'about:blank') return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: icon(), titleBarStyle: 'default', webPreferences: { partition: PART, sandbox: true, contextIsolation: true, nodeIntegration: false } } };
    openOut(u);
    return { action: 'deny' };
  });
  wc.on('did-create-window', (w) => { w.setMenu(null); guard(w.webContents); keys(w.webContents); });
}
const acts = {
  reload: () => panel && panel.webContents.reload(), back: () => panel && panel.webContents.navigationHistory.canGoBack() && panel.webContents.navigationHistory.goBack(),
  zoom: (n) => { if (panel) panel.webContents.setZoomLevel(n ? panel.webContents.getZoomLevel() + n : 0); }, full: () => win && win.setFullScreen(!win.isFullScreen()),
};
function keys(wc) {
  wc.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown') return;
    const c = i.control || i.meta, k = i.key.toLowerCase(), hit = k === 'f5' || (c && k === 'r') ? () => (mode === 'panel' ? acts.reload() : null) : c && (k === '=' || k === '+') ? () => acts.zoom(0.5) : c && k === '-' ? () => acts.zoom(-0.5) : c && k === '0' ? () => acts.zoom(0) : i.alt && k === 'arrowleft' ? acts.back : k === 'f11' ? acts.full : c && k === ',' ? () => show('options') : null;
    if (hit) { e.preventDefault(); hit(); }
  });
}
const PLACES = () => (off ? off.pages() : []).filter(([u]) => !/[?&]id=/.test(u)).slice(0, 9);
function menu() {
  const p = PLACES();
  Menu.buildFromTemplate([
    ...p.map(([u, l]) => ({ label: l, click: () => openPanel(u) })), ...(p.length ? [{ type: 'separator' }] : []),
    { label: 'Ver o site da loja', click: () => openOut(config.site + '/') }, { label: 'Ajuda e suporte', click: () => openPanel('admin/central.php') }, { type: 'separator' },
    { label: 'Aumentar as letras', accelerator: 'CmdOrCtrl+=', click: () => acts.zoom(0.5) }, { label: 'Diminuir as letras', accelerator: 'CmdOrCtrl+-', click: () => acts.zoom(-0.5) }, { label: 'Tamanho normal', accelerator: 'CmdOrCtrl+0', click: () => acts.zoom(0) }, { label: 'Tela cheia', accelerator: 'F11', click: acts.full }, { type: 'separator' },
    { label: 'Ajustes do aplicativo', accelerator: 'CmdOrCtrl+,', click: () => show('options') }, { label: 'Fechar de vez', click: quit },
  ]).popup({ window: win });
}
const quit = () => {
  const n = hub ? hub.info().near : 0;
  if (n && dialog.showMessageBoxSync({ type: 'question', buttons: ['Fechar mesmo assim', 'Deixar aberto'], defaultId: 1, cancelId: 1, message: `${n} ${n === 1 ? 'aparelho do salão usa' : 'aparelhos do salão usam'} este computador`, detail: 'Tablets, cozinha e celulares do garçom ligados por ele param até o aplicativo abrir de novo.' }) === 1) return;
  quitting = true;
  app.quit();
};
function drawTray(force) {
  if (!tray) return;
  const q = off ? off.pending() : 0, stuck = off ? off.stuck() : 0, line = !config.site ? 'Falta ligar à loja' : off && !off.isOnline() ? 'Sem internet, usando o que está guardado' : alerts.on === false ? 'Entre no painel para receber os avisos' : alerts.n ? `${alerts.n} ${alerts.n === 1 ? 'pendência' : 'pendências'} na loja` : 'Tudo em dia';
  const key = [line, q, stuck, config.store, update.state, PLACES().length].join('|');
  if (tray.key === key && !force) return;
  tray.key = key;
  tray.setImage(dotted(MAC ? 18 : 16, alerts.n || stuck ? [38, 38, 220, 255] : off && !off.isOnline() ? [0, 150, 240, 255] : null)); // BGRA
  tray.setToolTip(`${config.store || NAME}\n${line}`.slice(0, 120));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: line, enabled: false }, ...(q ? [{ label: `${q} para enviar`, click: () => show('queue') }] : []), { type: 'separator' },
    { label: 'Abrir o painel', click: () => openPanel() }, ...PLACES().slice(1, 6).map(([u, l]) => ({ label: l, click: () => openPanel(u) })), { type: 'separator' },
    { label: 'Impressora', click: () => show('printers') }, { label: 'Cópia da loja', click: () => show('copy') }, { label: 'Ajustes', click: () => show('options') }, ...(update.state === 'ready' ? [{ label: `Instalar a versão ${update.version}`, click: () => api.restart() }] : []), { type: 'separator' }, { label: 'Fechar de vez', click: quit },
  ]));
  if (MAC) app.setBadgeCount(alerts.n); else if (win && !win.isDestroyed() && process.platform === 'win32') win.setOverlayIcon(alerts.n ? nativeImage.createFromPath(asset('badge.png')) : null, alerts.n ? `${alerts.n} pendências` : '');
}

/* ------------------------------------------------------------------ avisos */
function say(title, body, click) {
  if (!config.notify || !Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: icon(), silent: !config.sound });
  n.on('click', click || (() => show('panel')));
  n.show();
}
async function poll() {
  if (!off || !off.isOnline()) return;
  try {
    const r = await web(`${config.site}/admin/notify.php?n=${alerts.last}`, { headers: { Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (r.status === 401) { alerts = { on: false, n: 0, last: -1 }; redraw(); return; }
    const d = await r.json();
    if (!d.ok) return;
    const front = win && !win.isDestroyed() && win.isFocused() && mode === 'panel'; // com o painel na frente, ele mesmo mostra
    if (alerts.last >= 0 && !front) (d.events || []).slice(-6).forEach((e) => { say(str(e.title, 90), str(e.text, 220), () => openPanel(e.url)); if (win && !win.isDestroyed()) win.flashFrame(true); });
    alerts = { on: true, n: (d.counts || {}).total || 0, last: +d.last || 0 };
    redraw();
  } catch (e) { off.check(); }
}

/* ------------------------------------------------------------------ cópia da loja */
const copyCfg = () => (vault ? vault.json('copia', null) : null);
/** A cópia do dia vale depois das 18h; quem fecha antes ganha a dela na manhã seguinte. */
const slot = () => { const d = new Date(), h = new Date(d); h.setHours(18, 0, 0, 0); if (d < h) h.setDate(h.getDate() - 1); return h.getTime(); };
async function runCopy(byHand) {
  const c = copyCfg();
  if (!c || copy.run || !off || !off.isOnline()) return { error: !c ? 'Escolha a pasta e a senha primeiro.' : copy.run ? 'A cópia já está sendo feita.' : 'A cópia precisa de internet para buscar os dados da loja.' };
  copy = { ...copy, run: { step: 'dados', n: 0, of: 1 }, err: '' };
  redraw();
  try {
    const r = await Backup.run({ dir: c.dir, key: c.key, base: config.site, fetch: web, on: (step, n, of) => { copy.run = { step, n, of }; redraw(); }, extra: off.list().length ? off.list() : null });
    vault.write('copia', JSON.stringify({ ...copyCfg(), last: r }));
    copy = { run: null, err: '', at: Date.now() };
    redraw();
    return { ok: true };
  } catch (e) {
    const was = copy.err;
    copy = { run: null, err: e.message, code: e.code, at: Date.now() };
    redraw();
    if (!byHand && was !== e.message && e.code !== 'net') say('A cópia da loja não foi feita', e.message, () => show('copy'));
    return { error: e.message };
  }
}
function copyTick() { const c = copyCfg(); if (c && off && off.isOnline() && !off.needLogin() && !((c.last || {}).at > slot()) && Date.now() - copy.at > (copy.err ? 3600e3 : 0)) runCopy(false); }

/* ------------------------------------------------------------------ impressão */
function startEngine() {
  engine = new Engine({ dir: path.join(dataDir, 'fila'), app: 'gestor', version: app.getVersion(), station: config.station, name: config.name, agent: `GestorLoja/${app.getVersion()} FCGestao`, logo: makeLogo(dataDir), driver: require('../shared/driver-print') });
  engine.paused = !!config.paused;
  engine.on('change', redraw);
  engine.on('stuck', (p, msg) => { say(p.name, msg + ' O cupom está guardado e sai quando resolver.', () => show('printers')); send('sound', 'stuck'); });
  desk = makeDesk({ config, engine: () => engine, roles: () => state().roles, apply: applyPrinters, found: (p) => send('found', p), quitting: () => quitting });
  applyPrinters(false);
}
function applyPrinters(store = true) {
  if (store) save();
  engine.setup({ site: config.site, key: unlock(config.key), printers: config.printers });
  if (config.site && config.key && config.printers.length) { engine.start(); refreshRoles(); } else engine.stop(); // sem impressora aqui, quem imprime é outro computador
}
async function refreshRoles() { try { const c = (await engine.client.config()).config || {}; config.roles = c.roles || []; config.paper = c.paper || 80; save(); redraw(); } catch (e) { /* fica o que já tinha */ } }
/** Quem já entrou no painel liga a impressão com um toque: o aplicativo pede o código à loja e já usa. */
async function linkPrinting() {
  if (config.key && unlock(config.key)) return null;
  if (!off || !off.isOnline()) return 'Para ligar a impressão, este computador precisa de internet.';
  const s = await off.session().catch(() => null);
  if (!s) return 'Entre no painel da loja primeiro.';
  try {
    const r = await web(config.site + '/admin/impressao.php', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: s.csrf, op: 'pair' }).toString(), signal: AbortSignal.timeout(15000) }), d = await r.json();
    const p = await new StoreClient({ site: config.site, agent: `GestorLoja/${app.getVersion()}` }).pair(d.code, config.name);
    config.key = lock(p.key);
    Object.assign(config, { roles: (p.config || {}).roles || [], paper: (p.config || {}).paper || 80 });
    save();
    return null;
  } catch (e) { return 'Seu usuário não pode ligar a impressão. Peça para o dono da loja entrar neste computador ou liberar a tela Impressão.'; }
}

/* ------------------------------------------------------------------ o que a tela vê */
const ROLES = [{ id: 'caixa', name: 'Caixa' }, { id: 'a4', name: 'Folha A4' }];
function state() {
  const h = hub ? hub.info() : { on: false, near: 0 };
  stayAwake(h.on && h.up);
  const c = copyCfg(), snap = engine ? engine.snapshot() : { printers: [], jobs: [], net: {}, waiting: 0, today: 0, paused: false };
  return {
    ...snap, ready: !!config.site, app: NAME, mode, view, booted, site: config.site, store: config.store || NAME, logo: config.logo, seg: config.seg || '', color: barColor(), ink: ink(barColor()), linked: !!config.key, link, roles: config.roles.length ? config.roles : ROLES, profiles: makeDesk.profiles(), paper: config.paper, name: config.name, version: app.getVersion(), update, os: process.platform, full: !!(win && !win.isDestroyed() && win.isFullScreen()),
    online: !off || off.isOnline(), busy: !!off && off.busy(), login: alerts.on === false || (!!off && off.needLogin()), user: off && off.who() ? off.who().name : '', can: !!(off && off.who() && off.who().copy), alerts: alerts.n, queue: off ? off.list() : [], data: off ? off.info() : { counts: {}, at: 0, pages: 0 },
    hub: { ...h, qr: qrOf(h.url), can: off && off.who() ? off.who().mesa || 0 : 0 },
    options: { autostart: config.autostart, notify: config.notify, sound: config.sound },
    copy: c ? { on: true, dir: c.dir, last: c.last || null, err: copy.err, run: copy.run, list: Backup.list(c.dir).map(({ day, size }) => ({ day, size })), here: fs.existsSync(c.dir) } : { on: false },
  };
}
const api = {
  get: () => state(),
  async enter({ site }) {
    const s = cleanSite(site);
    if (!s) return { error: 'Confira o endereço da loja. Exemplo: sualoja.com.br' };
    const was = { ...config };
    config.site = s;
    const d = await brand();
    if (!d || !d.ok) { Object.assign(config, was); return { error: d ? 'Não achei a loja neste endereço.' : 'Não achei a loja neste endereço. Confira a internet e o que você digitou.' }; }
    const at = cleanSite(String(d.panel || ''));
    if (at) config.site = at;
    link = null;
    save();
    openStore();
    applyPrinters();
    openPanel();
    redraw();
    return { ok: true };
  },
  show: ({ v }) => { if (['panel', 'home', 'queue', 'copy', 'printers', 'options', 'mesas'].includes(v)) show(v); return { ok: true }; },
  open: ({ url }) => { openPanel(/^\/|^https?:/.test(url || '') && (url.startsWith('/') || mine(url)) ? url : undefined); return { ok: true }; },
  look: ({ k }) => { if (off.isOnline()) { const p = { produtos: 'crud.php?e=products', clientes: 'crm.php', pedidos: 'orders.php', agenda: 'agenda.php', contas: 'financeiro.php' }[k]; openPanel('admin/' + (p || '')); } else openPanel(new URL('/__gestor/' + str(k, 20), config.site).href); return { ok: true }; },
  nav: ({ to }) => { ({ back: acts.back, reload: acts.reload, menu })[to]?.(); return { ok: true }; },
  sync: async () => { if (!off.isOnline()) { await off.check(); if (!off.isOnline()) return { error: 'Ainda sem internet.' }; } await off.sync(); return { ok: true }; },
  resolve: ({ id, picks }) => ({ ok: off.resolve(str(id, 40), picks || {}) }), retry: ({ id }) => ({ ok: off.retry(str(id, 40)) }), discard: ({ id }) => ({ ok: off.discard(str(id, 40)) }),
  item({ id }) { const i = off.list().find((x) => x.id === id); if (i) openPanel(i.page); return { ok: !!i }; },
  async copyDir() { const r = await dialog.showOpenDialog(win, { title: 'Onde guardar a cópia da loja', buttonLabel: 'Guardar aqui', properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? {} : { dir: r.filePaths[0] }; },
  async copySet({ dir, pass }) {
    if (!off || !off.who() || !off.who().copy) return { error: 'Só o dono da loja liga a cópia. Entre no painel com o usuário dele.' };
    if (!dir || !fs.existsSync(dir)) return { error: 'Escolha a pasta ou o pendrive.' };
    if (String(pass || '').length < 8) return { error: 'Use uma senha com 8 letras ou números, no mínimo.' };
    const at = path.basename(dir).startsWith('Cópia da loja') ? dir : path.join(dir, `Cópia da loja ${config.store}`.replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 80));
    try { fs.mkdirSync(at, { recursive: true }); fs.accessSync(at, fs.constants.W_OK); } catch (e) { return { error: 'Não consigo gravar nesta pasta. Escolha outra.' }; }
    vault.write('copia', JSON.stringify({ dir: at, key: await Backup.newKey(pass) }));
    copy = { run: null, err: '', at: 0 };
    runCopy(true);
    return { ok: true };
  },
  /** Liga este computador como ponte do salão: a loja dá a chave a quem cuida de Mesas e cardápio. */
  async hubOn() {
    if (!off.isOnline()) return { error: 'Para ligar, este computador precisa de internet. Depois ele funciona sem ela.' };
    const s = await off.session().catch(() => null);
    if (!s) return { error: 'Entre no painel da loja primeiro.' };
    if (s.mesa !== 2) return { error: s.mesa ? 'Seu usuário não muda Mesas e cardápio. Peça para o dono da loja entrar neste computador.' : 'O pedido na mesa ainda não está ligado nesta loja.' };
    const r = await web(config.site + '/admin/mesas.php', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: s.csrf, op: 'ponte', nome: config.name }).toString(), signal: AbortSignal.timeout(15000) }), d = await r.json().catch(() => ({}));
    if (!d.ok) return { error: d.error || 'A loja não respondeu. Tente de novo em instantes.' };
    await hub.link(d);
    return { ok: true };
  },
  async hubOff() { return (await hub.unlink()) ? { ok: true } : { error: 'Ainda há toques do salão para enviar. Espere a loja receber.' }; },
  hubDrop: ({ ref }) => { hub.drop(str(ref, 60)); return { ok: true }; }, hubRetry: ({ ref }) => { hub.retry(str(ref, 60)); return { ok: true }; }, hubMoved: () => { hub.sawMove(); return { ok: true }; },
  copyNow: () => runCopy(true),
  copyShow: () => { const c = copyCfg(); if (c) shell.openPath(c.dir); return { ok: true }; },
  copyOff: () => { vault.del('copia'); copy = { run: null, err: '', at: 0 }; redraw(); return { ok: true }; },
  async copyOpen({ day, pass }) {
    const c = copyCfg(), f = c && Backup.list(c.dir).find((x) => x.day === day);
    if (!f) return { error: 'Esta cópia não está mais na pasta.' };
    try { await Backup.check(f.file, { pass: String(pass || '') }); } catch (e) { return { error: e.message }; }
    const r = process.env.GESTOR_ABRIR ? { filePaths: [process.env.GESTOR_ABRIR] } : await dialog.showOpenDialog(win, { title: 'Onde abrir a cópia', buttonLabel: 'Abrir aqui', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled) return {};
    const x = await Backup.extract(f.file, { pass: String(pass) }, r.filePaths[0]);
    shell.openPath(x.dir);
    return { ok: true, ...x };
  },
  async add(p) { const e = await linkPrinting(); return e ? { error: e } : desk.add(p); },
  pause: ({ on }) => { config.paused = engine.paused = !!on; save(); engine.kick(0); redraw(); return { ok: true }; },
  option({ k, v }) { if (!['autostart', 'notify', 'sound'].includes(k)) return { error: 'Ajuste desconhecido.' }; config[k] = !!v; save(); if (k === 'autostart') autostart(); redraw(); return { ok: true }; },
  rename({ name }) { config.name = str(name, 40) || config.name; save(); engine.setup({ site: config.site, key: unlock(config.key), printers: config.printers, name: config.name }); redraw(); return { ok: true }; },
  /** Trocar de loja: o que falta enviar precisa sair antes. O guardado da loja antiga fica trancado no lugar dele. */
  async leave() {
    if (off && off.pending()) return { error: 'Ainda há alterações para enviar. Resolva essa lista antes de trocar de loja.' };
    if (hub && hub.isOn() && !(await hub.unlink())) return { error: 'Ainda há toques do salão para enviar. Espere a loja receber antes de trocar.' };
    engine.stop(); if (off) { off.close(); ses().protocol.isProtocolHandled('https') && ses().protocol.unhandle('https'); }
    off = null; hub = null; vault = null; alerts = { on: null, n: 0, last: -1 };
    Object.assign(config, { site: '', key: '', store: '', logo: '', seg: '', icon: '', brandKey: '', panel: '', roles: [], printers: [] }); appIcon = null;
    save();
    if (panel) { win.contentView.removeChildView(panel); panel.webContents.close(); panel = null; }
    ses().clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb'] }).catch(() => {});
    engine.setup({ site: '', key: '', printers: [] }); mode = 'gestor'; booted = false; redraw();
    return { ok: true };
  },
  forgetLink() { link = null; return { ok: true }; },
  dev: ({ k }) => { const l = { whatsapp: 'https://wa.me/5547997804703?text=' + encodeURIComponent(`Olá, Jean! Preciso de ajuda com o aplicativo ${NAME}.`), instagram: 'https://www.instagram.com/jean.almeida.czo/', linkedin: 'https://www.linkedin.com/in/jeanc-almeida', github: 'https://github.com/JEAN-ALMEIDA-CZO', portfolio: 'https://portifolio.athos.app.br' }[k]; if (l) openOut(l); return { ok: !!l }; },
  async restart() { if (update.state === 'ready') { if (hub) await hub.stop(true).catch(() => {}); bye = true; quitting = true; engine.stop(); if (off) off.close(); require('electron-updater').autoUpdater.quitAndInstall(true, true); } return { ok: true }; },
};
for (const k of ['scan', 'probe', 'edit', 'adjust', 'remove', 'test', 'sheet', 'openDrawer', 'again', 'cancel', 'preview']) api[k] = (a) => desk[k](a);
for (const [k, fn] of Object.entries(api)) ipcMain.handle('ai:' + k, async (e, a) => {
  if (!win || e.sender !== win.webContents) return null;
  try { return await fn(a && typeof a === 'object' ? a : {}); } catch (err) { return { error: 'Não deu certo: ' + err.message }; }
});

/* ------------------------------------------------------------------ começo, versões novas e arquivo de configuração da versão 2 */
function autostart() { if (!DEV) app.setLoginItemSettings({ openAtLogin: !!config.autostart, openAsHidden: true, args: ['--hidden'] }); }
function updates() {
  if (DEV) return;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', (i) => { update = { state: 'ready', version: i.version }; redraw(); });
  autoUpdater.on('error', () => {});
  const look = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(look, 15000);
  setInterval(look, 4 * 3600e3);
  setInterval(() => { const h = new Date().getHours(); if (update.state === 'ready' && h >= 2 && h < 6 && !engine.spool.waiting().length && !copy.run && !(off && off.busy()) && !(hub && hub.info().near) && !(win && win.isVisible())) api.restart(); }, 6e5);
}
/** gestor-loja://entrar?loja=…  só preenche o endereço: quem confirma é a pessoa. */
function openLink(url) { try { const u = new URL(url), s = cleanSite(u.searchParams.get('loja')); if (u.protocol === SCHEME + ':' && s && !config.site) { link = { site: s }; redraw(); } } catch (e) { /* não é nosso */ } openWindow(); }
/** Arquivo .fcprint que o painel da loja gera: traz o endereço e a chave de impressão. */
async function importFile(file) {
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\ufeff/, '')), s = cleanSite(d.site);
    if (d.tipo !== 'feliz-cristais-impressora' || !s || !d.chave) return;
    if (config.site && config.site !== s) { dialog.showErrorBox(NAME, 'Este arquivo é de outra loja. Para trocar, abra Ajustes e escolha Trocar de loja.'); return; }
    config.key = lock(String(d.chave));
    save();
    if (!config.site) await api.enter({ site: s }); else applyPrinters();
  } catch (e) { /* arquivo de outra coisa */ }
}
const linkIn = (a) => a.find((x) => x.startsWith(SCHEME + '://')), fileIn = (a) => a.find((x) => /\.fcprint$/i.test(x) && fs.existsSync(x));
if (process.defaultApp && process.argv.length >= 2) app.setAsDefaultProtocolClient(SCHEME, process.execPath, [path.resolve(process.argv[1])]); else app.setAsDefaultProtocolClient(SCHEME);
app.on('open-url', (e, u) => { e.preventDefault(); app.whenReady().then(() => openLink(u)); });
app.on('open-file', (e, f) => { e.preventDefault(); app.whenReady().then(() => importFile(f)); });
app.on('second-instance', (_e, argv) => { const l = linkIn(argv), f = fileIn(argv); if (l) openLink(l); else { show('panel'); if (f) importFile(f); } });
app.on('activate', () => show('panel'));
app.on('window-all-closed', () => { if (!config.site) app.quit(); });
let bye = false;
app.on('before-quit', (e) => {
  if (hub && !bye) { e.preventDefault(); bye = true; quitting = true; hub.stop(true).catch(() => {}).finally(() => app.quit()); return; } // avisa a loja que fechou de propósito
  quitting = true;
  if (engine) engine.stop();
  if (off) off.close();
});
app.whenReady().then(() => {
  const old = read(CONFIG, null);
  config = Object.assign(config, legacy.upgrade(old, { uuid: () => crypto.randomUUID(), host: NEW.name, lock }) || {});
  if (!config.station) config.station = crypto.randomUUID();
  save();
  if (config.site) openStore();
  startEngine();
  tray = new Tray(dotted(MAC ? 18 : 16));
  tray.on('click', () => show(mode === 'panel' ? 'panel' : view));
  drawTray();
  autostart();
  updates();
  if (MAC) Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]));
  setInterval(poll, 15000);
  setInterval(copyTick, 6e5);
  setInterval(() => off && off.isOnline() && off.refresh(), 6e5);
  setTimeout(() => { if (off) { poll(); off.sync().then(() => off.refresh()); } }, 4000);
  setTimeout(copyTick, 3 * 6e4);
  const f = fileIn(process.argv), l = linkIn(process.argv), hidden = config.site && (process.argv.includes('--hidden') || app.getLoginItemSettings().wasOpenedAsHidden);
  if (l) openLink(l); else if (!hidden) openWindow();
  if (f) importFile(f);
});
