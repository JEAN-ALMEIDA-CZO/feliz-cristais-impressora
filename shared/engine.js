/**
 * O motor da impressão, igual no Acendia Impressão e no Gestor da loja.
 *   consulta a loja → guarda na fila deste computador → manda para a impressora do lugar → conta para a loja o que saiu
 * Cada impressora tem a sua vez: uma sem papel não segura a outra. Eventos: 'change' (algo na tela mudou), 'printed', 'stuck', 'jobs'.
 */
'use strict';
const { EventEmitter } = require('events');
const E = require('./escpos');
const T = require('./transport');
const { Spool } = require('./spool');
const { StoreClient } = require('./store-client');

class Engine extends EventEmitter {
  /** o: dir, app ('impressao'|'gestor'), version, station, name, agent, logo(src, maxW, maxH) → Bitmap, driver(printer, job) → imprime HTML pelo sistema */
  constructor(o) {
    super();
    this.o = o;
    this.spool = new Spool(o.dir);
    this.client = new StoreClient({ agent: o.agent });
    this.printers = [];
    this.live = {}; // id da impressora → { state, msg, job }
    this.net = { on: null, msg: '', at: 0, code: '' };
    this.paused = false;
    this.logos = new Map();
    this.timer = null;
  }
  setup({ site, key, printers, name }) {
    Object.assign(this.client, { site, key });
    if (name) this.o.name = name;
    this.printers = printers || [];
    for (const p of this.printers) this.live[p.id] = this.live[p.id] || { state: '', msg: '' };
    this.emit('change');
  }
  start() { this.stopped = false; this.kick(0); this.watch(); }
  stop() { this.stopped = true; clearTimeout(this.timer); clearTimeout(this.watcher); T.win.stop(); }

  /* ---------------------------------------------------------------- loja */
  kick(ms = 150) { clearTimeout(this.timer); if (!this.stopped) this.timer = setTimeout(() => this.sync(), ms); }
  async sync() {
    if (this.syncing) { this.again = true; return; }
    if (this.stopped || !this.client.site || !this.client.key) return;
    this.syncing = true;
    this.again = false;
    let wait = 5000;
    const untold = this.spool.untold(), open = this.spool.waiting().filter((j) => !j.id.startsWith('local-'));
    const roles = [...new Set(this.printers.flatMap((p) => p.roles))];
    try {
      const r = await this.client.sync({
        station: this.o.station, app: this.o.app, version: this.o.version, roles: roles.length ? roles : ['caixa'],
        max: this.paused || !this.printers.length ? 0 : Math.max(0, 10 - open.length),
        done: untold.filter((j) => j.st === 'done').map((j) => +j.id), fail: Object.fromEntries(untold.filter((j) => j.st === 'fail').map((j) => [j.id, j.err || 'Não imprimiu.'])),
        hold: Object.fromEntries(open.map((j) => [j.id, this.why(j)])),
        info: { name: this.o.name, printers: this.printers.flatMap((p) => p.roles.map((role) => ({ role, name: p.name, state: (this.live[p.id] || {}).state || '', msg: '' }))).slice(0, 8) },
      });
      this.spool.told(untold.map((j) => j.id));
      for (const id of r.drop || []) if ((this.spool.get(id) || {}).st === 'wait') this.spool.drop(id); // outro computador assumiu ou a loja tirou da fila
      let n = 0;
      for (const j of r.jobs || []) if (this.spool.add(j)) n++;
      const was = this.net.on;
      this.net = { on: true, msg: '', at: Date.now(), code: '' };
      wait = Math.max(1, Math.min(30, r.every || 5)) * 1000;
      this.fails = 0;
      if (n) this.emit('jobs', n);
      if (n || was !== true || untold.length || (r.drop || []).length) this.emit('change');
      if (untold.length && this.spool.untold().length) this.again = true;
    } catch (e) {
      this.fails = (this.fails || 0) + 1;
      wait = e.code === 'key' ? 60000 : Math.min(30000, 3000 * this.fails);
      const was = this.net.on, msg = this.net.msg;
      this.net = { on: false, msg: e.message, at: this.net.at, code: e.code || '' };
      if (was !== false || msg !== e.message) this.emit('change');
    } finally { this.syncing = false; }
    this.work();
    this.kick(this.again ? 200 : wait);
  }
  /** Uma conversa de cada vez com cada impressora: a maioria só aceita uma conexão. */
  lock(p, fn) {
    const l = (this.live[p.id] = this.live[p.id] || { state: '', msg: '' });
    const turn = (l.turn || Promise.resolve()).then(fn, fn);
    l.turn = turn.catch(() => {});
    return turn;
  }
  why(j) { const p = this.printerFor(j), l = p && this.live[p.id]; return !p ? 'Nenhuma impressora escolhida.' : l && T.SAY[l.state] ? T.SAY[l.state] : ''; }

