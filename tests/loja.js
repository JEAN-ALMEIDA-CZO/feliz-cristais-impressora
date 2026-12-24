/** Loja de mentira: segue as regras do admin/print_api.php (código, chave, reserva, pronto, falha, espera, largar). */
'use strict';
const http = require('http');
module.exports = function loja({ code = '123456', key = 'k', config = {} } = {}) {
  const me = { jobs: [], calls: [], down: false, code, key };
  const srv = http.createServer((q, r) => {
    let b = '';
    q.on('data', (d) => { b += d; }).on('end', () => {
      const a = new URL(q.url, 'http://x').searchParams.get('action'), say = (d, c = 200) => { r.writeHead(c, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(d)); };
      if (me.down) { r.writeHead(503); return r.end('manutenção'); }
      if (!a) { r.writeHead(404); return r.end(); }
      const d = b ? JSON.parse(b) : {}, conf = { site: me.site, store: 'Cantina da Praça', logo: '', color: '#5B3A82', paper: 80, copies: 1, roles: [{ id: 'caixa', name: 'Caixa' }, { id: 'cozinha', name: 'Cozinha' }, { id: 'bar', name: 'Bar' }, { id: 'a4', name: 'Folha A4' }], ...config };
      if (a === 'pair') { if (!me.code || d.code !== me.code) return say({ ok: false, error: 'Código errado ou vencido. Crie outro no painel, em Impressão.' }, 403); me.code = ''; return say({ ok: true, key: me.key, config: conf }); }
      if (q.headers['x-print-key'] !== me.key) return say({ ok: false }, 401);
      if (a === 'config') return say({ ok: true, config: conf });
      me.calls.push(d);
      for (const id of d.done || []) { const j = me.jobs.find((x) => x.id === id); if (j) j.st = 'impresso'; }
      for (const [id, w] of Object.entries(d.fail || {})) { const j = me.jobs.find((x) => x.id === +id); if (j) { j.st = 'erro'; j.why = w; } }
      const drop = Object.keys(d.hold || {}).map(Number).filter((id) => !me.jobs.some((x) => x.id === id && x.st === 'imprimindo'));
      for (const [id, w] of Object.entries(d.hold || {})) { const j = me.jobs.find((x) => x.id === +id); if (j) j.why = w; }
      const out = me.jobs.filter((x) => x.st === 'pendente' || x.resend).slice(0, d.max);
      out.forEach((x) => { x.st = 'imprimindo'; x.resend = false; });
      say({ ok: true, jobs: out.map((x) => ({ id: x.id, role: x.role || 'caixa', copies: 1, code: x.doc.code, doc: x.doc })), drop, every: 1 });
    });
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => { me.site = 'http://127.0.0.1:' + srv.address().port; me.close = () => { srv.closeAllConnections(); srv.close(); }; me.put = (id, d, role) => me.jobs.push({ id, doc: d, role, st: 'pendente' }); ok(me); }));
};
