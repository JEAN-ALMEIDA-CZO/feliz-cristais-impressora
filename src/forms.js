/**
 * Formulários do painel vistos de fora da tela: ler os campos de uma página guardada, entender o que a pessoa mudou e juntar com o que
 * a loja tem agora. Três versões de cada campo: como estava quando ela abriu (base), como está na loja (now) e como ela deixou (mine).
 */
'use strict';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };
const un = (s) => String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (ENT[e.toLowerCase()] !== undefined ? ENT[e.toLowerCase()] : e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : m));
const text = (s) => un(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
function attrs(s) {
  const o = {};
  for (const m of s.matchAll(/([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) o[m[1].toLowerCase()] = m[2] !== undefined ? un(m[2]) : m[3] !== undefined ? un(m[3]) : m[4] !== undefined ? un(m[4]) : '';
  return o;
}

/** Formulários de uma página: [{ action, method, id, fields: [{ name, type, value, on, label, opts }], say }] */
function parse(html) {
  const src = String(html).replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|template|svg)\b[\s\S]*?<\/\1\s*>/gi, '');
  const forms = [], byFor = {};
  for (const m of src.matchAll(/<label\b((?:"[^"]*"|'[^']*'|[^>"'])*)>([\s\S]*?)<\/label>/gi)) {
    const f = attrs(m[1]).for, t = text(m[2].replace(/<(small|select|textarea|button)\b[\s\S]*?<\/\1>/gi, ' '));
    if (f && t) byFor[f] = t;
  }
  const re = /<(\/?)(form|input|select|option|textarea|button|label)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/gi;
  let form = null, sel = null, lab = '', labAt = 0, m;
  const loose = {}; // campos fora do <form>, ligados por form="id"
  const put = (a, f) => { if (!a.name || 'disabled' in a) return; const x = { name: a.name, type: f.type, value: f.value, on: f.on, label: byFor[a.id] || (labAt ? lab : '') || a['aria-label'] || a.placeholder || '', opts: f.opts }; if (a.form && (!form || form.id !== a.form)) (loose[a.form] ||= []).push(x); else if (form) form.fields.push(x); return x; };
  while ((m = re.exec(src))) {
    const end = m[1], tag = m[2].toLowerCase(), a = end ? {} : attrs(m[3]);
    if (tag === 'form') { if (end) form = null; else { form = { action: a.action || '', method: (a.method || 'get').toLowerCase(), id: a.id || '', fields: [], say: '' }; forms.push(form); } }
    else if (tag === 'label') { if (end) { labAt = 0; } else { labAt = re.lastIndex; const e = src.indexOf('</label', re.lastIndex); lab = text(src.slice(re.lastIndex, e < 0 ? re.lastIndex : e).replace(/<(small|select|textarea)\b[\s\S]*?<\/\1>/gi, ' ')); } }
    else if (tag === 'input' && !end) { const t = (a.type || 'text').toLowerCase(); if (!['submit', 'button', 'image', 'reset', 'file'].includes(t)) put(a, { type: t, value: a.value !== undefined ? a.value : t === 'checkbox' || t === 'radio' ? 'on' : '', on: t === 'checkbox' || t === 'radio' ? 'checked' in a : true }); }
    else if (tag === 'textarea' && !end) { const e = src.toLowerCase().indexOf('</textarea', re.lastIndex), v = un(src.slice(re.lastIndex, e < 0 ? re.lastIndex : e)).replace(/^\r?\n/, ''); put(a, { type: 'textarea', value: v, on: true }); if (e > 0) re.lastIndex = e; }
    else if (tag === 'select') { if (end) sel = null; else sel = put(a, { type: 'select', value: undefined, on: true, opts: [] }) || { opts: [], multi: false }; if (sel && !end) sel.multi = 'multiple' in a; }
    else if (tag === 'option' && !end && sel) { const e = src.indexOf('<', re.lastIndex), t = un(src.slice(re.lastIndex, e < 0 ? undefined : e)).replace(/\s+/g, ' ').trim(), v = a.value !== undefined ? a.value : t; sel.opts.push([v, t]); if ('selected' in a) sel.value = sel.multi ? [...(sel.value || []), v] : v; }
    else if (tag === 'button' && !end && form && (a.type || 'submit').toLowerCase() === 'submit' && !form.say) { const e = src.indexOf('</button', re.lastIndex); form.say = text(src.slice(re.lastIndex, e)); }
  }
  for (const f of forms) { if (f.id && loose[f.id]) f.fields.push(...loose[f.id]); for (const x of f.fields) if (x.type === 'select' && x.value === undefined) x.value = x.multi ? [] : (x.opts[0] || [''])[0]; }
  return forms;
}
const title = (html) => text((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || '').split(' · ')[0];

/** O que o navegador mandaria deste formulário: { nome: [valores] } */
function values(form) {
  const o = {};
  for (const f of form.fields) if (f.on) (o[f.name] ||= []).push(...(Array.isArray(f.value) ? f.value : [f.value]));
  return o;
}

/* ------------------------------------------------------------------ corpo do envio */
function readBody(buf, type = '') {
  if (/x-www-form-urlencoded/i.test(type)) return { kind: 'url', parts: [...new URLSearchParams(buf.toString('utf8'))].map(([name, value]) => ({ name, value })) };
  const b = /multipart\/form-data;.*boundary="?([^";]+)"?/i.exec(type);
  if (!b) return null;
  const sep = Buffer.from('--' + b[1]), parts = [];
  for (let at = buf.indexOf(sep); at >= 0;) {
    const next = buf.indexOf(sep, at + sep.length);
    if (next < 0) break;
    const chunk = buf.subarray(at + sep.length + 2, next - 2), cut = chunk.indexOf('\r\n\r\n');
    if (cut > 0) {
      const head = chunk.subarray(0, cut).toString('utf8'), data = chunk.subarray(cut + 4), name = (/name="((?:[^"\\]|\\.)*)"/i.exec(head) || [])[1], file = /filename="/i.test(head);
      parts.push(file ? { name, head, data } : { name, value: data.toString('utf8') });
    }
    at = next;
  }
  return { kind: 'multi', boundary: b[1], parts };
}
function writeBody(b) {
  if (b.kind === 'url') return Buffer.from(new URLSearchParams(b.parts.map((p) => [p.name, p.value])).toString());
  const out = [];
  for (const p of b.parts) out.push(Buffer.from(`--${b.boundary}\r\n`), p.data ? Buffer.concat([Buffer.from(p.head + '\r\n\r\n'), p.data]) : Buffer.from(`Content-Disposition: form-data; name="${p.name}"\r\n\r\n${p.value}`), Buffer.from('\r\n'));
  return Buffer.concat([...out, Buffer.from(`--${b.boundary}--\r\n`)]);
}
const bodyValues = (b) => { const o = {}; for (const p of b.parts) if (p.value !== undefined) (o[p.name] ||= []).push(p.value); return o; };

/* ------------------------------------------------------------------ comparar e juntar */
const INNER = /^(_csrf|csrf|op|action|a|id|ref|_.*|tab|aba|t)$/i;
const flat = (v) => (v || []).map((x) => String(x).replace(/\r\n/g, '\n').trim()).join('\u0001');
const same = (a, b) => flat(a) === flat(b);

/** O formulário da página que gerou este envio: mesma operação, mesmo cadastro e o maior número de campos em comum. */
function match(forms, mine) {
  let best = null, top = 0;
  for (const f of forms) {
    const v = values(f), names = new Set(f.fields.map((x) => x.name)), keys = Object.keys(mine);
    if (['op', 'action', 'id', 'a'].some((k) => mine[k] !== undefined && f.fields.some((x) => x.name === k && x.type === 'hidden') && !same(mine[k], v[k]))) continue;
    if (mine.op !== undefined && !names.has('op')) continue;
    const n = keys.filter((k) => names.has(k)).length / Math.max(1, Math.max(keys.length, 1));
    if (n > top) { top = n; best = f; }
  }
  return top >= 0.5 ? best : null;
}
const labelOf = (form, name) => { const f = form.fields.find((x) => x.name === name && x.label) || {}; return (f.label || name.replace(/[_[\]]+/g, ' ')).replace(/\s*\*$/, '').trim().slice(0, 80); };
/** Valor como a pessoa lê: nome da opção, Sim ou Não. */
function show(form, name, v) {
  const f = form.fields.find((x) => x.name === name) || {};
  if (f.type === 'checkbox' && form.fields.filter((x) => x.name === name).length === 1) return v && v.length ? 'Sim' : 'Não';
  if (f.type === 'password') return '••••';
  return (v || []).map((x) => (f.opts && (f.opts.find((o) => o[0] === x) || [])[1]) || x).join(', ').slice(0, 400) || '(vazio)';
}
const names = (form, ...sets) => [...new Set(sets.flatMap((s) => Object.keys(s)))].filter((n) => !INNER.test(n) && (form.fields.some((f) => f.name === n && f.type !== 'hidden')));

/** O que a pessoa mudou em relação à tela que ela viu: [{ name, label, from, to }] */
const changes = (form, mine) => { const b = values(form); return names(form, b, mine).filter((n) => !same(b[n], mine[n])).map((n) => ({ name: n, label: labelOf(form, n), from: show(form, n, b[n]), to: show(form, n, mine[n]) })); };

/**
 * Junta as três versões. O que só a pessoa mudou vale; o que só a loja mudou fica como a loja deixou; o que os dois mudaram para
 * valores diferentes é conflito, a não ser que ela já tenha escolhido (choice[name] = { pick: 'mine'|'now', now: valor visto }).
 */
function merge(baseForm, nowForm, mine, choice = {}) {
  const base = values(baseForm), now = values(nowForm), out = {}, conflicts = [], kept = [];
  for (const n of names(nowForm, base, now, mine)) {
    if (!baseForm.fields.some((f) => f.name === n)) continue; // campo novo na tela: fica como a loja deixou
    if (same(now[n], base[n]) || same(mine[n], now[n])) continue;
    if (same(mine[n], base[n])) { out[n] = now[n] || []; kept.push(n); continue; }
    const c = choice[n];
    if (c && same([c.now], [flat(now[n])])) { if (c.pick === 'now') out[n] = now[n] || []; continue; }
    conflicts.push({ name: n, label: labelOf(nowForm, n), base: show(baseForm, n, base[n]), mine: show(nowForm, n, mine[n]), now: show(nowForm, n, now[n]), raw: flat(now[n]) });
  }
  return { set: out, conflicts, kept };
}
/** Troca no corpo os campos de set, mantendo a ordem dos outros. */
function apply(b, set) {
  const parts = [], done = new Set();
  for (const p of b.parts) { if (p.value === undefined || !(p.name in set)) { parts.push(p); continue; } if (!done.has(p.name)) { done.add(p.name); for (const v of set[p.name]) parts.push({ name: p.name, value: v }); } }
  for (const n of Object.keys(set)) if (!done.has(n)) for (const v of set[n]) parts.push({ name: n, value: v });
  return { ...b, parts };
}

module.exports = { parse, values, readBody, writeBody, bodyValues, match, changes, merge, apply, title, same, un };
