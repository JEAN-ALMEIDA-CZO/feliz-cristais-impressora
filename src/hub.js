/**
 * Restaurante sem internet: este computador vira a ponte entre os aparelhos do salão e a loja.
 *   Com internet   tablet, cozinha e celular do garçom abrem http://IP-DO-COMPUTADOR:8787; tudo é repassado para a loja, e telas, fotos e
 *                  cardápio ficam guardados aqui
 *   Sem internet   responde com a última cópia do salão. Cada toque vale na hora (shared/mesa-core.js, a mesma regra das telas) e entra numa fila
 *   Quando volta   manda a fila na ordem, com o número de cada toque e quem tocou. Só volta a repassar quando a loja recebeu tudo
 *
 * Estado mostrado = última cópia da loja + toques da fila. A fila é gravada antes de responder ao aparelho: queda de luz não perde pedido.
 * Só atende a rede da loja, só as telas do salão e só aparelhos ligados pelo painel. O login do painel não passa por aqui.
 */
'use strict';
const http = require('http');
const crypto = require('crypto');
const os = require('os');
const dgram = require('dgram');
const C = require('../shared/mesa-core');

const PORT = 8787, POLL = 3000, BACK = 4000, WAIT = 7000, PART = 25, HOUR = 3600e3;
const DOWN = [502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 530];
/** Quem pode o quê, igual a includes/mesa_events.php. O celular do cliente nunca passa por aqui. */
const CAN = {
  abrir: ['equipe', 'tablet'], pedir: ['equipe', 'tablet'], aceitar: ['equipe'], recusar: ['equipe'], liberar: ['equipe', 'tablet', 'tela'], vi: ['equipe', 'tela'], iniciar: ['equipe', 'tela'], pronto: ['equipe', 'tela'], entregar: ['equipe', 'tela'],
  desfazer: ['equipe', 'tela'], cancelar: ['equipe', 'tablet'], chamar: ['tablet'], atender: ['equipe'], desistir: ['tablet'], acabou: ['equipe', 'tela'], pessoas: ['equipe', 'tablet'], dividir: ['equipe', 'tablet'], mudar: ['equipe'], juntar: ['equipe'], separar: ['equipe'],
  fechar: ['equipe'], caixa: ['equipe'], soltar: ['equipe'], renomear: ['equipe'], passar: ['equipe'], unir: ['equipe'], garcom: ['equipe'], servico: ['equipe'],
};
/** Se a loja não aceitar um destes, a pessoa precisa saber. Os outros são passos que o andamento da mesa já resolveu. */
const TELL = ['abrir', 'pedir', 'aceitar', 'cancelar', 'mudar', 'juntar', 'fechar', 'caixa', 'soltar', 'passar', 'unir'];
/** O garçom recebe Pix e cartão; dinheiro só entra pela gaveta. Igual a MESA_WAITER_PAYS, em includes/mesa_receber.php. */
const CARD = ['pix', 'debito', 'credito'];
const API = /(^|\/)mesa_api(\.php)?$/, PAGE = /(^|\/)(mesa|(dashboard|admin)\/(cozinha|salao))(\.php)?$/, FONT = /(^|\/)fontes(\.php)?\?f=[a-f0-9]+(&v=\d+)?$/, FILE = /\.(css|js|woff2?|webp|png|jpe?g|svg|gif|ico|avif)$/i;
const money = (v) => C.money(v).replace(/\u00a0/g, ' ');
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const text = (v, n) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').replace(/<[^>]*>/g, '').replace(/[\x00-\x1f\x7f]+|\s+/g, ' ').trim().slice(0, n);
const num = (v, a, b, or = 0) => { const n = Number(v); return Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : or; };
const uidOk = (v) => typeof v === 'string' && /^[A-Za-z0-9-]{8,44}$/.test(v);
const lineKey = (u) => sha(u).slice(0, 8);
class No extends Error {}

/* ------------------------------------------------------------------ rede da loja */
const VIRTUAL = /vethernet|virtual|vmware|vbox|hyper-?v|wsl|docker|hamachi|radmin|tailscale|zerotier|vpn|tun|tap|utun|bridge|loopback|bluetooth/i;
const near = (ip) => /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
function lan() {
  const l = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) for (const a of list || []) if ((a.family === 'IPv4' || a.family === 4) && !a.internal && near(a.address)) l.push({ ip: a.address, n: (VIRTUAL.test(name) ? 9 : 0) + (a.address.startsWith('169.254') ? 5 : 0) + (a.address.startsWith('192.168') ? 0 : 1) });
  return l.sort((a, b) => a.n - b.n).map((a) => a.ip);
}
/** O endereço deste computador na rede: o que ele usaria para sair (nada é enviado). Sem rota, o da placa de rede de verdade. */
function address() {
  return new Promise((ok) => {
    const s = dgram.createSocket('udp4'), all = lan(), end = (ip) => { try { s.close(); } catch (e) { /* já fechou */ } ok(all.includes(ip) ? ip : all[0] || ''); };
    s.on('error', () => end(''));
    try { s.connect(53, '203.0.113.1', () => { let a = ''; try { a = s.address().address; } catch (e) { /* sem rota */ } end(a); }); } catch (e) { end(''); }
  });
}

/* ------------------------------------------------------------------ Pix e cupons, iguais aos da loja */
function pixCode({ key, name, city, value, id }) {
  const tlv = (i, v) => i + String(Buffer.byteLength(v)).padStart(2, '0') + v;
  const ascii = (s, n) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').trim().slice(0, n).trim();
  const s = tlv('00', '01') + tlv('26', tlv('00', 'br.gov.bcb.pix') + tlv('01', key)) + tlv('52', '0000') + tlv('53', '986') + tlv('54', value.toFixed(2)) + tlv('58', 'BR') + tlv('59', ascii(name, 25) || 'LOJA') + tlv('60', ascii(city, 15) || 'BRASIL') + tlv('62', tlv('05', id)) + '6304';
  let c = 0xffff;
  for (const b of Buffer.from(s, 'latin1')) { c ^= b << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff; }
  return s + c.toString(16).toUpperCase().padStart(4, '0');
}
const doc = (kind, title, code, blocks) => ({ v: 1, kind, title, code, drawer: false, blocks: blocks.filter((b) => b && (b.t !== 'text' || b.v !== '')) });
const T = (v, o) => ({ t: 'text', v: String(v).trim(), ...o }), M = (v, o) => T(v, { a: 'c', ...o }), R = (l, r, o) => ({ t: 'row', l, r, ...o }), HR = { t: 'hr' };
const optText = (o) => { const g = {}; for (const [grp, it, q] of o || []) (g[grp] = g[grp] || []).push((q > 1 ? q + 'x ' : '') + it); return Object.entries(g).map(([k, v]) => ' · ' + (k ? k + ': ' : '') + v.join(', ')).join(''); };

/**
 * ctx: vault, base() endereço da loja, fetch(url, init) sem os cookies do painel, print(cupom, lugar) → true se este computador imprime ali, roles() lugares
 * das impressoras daqui, on(evento, dado): change, net, late; clock(), addr() (testes), port
 */
