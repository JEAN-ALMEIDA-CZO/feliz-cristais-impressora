/* Regras do pedido na mesa que valem em toda tela: ordem da cozinha, prazos, mãos vazias, divisão da conta e fila de envio.
 * Sem tela e sem rede: roda no navegador, nos testes (node) e no Gestor da loja, que assume quando a internet cai. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.MesaCore = make();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const LIVE = ['fila', 'fazendo'];
  const FIRST = 180; // quem ainda não recebeu nada na mesa ganha 3 minutos de preferência

  function uid() {
    const b = new Uint8Array(16);
    (globalThis.crypto || {}).getRandomValues ? crypto.getRandomValues(b) : b.forEach((_, i) => { b[i] = Math.random() * 256; });
    const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-a' + h.slice(17, 20) + '-' + h.slice(20);
  }
  const byKey = (list, k) => { const o = {}; for (const x of list) (o[x[k]] = o[x[k]] || []).push(x); return o; };
  const round2 = v => Math.round((v + Number.EPSILON) * 100) / 100;

  /** Prazo de cada item: { start: hora de começar, due: hora de estar pronto }. Os pratos do mesmo pedido terminam juntos, também quando cada pessoa da mesa tem a sua comanda. */
  function plan(items) {
    const top = {};
    for (const i of items) if (i.t === 'junto' && i.s !== 'cancelado') top[i.r] = Math.max(top[i.r] || 0, i.m);
    const out = {};
    for (const i of items) {
      const f = i.f || i.c;
      const due = f + (i.t === 'junto' ? top[i.r] || i.m : i.m) * 60;
      out[i.u] = { due, start: Math.max(f, due - i.m * 60) };
    }
    return out;
  }

  /** Mesas que ainda não receberam nenhum item. */
  function untouched(items) {
    const got = {}, seen = {};
    for (const i of items) { seen[i.k] = 1; if (i.d) got[i.k] = 1; }
    return Object.keys(seen).filter(k => !got[k]).reduce((o, k) => (o[k] = 1, o), {});
  }

  /** Cor do tempo: espera (ainda não é hora), bem, perto, atrasado. */
  function level(i, p, now) {
    if (i.s === 'pronto') return now - i.y > 240 ? 'late' : now - i.y > 120 ? 'soon' : 'ok';
    if (now > p.due) return 'late';
    if (i.s === 'fila' && p.start - now > 45) return 'hold';
    return p.due - now < Math.max(90, i.m * 15) ? 'soon' : 'ok';
  }

  /**
   * O que a praça faz agora, já na ordem. st vazio: todas.
   * Vale o prazo mais perto de vencer; mesa sem nada ganha preferência no que sai rápido; o que ainda não é hora vai para o fim.
   */
  function queue(state, st, now) {
    const p = plan(state.items), dry = untouched(state.items);
    return state.items.filter(i => LIVE.includes(i.s) && (!st || i.st === st)).map(i => {
      const x = p[i.u], first = !!dry[i.k] && i.t === 'agora';
      return { i, due: x.due, start: x.start, level: level(i, x, now), first, score: x.due - (first ? FIRST : 0) - (i.s === 'fazendo' ? 1 : 0) + (i.s === 'fila' && x.start - now > 45 ? 1e6 : 0) };
    }).sort((a, b) => a.score - b.score || a.i.c - b.i.c || (a.i.u < b.i.u ? -1 : 1));
  }

  /** Assinatura do preparo: o que é igual de verdade pode ir junto para a chapa. */
  const same = i => [i.i, i.n, JSON.stringify(i.o || []), i.nt || '', i.al || ''].join('|');

  /** Pedidos em cartões (uma rodada por cartão e praça), na ordem do item mais urgente. */
  function tickets(state, st, now) {
    const tabs = {}, out = {}, order = [];
    for (const t of state.tabs) tabs[t.k] = t;
    for (const q of queue(state, st, now)) {
      const id = q.i.k + '|' + q.i.r;
      if (!out[id]) order.push(out[id] = { id, tab: tabs[q.i.k] || { n: '', g: 'mesa' }, at: q.i.f || q.i.c, rows: [], first: false });
      out[id].rows.push(q);
      out[id].first = out[id].first || q.first;
    }
    const rank = { late: 3, soon: 2, ok: 1, hold: 0 };
    for (const t of order) {
      t.level = t.rows.reduce((a, r) => rank[r.level] > rank[a] ? r.level : a, 'hold');
      t.due = Math.min(...t.rows.map(r => r.due));
      t.who = t.rows.map(r => r.i.w).find(Boolean) || '';
    }
    return order;
  }

  /** Itens iguais somados, para fazer de uma vez: só o que já é hora de fazer. */
  function sums(state, st, now) {
    const m = {};
    for (const q of queue(state, st, now)) {
      if (q.level === 'hold') continue;
      const k = same(q.i);
      m[k] = m[k] || { n: q.i.n, o: q.i.o || [], nt: q.i.nt || '', al: q.i.al || '', q: 0, u: [], level: q.level };
      m[k].q += q.i.q; m[k].u.push(q.i.u);
    }
    return Object.values(m).filter(x => x.u.length > 1).sort((a, b) => b.q - a.q);
  }

  /** Mesas de mãos vazias: pediram e estão há `min` minutos sem receber nada. Traz o que dá para levar primeiro. */
  function hands(state, now, min) {
    const by = byKey(state.items, 'k'), p = plan(state.items), out = [];
    for (const t of state.tabs) {
      if (t.g !== 'mesa' || t.end) continue;
      const its = by[t.k] || [], wait = its.filter(i => LIVE.includes(i.s) || i.s === 'pronto');
      if (!wait.length) continue;
      const last = Math.max(0, ...its.map(i => i.d || 0));
      if (its.some(i => i.d && now - i.d < 900)) continue; // recebeu algo há pouco: ainda está comendo ou bebendo
      const since = Math.max(last, Math.min(...wait.map(i => i.f || i.c)));
      if (now - since < min * 60) continue;
      const next = wait.slice().sort((a, b) => (b.s === 'pronto') - (a.s === 'pronto') || p[a.u].due - p[b.u].due)[0];
      out.push({ tab: t, min: Math.floor((now - since) / 60), next });
    }
    return out.sort((a, b) => b.min - a.min);
  }

  /** Expedição: por mesa, o que está pronto para levar e o que falta. Primeiro quem não recebeu nada, depois o que está esfriando. */
  function expo(state, now, kinds) {
    const dry = untouched(state.items), by = byKey(state.items, 'k');
    return state.tabs.filter(t => kinds.includes(t.g)).map(t => {
      const its = (by[t.k] || []).filter(i => !['cancelado', 'entregue', 'confirmar', 'espera'].includes(i.s));
      const ready = its.filter(i => i.s === 'pronto');
      return { tab: t, ready, todo: its.filter(i => i.s !== 'pronto'), dry: !!dry[t.k], since: ready.length ? Math.min(...ready.map(i => i.y)) : 0 };
    }).filter(x => x.ready.length || x.todo.length).sort((a, b) => (b.ready.length > 0) - (a.ready.length > 0) || (b.dry && b.ready.length > 0) - (a.dry && a.ready.length > 0) || (a.since || a.tab.o) - (b.since || b.tab.o));
  }

  /** Divide a conta. A soma das partes é sempre o total, no centavo. of: { linha: número da pessoa } quando é por item. */
  function split(bill, how, n, fee, of) {
    const sum = round2(bill.reduce((s, l) => s + round2(l.p * l.q), 0));
    const tax = round2(sum * (fee || 0) / 100), total = round2(sum + tax);
    let parts = [];
    if (how === 'igual') {
      const c = Math.round(total * 100), each = Math.floor(c / n);
      for (let i = 0; i < n; i++) parts.push({ n: i + 1, v: (each + (i < c - each * n ? 1 : 0)) / 100 });
    } else if (how === 'pessoa' || how === 'item') {
      const g = {};
      for (const l of bill) { const k = how === 'pessoa' ? l.w || '' : String((of || {})[l.k] || 0); g[k] = round2((g[k] || 0) + round2(l.p * l.q)); }
      const share = how === 'pessoa' ? g[''] || 0 : g['0'] || 0; // o que ninguém assumiu é de todos
      delete g['']; delete g['0'];
      const names = Object.keys(g);
      if (!names.length) return { sum, tax, total, parts: [{ n: 1, v: total }] };
      let left = Math.round(total * 100);
      names.forEach((w, i) => {
        const v = i === names.length - 1 ? left : Math.round((g[w] + share / names.length) * (1 + (fee || 0) / 100) * 100);
        left -= v; parts.push({ n: i + 1, w: how === 'pessoa' ? w : '', id: w, v: v / 100 });
      });
    } else parts = [{ n: 1, v: total }];
    return { sum, tax, total, parts };
  }

  /** Como a comanda aparece: "Mesa 4", "Ana" ou "Mesa 4 · Ana". */
  const label = (place, person) => [place, place && /^\d+$/.test(person) ? 'comanda ' + person : person].filter(Boolean).join(' · ');
  const lower = v => String(v || '').toLowerCase();
  /** Comandas abertas em uma mesa, da primeira para a última. */
  const tabsAt = (s, c) => c ? s.tabs.filter(t => t.tb === c && !t.end) : [];
  /** Próximo número livre na mesa: a conta sem nome conta como a primeira. */
  function next(s, c) { const have = tabsAt(s, c).map(t => lower(t.ps)); let n = have.includes('') ? 2 : 1; while (have.includes(String(n))) n++; return String(n); }
  /** Quanto a comanda dá com o serviço. */
  const feeOf = (s, t) => t.fee != null ? t.fee : (s.cfg && s.cfg.fee) || 0;
  const due = (s, t) => round2((t.tt || 0) * (1 + feeOf(s, t) / 100));
  /** O que já entrou antes de a conta fechar (o garçom recebeu a parte de alguém) e o que falta. */
  const paid = t => round2((t.pd || []).reduce((a, p) => a + p.v, 0));
  const left = (s, t) => Math.max(0, round2(due(s, t) - paid(t)));

  /** Duas contas viram uma: tudo o que era de a passa para b. O nome de cada um fica nos itens, para dividir por pessoa. */
  function merge(s, a, b) {
    const sign = t => /^\d+$/.test(t.ps || '') ? 'Comanda ' + t.ps : t.ps;
    for (const i of s.items) if (!i.w && (i.k === a.k && a.ps || i.k === b.k && b.ps)) i.w = sign(i.k === a.k ? a : b);
    for (const i of s.items) if (i.k === a.k) i.k = b.k;
    for (const c of s.calls) if (c.k === a.k) c.k = b.k;
    b.tt = round2((b.tt || 0) + (a.tt || 0)); b.pp = (b.pp || 0) + (a.pp || 0); delete b.sp;
    if (a.x) b.x = (b.x || []).concat(a.x);
    if (a.pd) b.pd = (b.pd || []).concat(a.pd);
    if (a.cx && !b.cx) b.cx = a.cx;
    s.tabs = s.tabs.filter(t => t !== a);
  }

  /** A conta acabou. Era a última da mesa: os chamados terminam e as mesas que estavam juntas se separam. */
  function free(s, tab) {
    const last = tab.tb && tabsAt(s, tab.tb).every(t => t === tab);
    s.calls = s.calls.filter(c => c.k !== tab.k && !(last && c.c === tab.tb));
    if (last) for (const t of s.tables || []) if (t.j === tab.tb) t.j = '';
  }
  /** Leva comandas de uma mesa para outra. Uma conta sem nome de cada lado: viram uma. Senão cada uma continua, e nome repetido ganha número. */
  function carry(s, list, to) {
    const there = tabsAt(s, to.c);
    if (list.length === 1 && there.length === 1 && !list[0].ps && !there[0].ps) { merge(s, list[0], there[0]); return; }
    for (const t of list) {
      const have = tabsAt(s, to.c).map(x => lower(x.ps));
      if (have.length && (!t.ps || have.includes(lower(t.ps)))) t.ps = next(s, to.c);
      t.tb = to.c; t.n = label(to.n, t.ps);
      for (const c of s.calls) if (c.k === t.k) c.c = to.c;
    }
  }

  /** Muda o estado da tela na hora do toque, antes de o servidor responder. Também é o que o Gestor usa sem internet. */
  function apply(s, ev, now) {
    const at = ev.at || now, pick = f => { for (const i of s.items) if ((ev.u || []).includes(i.u)) f(i); };
    const tab = ev.k && s.tabs.find(t => t.k === ev.k);
    switch (ev.t) {
      case 'iniciar': pick(i => { if (i.s === 'fila' || i.s === 'espera') { i.s = 'fazendo'; i.b = at; i.f = i.f || at; } }); break;
      case 'pronto': pick(i => { if (['fila', 'espera', 'fazendo'].includes(i.s)) { i.s = 'pronto'; i.y = at; i.f = i.f || at; } }); break;
      case 'entregar': pick(i => { if (['fila', 'espera', 'fazendo', 'pronto'].includes(i.s)) { i.s = 'entregue'; i.d = at; i.y = i.y || at; i.f = i.f || at; } }); break;
      case 'desfazer': pick(i => {
        if (i.s === 'fazendo') { i.s = 'fila'; i.b = 0; } else if (i.s === 'pronto') { i.s = i.b ? 'fazendo' : 'fila'; i.y = 0; } else if (i.s === 'entregue') { i.s = 'pronto'; i.d = 0; }
      }); break;
      case 'vi': pick(i => { delete i.new; }); break;
      case 'liberar': for (const i of s.items) if (i.s === 'espera' && (ev.u ? ev.u.includes(i.u) : i.k === ev.k)) { i.s = 'fila'; i.t = 'agora'; i.f = at; } break;
      case 'aceitar': {
        const g = s.items.find(i => i.r === ev.r && i.s === 'confirmar'), t = g && s.tabs.find(x => x.k === g.k);
        for (const i of s.items) if (g && i.k === g.k && i.r === ev.r && i.s === 'confirmar') { if (t) t.tt = round2((t.tt || 0) + i.p * i.q); i.s = i.t === 'depois' ? 'espera' : 'fila'; i.f = i.t === 'depois' ? 0 : at; }
        if (t) delete t.cx;
        break;
      }
      case 'recusar': s.items = s.items.filter(i => i.r !== ev.r || i.s !== 'confirmar'); break;
      case 'cancelar': pick(i => { const t = s.tabs.find(x => x.k === i.k); if (t && i.s !== 'confirmar') t.tt = round2((t.tt || 0) - i.p * i.q); }); s.items = s.items.filter(i => !(ev.u || []).includes(i.u)); break;
      case 'atender': case 'desistir': s.calls = s.calls.filter(c => c.u !== ev.u); break;
      case 'acabou': s.out = (s.out || []).filter(x => x !== ev.i); if (ev.how !== '') s.out.push(ev.i); break;
      case 'pessoas': if (tab) tab.pp = ev.people; break;
      case 'dividir': if (tab) { tab.sp = { how: ev.how, n: ev.n, ...(ev.of ? { of: ev.of } : {}) }; if (ev.fee != null) tab.fee = ev.fee; } break;
      case 'chamar': if (!s.calls.some(c => c.c === ev.m && c.y === ev.why)) s.calls.push({ u: ev.u, c: ev.m, k: ev.k || '', y: ev.why, x: ev.x || '', at }); break;
      case 'soltar': if (tab) { free(s, tab); s.tabs = s.tabs.filter(t => t !== tab); s.items = s.items.filter(i => i.k !== ev.k); } break;
      case 'fechar': if (tab) { // a mesa fica livre já; o que a cozinha ainda deve continua na tela dela
        free(s, tab);
        for (const i of s.items) if (i.k === ev.k && i.s === 'espera') { i.s = 'fila'; i.t = 'agora'; i.f = at; } // já está pago: sai
        s.items = s.items.filter(i => i.k !== ev.k || ['fila', 'fazendo', 'pronto'].includes(i.s));
        if (s.items.some(i => i.k === ev.k)) { tab.end = 1; delete tab.tb; } else s.tabs = s.tabs.filter(t => t !== tab);
      } break;
      case 'abrir': if (ev.u && s.tabs && !s.tabs.some(t => t.k === ev.u) && (ev.add || !tabsAt(s, ev.m).length)) {
        const tb = s.tables.find(t => t.c === ev.m), ps = ev.n || (ev.add && tb ? next(s, ev.m) : '');
        s.tabs.push({ k: ev.u, g: 'mesa', n: label(tb ? tb.n : '', ps), ps, tb: ev.m || '', pp: ev.people || 0, o: at, tt: 0, lg: '', wt: ev.wt || 0 });
        s.calls = s.calls.filter(c => !(c.c === ev.m && c.y === 'mesa'));
      } break;
      case 'juntar': {
        const to = s.tables.find(t => t.c === ev.to);
        if (to && ev.m !== ev.to) carry(s, tabsAt(s, ev.m), to);
        for (const t of s.tables) if (t.c === ev.m || t.j === ev.m) t.j = ev.to;
        for (const c of s.calls) if (c.c === ev.m) c.c = ev.to;
        break;
      }
      case 'separar': for (const t of s.tables) if (t.c === ev.m) t.j = ''; break;
      case 'mudar': if (tab) {
        const tb = s.tables.find(t => t.c === ev.to), was = tab.tb;
        if (!tb || was === ev.to) break;
        carry(s, was && ev.all ? tabsAt(s, was) : [tab], tb);
        if (!was || tabsAt(s, was).length) break;
        for (const t of s.tables) if (t.j === was) t.j = '';
        for (const c of s.calls) if (c.c === was) c.c = ev.to;
      } break;
      case 'renomear': if (tab) { const tb = s.tables.find(t => t.c === tab.tb); if (!tabsAt(s, tab.tb).some(t => t !== tab && lower(t.ps) === lower(ev.n))) { tab.ps = ev.n || ''; tab.n = label(tb ? tb.n : '', tab.ps) || tab.n; } if (ev.people != null) tab.pp = ev.people; } break;
      case 'garcom': if (tab) tab.wt = ev.w || 0; break;
      case 'servico': if (tab) tab.fee = ev.fee; break;
      case 'caixa': if (tab) { // vai para o caixa (com o que o garçom já recebeu), volta para a mesa ou desfaz um recebimento
        if (ev.back) { delete tab.cx; break; }
        if (ev.tira) { tab.pd = (tab.pd || []).filter(p => p.u !== ev.tira); break; }
        if (ev.fee != null) tab.fee = ev.fee;
        if (ev.pays && ev.pays.length) tab.pd = (tab.pd || []).concat(ev.pays.map(p => ({ u: p.u, m: p.m, v: p.v, w: ev.w || '' })));
        tab.cx = { at, w: ev.w || '' };
        const lone = tabsAt(s, tab.tb).length < 2;
        s.calls = s.calls.filter(c => c.y !== 'conta' || c.k !== tab.k && !(lone && tab.tb && c.c === tab.tb));
      } break;
      case 'unir': if (tab) for (const k of ev.de || []) { const a = s.tabs.find(t => t.k === k && t !== tab); if (a) merge(s, a, tab); } if (tab && tab.tb && tab.ps && tabsAt(s, tab.tb).length === 1) { const tb = s.tables.find(t => t.c === tab.tb); tab.ps = ''; tab.n = tb ? tb.n : tab.n; } break;
      case 'passar': {
        const to = s.tabs.find(t => t.k === ev.to), of = ev.of || {};
        if (!tab || !to || to === tab) break;
        const left = {}, move = (l, q) => { const v = round2(l.p * q); tab.tt = round2((tab.tt || 0) - v); to.tt = round2((to.tt || 0) + v); };
        for (const e in of) left[e] = of[e] > 0 ? of[e] : 1e9;
        for (const i of s.items.filter(x => x.k === ev.k && x.e && left[x.e] > 0)) {
          const q = Math.min(i.q, left[i.e]); left[i.e] -= q; move(i, q);
          if (q === i.q) i.k = to.k; else { i.q -= q; s.items.push({ ...i, u: ev.ref ? ev.ref.slice(0, 32) + '-' + i.u.slice(0, 8) : uid(), k: to.k, q, e: '' }); }
        }
        for (const l of (tab.x || []).filter(x => left[x.e] > 0)) {
          const q = Math.min(l.q, left[l.e]); left[l.e] -= q; move(l, q);
          l.q -= q; (to.x = to.x || []).push({ ...l, q });
        }
        if (tab.x) tab.x = tab.x.filter(l => l.q > 0);
        delete tab.sp; delete to.sp;
        break;
      }
      case 'pedir': if (tab || ev.k) for (const l of ev.items || []) {
        const m = l._ || {}; // o que a tela já sabe do item: nome, preço, praça e tempo
        s.items.push({ u: l.u, k: ev.k, r: ev.round, i: l.i, n: m.n || '', q: l.q || 1, p: m.p || 0, s: (l.t || m.t) === 'depois' ? 'espera' : 'fila', st: m.st || '', t: l.t || m.t || 'junto', m: m.m || 10, c: at, f: (l.t || m.t) === 'depois' ? 0 : at, b: 0, y: 0, d: 0,
          ...(m.o ? { o: m.o } : {}), ...(l.n ? { nt: l.n } : {}), ...(l.al ? { al: l.al } : {}), ...(l.w ? { w: l.w } : {}), ...(l.l ? { l: 1 } : {}), new: 1 });
        if (tab) { tab.tt = round2((tab.tt || 0) + (m.p || 0) * (l.q || 1)); if (!ev.keep) delete tab.cx; } // pediu mais: a conta volta do caixa
      } break;
    }
    return s;
  }

  /**
   * Fila de envio. Guarda cada toque no aparelho e manda quando dá, na ordem. O número único impede que valha duas vezes.
   * send(eventos) devolve a promessa com a lista de respostas; store = { get, set } guarda o texto.
   */
  class Queue {
    constructor({ send, store, onAnswer, onChange, now }) {
      Object.assign(this, { send, store, onAnswer: onAnswer || (() => {}), onChange: onChange || (() => {}), now: now || (() => Math.floor(Date.now() / 1000)), busy: false, wait: 0 });
      try { this.list = JSON.parse(store.get() || '[]') || []; } catch (e) { this.list = []; }
    }
    save() { this.store.set(JSON.stringify(this.list)); this.onChange(this.list.length); }
    push(ev) { const e = { ref: uid(), at: this.now(), ...ev }; this.list.push(e); this.save(); this.flush(); return e; }
    async flush() {
      if (this.busy || !this.list.length) return;
      this.busy = true;
      try {
        while (this.list.length) {
          const part = this.list.slice(0, 30);
          const res = await this.send(part.map(e => ({ ...e, items: e.items && e.items.map(({ _, _c, ...l }) => l) })));
          const by = {};
          for (const r of res) by[r.ref] = r;
          const stay = part.filter(e => !by[e.ref] || by[e.ref].retry);
          this.list = stay.concat(this.list.slice(part.length));
          this.save(); this.wait = 0;
          for (const e of part) if (by[e.ref] && !by[e.ref].retry) this.onAnswer(e, by[e.ref]);
          if (stay.length) throw new Error('de novo');
        }
      } catch (e) {
        this.wait = Math.min(20000, (this.wait || 1000) * 2);
        clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), this.wait);
        if (this.timer.unref) this.timer.unref();
      } finally { this.busy = false; }
    }
  }

  /** "4 min", "1h05". */
  const ago = s => { const m = Math.max(0, Math.floor(s / 60)); return m < 60 ? m + ' min' : Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0'); };
  const clock = s => { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const money = v => 'R$ ' + (Number(v) || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  return { uid, plan, untouched, level, queue, tickets, sums, same, hands, expo, split, label, tabsAt, next, feeOf, due, paid, left, apply, Queue, ago, clock, money, esc, round2 };
});
