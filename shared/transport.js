/**
 * Como os comandos chegam à impressora e como o programa sabe que saiu.
 *
 *   net     impressora na rede (porta 9100). Pergunta o estado antes, e no fim espera a impressora dizer que terminou.
 *   system  impressora instalada no Windows, Mac ou Linux, em modo direto (RAW). Acompanha o trabalho até ele sair da fila do sistema.
 *
 * print() resolve quando o papel saiu. Se a impressora parar (sem papel, tampa aberta) ele espera, avisando por onState, porque o que já
 * foi enviado continua na memória dela e sai sozinho quando alguém resolver. Erro com .sent = true: parte pode ter saído.
 */
'use strict';
const net = require('net');
const os = require('os');
const path = require('path');
const fs = require('fs');
const { spawn, execFile } = require('child_process');
const { ask, readStatus } = require('./escpos');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class PrintError extends Error {
  constructor(state, message, sent = false) { super(message); this.state = state; this.sent = sent; }
}
const SAY = { cover: 'A tampa está aberta.', paper: 'Acabou o papel.', cutter: 'A guilhotina travou.', offline: 'A impressora está desligada ou sem cabo.', error: 'A impressora parou com erro.' };

/* ------------------------------------------------------------------ rede */
class NetLink {
  constructor(host, port) { this.host = host; this.port = port || 9100; this.rx = []; this.wait = null; this.dead = null; }
  open(ms = 4000) {
    return new Promise((ok, no) => {
      const s = net.connect({ host: this.host, port: this.port });
      this.s = s;
      const t = setTimeout(() => { s.destroy(); no(new PrintError('offline', SAY.offline)); }, ms);
      s.setNoDelay(true);
      s.setKeepAlive(true, 5000);
      s.once('connect', () => { clearTimeout(t); ok(this); });
      s.on('data', (d) => { this.rx.push(...d); if (this.wait) this.wait(); });
      s.on('error', (e) => { this.dead = e; clearTimeout(t); no(new PrintError('offline', SAY.offline)); if (this.wait) this.wait(); });
      s.on('close', () => { this.dead = this.dead || new Error('fechou'); if (this.wait) this.wait(); });
    });
  }
  write(buf) { return new Promise((ok, no) => { if (this.dead) return no(this.dead); this.s.write(buf, (e) => (e ? no(e) : ok())); }); }
  /** Primeiro byte que passa no teste. undefined se não vier a tempo ou a conexão cair. */
  async byte(test, ms) {
    const end = Date.now() + ms;
    for (;;) {
      const i = this.rx.findIndex(test);
      if (i >= 0) return this.rx.splice(i, 1)[0];
      const left = end - Date.now();
      if (left <= 0 || this.dead) return undefined;
      await new Promise((r) => { const t = setTimeout(r, left); this.wait = () => { clearTimeout(t); r(); }; });
      this.wait = null;
    }
  }
  /** Estado da impressora: ok, paper, cover, cutter, error, offline, ou '' quando ela não responde perguntas. */
  async status(ms = 700) {
    const r = {};
    this.rx = this.rx.filter((b) => (b & 0x93) !== 0x12); // sobra de resposta antiga
    for (const n of [1, 2, 3, 4]) {
      await this.write(ask(n));
      r[n] = await this.byte((b) => (b & 0x93) === 0x12, ms);
      if (r[n] === undefined && n === 1) return '';
    }
    return readStatus(r) || '';
  }
  close() { try { this.s.end(); setTimeout(() => this.s.destroy(), 500).unref(); } catch (e) { /* já fechou */ } }
}

