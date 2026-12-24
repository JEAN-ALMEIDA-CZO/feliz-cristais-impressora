/** Pequenos ajustes nas telas do painel dentro do aplicativo. Tudo vai como JSON: nada do que a pessoa digitou vira código. */
'use strict';
const js = (fn, ...a) => `(${fn})(${a.map((x) => JSON.stringify(x === undefined ? null : x).replace(/\u2028|\u2029/g, '')).join(',')})`;

/** Mostra de novo, nos campos, o que já foi guardado para esta tela e ainda não chegou à loja. */
const refill = (edits) => js((list) => {
  for (const vals of list) {
    let form = null, top = 0;
    for (const f of document.forms) {
      const el = (n) => f.elements.namedItem(n), one = (n) => { const e = el(n); return e && e.value !== undefined ? e.value : null; };
      if (['op', 'id', 'action'].some((k) => vals[k] && el(k) && one(k) !== null && one(k) !== vals[k][0])) continue;
      const n = Object.keys(vals).filter((k) => el(k)).length;
      if (n > top) { top = n; form = f; }
    }
    if (!form) continue;
    for (const e of form.elements) {
      if (!e.name || ['hidden', 'file', 'submit', 'button', 'password'].includes(e.type)) continue;
      const v = vals[e.name] || [];
      if (e.type === 'checkbox' || e.type === 'radio') { if (e.checked !== v.includes(e.value)) { e.checked = v.includes(e.value); e.dispatchEvent(new Event('change', { bubbles: true })); } }
      else if (e.tagName === 'SELECT' && e.multiple) for (const o of e.options) o.selected = v.includes(o.value);
      else if (v.length && [...form.elements].filter((x) => x.name === e.name).length === 1 && e.value !== v[0]) { e.value = v[0]; e.dispatchEvent(new Event('input', { bubbles: true })); }
    }
  }
}, edits);

/** Tem algo digitado que se perderia ao recarregar? */
const dirty = () => js(() => [...document.querySelectorAll('input,textarea,select')].some((e) => {
  if (['hidden', 'submit', 'button', 'search', 'file'].includes(e.type)) return e.type === 'file' && e.files.length > 0;
  if (e.type === 'checkbox' || e.type === 'radio') return e.checked !== e.defaultChecked;
  if (e.tagName === 'SELECT') return [...e.options].some((o) => o.defaultSelected) && [...e.options].some((o) => o.selected !== o.defaultSelected);
  return e.value !== e.defaultValue;
}) || !!document.querySelector('dialog[open]'));

const toast = (o) => js((t) => { if (window.FCToast) window.FCToast.show(t); }, o);
module.exports = { refill, dirty, toast };