function create(ctx) {
  const V = ctx.vault, clock = () => (ctx.clock ? ctx.clock() : Date.now());
  let cfg = V.json('ponte', null), base = V.json('ponte-salao', null), menu = V.json('ponte-cardapio', null), queue = V.json('ponte-fila', []), index = V.json('ponte-indice', {});
  let live = null, by = {}, rev = 1, skew = (base && base.skew) || 0, online = true, ver = '', stopped = true, err = '', srv = null, port = 0, ip = '', timer = null, busy = false, kdsAt = 0, wantMenu = 0, due = 0, echo = [], dirty = 0, saveT = null, idxT = null, flushing = null;
  const seen = new Map(), printed = new Set(), loading = new Map();
  const now = () => Math.floor(clock() / 1000 + skew);
  const origin = () => new URL(ctx.base()).origin, root = () => new URL(ctx.base()).pathname.replace(/\/$/, '');
  const wait = () => queue.filter((q) => q.st === 'wait');
  const change = () => ctx.on('change');
  const url = () => (ip && port ? `http://${ip}:${port}` : '');

  /* ---------------------------------------------------------------- guardar */
  const saveQueue = () => V.write('ponte-fila', JSON.stringify(queue));
  function saveBase(soon) { clearTimeout(saveT); saveT = null; if (!soon) { if (base) V.write('ponte-salao', JSON.stringify({ ...base, skew })); dirty = 0; return; } dirty = 1; saveT = setTimeout(() => saveBase(), 6000); if (saveT.unref) saveT.unref(); }
  function saveIndex() { clearTimeout(idxT); idxT = setTimeout(() => V.write('ponte-indice', JSON.stringify(index)), 1500); if (idxT.unref) idxT.unref(); }
  function useMenu() { by = {}; for (const i of (menu && menu.menu.items) || []) by[i.i] = i; }
  useMenu();
  /** O salão de agora: a cópia da loja com os toques que ela ainda não confirmou. */
  /** Faz o toque valer no salão guardado. Item lançado sem internet ganha aqui a mesma linha da conta que terá na loja. */
  function act(s, ev, at) {
    if (ev.t === 'passar') for (const i of s.items) if (!i.e) i.e = lineKey(i.u);
    C.apply(s, JSON.parse(JSON.stringify({ ...ev, at })), at);
  }
  function derive() {
    live = base ? JSON.parse(JSON.stringify(base)) : null;
    if (live) for (const q of queue) if (q.st !== 'refused') act(live, { ...q.ev, ref: q.ref }, q.at);
    rev++;
  }
  function put(key, body, type) { const k = 'f-' + sha(key).slice(0, 40); V.write(k, body); index[key] = { k, type, at: clock(), n: body.length }; saveIndex(); }
  const got = (key) => { const e = index[key], b = e && V.read(e.k); return b ? { body: b, type: e.type, at: e.at } : null; };

  /* ---------------------------------------------------------------- conversa com a loja */
  async function store(path, { method = 'GET', headers = {}, body, cookie = '', ms = WAIT } = {}) {
    return ctx.fetch(origin() + path, { method, body, redirect: 'manual', signal: AbortSignal.timeout(ms), headers: { ...headers, ...(cookie ? { Cookie: cookie } : {}) } });
  }
  async function call(op, post, ms) {
    const r = await store(`${root()}/mesa_api?op=${op}&como=hub`, { method: post ? 'POST' : 'GET', cookie: `${cfg.cookie}=${cfg.key}`, ms, headers: post ? { 'Content-Type': 'application/json', 'X-Mesa': '1' } : {}, body: post ? JSON.stringify(post) : undefined });
    if (DOWN.includes(r.status)) throw new Error('loja fora do ar');
    const d = JSON.parse(await r.text()); // resposta que não é da loja (página de login do Wi-Fi, por exemplo) conta como sem internet
    if (d.now) skew = d.now - clock() / 1000;
    return d;
  }
  function lost() {
    if (!online || !cfg) return;
    online = false;
    saveBase();
    derive();
    if (live && echo.length) { for (const x of echo) event(x.a, x.e); saveQueue(); } // vão de novo com o mesmo número, e a loja reconhece
    echo = [];
    again(BACK);
    ctx.on('net', false);
    change();
  }
  function again(ms) { clearTimeout(timer); due = clock() + ms; if (!stopped) { timer = setTimeout(tick, ms); if (timer.unref) timer.unref(); } }
  /** Adianta a próxima cópia do salão. Casa cheia manda toques sem parar: um não pode empurrar a cópia que o outro já marcou. */
  function soon(ms) { if (due > clock() + ms) again(ms); }
  /** O que a loja acabou de aceitar e ainda não está na cópia do salão. Se a internet cair agora, a cozinha e a conta não podem esquecer. */
  function note(d, raw, b) {
    if (!d) return;
    const q = JSON.parse(raw.toString('utf8')).eventos, r = JSON.parse(b.toString('utf8')).res;
    if (Array.isArray(r)) r.forEach((x, n) => { if (x.ok && q[n]) echo.push({ at: clock(), a: actor(d), e: { ...q[n], ...(q[n].t === 'abrir' && x.k ? { u: x.k } : {}) } }); });
  }
  async function tick() {
    if (busy || stopped) return;
    busy = true;
    let next = online ? POLL : BACK;
    const began = clock();
    try {
      const was = ip;
      ip = ctx.addr ? ctx.addr() : await address();
      if (was !== ip) change();
      if (!online && wait().length) await flush();
      const d = await call(`estado&v=${online && base ? ver : ''}&end=${encodeURIComponent(url())}`);
      if (d.unlinked || d.off) {
        err = d.unlinked ? 'other' : 'off';
        next = 60000;
        change();
      } else if (d.ok) {
        const was2 = err;
        echo = echo.filter((x) => x.at >= began);
        err = '';
        if (!d.same) {
          const { ok, now: _n, ...s } = d;
          base = s;
          ver = s.v;
          if (online) { live = null; saveBase(true); }
          if (!menu || menu.h !== s.menu) loadMenu(s.menu);
        }
        if (!online && !wait().length) back(); else if (!online) next = 50;
        if (was2) change();
      }
    } catch (e) { lost(); next = BACK; }
    if (!online) paper();
    busy = false;
    again(next);
  }
  /** A loja recebeu tudo e mandou o salão de agora: os aparelhos voltam a falar direto com ela. */
  function back() {
    const n = queue.filter((q) => q.st === 'sent' && TELL.includes(q.ev.t)).length;
    queue = queue.filter((q) => q.st === 'refused');
    saveQueue();
    saveBase();
    online = true;
    live = null;
    printed.clear();
    ctx.on('net', true, n);
    change();
  }
  /** Manda os toques na ordem. O que a loja não aceita fica na lista com o motivo; o resto segue. */
  function flush() {
    if (flushing) return flushing;
    flushing = (async () => {
      for (let part = wait().slice(0, PART); part.length; part = wait().slice(0, PART)) {
        const d = await call('ev', { eventos: part.map((q) => ({ ...q.ev, ...(q.ev.items ? { items: q.ev.items.map(({ _, ...l }) => l) } : {}), ref: q.ref, at: q.at, de: q.de })) }, 45000);
        if (!d.ok) throw new Error(d.error || 'a loja não aceitou');
        const r = Object.fromEntries(d.res.map((x) => [x.ref, x]));
        let hold = false, no = 0;
        for (const q of part) {
          const x = r[q.ref];
          if (!x || x.retry) { hold = true; break; }
          if (x.ok) { q.st = 'sent'; if (x.pend) { q.st = 'refused'; q.why = 'A conta fechou, mas falta registrar o pagamento. ' + x.pend; no++; } } else if (TELL.includes(q.ev.t)) { q.st = 'refused'; q.why = x.error || 'A loja não aceitou.'; no++; } else q.st = 'sent';
        }
        saveQueue();
        change();
        if (no) { derive(); ctx.on('late', no); }
        if (hold) throw new Error('de novo');
      }
    })().finally(() => { flushing = null; });
    return flushing;
  }
  async function loadMenu(h) {
    if (wantMenu > clock()) return;
    wantMenu = clock() + 15000;
    try {
      const d = await call('menu&h=' + h, null, 20000);
      if (!d.ok) return;
      menu = { h: d.h, menu: d.menu };
      V.write('ponte-cardapio', JSON.stringify(menu));
      useMenu();
      wantMenu = 0;
      photos();
    } catch (e) { /* tenta na próxima volta */ }
  }
  /** As fotos do cardápio, para o tablet abrir inteiro mesmo que a internet caia no meio. */
  async function photos() {
    const l = [...new Set(((menu && menu.menu.items) || []).flatMap((i) => [i.f, i.F]).filter((f) => f && !/^(https?:|data:)/.test(f)).map((f) => (f.startsWith('/') ? f : root() + '/' + f)))].filter((p) => !index[p] && FILE.test(p));
    await Promise.all([0, 1, 2].map(async () => { while (l.length && online && !stopped) await keep(l.shift()); }));
  }
  function keep(path) {
    if (!loading.has(path)) loading.set(path, (async () => {
      const r = await store(path, { ms: 20000 }), type = r.headers.get('content-type') || '', b = Buffer.from(await r.arrayBuffer());
      if (r.status !== 200) return { status: r.status };
      if (b.length < 8 * 1048576 && !/text\/html/.test(type)) put(path, b, type);
      return { status: 200, body: b, type };
    })().catch(() => null).finally(() => loading.delete(path)));
    return loading.get(path);
  }

  /* ---------------------------------------------------------------- toques sem internet */
  const tableMain = (c) => { const t = live.tables.find((x) => x.c === c); return t ? (t.j && live.tables.some((x) => x.c === t.j) ? t.j : t.c) : ''; };
  const tabAt = (c) => live.tabs.find((t) => t.tb === c && !t.end);
  /** A comanda que o tablet escolheu, quando a mesa tem várias. */
  const tabPick = (c, k) => { const l = C.tabsAt(live, c); return l.length < 2 ? l[0] : l.find((t) => t.k === k); };
  const low = (v) => String(v || '').toLowerCase();
  const counted = (i) => !['cancelado', 'confirmar'].includes(i.s);
  /** As linhas da conta, como a loja monta. */
  function bill(tab) {
    return (tab.x || []).map((l) => ({ k: l.e, n: l.n, q: l.q, p: l.p, w: '', i: 0, o: [] })).concat(live.items.filter((i) => i.k === tab.k && counted(i)).map((i) => ({ k: i.e || lineKey(i.u), n: i.n + optText(i.o), q: i.q, p: i.p, w: i.w || '', i: i.i, o: (i.o || []).map((o) => [o[1], o[2]]) })));
  }
  const total = (tab) => C.round2(bill(tab).reduce((s, l) => s + C.round2(l.p * l.q), 0));
  function line(a, l) {
    const i = by[+l.i], q = Math.floor(num(l.q, 0, 99)), g = +l.g || 0;
    if (!i) throw new No('Um dos itens saiu do cardápio. Atualize e escolha de novo.');
    if ((live.out || []).includes(i.i)) throw new No(i.n + ' acabou agora há pouco. Escolha outro item.');
    if (q < 1 || q > (a.kind === 'equipe' ? 99 : 30)) throw new No('Confira a quantidade de ' + i.n + '.');
    const v = i.v && i.v.find((x) => x.g === g), sel = {}, o = [];
    if (i.v && !v) throw new No('Escolha o tamanho de ' + i.n + '.');
    for (const x of (Array.isArray(l.o) ? l.o : []).slice(0, 60)) { const id = +(Array.isArray(x) ? x[0] : x), n = Array.isArray(x) ? +x[1] || 1 : 1; if (id > 0 && n > 0) sel[id] = Math.min(20, (sel[id] || 0) + n); }
    let p = v ? v.p : i.p;
    for (const gr of i.o || []) {
      let n = 0;
      for (const x of gr.l) if (sel[x.i]) { const c = gr.r ? sel[x.i] : 1; n += c; p += x.p * c; o.push([gr.n, x.n, c]); delete sel[x.i]; }
      if (n < gr.a) throw new No(`Escolha ${gr.a === 1 ? 'uma opção' : 'pelo menos ' + gr.a + ' opções'} em "${gr.n}" (${i.n}).`);
      if (gr.z > 0 && n > gr.z) throw new No(`Em "${gr.n}" (${i.n}) dá para escolher até ${gr.z}.`);
    }
    if (Object.keys(sel).length) throw new No(`Uma das opções escolhidas em ${i.n} não está mais disponível.`);
    p = C.round2(p);
    const t = a.kind === 'equipe' && ['agora', 'junto', 'depois'].includes(l.t) ? l.t : i.t;
    return { u: uidOk(l.u) ? l.u : C.uid(), i: i.i, g, q, o: (Array.isArray(l.o) ? l.o : []).slice(0, 60), n: text(l.n, 140), al: text(l.al, 120), l: l.l ? 1 : 0, w: text(l.w, 40), t: l.t ? t : '', p, _: { n: i.n + (v ? ' ' + v.n : ''), p, st: i.st, t, m: i.m, ...(o.length ? { o } : {}) } };
  }
  /** 1: recebe de todo jeito e dá desconto. 2: o garçom, em Pix e cartão. 0: só manda para o caixa. Como mesa_pay_level() na loja. */
  const level = (a) => (a.user ? 1 : a.kind === 'equipe' && live.cfg.wpay && a.lv !== 0 ? 2 : 0);
  function paysIn(list, lv) {
    const l = (Array.isArray(list) ? list : []).slice(0, 6).map((p) => ({ u: p && uidOk(p.u) ? p.u : C.uid(), m: text(p && p.m, 20), v: C.round2(num(p && p.v, 0, 1e6)), r: C.round2(num(p && p.r, 0, 1e6)), c: text(p && p.c, 120) }));
    if (l.some((p) => !p.m)) throw new No('Escolha a forma de pagamento.');
    if (lv !== 1 && l.some((p) => !CARD.includes(p.m))) throw new No('Dinheiro é no caixa. Mande a conta para lá.');
    return l;
  }
  /** Confere o toque e devolve [o que guardar, o que responder]. As mesmas recusas que a loja faria. */
  function check(a, e) {
    const t = e.t, items = (st) => { const u = (Array.isArray(e.u) ? e.u : []).filter(uidOk).slice(0, 80); if (!u.length) throw new No('Escolha o item.'); return live.items.filter((i) => u.includes(i.u) && st.includes(i.s) && (a.kind !== 'tablet' || (a.tab && i.k === a.tab.k))).map((i) => i.u); };
    if (a.kind === 'tablet') { a.m = tableMain(a.c); if (!a.m) throw new No('Esta mesa saiu do cadastro.'); a.tab = tabPick(a.m, e.k); }
    const table = (k) => { const c = a.kind === 'tablet' ? a.m : tableMain(text(e[k], 20)); if (!c) throw new No('Esta mesa saiu do cadastro.'); return c; };
    const tab = () => { const x = a.kind === 'tablet' ? a.tab : live.tabs.find((q) => q.k === e.k && q.g === 'mesa' && !q.end); if (!x) throw new No(a.kind === 'tablet' ? tabAt(a.m) ? 'Escolha primeiro qual é a sua comanda.' : 'A mesa ainda não está aberta. Chame o garçom.' : 'Esta conta já foi fechada.'); return x; };
    const at = (x, more) => ({ t, k: x.k, m: x.tb || '', ...more });
    const move = (st) => { const u = items(st); return [u.length ? { t, u } : null]; }; // já estava assim: nada a guardar
    switch (t) {
      case 'abrir': {
        const n = text(e.n, 40), people = Math.floor(num(e.people, 0, 99));
        if (a.kind === 'tablet' && !live.tcfg.tablet_open) throw new No('O garçom abre a mesa. Ele já vem.');
        const u = uidOk(e.u) ? e.u : C.uid(), taken = (m, x) => live.tabs.some((q) => q.g === 'mesa' && !q.end && (q.tb || '') === m && low(q.ps || (m ? '' : q.n)) === low(x));
        if (a.kind === 'tablet' || !n || e.m) {
          const m = table('m'), old = tabAt(m), add = a.kind === 'equipe' && !!e.add;
          if (old && !add) return [null, { k: old.k }];
          if (n && a.kind !== 'tablet' && taken(m, n)) throw new No('Já há uma comanda com este nome nesta mesa.');
          return [{ t, m, people, u, ...(n && a.kind !== 'tablet' ? { n } : {}), ...(add ? { add: 1 } : {}) }, { k: u }];
        }
        if (taken('', n)) throw new No('Já há uma comanda aberta com este nome: ' + n + '.');
        return [{ t, n, people, u }, { k: u }];
      }
      case 'pedir': {
        const x = tab(), l = Array.isArray(e.items) ? e.items : [], have = new Set(live.items.map((i) => i.u));
        if (!l.length || l.length > 40) throw new No(l.length ? 'Mande até 40 itens por vez.' : 'Escolha pelo menos um item.');
        const round = uidOk(e.round) ? e.round : C.uid(), who = text(e.who, 40);
        const list = l.map((i) => line(a, i)).filter((i) => !have.has(i.u)).map((i) => ({ ...i, w: i.w || who }));
        return [at(x, { round, who, items: list, ...(e.keep && a.user ? { keep: 1 } : {}) }), { round, wait: 0 }];
      }
      case 'aceitar': case 'recusar': if (!live.items.some((i) => i.r === e.r && i.s === 'confirmar')) throw new No('Este pedido já foi resolvido.'); return [{ t, r: e.r, ...(e.why ? { why: text(e.why, 80) } : {}) }];
      case 'liberar': return Array.isArray(e.u) && e.u.length ? move(['espera']) : [at(tab())];
      case 'vi': return move(['fila', 'fazendo', 'pronto']);
      case 'iniciar': return move(['fila', 'espera']);
      case 'pronto': return move(['fila', 'espera', 'fazendo']);
      case 'entregar': return move(['fila', 'espera', 'fazendo', 'pronto']);
      case 'desfazer': return move(['fazendo', 'pronto', 'entregue']);
      case 'cancelar': {
        const early = a.kind === 'tablet' ? ['confirmar', 'espera'] : ['confirmar', 'espera', 'fila'], u = items(a.user ? [...early, 'fazendo', 'pronto', 'entregue'] : early);
        if (!u.length) throw new No(a.kind === 'tablet' ? 'A cozinha já começou. Chame o garçom para mudar.' : a.user ? 'Este item já saiu da conta.' : 'A cozinha já começou. Quem cuida do caixa tira da conta no painel.');
        if (live.items.some((i) => u.includes(i.u) && live.tabs.some((x) => x.k === i.k && x.g !== 'mesa'))) throw new No('Este item é de um pedido. Mude na tela de Pedidos quando a internet voltar.');
        return [{ t, u, why: text(e.why, 80) }];
      }
      case 'chamar': { const m = table('m'), why = text(e.why, 12) || 'garcom', old = live.calls.find((c) => c.c === m && c.y === why && (c.k || '') === (a.tab ? a.tab.k : '')); if (old) return [null, { u: old.u }]; const u = uidOk(e.u) ? e.u : C.uid(); return [{ t, m, k: a.tab ? a.tab.k : '', why, x: text(e.x, 120), u }, { u }]; }
      case 'atender': case 'desistir': return [{ t, u: text(e.u, 44) }];
      case 'acabou': { const i = Math.floor(num(e.i, 0, 1e9)); if (!i) throw new No('Escolha o item.'); return [{ t, i, how: ['sempre', ''].includes(e.how) ? e.how : 'hoje' }]; }
      case 'pessoas': return [at(tab(), { people: Math.floor(num(e.people, 1, 99, 1)) })];
      case 'dividir': {
        const how = ['igual', 'pessoa', 'item'].includes(e.how) ? e.how : 'junto', of = {};
        if (how === 'item') for (const [k, n] of Object.entries(e.of && typeof e.of === 'object' ? e.of : {}).slice(0, 40)) if (/^[a-f0-9]{8}$/.test(k)) of[k] = Math.floor(num(n, 0, 40));
        const fee = e.fee == null ? null : a.kind === 'tablet' ? (num(e.fee, 0, 20) > 0 ? live.cfg.fee : 0) : num(e.fee, 0, 20);
        return [at(tab(), { how, n: Math.floor(num(e.n, 1, 40, 1)), ...(how === 'item' ? { of } : {}), ...(fee === null ? {} : { fee }) })];
      }
      case 'mudar': return [at(tab(), { to: table('to'), ...(e.all ? { all: 1 } : {}) })];
      case 'renomear': {
        const x = tab(), n = text(e.n, 40);
        if (C.tabsAt(live, x.tb).some((q) => q !== x && low(q.ps) === low(n))) throw new No(n ? 'Já há uma comanda com este nome nesta mesa.' : 'Dê um nome ou número: a mesa tem outra comanda.');
        if (!x.tb && !n) throw new No('Informe o nome da comanda.');
        return [at(x, { n, ...(e.people == null ? {} : { people: Math.floor(num(e.people, 0, 99)) }) })];
      }
      case 'garcom': return [at(tab(), { w: Math.floor(num(e.w, 0, 1e9)) })];
      case 'servico': if (!Number.isFinite(+e.fee) || e.fee === null || +e.fee < 0 || +e.fee > 20) throw new No('O serviço vai de 0 a 20%.'); return [at(tab(), { fee: +e.fee })];
      case 'passar': {
        const x = tab(), to = live.tabs.find((q) => q.k === e.to && q.g === 'mesa' && !q.end), have = new Set(bill(x).map((l) => l.k)), of = {};
        for (const [k, n] of Object.entries(e.of && typeof e.of === 'object' ? e.of : {}).slice(0, 80)) if (have.has(k)) of[k] = Math.floor(num(n, 0, 999));
        if (!to || to === x || !Object.keys(of).length) throw new No('Escolha os itens e a comanda que vai receber.');
        return [at(x, { to: to.k, of })];
      }
      case 'unir': {
        const x = tab(), de = [...new Set((Array.isArray(e.de) ? e.de : []).slice(0, 40))].filter((k) => k !== x.k && live.tabs.some((q) => q.k === k && q.g === 'mesa' && !q.end));
        if (!de.length) throw new No('Escolha as comandas para juntar.');
        return [at(x, { de })];
      }
      case 'juntar': { const m = table('m'), to = table('to'); return m === to ? [null] : [{ t, m, to }]; }
      case 'separar': return [{ t, m: text(e.m, 20) }];
      case 'soltar': { const x = tab(); if (!a.user && bill(x).length) throw new No('A comanda tem itens. Só quem gerencia pedidos pode cancelar.'); if (C.paid(x)) throw new No('Esta conta já tem ' + money(C.paid(x)) + ' recebido. Receba o resto, ou desfaça esse recebimento antes de cancelar.'); return [at(x)]; }
      case 'fechar': {
        const x = tab(), lv = level(a), sum = total(x), off = C.round2(num(e.off, 0, 1e6)), fee = num(e.fee, 0, 20), left = C.round2(sum - off + C.round2((sum - off) * fee / 100) - C.paid(x));
        if (!lv) throw new No('O seu perfil não recebe contas. Mande a conta para o caixa.');
        if (!sum) throw new No('A comanda está vazia.');
        if (off && lv !== 1) throw new No('Desconto é no caixa. Mande a conta para lá.');
        if (off >= sum) throw new No('Confira o desconto.');
        const pays = paysIn(e.pays, lv);
        if (!pays.length || Math.abs(pays.reduce((s, p) => s + p.v, 0) - left) > 0.011) throw new No('Os pagamentos não fecham ' + money(left) + '.');
        return [at(x, { fee, off, pays, n: x.n }), { local: 1 }];
      }
      case 'caixa': {
        const x = tab(), w = text(a.name, 60).split(' ')[0];
        if (e.back) return [at(x, { back: 1 })];
        if (e.tira) {
          if (level(a) !== 1) throw new No('Só quem cuida do caixa desfaz um recebimento.');
          return [(x.pd || []).some((p) => p.u === e.tira) ? at(x, { tira: e.tira }) : null];
        }
        if (!bill(x).length) throw new No('Esta conta ainda não tem nada para receber.');
        const fee = e.fee == null ? null : num(e.fee, 0, 20), pays = [];
        if (Array.isArray(e.pays) && e.pays.length) {
          if (!level(a)) throw new No('O seu perfil não recebe contas. Mande a conta inteira para o caixa.');
          pays.push(...paysIn(e.pays, 2));
          const no = pays.find((p) => !(p.v > 0)), sum = total(x), f = fee == null ? (x.fee == null ? live.cfg.fee : x.fee) : fee;
          if (no) throw new No('Informe o valor recebido.');
          if ((x.pd || []).length + pays.length > 5) throw new No('Esta conta já tem muitos pagamentos. O caixa recebe o resto.');
          if (C.round2(C.paid(x) + pays.reduce((s, p) => s + p.v, 0)) >= C.round2(sum + C.round2(sum * f / 100)) - 0.004) throw new No('O valor recebido passa do que falta nesta conta. Confira e receba de novo.');
        }
        return [at(x, { w, ...(fee == null ? {} : { fee }), ...(pays.length ? { pays } : {}) })];
      }
    }
    throw new No('Este comando não vale nesta tela.');
  }
  function event(a, e) {
    const ref = e && typeof e.ref === 'string' && /^[A-Za-z0-9-]{8,40}$/.test(e.ref) ? e.ref : '', no = (error) => ({ ref, ok: 0, error });
    if (!ref || !CAN[e.t] || !CAN[e.t].includes(a.kind)) return no('Este comando não vale nesta tela.');
    const old = queue.find((q) => q.ref === ref);
    if (old) return old.de !== a.de ? no('Este comando já foi usado.') : old.st === 'refused' ? no(old.why) : { ref, ok: 1, again: 1, ...old.res };
    try {
      const [ev, res = {}] = check({ ...a }, e), n = now(), at = Number.isInteger(e.at) && e.at > n - 43200 && e.at <= n ? e.at : n;
      if (ev) {
        act(live, { ...ev, ref }, at);
        if (ev.t === 'pedir') { const x = live.tabs.find((q) => q.k === ev.k); if (x) delete x.sp; }
        queue.push({ ref, at, de: a.de, by: a.name || '', st: 'wait', ev, res, say: TELL.includes(ev.t) ? say(ev) : '' });
        rev++;
      }
      return { ref, ok: 1, ...res };
    } catch (x) { if (x instanceof No) return no(x.message); throw x; }
  }
  /** O toque em palavras, para a lista do que a loja não aceitou. */
  function say(ev) {
    if (ev.t === 'caixa') { const n = (live.tabs.find((x) => x.k === ev.k) || {}).n || 'a conta'; return ev.back ? `Trazer ${n} de volta do caixa` : ev.tira ? `Desfazer um recebimento de ${n}` : `Mandar ${n} para o caixa` + (ev.pays ? `, já recebido ${money(ev.pays.reduce((s, p) => s + p.v, 0))}` : ''); }
    const tab = live.tabs.find((x) => x.k === ev.k), n = (tab && tab.n) || ev.n || (live.tables.find((x) => x.c === ev.m) || {}).n || '', to = (live.tables.find((x) => x.c === ev.to) || {}).n || '';
    const list = () => (ev.items || live.items.filter((i) => (ev.u || []).includes(i.u))).map((i) => `${i.q} ${(i._ && i._.n) || i.n}`).join(', ');
    return { abrir: `Abrir ${n}`, pedir: `${n}: pedido de ${list()}`, aceitar: 'Aceitar o pedido de um cliente', cancelar: `Tirar da conta: ${list() || 'itens'}`, mudar: `Mudar para ${to}`, juntar: `Juntar ${n} com ${to}`, passar: `${n}: passar itens para outra comanda`, unir: `${n}: juntar as contas`, soltar: `Liberar ${n}`, fechar: `${n}: conta recebida, ${money((ev.pays || []).reduce((s, p) => s + p.v, 0))}` }[ev.t] || '';
  }

  /* ---------------------------------------------------------------- respostas sem internet */
  const J = (d, status = 200) => ({ status, type: 'application/json; charset=utf-8', body: Buffer.from(JSON.stringify({ ...d, now: now() })) });
  function answer(a, op, q, post) {
    if (!live) { if (!base) return J({ ok: 0, error: 'Sem internet, e este computador ainda não tem a cópia do salão.' }, 503); derive(); }
    if (!post && op === 'menu') return menu ? J({ ok: 1, h: menu.h, menu: menu.menu }) : J({ ok: 0, error: 'Sem internet.' }, 503);
    if (!post && (op === 'estado' || op === 'mesa')) {
      if ((op === 'mesa') !== (a.kind === 'tablet')) return J({ ok: 0, error: 'Pedido desconhecido.' }, 404);
      if (a.kind !== 'tablet' && q.get('kds')) kdsAt = clock();
      const v = `L${rev}.${Math.floor(now() / 60)}`;
      if (q.get('v') === v) return J({ ok: 1, same: 1, v });
      const { devs, tcfg, loja, v: _v, menu: _m, skew: _s, ...s } = live;
      return J({ ok: 1, v, menu: menu ? menu.h : '', local: 1, ...(op === 'mesa' ? tableState(a, q.get('k')) : s) });
    }
    if (!post && op === 'meu') return J({ ok: 1, me: null }); // quanto cada um ganhou só a loja sabe
    if (!post) return { status: 503, type: 'text/plain; charset=utf-8', body: Buffer.from('sem internet') };
    if (op === 'ev') {
      const l = (Array.isArray(post.eventos) ? post.eventos : []).filter((x) => x && typeof x === 'object');
      if (!l.length || l.length > 60) return J({ ok: 0, error: 'Pedido inválido.' }, 400);
      const n = queue.length, res = l.map((e) => event(a, e));
      if (queue.length !== n) { saveQueue(); change(); } // só responde "feito" depois de gravado
      return J({ ok: 1, res });
    }
    const tab = a.kind === 'tablet' ? tabPick(tableMain(a.c), post.k) : live.tabs.find((x) => x.k === post.k && !x.end);
    if (op === 'conta' && a.kind === 'equipe') {
      if (!tab) return J({ ok: 0, error: 'Esta conta já foi fechada.' }, 422);
      return ctx.print(billDoc(tab), 'caixa') ? J({ ok: 1 }) : J({ ok: 0, go: '', error: 'Nenhuma impressora ligada neste computador.' });
    }
    if (op === 'pix' && a.kind !== 'tela') {
      const v = C.round2(num(post.v, 0, 1e6)), key = live.loja.pix;
      if (!tab || !key || v <= 0 || v > C.round2(total(tab) * 1.2) + 0.01) return J({ ok: 0, error: !key ? 'Peça ao garçom para receber.' : 'Confira o valor do Pix.' }, 422);
      const id = 'PDV' + sha('mesa' + tab.k).slice(0, 9).toUpperCase() + Math.max(1, Math.min(9, +post.n || 1));
      return J({ ok: 1, id, code: pixCode({ key, name: live.loja.n, city: live.loja.city, value: v, id }) });
    }
    return J({ ok: 0, error: 'Isto precisa de internet. Tente quando ela voltar.' }, 422);
  }
  function tableState(a, k) {
    const m = tableMain(a.c), t = live.tables.find((x) => x.c === m) || { n: '' }, all = C.tabsAt(live, m), tab = tabPick(m, k);
    return {
      table: t.n, open: !!all.length, tabs: all.length > 1 ? all.map((x) => ({ k: x.k, n: x.ps || '' })) : [], in: true, ok: true, out: live.out, cfg: { ...live.cfg, ...live.tcfg }, calls: live.calls.filter((c) => c.c === m).map(({ u, y, x, at }) => ({ u, y, x, at })),
      ...(tab ? { k: tab.k, at: tab.o, people: tab.pp || 0, items: live.items.filter((i) => i.k === tab.k), bill: bill(tab), fee: tab.fee == null ? live.cfg.fee : tab.fee, ...(tab.cx ? { cx: 1 } : {}), ...(C.paid(tab) ? { pg: C.paid(tab) } : {}) } : {}),
    };
  }
  function billDoc(tab) {
    const fee = tab.fee == null ? live.cfg.fee : tab.fee, sum = total(tab), tax = C.round2(sum * fee / 100), n = tab.sp && tab.sp.how === 'igual' ? tab.sp.n : tab.pp || 0, got = C.paid(tab), m = new Map(), d = new Date(now() * 1000);
    for (const l of bill(tab)) { const k = l.n + '|' + l.p; if (m.has(k)) m.get(k).q += l.q; else m.set(k, { ...l }); }
    return doc('conta', 'Conta, ' + tab.n, tab.n, [M(live.loja.n, { b: 1, s: 2 }), M(`${tab.n}, ${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR').slice(0, 5)}`), HR, ...[...m.values()].map((l) => R(`${l.q}x ${l.n}`, money(C.round2(l.p * l.q)))), HR,
      fee > 0 && R('Itens', money(sum)), fee > 0 && R(`Serviço, opcional (${String(fee).replace('.', ',')}%)`, money(tax)), R('Total', money(C.round2(sum + tax)), { b: 1, s: 2 }), got > 0 && R('Já pago', money(got)), got > 0 && R('Falta', money(Math.max(0, C.round2(sum + tax - got))), { b: 1, s: 2 }), !got && n > 1 && T(`Para ${n} pessoas: ${money(C.round2((sum + tax) / n))} cada`), HR, M('Não é documento fiscal.', { f: 1 })]);
  }
  /** Nenhuma tela da cozinha viu o pedido: sai no papel, como a loja faria. */
  function paper() {
    if (!live || !live.loja.paper) return;
    const n = now(), late = kdsAt > clock() - 90000 ? live.loja.paper : 2, roles = ctx.roles(), g = {};
    for (const i of live.items) if (i.s === 'fila' && i.new && !printed.has(i.u) && i.f <= n - late && i.f >= n - 7200) { const role = i.st === 'bar' ? 'bar' : 'cozinha'; if (roles.includes(role)) (g[[role, i.r, i.k].join('|')] = g[[role, i.r, i.k].join('|')] || []).push(i); }
    let done = 0;
    for (const [key, l] of Object.entries(g)) {
      const tab = live.tabs.find((x) => x.k === l[0].k) || { n: 'Pedido' }, st = (live.cfg.st.find((x) => x.k === l[0].st) || { n: 'Cozinha' }).n, where = tab.g && tab.g !== 'mesa' ? 'Pedido ' + tab.n : tab.n;
      const b = [M(where, { b: 1, s: 3 }), M(`${st}, ${new Date(l[0].f * 1000).toLocaleTimeString('pt-BR').slice(0, 5)}${l[0].w ? ', ' + l[0].w : ''}`), HR];
      for (const i of l) b.push(T(`${i.q}x ${i.n}`, { b: 1, s: 3 }), ...(i.o || []).map((o) => T((o[2] > 1 ? o[2] + 'x ' : '') + o[1], { i: 1 })), T(i.nt || '', { b: 1, i: 1 }), i.al && T('ALERGIA: ' + i.al, { b: 1, s: 2 }), i.l && T('PARA VIAGEM', { b: 1, i: 1 }));
      if (!ctx.print(doc('cozinha', st + ', ' + where, where, b), key.split('|')[0])) continue;
      l.forEach((i) => printed.add(i.u));
      const q = { ref: C.uid(), at: n, de: 'h', by: '', st: 'wait', ev: { t: 'vi', u: l.map((i) => i.u) }, res: {}, say: '' }; // a loja não imprime outra vez
      C.apply(live, q.ev, n);
      queue.push(q);
      done++;
    }
    if (done) { rev++; saveQueue(); change(); }
  }

  /* ---------------------------------------------------------------- quem bate à porta */
  const cookieOf = (req) => (String(req.headers.cookie || '').match(/(?:^|;\s*)(fcmesa_d[a-z0-9_]*=[a-f0-9]{48})(?=;|$)/g) || []).map((c) => c.replace(/^;?\s*/, ''));
  /** O aparelho, pelo cookie que a loja deu quando ele foi ligado. Aqui só existe o resumo da chave. */
  function device(req) {
    const s = live || base;
    if (!s) return null;
    for (const c of cookieOf(req)) { const [n, v] = c.split('='); if (n !== s.loja.cookie) continue; const h = sha(v), d = s.devs.find((x) => x.h.length === h.length && crypto.timingSafeEqual(Buffer.from(x.h), Buffer.from(h))); if (d) return d; }
    return null;
  }
  const actor = (d) => ({ de: 'd' + d.i, name: d.u || d.n, c: d.c, ...(d.lv == null ? {} : { lv: d.lv }), kind: d.k === 'mesa' ? 'tablet' : d.k === 'garcom' ? 'equipe' : 'tela' });
  function hostOk(h) {
    const m = /^(.+):(\d+)$/.exec(String(h || ''));
    return !!m && +m[2] === port && (['localhost', '127.0.0.1', ip, os.hostname().toLowerCase(), os.hostname().toLowerCase() + '.local'].includes(m[1].toLowerCase()) || lan().includes(m[1]));
  }
  function send(res, r, head) {
    const h = { 'Content-Type': r.type || 'text/plain; charset=utf-8', 'Content-Length': r.body ? r.body.length : 0, 'Cache-Control': r.cache || 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', ...(r.headers || {}) };
    res.writeHead(r.status || 200, h);
    res.end(head ? undefined : r.body);
  }
  const go = (to) => ({ status: 302, headers: { Location: to } });
  const page = (title, p, more = '') => ({ status: 200, type: 'text/html; charset=utf-8', body: Buffer.from(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${C.esc(title)}</title><style>body{margin:0;min-height:100dvh;display:grid;place-content:center;justify-items:center;gap:14px;padding:24px;box-sizing:border-box;font:17px/1.5 system-ui,sans-serif;color:#22201e;text-align:center}h1{margin:0;font-size:26px;line-height:1.2}p{margin:0;max-width:36ch;color:#5d5751}a{display:inline-block;margin-top:8px;padding:14px 26px;border-radius:14px;background:#22201e;color:#fff;font-weight:600;text-decoration:none}</style><h1>${C.esc(title)}</h1><p>${C.esc(p)}</p>${more}`) });
  /** Endereço completo da loja vira caminho: no aparelho, tudo continua passando por aqui. */
  const local = (s) => s.replaceAll(origin() + '/', '/').replaceAll(JSON.stringify(origin() + '/').slice(1, -1).replaceAll('/', '\\/'), '\\/');
  async function readBody(req) {
    const l = [];
    let n = 0;
    for await (const c of req) { n += c.length; if (n > 262144) throw new Error('grande demais'); l.push(c); }
    return Buffer.concat(l);
  }
  async function serve(req, res) {
    const from = String(req.socket.remoteAddress || '').replace(/^::ffff:/, ''), head = req.method === 'HEAD', deny = (m = 'Endereço não encontrado.', s = 404) => send(res, { status: s, body: Buffer.from(m) }, head);
    if (!near(from) || !hostOk(req.headers.host)) return deny('Só dentro da rede da loja.', 403);
    if (!['GET', 'HEAD', 'POST'].includes(req.method)) return deny('Pedido inválido.', 405);
    let u;
    try { u = new URL(req.url, 'http://x'); } catch (e) { return deny('Pedido inválido.', 400); }
    const p = u.pathname, top = root() + '/mesa';
    if (/\.\.|%2e%2e|\\|%5c|%00/i.test(req.url)) return deny('Pedido inválido.', 400);
    if (p === '/' || p === root() || p === root() + '/') return send(res, go(top), head);
    if (API.test(p)) return api(req, res, u);
    if (req.method === 'POST') return deny('Pedido inválido.', 405);
    if (PAGE.test(p)) return send(res, await screen(req, u, top), head);
    if (FILE.test(p) && /\/(assets|uploads)\//.test(p)) return file(p + u.search, res, head);
    if (FONT.test(p + u.search)) return file(p + u.search, res, head);
    return deny();
  }
  async function api(req, res, u) {
    const q = u.searchParams, op = q.get('op') || '', as = q.get('como') || '', post = req.method === 'POST', open = post && (op === 'ligar' || op === 'sair'), out = (d, s) => send(res, J(d, s));
    if (!open && !['tela', 'garcom', 'tablet'].includes(as)) return out({ ok: 0, error: 'Pedido desconhecido.' }, 403);
    if (post && req.headers['x-mesa'] !== '1') return out({ ok: 0, error: 'Pedido inválido.' }, 400);
    const raw = post ? await readBody(req) : null, d = device(req);
    if (d) seen.set(d.i, clock());
    if (online) {
      if (q.get('kds')) kdsAt = clock();
      try {
        const r = await store(u.pathname + u.search, { method: req.method, cookie: cookieOf(req).join('; '), body: raw || undefined, headers: { Accept: 'application/json', ...(post ? { 'Content-Type': 'application/json', 'X-Mesa': '1' } : {}) } });
        if (DOWN.includes(r.status)) throw new Error('loja fora do ar');
        const b = Buffer.from(await r.arrayBuffer());
        if (b[0] !== 123) throw new Error('resposta que não é da loja');
        if (open && r.status === 200) { ver = ''; await tick(); } else if (post) { if (op === 'ev' && r.status === 200) note(d, raw, b); soon(150); } // aparelho novo: já entra na lista antes de a tela dele abrir
        return send(res, { status: r.status, type: 'application/json; charset=utf-8', body: open ? Buffer.from(local(b.toString('utf8'))) : b, cache: op === 'menu' && r.status === 200 ? 'private, max-age=604800' : 'no-store', headers: cookies(r) });
      } catch (e) { lost(); }
    }
    if (open) return out({ ok: 0, error: 'Sem internet. Para ligar ou desligar um aparelho, espere ela voltar.' }, 503);
    let body = {};
    if (post) { try { body = JSON.parse(raw.toString('utf8')); } catch (e) { return out({ ok: 0, error: 'Pedido inválido.' }, 400); } if (!body || typeof body !== 'object') return out({ ok: 0, error: 'Pedido inválido.' }, 400); }
    if (!base) return out({ ok: 0, error: 'Sem internet no momento.' }, 503);
    if (!d || { tela: 'tela', garcom: 'garcom', mesa: 'tablet' }[d.k] !== as) return out({ ok: 0, error: 'Este aparelho ainda não estava ligado quando a internet caiu.' }, 403);
    return send(res, answer(actor(d), op, q, post ? body : null));
  }
  /** O cookie do aparelho vale neste endereço, que não tem cadeado: sai o Secure e o domínio da loja. */
  function cookies(r) {
    const l = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).filter((c) => /^fcmesa_/.test(c)).map((c) => c.replace(/;\s*(secure|domain=[^;]*)/gi, ''));
    return l.length ? { 'Set-Cookie': l } : {};
  }
  async function screen(req, u, top) {
    if (u.searchParams.has('m')) return page('Abra pelo seu celular', 'O QR Code da mesa abre no próprio celular, com a internet dele.');
    if (u.searchParams.has('sw')) return { status: 404 };
    const d = device(req), man = u.searchParams.has('manifest'), key = (man ? 'm:' : 'p:' + (d ? d.i : 0) + ':') + u.pathname;
    if (d) seen.set(d.i, clock());
    if (online) {
      try {
        const r = await store(u.pathname + (man ? '?manifest=1' : ''), { cookie: cookieOf(req).join('; '), headers: { Accept: 'text/html' }, ms: 9000 });
        if (DOWN.includes(r.status)) throw new Error('loja fora do ar');
        if (r.status >= 300 && r.status < 400) {
          const to = new URL(r.headers.get('location') || '/', origin() + u.pathname);
          return go(to.origin === origin() && PAGE.test(to.pathname) ? to.pathname : top); // o painel não abre por aqui: volta para digitar o código
        }
        const type = r.headers.get('content-type') || '', b = Buffer.from(local(Buffer.from(await r.arrayBuffer()).toString('utf8')));
        if (r.status === 200) { if (d || man || !cookieOf(req).length) put(key, b, type); if (!man) assets(b.toString('utf8')); }
        return { status: r.status, type, body: b, cache: 'no-cache', headers: cookies(r) };
      } catch (e) { lost(); }
    }
    let c = got(key);
    if (!c && d) { // este aparelho nunca abriu por aqui: serve a tela de outro igual, com a praça dele
      const like = Object.keys(index).find((k) => k.startsWith('p:') && k.endsWith(':' + u.pathname) && (live || base).devs.some((x) => 'p:' + x.i + ':' + u.pathname === k && x.k === d.k));
      c = like && got(like);
      if (c) c.body = Buffer.from(c.body.toString('utf8').replace(/data-station="[^"]*"/, `data-station="${C.esc(d.st || '')}"`));
    }
    if (!c && d && u.pathname === top && d.k !== 'mesa') return go(root() + (d.k === 'garcom' ? '/dashboard/salao' : '/dashboard/cozinha'));
    return c ? { status: 200, type: c.type, body: c.body } : page('Sem internet agora', 'Este aparelho ainda não tinha aberto o salão por este endereço. Assim que a internet voltar, ele entra.', `<a href="${C.esc(u.pathname)}">Tentar de novo</a>`);
  }
  /** O que a tela usa, mesmo que o aparelho já tenha guardado: outro pode precisar sem internet. */
  function assets(html) {
    for (const m of html.matchAll(/(?:src|href|data-qr|data-logo)="([^"]+)"/g)) { const f = m[1].replaceAll('&amp;', '&'); if (f.startsWith('/') && !f.startsWith('//') && (FILE.test(f.split('?')[0]) || FONT.test(f)) && !index[f]) keep(f); }
  }
  async function file(path, res, head) {
    let c = got(path);
    if (c && online && clock() - c.at > 6 * HOUR) keep(path);
    if (!c) { const r = online ? await keep(path) : null; c = r && r.status === 200 ? r : null; if (!c) return send(res, { status: r ? r.status : 503 }, head); }
    let body = c.body;
    if (/text\/css|javascript/.test(c.type)) body = Buffer.from(local(body.toString('utf8')));
    send(res, { type: c.type, body, cache: /[?&]v=/.test(path) || /\/uploads\//.test(path) ? 'private, max-age=604800' : 'private, max-age=600' }, head);
  }
  function listen(p, tries = 10) {
    return new Promise((ok, no) => {
      const s = http.createServer((q, r) => { serve(q, r).catch(() => { if (!r.headersSent) { r.writeHead(500); } r.end(); }); });
      s.requestTimeout = 20000; s.headersTimeout = 8000; s.keepAliveTimeout = 30000; s.maxConnections = 400;
      s.once('error', (e) => { if (e.code === 'EADDRINUSE' && tries > 1) listen(p + 1, tries - 1).then(ok, no); else no(e); });
      s.listen(p, ctx.host || '0.0.0.0', () => { srv = s; port = s.address().port; ok(port); });
    });
  }

  /* ---------------------------------------------------------------- ligar e desligar */
  async function start() {
    if (!cfg || !stopped) return;
    stopped = false;
    err = '';
    for (const [k, e] of Object.entries(index)) if (clock() - e.at > 60 * 24 * HOUR) { V.del(e.k); delete index[k]; }
    if (wait().length) { online = false; derive(); } // fechou no meio da falta de internet: continua de onde parou
    try { await listen(cfg.port || ctx.port || PORT); } catch (e) { stopped = true; err = 'port'; change(); return; }
    if (cfg.port !== port) { cfg.port = port; V.write('ponte', JSON.stringify(cfg)); }
    ip = ctx.addr ? ctx.addr() : await address();
    if (ip && !cfg.ip) { cfg.ip = ip; V.write('ponte', JSON.stringify(cfg)); }
    change();
    await tick();
    if (online) photos();
  }
  async function stop(bye) {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    if (dirty) saveBase();
    clearTimeout(idxT);
    V.write('ponte-indice', JSON.stringify(index));
    if (srv) { srv.closeAllConnections && srv.closeAllConnections(); srv.close(); srv = null; }
    if (bye && online && cfg) await call('tchau', {}, 1500).catch(() => {}); // fechado de propósito não é falta de internet
  }
  const KIND = { mesa: 'Tablet', garcom: 'Celular', tela: 'Cozinha' };
  return {
    start, stop, lost,
    /** O painel deste computador só volta a falar direto com a loja depois que ela recebeu os toques do salão. */
    async settle(ms = 12000) { const end = Date.now() + ms; while (!stopped && !online && Date.now() < end) { await tick(); if (!online) await new Promise((ok) => setTimeout(ok, 250)); } return stopped || online; },
    isOn: () => !!cfg, isOnline: () => online, url, idle: () => stopped || online,
    async link({ key, cookie }) {
      if (!/^[a-f0-9]{48}$/.test(key || '') || !/^fcmesa_d[a-z0-9_]*$/.test(cookie || '')) throw new Error('chave estranha');
      await stop(false);
      cfg = { ...(cfg || {}), key, cookie, at: clock() };
      V.write('ponte', JSON.stringify(cfg));
      online = !wait().length;
      ver = '';
      err = '';
      await start();
    },
    async unlink() { if (wait().length) return false; await stop(true); cfg = null; base = live = null; queue = []; for (const k of ['ponte', 'ponte-salao', 'ponte-fila']) V.del(k); online = true; err = ''; change(); return true; },
    /** Quem está no painel deste computador, sem internet, usa o mesmo salão dos outros aparelhos. */
    panel(u, method, body, who) {
      if (!cfg || !base || !who || stopped) return null;
      if (online) lost();
      return answer({ de: 'u' + who.id, name: who.name, kind: 'equipe', user: true }, u.searchParams.get('op') || '', u.searchParams, method === 'POST' ? body || {} : null);
    },
    /** Alguém mexeu no salão pelo painel deste computador, que fala direto com a loja: a cópia é refeita já. */
    nudge() { if (cfg && online) soon(30); },
    /** Endereço novo na rede: os aparelhos precisam abrir o de agora. Depois de avisar, passa a valer. */
    moved: () => !!(cfg && cfg.ip && ip && cfg.ip !== ip), sawMove() { if (cfg) { cfg.ip = ip; V.write('ponte', JSON.stringify(cfg)); change(); } },
    drop(ref) { queue = queue.filter((q) => q.ref !== ref || q.st !== 'refused'); saveQueue(); change(); },
    retry(ref) { const q = queue.find((x) => x.ref === ref && x.st === 'refused'); if (!q) return; q.st = 'wait'; q.why = ''; saveQueue(); if (online) lost(); else derive(); again(50); change(); },
    info() {
      const s = live || base, list = s ? s.devs.map((d) => ({ i: d.i, n: d.k === 'mesa' ? (s.tables.find((t) => t.c === d.c) || {}).n || d.n : d.n, k: KIND[d.k] || '', at: seen.get(d.i) || 0 })) : [];
      return { on: !!cfg, up: !stopped, online, err, url: url(), was: cfg && cfg.ip && ip && cfg.ip !== ip ? cfg.ip : '', devs: list, near: list.filter((d) => d.at > clock() - 90000).length, wait: wait().filter((q) => TELL.includes(q.ev.t)).length, left: wait().length, refused: queue.filter((q) => q.st === 'refused').map((q) => ({ ref: q.ref, say: q.say || 'Um toque do salão', why: q.why, by: q.by, at: q.at * 1000 })), menu: !!menu, tables: s ? s.tables.length : 0 };
    },
    _: { state: () => live, base: () => base, queue: () => queue, tick, device },
  };
}
module.exports = { create, address, pixCode };