  /* ---------------------------------------------------------------- impressoras */
  /** Quem imprime este cupom: a do lugar; sem ela, a do caixa; sem ela, a primeira que não seja de folha. */
  printerFor(j) {
    if (j.to) return this.printers.find((p) => p.id === j.to) || null;
    const has = (r) => this.printers.find((p) => p.roles.includes(r));
    return has(j.role) || (j.role === 'a4' ? null : has('caixa') || this.printers.find((p) => !p.roles.includes('a4'))) || (j.role === 'a4' ? this.printers.find((p) => p.kind === 'driver') || null : null);
  }
  work() {
    if (this.stopped || this.paused) return;
    for (const p of this.printers) if (!this.busy(p.id)) this.run(p);
  }
  busy(id) { return this.live[id] && this.live[id].busy; }
  async run(p) {
    const l = (this.live[p.id] = this.live[p.id] || { state: '', msg: '' });
    l.busy = true;
    try {
      for (;;) {
        const j = this.stopped || this.paused ? null : this.spool.waiting().find((x) => x.st === 'wait' && this.printerFor(x) === p && !(x.next > Date.now()));
        if (!j) break;
        l.job = j.id;
        this.spool.set(j.id, { st: 'sending' });
        this.emit('change');
        try {
          await this.print(p, j, (s) => { this.see(p, s); });
          this.spool.done(j.id);
          this.see(p, 'ok');
          this.emit('printed', j, p);
        } catch (e) {
          const known = e instanceof T.PrintError;
          if (!known && (j.tries || 0) >= 2) { this.spool.fail(j.id, e.message); this.see(p, 'error'); } else {
            this.spool.set(j.id, { st: 'wait', tries: (j.tries || 0) + 1, again: j.again || !!e.sent, err: e.message, next: Date.now() + 2500 });
            this.see(p, known ? e.state : 'error');
          }
          this.kick();
          break;
        } finally { l.job = null; }
        this.kick();
      }
    } finally { l.busy = false; this.emit('change'); }
  }
  /** Anota o estado e avisa quando a impressora para ou volta. */
  see(p, state) {
    const l = this.live[p.id];
    if (!l || l.state === state) return;
    const bad = !!T.SAY[state], was = !!T.SAY[l.state];
    l.state = state;
    l.msg = T.SAY[state] || '';
    if (bad && !was) this.emit('stuck', p, l.msg);
    if (!bad && was) this.emit('back', p);
    this.emit('change');
    this.kick(400);
  }
  async print(p, j, onState) {
    const stop = () => this.stopped || !this.printers.includes(p) || (this.spool.get(j.id) || { st: 'gone' }).st === 'gone';
    if (j.html || p.kind === 'driver') return this.o.driver(p, j);
    const prof = this.profile(p), src = (j.doc.blocks.find((b) => b.t === 'logo') || {}).src;
    const buf = E.render(j.doc, prof, { copies: j.copies, drawer: j.doc.drawer && !j.again && p.drawer !== false, pin: p.pin, again: j.again, logo: src ? await this.logo(src, prof) : null });
    if (!buf.length) return { confirmed: true };
    return this.lock(p, () => (p.kind === 'net' ? T.netPrinter : T.systemPrinter).print(p, buf, { onState, stop, title: j.code || 'Cupom' }));
  }
  profile(p) { return { ...(E.PROFILES[p.profile] || E.PROFILES.epson80), ...(p.adjust || {}) }; }
  async logo(src, prof) {
    const k = src + '|' + prof.dots;
    if (!this.logos.has(k)) {
      try { this.logos.set(k, await this.o.logo(src, Math.round(prof.dots * 0.62), prof.dots > 400 ? 150 : 110)); } catch (e) { return null; } // sem internet e sem cópia: o cupom sai sem a logo
    }
    return this.logos.get(k);
  }
  /** De tempos em tempos pergunta o estado, para a tela mostrar que o papel voltou e a fila andar sozinha. */
  async watch() {
    clearTimeout(this.watcher);
    if (this.stopped) return;
    await Promise.all(this.printers.map(async (p) => {
      if (this.busy(p.id) || p.kind === 'driver') return;
      const st = await this.lock(p, () => (p.kind === 'net' ? T.netPrinter : T.systemPrinter).status(p)).catch(() => 'offline');
      if (!this.busy(p.id) && this.printers.includes(p)) this.see(p, st);
    }));
    this.work();
    const bad = this.printers.some((p) => T.SAY[(this.live[p.id] || {}).state]);
    if (!this.stopped) this.watcher = setTimeout(() => this.watch(), bad ? 3000 : 15000);
  }

