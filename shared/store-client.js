/** Conversa com a loja (admin/print_api.php). Mensagens prontas para a pessoa ler. */
'use strict';

/** Endereço digitado de qualquer jeito vira o endereço da loja. Sem http só é aceito neste computador (teste). */
function cleanSite(v) {
  let s = String(v || '').trim().replace(/\s+/g, '');
  if (!s) return '';
  const local = /^(https?:\/\/)?(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(s);
  s = /^https?:\/\//i.test(s) ? s : (local ? 'http://' : 'https://') + s;
  if (!local) s = s.replace(/^http:/i, 'https:');
  s = s.replace(/\/(admin|dashboard)(\/.*)?$/i, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
  try { const u = new URL(s); return u.hostname.includes('.') || local ? s : ''; } catch (e) { return ''; }
}

class StoreClient {
  constructor({ site = '', key = '', agent = 'AcendiaImpressao' } = {}) { this.site = site; this.key = key; this.agent = agent; }
  async call(action, { body = null, method = body ? 'POST' : 'GET', ms = 20000 } = {}) {
    let r;
    try {
      r = await fetch(`${this.site}/admin/print_api.php?action=${action}`, { method, redirect: 'follow', signal: AbortSignal.timeout(ms), headers: { 'User-Agent': this.agent, ...(this.key ? { 'X-Print-Key': this.key } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    } catch (e) { throw Object.assign(new Error('Sem conexão com a loja.'), { code: 'offline' }); }
    let d = null;
    try { d = JSON.parse(await r.text()); } catch (e) { /* página de manutenção ou endereço errado */ }
    if (r.status === 401) throw Object.assign(new Error('A loja não reconhece mais este computador. Ligue de novo com um código.'), { code: 'key' });
    if (r.status === 429) throw Object.assign(new Error('Muitas tentativas seguidas. Espere alguns minutos.'), { code: 'many' });
    if (!d) throw Object.assign(new Error(r.status === 404 ? 'Não achei a loja neste endereço.' : 'A loja está fora do ar ou em manutenção.'), { code: r.status === 404 ? 'site' : 'down' });
    if (!r.ok || d.ok === false) throw Object.assign(new Error(d.error || 'A loja recusou o pedido.'), { code: r.status === 403 ? 'code' : 'down' });
    return d;
  }
  pair(code, station) { return this.call('pair', { body: { code: String(code).replace(/\D/g, ''), station } }); }
  config() { return this.call('config'); }
  sync(body) { return this.call('sync', { body }); }
}
module.exports = { StoreClient, cleanSite };
