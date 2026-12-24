/** Imagem da loja em pontos para o cupom: baixa uma vez, guarda no computador e reduz para a largura do papel. Só dentro do Electron. */
'use strict';
const { BrowserWindow, nativeImage, net } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const bmp = require('./bitmap');

module.exports = (dir) => async function logo(src, maxW, maxH) {
  const file = path.join(dir, 'logo-' + crypto.createHash('sha1').update(src).digest('hex').slice(0, 16));
  let raw;
  try {
    const r = await net.fetch(src, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('logo');
    raw = Buffer.from(await r.arrayBuffer());
    if (raw.length > 4e6) throw new Error('logo');
    fs.writeFileSync(file, raw);
  } catch (e) { raw = fs.readFileSync(file); } // sem internet: a cópia guardada
  let img = nativeImage.createFromBuffer(raw);
  if (img.isEmpty()) img = await rasterize(raw); // WebP e SVG o nativeImage não lê
  const s = img.getSize(), { w, h } = bmp.fit(s.width, s.height, maxW, maxH), px = img.resize({ width: w, height: h, quality: 'best' });
  return bmp.dither(px.toBitmap({ scaleFactor: 1 }), w, h, { bgra: true });
};
async function rasterize(raw) {
  const head = raw.subarray(0, 300).toString('latin1'), type = /<svg/i.test(head) ? 'image/svg+xml' : head.startsWith('RIFF') ? 'image/webp' : 'image/png';
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, partition: 'impressao-tmp' } });
  try {
    await w.loadURL('data:text/html,<meta charset=utf-8>');
    const url = await w.webContents.executeJavaScript(`(async()=>{const i=new Image();i.src=${JSON.stringify(`data:${type};base64,${raw.toString('base64')}`)};await i.decode();const k=Math.min(1,900/Math.max(i.naturalWidth||600,i.naturalHeight||600)),c=document.createElement('canvas');c.width=Math.round((i.naturalWidth||600)*k);c.height=Math.round((i.naturalHeight||600)*k);c.getContext('2d').drawImage(i,0,0,c.width,c.height);return c.toDataURL('image/png')})()`, true);
    return nativeImage.createFromDataURL(url);
  } finally { w.destroy(); }
}
module.exports.rasterize = rasterize;
