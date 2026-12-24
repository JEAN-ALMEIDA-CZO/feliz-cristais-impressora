/**
 * O Gestor sem internet.
 *   Com internet   guarda no computador as telas do painel, o que elas usam e os cadastros (tudo trancado, vault.js)
 *   Sem internet   mostra o que está guardado; o que a pessoa salva entra numa fila com número
 *   Quando volta   compara cada alteração com o que a loja tem agora e envia. Só sai da fila o que a loja confirmou.
 *                  A mesma coisa mudada nos dois lados espera a pessoa escolher: nada é sobrescrito sem ela ver.
 *
 * Situação de cada item: wait (espera a vez) · conflict (escolher o valor) · refused (a loja não aceitou) · unsure (conferir) · other (feito por outra pessoa)
 */
'use strict';
const crypto = require('crypto');
const F = require('./forms');
const consulta = require('./consulta');

const SKIP = /(\/gestor(\.php)?(\?|$)|\/notify|print_api|push_api|push_sub|ao_vivo=|[?&](csv|pacote|baixar|config|export|exportar|download|backup|copia)=|\/cron|\/track|consent|\/logout|\/sair|\/sw\.js|\/login)/;
/** Só com internet: entrar e sair, dinheiro que passa por fora, nota, etiqueta e o que fala com outros serviços. */
const LIVE = /\/(login|entrar|logout|sair|seguranca|users|permissoes|notas|fiscal|envios|maquininha|pagamentos|conectar|import|importador|manutencao|lgpd|rede|ai|ai_produto|robo|mercadolivre|shopee|tiktokshop|google|meta|instagram_\w+|emails|marketing|api_\w+|central|push_\w+|print_api|impulsiona|ferramentas)(\.php)?(\/|\?|$)/;
/** Pedidos feitos pela tela, sem trocar de página, que podem esperar a internet. O PDV tem a própria fila (pdv-offline.js). */
const QUIET = /\/(crm_api|quadro|agenda|comandas|orders|nav_pins|retiradas|entregas_api)(\.php)?(\?|$)/;
const NETERR = [-7, -21, -100, -101, -102, -105, -106, -109, -118, -130, -137];
const day = 864e5;

/**
 * ctx: vault, base() endereço da loja, fetch(url, init), handle(fn|null) liga ou desliga as respostas locais, brand(), on(evento, dado), clock(),
 * mesa(url, método, corpo, quem) salão e cozinha sem internet (hub.js) e settle() espera a loja receber os toques do salão antes de voltar
 */
