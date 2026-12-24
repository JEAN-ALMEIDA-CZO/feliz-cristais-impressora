/** Impressão pelo driver do sistema, sem janela: folha A4 e impressora que não aceita os comandos diretos. Só dentro do Electron. */
'use strict';
const { BrowserWindow, app } = require('electron');
const fs = require('fs');
const path = require('path');
const { page } = require('./dochtml');
const { PrintError } = require('./transport');

/** job: { doc | html, copies, again }. A4 usa a folha do sistema; cupom usa a altura exata do conteúdo, para não sobrar nem cortar papel. */
module.exports = function driverPrint(p, job) {
  const roll = job.role !== 'a4', paper = p.profile === 'comum58' ? 58 : 80, html = job.html || page(job.doc, { paper, copies: 1, again: job.again });
  return new Promise((ok, no) => {
    const file = path.join(app.getPath('temp'), `acendia-cupom-${process.pid}-${Date.now()}.html`);
    const w = new BrowserWindow({ show: false, width: roll ? 420 : 900, height: 1100, webPreferences: { sandbox: true, contextIsolation: true, partition: 'impressao-tmp' } });
    let ended = false;
    const end = (e) => { if (ended) return; ended = true; clearTimeout(t); try { fs.unlinkSync(file); } catch (x) { /* já saiu */ } if (!w.isDestroyed()) w.destroy(); e ? no(e) : ok({ confirmed: false }); };
    const t = setTimeout(() => end(new PrintError('error', 'O computador não conseguiu montar o cupom.', false)), 45000);
    fs.writeFileSync(file, html, 'utf8');
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.once('did-fail-load', () => end(new PrintError('error', 'O computador não conseguiu montar o cupom.', false)));
    w.webContents.once('did-finish-load', async () => {
      try {
        const px = roll ? await w.webContents.executeJavaScript('Math.ceil(document.documentElement.scrollHeight)', true).catch(() => 1200) : 0;
        w.webContents.print({ silent: true, printBackground: true, deviceName: p.queue, copies: Math.max(1, Math.min(5, job.copies || 1)), ...(roll ? { margins: { marginType: 'none' }, pageSize: { width: paper * 1000, height: Math.max(60000, Math.round(px * 264.583)) } } : { pageSize: 'A4' }) },
          (done, why) => end(done ? null : new PrintError('error', why === 'Invalid deviceName provided' ? 'O computador não achou esta impressora.' : 'A impressora não aceitou o cupom.', false)));
      } catch (e) { end(e); }
    });
    w.loadFile(file).catch(() => {});
  });
};