const netPrinter = {
  async status(p) {
    const l = new NetLink(p.host, p.port);
    try { await l.open(2500); return await l.status(); } catch (e) { return 'offline'; } finally { l.close(); }
  },
  async print(p, buf, { onState = () => {}, stop = () => false } = {}) {
    const l = new NetLink(p.host, p.port);
    let sent = false;
    try {
      await l.open();
      const first = await l.status();
      if (first && first !== 'ok') throw new PrintError(first, SAY[first]);
      sent = true;
      for (let i = 0; i < buf.length; i += 4096) await l.write(buf.subarray(i, i + 4096)); // a impressora segura a conexão quando a memória dela enche
      if (!first) { await sleep(1200); if (l.dead) throw l.dead; return { confirmed: false }; } // marca que não responde: foi entregue
      await l.write(Buffer.from([0x1d, 0x72, 1])); // GS r 1: só responde quando tudo antes dele foi impresso
      let quiet = 0, was = 'ok';
      for (;;) {
        const b = await l.byte((x) => (x & 0x90) === 0, 1500);
        if (b !== undefined) { onState('ok'); return { confirmed: true }; }
        if (l.dead) throw new PrintError('offline', SAY.offline, true);
        const st = await l.status();
        if (st !== was) { was = st; onState(st || 'ok'); }
        quiet = st === 'ok' ? quiet + 1 : 0;
        if (quiet >= 14) return { confirmed: false }; // parada há mais de 20 s, sem erro e sem resposta: não conhece a pergunta, mas imprimiu
        if (stop()) throw new PrintError(st || 'error', SAY[st] || 'Impressão interrompida.', true);
      }
    } catch (e) {
      if (e instanceof PrintError) { e.sent = e.sent || sent; throw e; }
      throw new PrintError('offline', SAY.offline, sent);
    } finally { l.close(); }
  },
  /** Marca e modelo, quando a impressora sabe dizer (GS I 66 e 67). */
  async identify(host, port = 9100, ms = 600) {
    const l = new NetLink(host, port);
    try {
      await l.open(ms);
      const read = async (n) => {
        l.rx.length = 0;
        await l.write(Buffer.from([0x1d, 0x49, n]));
        await l.byte((b) => b === 0, ms);
        return Buffer.from(l.rx).toString('latin1').replace(/[^\x20-\x7e]/g, '').replace(/^_/, '').slice(0, 40);
      };
      const st = await l.status(400), brand = st ? await read(66) : '', model = st ? await read(67) : '';
      return { host, port, answers: st !== '', state: st, name: [brand, model].filter(Boolean).join(' ') };
    } catch (e) { return null; } finally { l.close(); }
  },
};

/** Procura impressoras na rede da loja: a porta 9100 de cada endereço da mesma faixa. */
async function scanNet({ nets = null, port = 9100, onFound = () => {}, parallel = 48 } = {}) {
  const hosts = nets || (() => {
    const out = new Set();
    for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) {
      if (i.family !== 'IPv4' || i.internal || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address)) continue; // só rede particular
      const base = i.address.split('.').slice(0, 3).join('.');
      for (let n = 1; n < 255; n++) if (`${base}.${n}` !== i.address) out.add(`${base}.${n}`);
    }
    return [...out];
  })();
  const found = [], open = (h) => new Promise((r) => {
    const s = net.connect({ host: h, port }), t = setTimeout(() => { s.destroy(); r(false); }, 450);
    s.once('connect', () => { clearTimeout(t); s.destroy(); r(true); });
    s.once('error', () => { clearTimeout(t); r(false); });
  });
  let k = 0;
  await Promise.all(Array.from({ length: Math.min(parallel, hosts.length) }, async () => {
    while (k < hosts.length) {
      const h = hosts[k++];
      if (await open(h)) { const d = await netPrinter.identify(h, port); if (d) { found.push(d); onFound(d); } }
    }
  }));
  return found;
}

