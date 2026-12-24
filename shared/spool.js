/**
 * Fila guardada no computador. Um cupom que chegou da loja só sai daqui impresso ou descartado: queda de energia não perde nem repete.
 *   fila.json    o que falta imprimir e o histórico curto (para "imprimir de novo")
 *   feitos.json  números já impressos: se a loja mandar de novo o mesmo número, ele não sai duas vezes
 */
'use strict';
const fs = require('fs');
const path = require('path');

function writeSafe(file, data) {
  const tmp = file + '.novo';
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, JSON.stringify(data)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}
function read(file, or) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return or; }
}

class Spool {
  constructor(dir, { keep = 60, days = 3 } = {}) {
    this.dir = dir; this.keep = keep; this.days = days;
    fs.mkdirSync(dir, { recursive: true });
    this.jobs = read(path.join(dir, 'fila.json'), []).filter((j) => j && j.id);
    this.seen = read(path.join(dir, 'feitos.json'), []);
    this.tell = this.jobs.filter((j) => (j.st === 'done' || j.st === 'fail') && !j.told).map((j) => j.id); // resultado que a loja ainda não recebeu
    for (const j of this.jobs) if (j.st === 'sending') { j.st = 'wait'; j.again = true; } // o programa fechou no meio: pode ter saído
    this.save();
  }
  save() {
    const old = Date.now() - this.days * 864e5, open = this.jobs.filter((j) => j.st === 'wait' || j.st === 'sending' || !j.told), rest = this.jobs.filter((j) => !open.includes(j) && j.at > old).slice(-this.keep);
    this.jobs = [...open, ...rest].sort((a, b) => a.at - b.at || a.n - b.n);
    writeSafe(path.join(this.dir, 'fila.json'), this.jobs);
  }
  /** Entra na fila. false = este número já passou por aqui. */
  add(job) {
    const id = String(job.id);
    const had = this.jobs.find((j) => j.id === id);
    if (had) { if (had.st === 'done') { had.told = false; this.save(); } return false; }
    if (this.seen.includes(id)) { this.jobs.push({ ...job, id, st: 'done', at: Date.now(), n: this.next(), told: false, doc: undefined, html: undefined, ghost: true }); this.save(); return false; }
    this.jobs.push({ role: 'caixa', copies: 1, ...job, id, st: 'wait', at: Date.now(), n: this.next(), told: String(id).startsWith('local-') });
    this.save();
    return true;
  }
  next() { return this.jobs.reduce((m, j) => Math.max(m, j.n || 0), 0) + 1; }
  get(id) { return this.jobs.find((j) => j.id === String(id)); }
  waiting() { return this.jobs.filter((j) => j.st === 'wait' || j.st === 'sending'); }
  set(id, patch) { const j = this.get(id); if (j) { Object.assign(j, patch); this.save(); } return j; }
  done(id) {
    this.seen = [...this.seen.filter((x) => x !== String(id)), String(id)].slice(-3000);
    writeSafe(path.join(this.dir, 'feitos.json'), this.seen); // antes de mudar a fila: se cair aqui, o número já está marcado
    return this.set(id, { st: 'done', doneAt: Date.now(), err: '' });
  }
  fail(id, err) { return this.set(id, { st: 'fail', doneAt: Date.now(), err }); }
  drop(id) { const j = this.get(id); if (j && j.st !== 'sending') { this.jobs = this.jobs.filter((x) => x !== j); this.save(); } }
  untold() { return this.jobs.filter((j) => (j.st === 'done' || j.st === 'fail') && !j.told); }
  told(ids) { let any = false; for (const id of ids) { const j = this.get(id); if (j) { j.told = true; any = true; } } this.jobs = this.jobs.filter((j) => !(j.ghost && j.told)); if (any) this.save(); }
}
module.exports = { Spool, writeSafe, read };
