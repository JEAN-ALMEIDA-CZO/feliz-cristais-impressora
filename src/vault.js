/** Tudo o que o Gestor guarda no computador (telas, cadastros, fila) fica trancado: a chave só abre na conta do Windows ou do Mac de quem usa. */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class Vault {
  /** safe: electron.safeStorage (nos testes, um objeto com as mesmas funções) */
  constructor(dir, safe) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'cofre.json');
    let k = null;
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      k = d.enc ? Buffer.from(safe.decryptString(Buffer.from(d.enc, 'base64')), 'base64') : Buffer.from(d.raw, 'base64');
      if (k.length !== 32) k = null;
    } catch (e) { /* primeira vez, ou a conta do computador mudou */ }
    this.fresh = !k;
    if (!k) {
      k = crypto.randomBytes(32);
      const can = safe && safe.isEncryptionAvailable();
      if (fs.existsSync(file)) fs.renameSync(file, file + '.antigo-' + Date.now()); // nunca apaga a chave anterior: pode haver fila presa a ela
      fs.writeFileSync(file, JSON.stringify(can ? { enc: safe.encryptString(k.toString('base64')).toString('base64') } : { raw: k.toString('base64') }));
    }
    this.key = k;
  }
  seal(data) {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', this.key, iv), d = Buffer.concat([c.update(data), c.final()]);
    return Buffer.concat([Buffer.from([1]), iv, c.getAuthTag(), d]);
  }
  open(buf) {
    const d = crypto.createDecipheriv('aes-256-gcm', this.key, buf.subarray(1, 13));
    d.setAuthTag(buf.subarray(13, 29));
    return Buffer.concat([d.update(buf.subarray(29)), d.final()]);
  }
  /** Grava inteiro ou não grava: queda de energia não deixa arquivo pela metade. */
  write(name, data) {
    const f = path.join(this.dir, name), tmp = f + '.novo', fd = fs.openSync(tmp, 'w');
    try { fs.writeSync(fd, this.seal(Buffer.isBuffer(data) ? data : Buffer.from(String(data)))); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, f);
  }
  read(name) { try { return this.open(fs.readFileSync(path.join(this.dir, name))); } catch (e) { return null; } }
  json(name, or) { const b = this.read(name); try { return b ? JSON.parse(b.toString('utf8')) : or; } catch (e) { return or; } }
  del(name) { try { fs.unlinkSync(path.join(this.dir, name)); } catch (e) { /* já saiu */ } }
}
module.exports = { Vault };