function create(ctx) {
  const V = ctx.vault, now = () => (ctx.clock ? ctx.clock() : Date.now());
  let index = V.json('indice', {}), queue = V.json('fila', []), data = V.json('cadastros', { v: '', at: 0, data: {} }), who = V.json('quem', null);
  let pages = V.json('telas', []);
  let online = true, probe = null, busy = false, saving = null, tokens = V.json('chaves', []), needLogin = false, closed = false;
  const inflight = new Set(), key = (u) => 'p-' + crypto.createHash('sha1').update(u).digest('hex');
  const clean = (u) => u.replace(/#.*$/, '');
  const origin = () => { try { return new URL(ctx.base()).origin; } catch (e) { return ''; } };
  const mine = (u) => { try { return new URL(u).origin === origin(); } catch (e) { return false; } };
  const api = (q) => ctx.base() + '/admin/gestor.php?' + q;
  const panel = (u) => { try { return /\/(dashboard|admin)(\/|$)/.test(new URL(u).pathname); } catch (e) { return false; } };
  const saveIndex = () => { clearTimeout(saving); saving = setTimeout(() => V.write('indice', JSON.stringify(index)), 1200); };
  const saveQueue = () => { V.write('fila', JSON.stringify(queue)); ctx.on('queue'); };

  /* ---------------------------------------------------------------- guardar */
  async function keep(url, page) {
    url = clean(url);
    if (SKIP.test(url) || inflight.has(url) || !online) return false;
    inflight.add(url);
    try {
      const r = await ctx.fetch(url, { signal: AbortSignal.timeout(20000), headers: page ? { Accept: 'text/html' } : {} });
      if (r.status !== 200 || (page && SKIP.test(r.url || url)) || /attachment/i.test(r.headers.get('content-disposition') || '')) return false;
      const b = Buffer.from(await r.arrayBuffer());
      if (b.length > 8 * 1048576) return false;
      put(url, b, r.headers.get('content-type') || '');
      return true;
    } catch (e) { return false; } finally { inflight.delete(url); }
  }
  function put(url, body, type) { const k = key(url); V.write(k, body); index[url] = { k, type, at: now(), n: body.length }; saveIndex(); }
  /** A janela terminou de carregar algo da loja: páginas ganham cópia nova, arquivos só uma vez. */
  function seen(d) {
    if (!online || d.method !== 'GET' || d.statusCode !== 200 || !mine(d.url)) return;
    const u = clean(d.url), page = d.resourceType === 'mainFrame' || d.resourceType === 'subFrame', had = index[u];
    if (page ? panel(u) && (!had || now() - had.at > 45000) : ['stylesheet', 'script', 'image', 'font'].includes(d.resourceType) && !had) keep(u, page);
  }
  const cached = (url) => { const e = index[clean(url)], b = e && V.read(e.k); return b ? { body: b, type: e.type, at: e.at } : null; };

  /** Com internet: quem está logado, cadastros novos e as telas principais. */
  async function refresh() {
    if (!online || !ctx.base()) return;
    try {
      const s = await session();
      if (!s) return;
      const r = await (await ctx.fetch(api('op=dados&tem=' + data.v), { signal: AbortSignal.timeout(40000) })).json();
      if (r.ok) { data = { v: r.v, at: now(), data: r.same ? data.data : r.data }; V.write('cadastros', JSON.stringify(data)); }
      const t = await (await ctx.fetch(api('op=telas'), { signal: AbortSignal.timeout(20000) })).json();
      if (t.ok) { pages = t.pages; V.write('telas', JSON.stringify(pages)); }
      let n = 0;
      for (const [u] of t.pages || []) {
        if (!online || closed) break;
        const h = index[clean(u)];
        if (h && now() - h.at < 6 * 3600e3) continue;
        if (await keep(u, true)) { n++; await assets(u); await new Promise((ok) => setTimeout(ok, 250)); }
      }
      prune();
      ctx.on('kept', n);
    } catch (e) { /* tenta na próxima vez */ }
  }
  /** O que a tela guardada usa (estilo, script, imagem), para ela abrir inteira. */
  async function assets(url) {
    const c = cached(url);
    if (!c) return;
    for (const m of new Set([...c.body.toString('utf8').matchAll(/(?:src|href)="([^"]+\.(?:css|js|woff2|webp|png|jpe?g|svg)(?:\?[^"]*)?)"/g)].map((x) => F.un(x[1])))) {
      let u;
      try { u = new URL(m, url).href; } catch (e) { continue; }
      if (mine(u) && !index[clean(u)]) await keep(u, false);
    }
  }
  /** Tela que ninguém abre há 60 dias sai do computador. */
  function prune() { for (const [u, e] of Object.entries(index)) if (now() - e.at > 60 * day && panel(u)) { V.del(e.k); delete index[u]; } saveIndex(); }
  async function session() {
    const r = await ctx.fetch(api('op=sessao'), { cache: 'no-store', signal: AbortSignal.timeout(12000) });
    if (r.status === 401) { needLogin = true; ctx.on('login'); return null; }
    let s = null;
    try { s = await r.json(); } catch (e) { /* loja ainda sem esta parte, ou em manutenção */ }
    if (!s || !s.ok) return null;
    needLogin = false;
    who = { id: s.user.id, name: s.user.name, csrf: s.csrf, copy: !!s.copy, mesa: +s.mesa || 0 };
    if (!tokens.includes(s.csrf)) { tokens = [...tokens, s.csrf].slice(-20); V.write('chaves', JSON.stringify(tokens)); }
    V.write('quem', JSON.stringify(who));
    ctx.on('who', s);
    return s;
  }

  /* ---------------------------------------------------------------- responder sem internet */
  const html = (b, code = 200) => new Response(b, { status: code, headers: { 'content-type': 'text/html; charset=utf-8' } });
  const json = (d, code) => new Response(JSON.stringify(d), { status: code, headers: { 'content-type': 'application/json; charset=utf-8' } });
  const nav = (r) => r.headers.get('sec-fetch-mode') === 'navigate' || (r.headers.get('sec-fetch-dest') || '') === 'iframe' || /text\/html/.test(r.headers.get('accept') || '');
  async function answer(req) {
    const url = req.url, u = new URL(url);
    if (!mine(url)) { try { return await ctx.fetch(req); } catch (e) { return Response.error(); } }
    if (u.pathname.startsWith('/__gestor')) return html(consulta.page(u, { data, brand: ctx.brand(), queue: list(), now: now(), base: ctx.base() }));
    if (/\/sw\.js$/.test(u.pathname)) return new Response('', { status: 404 });
    if (ctx.mesa && /\/mesa_api(\.php)?$/.test(u.pathname)) {
      let b = null;
      if (req.method === 'POST') { try { b = await req.json(); } catch (e) { b = {}; } }
      const r = ctx.mesa(u, req.method, b, who);
      if (r) return new Response(r.body, { status: r.status, headers: { 'content-type': r.type } });
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      const c = cached(url) || (panel(url) && !u.search ? cached(url.replace(/\/$/, '')) || cached(url + '/') : null);
      if (c) return new Response(req.method === 'HEAD' ? null : c.body, { status: 200, headers: { 'content-type': c.type, 'x-gestor-copia': String(c.at) } });
      if (nav(req)) return html(consulta.missing(u, { data, brand: ctx.brand(), now: now(), base: ctx.base() }));
      return /\/(balcao|pdv)/.test(u.pathname) ? Response.error() : json({ ok: false, offline: true, error: 'Sem internet no momento.' }, 503);
    }
    const isNav = nav(req), back = req.headers.get('referer') || url;
    if (LIVE.test(u.pathname + u.search) || (!isNav && !QUIET.test(u.pathname))) {
      if (/\/(balcao|pdv)/.test(u.pathname)) return Response.error(); // o PDV guarda a venda na fila dele
      return isNav ? html(consulta.live(back, { brand: ctx.brand() })) : json({ ok: false, offline: true, error: 'Isto precisa de internet. Tente quando a conexão voltar.' }, 503);
    }
    const body = Buffer.from(await req.arrayBuffer()), headers = {};
    if (body.length > 30 * 1048576) return html(consulta.live(back, { brand: ctx.brand(), why: 'O arquivo é grande demais para guardar. Envie quando a internet voltar.' }));
    req.headers.forEach((v, k) => { if (/^(content-type|accept|x-csrf|x-requested-with)$/i.test(k)) headers[k] = v; });
    add({ url, headers, body, page: back, nav: isNav });
    return isNav ? new Response(null, { status: 303, headers: { location: back } }) : json({ ok: true, queued: true, offline: true, message: 'Guardado neste computador. Vai para a loja quando a internet voltar.' }, 202);
  }
  /** unsure: a internet caiu no meio do envio e não dá para saber se a loja gravou. */
  function add({ url, headers, body, page, nav: isNav, at, unsure }) {
    const id = crypto.randomUUID(), it = { id, url, headers, page: clean(page), nav: isNav, at: at || now(), user: who ? { id: who.id, name: who.name } : null, st: 'wait', title: '', name: '', what: [], ...(unsure ? { st: 'unsure', error: 'A internet caiu bem na hora de salvar. Abra a tela e veja se ficou gravado.' } : {}) };
    V.write('c-' + id, body);
    const c = cached(page), b = F.readBody(body, headers['content-type'] || ''), bv = b ? F.bodyValues(b) : {};
    it.name = String((['name', 'customer_name', 'title', 'nome'].map((k) => (bv[k] || [])[0]).find((v) => v && v.trim()) || '')).trim().slice(0, 90);
    if (c) {
      const h = c.body.toString('utf8'), f = isNav && b && F.match(F.parse(h), bv);
      it.title = F.title(h);
      if (f) { V.write('b-' + id, h); it.base = true; it.what = F.changes(f, bv).slice(0, 12).map(({ label, from, to }) => ({ label, from, to })); }
    }
    queue.push(it);
    saveQueue();
    ctx.on('queued', { n: queue.length, nav: isNav, title: it.title, unsure: !!unsure });
    return id;
  }

  /* ---------------------------------------------------------------- conexão */
  function setOnline(v) {
    if (online === v) return;
    online = v;
    clearInterval(probe);
    ctx.handle(v ? null : answer);
    if (!v) probe = setInterval(check, 8000);
    ctx.on('net', v);
    if (v) sync().then(() => refresh());
  }
  async function check() {
    if (!ctx.base()) return;
    try { const r = await ctx.fetch(ctx.base() + '/admin/gestor.php?op=marca', { cache: 'no-store', signal: AbortSignal.timeout(6000) }), up = r.status < 500; if (up && !online && ctx.settle) await ctx.settle(); setOnline(up); } catch (e) { setOnline(false); }
  }
  const failed = (code) => { if (NETERR.includes(code)) setOnline(false); };

  /* ---------------------------------------------------------------- enviar */
  const swap = (s) => { let t = s; for (const k of tokens) if (k !== who.csrf) t = t.replaceAll(k, who.csrf); return t; };
  async function sync() {
    if (busy || !online || !queue.some((i) => i.st === 'wait')) return null;
    busy = true;
    const res = { sent: 0, stuck: 0, left: 0 }, held = new Set(queue.filter((i) => i.st !== 'wait').map((i) => i.url)); // o que parou segura o que vem depois na mesma tela
    ctx.on('sync', true);
    try {
      const s = await session();
      if (!s) { if (!needLogin) setTimeout(check, 1000); return null; }
      for (const it of [...queue]) {
        if (!online || closed) break;
        if (it.st !== 'wait' || held.has(it.url)) continue;
        if (it.user && it.user.id !== s.user.id && !it.asMe) { Object.assign(it, { st: 'other', error: `Feito por ${it.user.name}.` }); held.add(it.url); res.stuck++; saveQueue(); continue; }
        const r = await send(it);
        if (r === 'stop') break;
        if (r === 'ok') { res.sent++; drop(it.id); delete index[it.page]; } else { res.stuck++; held.add(it.url); }
        saveQueue();
      }
      res.left = queue.length;
      return res;
    } catch (e) { setOnline(false); return null; } finally { busy = false; ctx.on('sync', false); ctx.on('synced', res); }
  }
  async function send(it) {
    let body = V.read('c-' + it.id);
    if (!body) { Object.assign(it, { st: 'refused', error: 'O conteúdo desta alteração não abre mais neste computador.' }); return 'no'; }
    const type = it.headers['content-type'] || '';
    let b = F.readBody(body, type);
    if (it.base && b) {
      const base = V.read('b-' + it.id), r = await ctx.fetch(it.page, { signal: AbortSignal.timeout(20000), headers: { Accept: 'text/html' } });
      if (/\/(login|entrar)/.test(r.url || '')) { needLogin = true; ctx.on('login'); return 'stop'; }
      const mineV = F.bodyValues(b), bf = base && F.match(F.parse(base.toString('utf8')), mineV), nf = r.status === 200 && F.match(F.parse(await r.text()), mineV);
      if (bf && nf) {
        const m = F.merge(bf, nf, mineV, it.choice || {});
        if (m.conflicts.length) { Object.assign(it, { st: 'conflict', conflicts: m.conflicts, error: '' }); return 'no'; }
        b = F.apply(b, m.set);
        body = F.writeBody(b);
      } else if (bf && !nf) { Object.assign(it, { st: 'refused', error: 'Este cadastro não está mais na loja. Abra a tela para conferir.' }); return 'no'; }
    }
    body = b && b.kind === 'multi' ? F.writeBody({ ...b, parts: b.parts.map((p) => (p.value === undefined ? p : { ...p, value: swap(p.value) })) }) : Buffer.from(swap(body.toString('utf8')));
    const headers = { ...it.headers, 'X-Gestor-Ref': it.id, 'X-Gestor-At': String(Math.floor(it.at / 1000)) };
    for (const k of Object.keys(headers)) if (/^x-csrf$/i.test(k)) headers[k] = who.csrf;
    const r = await ctx.fetch(it.url, { method: 'POST', headers, body, signal: AbortSignal.timeout(40000), redirect: 'follow' });
    let d = null;
    try { d = await r.json(); } catch (e) { /* não é a resposta combinada */ }
    if (d && d.login) { needLogin = true; ctx.on('login'); return 'stop'; }
    if (d && d.ok) return 'ok';
    if (!d && r.status >= 500) return 'stop'; // manutenção: tenta depois, com o mesmo número
    Object.assign(it, d && d.unsure ? { st: 'unsure', error: d.error } : { st: 'refused', error: (d && d.error) || 'A loja não aceitou esta alteração.' });
    return 'no';
  }
  function drop(id) { queue = queue.filter((i) => i.id !== id); V.del('c-' + id); V.del('b-' + id); }
  const get = (id) => queue.find((i) => i.id === id);
  /** Lista para a tela, sem o conteúdo bruto. */
  const list = () => queue.map(({ id, st, at, title, name, what, error, conflicts, user, page, url }) => ({ id, st, at, title: title || 'Alteração no painel', name: name || '', what, error: error || '', conflicts: (conflicts || []).map(({ name, label, base, mine: m, now: n }) => ({ name, label, base, mine: m, now: n })), user: user ? user.name : '', page: page || url }));

  return {
    isOnline: () => online, pages: () => pages, busy: () => busy, needLogin: () => needLogin, who: () => who, list, pending: () => queue.length, stuck: () => queue.filter((i) => i.st !== 'wait').length,
    info: () => ({ at: data.at, pages: Object.keys(index).filter(panel).length, bytes: Object.values(index).reduce((n, e) => n + (e.n || 0), 0), counts: Object.fromEntries(Object.entries(data.data).map(([k, v]) => [k, v.length])) }),
    seen, keep, refresh, check, failed, sync, add, answer, session, lost: () => setOnline(false),
    /** Escolha de quem viu o conflito: { campo: 'mine' | 'now' } */
    resolve(id, picks) { const it = get(id); if (!it || it.st !== 'conflict') return false; it.choice = { ...(it.choice || {}), ...Object.fromEntries(it.conflicts.map((c) => [c.name, { pick: picks[c.name] === 'now' ? 'now' : 'mine', now: c.raw }])) }; it.st = 'wait'; it.conflicts = []; saveQueue(); sync(); return true; },
    /** Tentar de novo (recusada), enviar em meu nome (de outra pessoa) ou dar como conferida. */
    retry(id) { const it = get(id); if (!it || it.st === 'conflict') return false; if (it.st === 'other') it.asMe = true; it.st = 'wait'; it.error = ''; saveQueue(); sync(); return true; },
    discard(id) { if (!get(id)) return false; drop(id); saveQueue(); sync(); return true; },
    /** O que já foi guardado para esta página: a tela mostra os valores novos, e não os antigos. */
    edits(page) { const p = clean(page), o = []; for (const it of queue) if (it.base && it.page === p) { const b = V.read('c-' + it.id), r = b && F.readBody(b, it.headers['content-type'] || ''); if (r) o.push(F.bodyValues(r)); } return o; },
    close() { closed = true; clearInterval(probe); clearTimeout(saving); V.write('indice', JSON.stringify(index)); },
  };
}
module.exports = { create };