/* ------------------------------------------------------------------ Windows */
class WinSpool {
  constructor() { this.p = null; this.seq = 0; this.open = new Map(); }
  start() {
    if (this.p) return;
    const file = path.join(__dirname, 'win-spool.ps1').replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
    const p = spawn(process.env.FC_POWERSHELL || path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    this.p = p;
    let acc = '', err = '';
    p.stdout.on('data', (d) => {
      acc += d.toString('latin1');
      for (let i; (i = acc.indexOf('\n')) >= 0;) {
        const l = acc.slice(0, i).trim();
        acc = acc.slice(i + 1);
        if (!l) continue;
        try { const m = JSON.parse(Buffer.from(l, 'base64').toString('utf8')), w = this.open.get(m.id); if (w) { this.open.delete(m.id); clearTimeout(w.t); m.error ? w.no(new Error(m.error)) : w.ok(m.r); } } catch (e) { /* linha que não é resposta */ }
      }
    });
    p.stderr.on('data', (d) => { err = (err + d.toString('latin1')).slice(-600); });
    const end = () => { if (this.p !== p) return; this.p = null; for (const w of this.open.values()) { clearTimeout(w.t); w.no(new Error('A parte que fala com o Windows parou. ' + err)); } this.open.clear(); };
    p.on('error', end);
    p.on('exit', end);
    p.stdin.on('error', () => {});
  }
  call(op, args = {}, ms = 30000) {
    this.start();
    const id = ++this.seq;
    return new Promise((ok, no) => {
      const t = setTimeout(() => { this.open.delete(id); no(new Error('O Windows demorou para responder.')); }, ms);
      this.open.set(id, { ok, no, t });
      this.p.stdin.write(Buffer.from(JSON.stringify({ id, op, ...args }), 'utf8').toString('base64') + '\n');
    });
  }
  stop() { const p = this.p; this.p = null; if (p) { try { p.stdin.end(); } catch (e) { /* já fechou */ } } }
}
const win = new WinSpool();
/** Estado que o Windows informa da impressora (Win32_Printer). */
const winState = (i) => (!i ? 'offline' : i.offline ? 'offline' : { 4: 'paper', 5: '', 7: 'cover', 8: 'error', 9: 'offline', 10: 'error' }[i.err] || 'ok');
/** Situação do trabalho na fila do Windows (JOB_STATUS_*). -1 = já saiu da fila. */
const winJob = (s) => (s < 0 || s & 0x1080 ? 'done' : s & 0x104 ? 'gone' : s & 0x40 ? 'paper' : s & 0x20 ? 'offline' : s & 0x402 ? 'error' : s & 1 ? 'paused' : 'run');

/* ------------------------------------------------------------------ Mac e Linux */
const cups = (cmd, args, input) => new Promise((ok, no) => {
  const c = execFile(cmd, args, { env: { ...process.env, LC_ALL: 'C', LANG: 'C' }, timeout: 20000 }, (e, out, err) => (e ? no(new Error(String(err || e.message).trim().slice(0, 200))) : ok(String(out))));
  if (input) { c.stdin.on('error', () => {}); c.stdin.end(input); }
});
const cupsState = (t) => (/media-empty|media-needed/.test(t) ? 'paper' : /cover-open|door-open/.test(t) ? 'cover' : /offline|not-responding|connecting-to-device/.test(t) ? 'offline' : /disabled|paused/.test(t) ? 'error' : /idle|printing|enabled/.test(t) ? 'ok' : '');

const systemPrinter = {
  async status(p) {
    if (process.platform === 'win32') return winState((await win.call('list')).find((x) => x.name === p.queue));
    try { return cupsState(await cups('lpstat', ['-l', '-p', p.queue])); } catch (e) { return 'offline'; }
  },
  async print(p, buf, { onState = () => {}, stop = () => false, title = 'Acendia' } = {}) {
    const windows = process.platform === 'win32';
    let job, was = 'ok';
    try {
      job = windows ? await win.call('raw', { printer: p.queue, title, data: buf.toString('base64') }) : (/request id is (\S+)/.exec(await cups('lp', ['-d', p.queue, '-o', 'raw', '-t', title], buf)) || [])[1];
    } catch (e) { throw new PrintError('error', 'O sistema não aceitou o cupom: ' + e.message); }
    if (!job) return { confirmed: false };
    for (let i = 0; ; i++) { // só terminou quando o trabalho sai da fila do sistema
      await sleep(i < 10 ? 300 : 1000);
      let st;
      try {
        if (windows) st = winJob(await win.call('job', { printer: p.queue, job }));
        else {
          const there = (await cups('lpstat', ['-o', p.queue])).split('\n').some((l) => l.split(/\s/)[0] === job);
          const q = there && i % 5 === 4 ? await systemPrinter.status(p) : 'ok';
          st = !there ? 'done' : q === 'ok' || q === '' ? 'run' : q;
        }
      } catch (e) { st = 'run'; }
      if (st === 'done') { onState('ok'); return { confirmed: true }; }
      if (st === 'gone') throw new PrintError('error', 'O cupom foi apagado da fila do computador.', true);
      if (st === 'run' && windows && i > 15 && i % 5 === 0) { const q = await systemPrinter.status(p).catch(() => 'ok'); if (q !== 'ok' && q) st = q; }
      const shown = st === 'run' ? was : st === 'paused' ? 'error' : st;
      if (shown !== was) { was = shown; onState(was); }
      if (stop()) { await (windows ? win.call('cancel', { printer: p.queue, job }) : cups('cancel', [job])).catch(() => {}); throw new PrintError(was === 'ok' ? 'error' : was, SAY[was] || 'Impressão interrompida.', true); }
    }
  },
  /** Impressoras instaladas no computador, com a porta quando o sistema diz. */
  async list() {
    if (process.platform === 'win32') return (await win.call('list')).map((x) => ({ queue: x.name, driver: x.driver, port: x.port, state: winState(x), main: x.main }));
    try {
      const out = await cups('lpstat', ['-v']), main = (/: (\S+)/.exec(await cups('lpstat', ['-d']).catch(() => '')) || [])[1];
      return [...out.matchAll(/^device for (.+?): (.+)$/gm)].map((m) => ({ queue: m[1], port: m[2], driver: '', state: '', main: m[1] === main }));
    } catch (e) { return []; }
  },
};

/** Impressora de cupom pelo nome, driver ou porta. Serve para já vir marcada na escolha. */
const THERMAL = /tm-?[tmu]\d|receipt|cupom|termic|thermal|\bpos[- ]?\d|elgin|\bi[789]\b|bematech|mp-?\d{4}|daruma|dr[78]00|tanca|tp-?\d{3}|control ?id|print ?id|sweda|gertec|star tsp|xprinter|xp-?\d{2}|58mm|80mm/i;
const looksThermal = (s) => THERMAL.test(s);
const looksEpson = (s) => /epson|\btm-?[tmu]\d/i.test(s);

module.exports = { netPrinter, systemPrinter, scanNet, PrintError, SAY, looksThermal, looksEpson, winState, winJob, cupsState, win };
