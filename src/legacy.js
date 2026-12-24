/** Quem vem da versão 2: a configuração antiga vira a nova sem a pessoa refazer nada, e a impressora continua imprimindo do mesmo jeito. */
'use strict';
const fs = require('fs');
const path = require('path');

function upgrade(old, { uuid, host, lock }) {
  if (!old || old.v === 3) return old || null;
  const c = { v: 3, site: String(old.site || '').trim().replace(/\/+$/, '').replace(/\/(admin|dashboard)(\/.*)?$/, ''), key: old.key && !String(old.key).startsWith('enc:') ? lock(String(old.key).trim()) : old.key || '', station: uuid(), name: host, autostart: old.autostart !== false, notify: old.alerts !== false, sound: old.sound !== false, paused: false, printers: [] };
  // pelo driver, como antes: a pessoa troca para o modo direto quando quiser, na tela Impressora
  if (old.key && old.printOn !== false) c.printers.push({ id: 'antiga', name: old.printer || 'Impressora do computador', kind: 'driver', host: '', port: 9100, queue: old.printer || '', profile: 'comum80', adjust: null, drawer: true, pin: 0, roles: ['caixa'] });
  return c;
}
/** Alterações que a versão 2 deixou na fila (carga.json, aberto no disco). Devolve quantas e só então a pasta antiga pode sair. */
function importQueue(dir, add) {
  let list;
  try { list = JSON.parse(fs.readFileSync(path.join(dir, 'carga.json'), 'utf8')); } catch (e) { return 0; }
  let n = 0;
  for (const it of Array.isArray(list) ? list : []) {
    if (!it || !it.url || String(it.method || 'POST').toUpperCase() !== 'POST') continue;
    add({ url: it.url, headers: Object.fromEntries(Object.entries(it.headers || {}).filter(([k]) => /^(content-type|accept|x-csrf|x-requested-with)$/i.test(k))), body: Buffer.from(it.body || '', 'base64'), page: it.page || it.url, nav: /text\/html/.test((it.headers || {}).accept || ''), at: it.at });
    n++;
  }
  return n;
}
/** Páginas e fila antigas ficavam abertas no disco, com nome e telefone de cliente. Depois de trazidas para o cofre, saem. */
const clear = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* na próxima vez */ } };
module.exports = { upgrade, importQueue, clear };
