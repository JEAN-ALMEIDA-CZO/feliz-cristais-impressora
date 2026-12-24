/**
 * Quebra de linha do cupom: a mesma regra do site (includes/printdoc.php, pdoc_wrap e pdoc_text), para o papel sair igual à prévia.
 */
'use strict';

const len = (s) => [...s].length;
const cut = (s, a, b) => [...s].slice(a, b).join('');

/** Linhas de até w letras. Palavra só é cortada quando não cabe sozinha na linha. */
function wrap(text, w) {
  const out = [];
  for (const para of String(text).split(/\r\n|\r|\n/)) {
    let cur = '';
    for (const word of para.trim().split(/\s+/)) {
      if (cur !== '' && len(cur) + 1 + len(word) > w) { out.push(cur); cur = word; } else cur = (cur + ' ' + word).trimStart();
      while (len(cur) > w) { out.push(cut(cur, 0, w)); cur = cut(cur, w); }
    }
    out.push(cur);
  }
  return out;
}

/** Rótulo à esquerda e valor à direita, com o valor sempre inteiro e na última linha do rótulo. */
function row(l, r, w) {
  const rs = wrap(r, Math.max(8, w - 9));
  const ls = wrap(l, Math.max(4, w - Math.max(...rs.map(len)) - 1));
  const n = Math.max(ls.length, rs.length), out = [];
  for (let k = 0; k < n; k++) {
    const a = ls[k] || '', b = rs[k - Math.max(0, ls.length - rs.length)] || '';
    out.push((a + ' '.repeat(Math.max(1, w - len(a) - len(b))) + b).trimEnd());
  }
  return out;
}

module.exports = { wrap, row, len };
