/**
 * As impressoras deste computador: procurar, adicionar, ajustar, testar. Igual no Acendia Impressão e no Gestor da loja.
 * o: config { printers, paper, store, logo, site }, engine(), roles() → [{ id, name }], apply() grava e avisa o motor, found(p) mostra um achado, quitting()
 */
'use strict';
const crypto = require('crypto');
const E = require('./escpos');
const T = require('./transport');
const { page } = require('./dochtml');

const str = (v, n = 120) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const sameQueue = (a, b) => (a.kind === 'net' && b.kind === 'net' ? a.host === b.host && a.port === b.port : a.kind !== 'net' && b.kind !== 'net' && a.queue === b.queue);
const profiles = () => Object.entries(E.PROFILES).map(([id, p]) => ({ id, label: p.label }));

module.exports = function desk(o) {
  const config = o.config, byId = (id) => config.printers.find((p) => p.id === id);
  let scanning = null;
  const link = (p) => (p.kind === 'net' ? T.netPrinter : T.systemPrinter);
  return {
  /** Procura no sistema e na rede. Cada achado chega na hora pelo evento 'found'. */
  async scan() {
    if (scanning) return scanning;
    const list = [], add = (p) => { const x = { ...p, known: config.printers.some((k) => sameQueue(k, p)) }; if (!list.some((y) => sameQueue(y, x))) { list.push(x); o.found(x); } };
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
    const free = o.roles().map((r) => r.id).filter((r) => !config.printers.some((x) => x.roles.includes(r)));
    n.roles = n.kind === 'driver' && !p.roll ? ['a4'].filter((r) => free.includes(r)) : config.printers.some((x) => x.roles.includes('caixa')) ? [] : ['caixa'];
    config.printers.push(n);
    o.apply();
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
      p.roles = o.roles().map((r) => r.id).filter((r) => v.roles.includes(r) && (r !== 'a4' || p.kind === 'driver'));
      for (const x of config.printers) if (x !== p) x.roles = x.roles.filter((r) => !p.roles.includes(r)); // cada lugar tem uma impressora
    }
    o.apply();
    return { ok: true };
  },
  /** Respostas da folha de ajuste: número da linha de acento, letra da largura e número do QR. */
  adjust({ id, accent, width, qr }) {
    const p = byId(id), a = E.ACCENTS[accent], w = E.WIDTHS[width];
    if (!p || !a || !w) return { error: 'Escolha uma opção em cada parte.' };
    const native = qr === 0;
    p.adjust = { ...(p.adjust || {}), ...a, ...w, qr: native ? 'native' : 'image', img: 'gsv0', paper: w.cols < 40 ? 58 : 80 };
    if (w.cols < 40) p.profile = 'comum58';
    o.apply();
    return { ok: true };
  },
  remove({ id }) { config.printers = config.printers.filter((p) => p.id !== id); o.apply(); return { ok: true }; },
  test({ id }) {
    const p = byId(id);
    if (!p) return { error: 'Esta impressora não está mais na lista.' };
    return { ok: true, job: o.engine().local(testDoc(config, p), { role: p.roles[0] || 'caixa', printer: p.id, code: 'Teste' }) };
  },
  async sheet({ id }) {
    const p = byId(id);
    if (!p || p.kind === 'driver') return { error: 'Esta impressora não usa a folha de ajuste.' };
    try { await o.engine().lock(p, () => link(p).print(p, E.calibration(), { title: 'Folha de ajuste', stop: o.quitting })); return { ok: true }; } catch (e) { return { error: e.message }; }
  },
  async openDrawer({ id }) {
    const p = byId(id);
    if (!p || p.kind === 'driver') return { error: 'Esta impressora não abre a gaveta.' };
    try { await o.engine().lock(p, () => link(p).print(p, E.drawer(p.pin), { title: 'Gaveta' })); return { ok: true }; } catch (e) { return { error: e.message }; }
  },
  again: ({ id }) => ({ ok: o.engine().again(str(id, 40)) }),
  cancel: ({ id }) => { o.engine().cancel(str(id, 40)); return { ok: true }; },
  preview: ({ id }) => { const j = o.engine().spool.get(str(id, 40)); return j ? { html: j.html || (j.doc ? page(j.doc, { paper: config.paper }) : ''), a4: !!j.html } : null; },
  };
};
function testDoc(config, p) {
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


module.exports.str = str;
module.exports.profiles = profiles;