  /* ---------------------------------------------------------------- pedidos daqui mesmo */
  /** Põe na fila um cupom feito neste computador (teste, reimpressão, venda sem internet). */
  local(doc, { role = 'caixa', copies = 1, printer = null, code = '' } = {}) {
    const id = 'local-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    this.spool.add({ id, role, copies, doc, code: code || doc.code || doc.title, to: printer });
    this.work();
    this.emit('change');
    return id;
  }
  again(id) { const j = this.spool.get(id); if (!j || (!j.doc && !j.html)) return false; const n = 'local-' + Date.now().toString(36); this.spool.add({ id: n, role: j.role, copies: j.copies, code: j.code, html: j.html, doc: j.doc ? { ...j.doc, drawer: false } : undefined }); this.work(); this.emit('change'); return true; }
  cancel(id) { const j = this.spool.get(id); if (!j) return; if (j.st === 'sending') return; if (j.id.startsWith('local-')) this.spool.drop(id); else this.spool.fail(id, 'Cancelado no computador.'); this.kick(); this.emit('change'); }
  snapshot() {
    const now = Date.now();
    return {
      net: this.net, paused: this.paused, station: this.o.name,
      printers: this.printers.map((p) => ({ ...p, state: (this.live[p.id] || {}).state || '', msg: (this.live[p.id] || {}).msg || '', busy: !!(this.live[p.id] || {}).busy })),
      jobs: this.spool.jobs.filter((j) => !j.ghost).slice(-60).reverse().map((j) => ({ id: j.id, code: j.code, role: j.role, st: j.st, err: j.st === 'wait' && j.tries ? j.err || this.why(j) : j.err || '', at: j.at, doneAt: j.doneAt || 0, copies: j.copies, kind: j.doc ? j.doc.kind : 'a4', title: j.doc ? j.doc.title : j.code, can: !!(j.doc || j.html) && !(j.doc && j.doc.kind === 'gaveta') })),
      waiting: this.spool.waiting().length, today: this.spool.jobs.filter((j) => j.st === 'done' && !j.ghost && new Date(j.doneAt || 0).toDateString() === new Date(now).toDateString()).length,
    };
  }
}
module.exports = { Engine };
