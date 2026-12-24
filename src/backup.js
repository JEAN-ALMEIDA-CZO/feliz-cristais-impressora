/**
 * Cópia da loja no computador ou no pendrive, trancada com a senha do dono.
 *
 *   loja-2026-12-24.acendia   um arquivo por dia: cadastros, pedidos, financeiro, notas (com XML), configurações e a lista das fotos
 *   arquivos/                 fotos e arquivos, cada um guardado uma vez só (o nome é o resumo do conteúdo pedido)
 *
 * Depois de gravar, a cópia é aberta de novo e conferida linha por linha: "conferida" quer dizer que ela abre com a senha.
 * Ficam as 7 últimas e mais 4 semanais. Quem perde a senha perde a cópia: ela não é guardada em lugar nenhum fora deste computador.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { pipeline } = require('stream/promises');
const { Readable, Transform } = require('stream');
const readline = require('readline');

const MAGIC = 'ACENDIA-COPIA 1\n', EXT = '.acendia', DAILY = 7, WEEKLY = 4, BLOBS = 'arquivos';
const fail = (m, code) => Object.assign(new Error(m), { code });

const master = (pass, salt) => new Promise((ok, no) => crypto.scrypt(String(pass).normalize('NFC'), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 128 * 1048576 }, (e, k) => (e ? no(e) : ok(k))));
const derive = (m, nonce) => Buffer.from(crypto.hkdfSync('sha256', m, nonce, 'acendia-copia', 32));
/** Chave para guardar no cofre do Gestor: a cópia de todo dia roda sem pedir a senha. */
async function newKey(pass) { const salt = crypto.randomBytes(16); return { salt: salt.toString('hex'), key: (await master(pass, salt)).toString('hex') }; }

/** Arquivo trancado: cabeçalho aberto (sal e nonce) + conteúdo + 16 bytes de conferência no fim. */
async function lock(file, k, sources, info = {}) {
  const nonce = crypto.randomBytes(16), iv = crypto.randomBytes(12), head = Buffer.from(MAGIC + JSON.stringify({ salt: k.salt, nonce: nonce.toString('hex'), iv: iv.toString('hex'), ...info }) + '\n'), c = crypto.createCipheriv('aes-256-gcm', derive(Buffer.from(k.key, 'hex'), nonce), iv), tmp = file + '.novo', out = fs.createWriteStream(tmp);
  out.write(head);
  try { await pipeline(...sources, c, new Transform({ transform(d, _e, cb) { cb(null, d); }, flush(cb) { cb(null, c.getAuthTag()); } }), out); } catch (e) { try { fs.unlinkSync(tmp); } catch (x) { /* a pasta sumiu junto */ } throw e; }
  const fd = fs.openSync(tmp, 'r+'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}
function header(file) {
  const fd = fs.openSync(file, 'r'), b = Buffer.alloc(4096);
  let n; try { n = fs.readSync(fd, b, 0, 4096, 0); } finally { fs.closeSync(fd); }
  const s = b.subarray(0, n).toString('latin1');
  if (!s.startsWith(MAGIC)) throw fail('Este arquivo não é uma cópia da loja.', 'type');
  const end = s.indexOf('\n', MAGIC.length);
  return { ...JSON.parse(Buffer.from(s.slice(MAGIC.length, end), 'latin1').toString('utf8')), at: end + 1 };
}
/** A conta da senha é lenta de propósito: por cópia aberta ela é feita uma vez por sal, não uma vez por foto. */
const opened = new WeakMap();
function unkey(k, salt) {
  if (k.pass === undefined) return Buffer.from(k.key, 'hex');
  if (!opened.has(k)) opened.set(k, new Map());
  const m = opened.get(k);
  if (!m.has(salt)) m.set(salt, master(k.pass, Buffer.from(salt, 'hex')));
  return m.get(salt);
}
/** Conteúdo aberto, como stream. k: { key } do cofre ou { pass } digitada. */
async function unlock(file, k) {
  const h = header(file), size = fs.statSync(file).size, m = await unkey(k, h.salt), d = crypto.createDecipheriv('aes-256-gcm', derive(m, Buffer.from(h.nonce, 'hex')), Buffer.from(h.iv, 'hex'));
  if (size < h.at + 16) throw fail('A cópia está incompleta.', 'broken');
  const tag = Buffer.alloc(16), fd = fs.openSync(file, 'r'); try { fs.readSync(fd, tag, 0, 16, size - 16); } finally { fs.closeSync(fd); }
  d.setAuthTag(tag);
  return { info: h, stream: size - 16 > h.at ? fs.createReadStream(file, { start: h.at, end: size - 17 }) : Readable.from([]), open: d };
}
/** Lê a cópia inteira. on(linha) recebe cada registro. Senha errada e arquivo estragado dão erro com mensagem clara. */
async function readCopy(file, k, on) {
  const { info, stream, open } = await unlock(file, k), gun = zlib.createGunzip();
  let good = false;
  try {
    const run = pipeline(stream, open, gun), rl = readline.createInterface({ input: gun, crlfDelay: Infinity });
    run.catch(() => {});
    for await (const l of rl) if (l) { good = true; on(JSON.parse(l)); }
    await run;
  } catch (e) { throw good ? fail('A cópia está estragada: não abre até o fim.', 'broken') : fail('A senha não abre esta cópia.', 'pass'); }
  return info;
}

const stamp = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const week = (s) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7)); return d.getUTCFullYear() + '-' + Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7); };
/** Datas que ficam: as 7 últimas e, das anteriores, a mais nova de cada uma das 4 semanas seguintes. */
function keepList(dates) {
  const s = [...new Set(dates)].sort().reverse(), out = s.slice(0, DAILY), wk = new Set(out.map(week));
  for (const d of s.slice(DAILY)) { if (wk.has(week(d))) continue; if (wk.size - new Set(s.slice(0, DAILY).map(week)).size >= WEEKLY) break; wk.add(week(d)); out.push(d); }
  return out;
}
const list = (dir) => { try { return fs.readdirSync(dir).map((f) => /^loja-(\d{4}-\d\d-\d\d)\.acendia$/.exec(f)).filter(Boolean).map((m) => ({ file: path.join(dir, m[0]), day: m[1], size: fs.statSync(path.join(dir, m[0])).size })).sort((a, b) => (a.day < b.day ? 1 : -1)); } catch (e) { return []; } };
/** O nome leva o sal da senha: quem troca a senha ganha fotos novas, trancadas com a nova. */
const blobName = (f, salt) => crypto.createHash('sha256').update(salt + '|' + f.join('|')).digest('hex').slice(0, 40);

/**
 * Faz a cópia de hoje. o: { dir, key, base, fetch(url, init), on(etapa, feito, total), extra } → { day, tables, rows, files, bytes, checked }
 */
async function run({ dir, key, base, fetch, on = () => {}, extra = null, day = stamp(new Date()) }) {
  if (!fs.existsSync(dir)) throw fail('A pasta da cópia não está acessível. Se for um pendrive, conecte e tente de novo.', 'dir');
  const get = async (q, ms = 60000) => {
    let r;
    for (let i = 0; ; i++) { try { r = await fetch(`${base}/admin/gestor.php?op=copia${q}`, { signal: AbortSignal.timeout(ms) }); if (r.status < 500 || i >= 2) break; } catch (e) { if (i >= 2) throw fail('A internet caiu no meio da cópia. Tento de novo mais tarde.', 'net'); } await new Promise((ok) => setTimeout(ok, 1500 * (i + 1))); }
    const d = await r.json().catch(() => null);
    if (r.status === 401) throw fail('Entre no painel para fazer a cópia.', 'login');
    if (!d || !d.ok) throw fail((d && d.error) || 'A loja não respondeu à cópia.', 'server');
    return d;
  };
  const m = await get(''), rowsOf = {}, sum = crypto.createHash('sha256'), bdir = path.join(dir, BLOBS);
  let total = 0;
  fs.mkdirSync(bdir, { recursive: true });
  // fotos primeiro: a cópia do dia só fecha com os arquivos que ela cita já guardados
  let n = 0, missing = 0, bytes = 0;
  const files = [], need = (m.files || []).map((f) => ({ f, b: blobName(f, key.salt) }));
  for (const { f, b } of need) {
    const at = path.join(bdir, b);
    if (!fs.existsSync(at)) {
      try {
        const r = await fetch(`${base}/${f[0].split('/').map(encodeURIComponent).join('/')}`, { signal: AbortSignal.timeout(120000) });
        if (!r.ok) throw new Error('foto');
        const d = Buffer.from(await r.arrayBuffer());
        await lock(at, key, [Readable.from([d])]);
        bytes += d.length;
      } catch (e) { missing++; continue; }
    }
    files.push([...f, b]);
    on('fotos', ++n, need.length);
  }
  async function* lines() {
    const out = (o) => { const s = JSON.stringify(o) + '\n'; sum.update(s); return s; };
    yield out({ copia: 1, store: m.store, site: m.site, made: m.made, schema: m.schema });
    let i = 0;
    for (const t of m.tables) {
      let from = 0;
      rowsOf[t] = 0;
      do {
        const d = await get(`&t=${encodeURIComponent(t)}&de=${from}`);
        for (const r of d.rows) { yield out({ t, r }); rowsOf[t]++; total++; }
        from = d.next;
      } while (from !== null && from !== undefined);
      on('dados', ++i, m.tables.length);
    }
    for (const f of files) yield out({ f });
    if (extra) yield out({ fila: extra });
    yield JSON.stringify({ fim: 1, rows: total, files: files.length }) + '\n';
  }
  const file = path.join(dir, `loja-${day}${EXT}`);
  try { await lock(file, key, [Readable.from(lines()), zlib.createGzip({ level: 6 })], { store: m.store, day }); } catch (e) {
    if (e.code === 'ENOSPC') throw fail('A pasta da cópia está sem espaço.', 'space');
    throw e;
  }
  on('conferir', 0, 1);
  const back = await check(file, key);
  if (back.sum !== sum.digest('hex') || back.rows !== total) throw fail('A cópia não conferiu depois de gravada. O pendrive ou o disco pode estar com defeito.', 'broken');
  const keep = keepList(list(dir).map((x) => x.day));
  for (const x of list(dir)) if (!keep.includes(x.day)) fs.unlinkSync(x.file);
  await sweep(dir, key);
  return { day, store: m.store, tables: m.tables.length, rows: total, files: files.length, missing, bytes: fs.statSync(file).size + bytes, checked: true, at: Date.now() };
}
async function check(file, k) {
  const h = crypto.createHash('sha256');
  let rows = 0, files = 0, end = null, head = null;
  await readCopy(file, k, (o) => { if (o.fim) { end = o; return; } h.update(JSON.stringify(o) + '\n'); if (o.copia) head = o; if (o.t) rows++; if (o.f) files++; });
  if (!end || end.rows !== rows || end.files !== files) throw fail('A cópia está incompleta.', 'broken');
  return { sum: h.digest('hex'), rows, files, head };
}
/** Fotos que nenhuma cópia guardada usa mais. Se alguma cópia não abrir, não apaga nada. */
async function sweep(dir, k) {
  const used = new Set();
  for (const x of list(dir)) { try { await readCopy(x.file, k, (o) => { if (o.f) used.add(o.f[3]); }); } catch (e) { return; } }
  for (const b of fs.readdirSync(path.join(dir, BLOBS))) if (/^[a-f0-9]{40}$/.test(b) && !used.has(b)) fs.unlinkSync(path.join(dir, BLOBS, b));
}

const NAMES = { products: 'produtos', leads: 'clientes', customers: 'contas-do-site', orders: 'pedidos', order_items: 'itens-dos-pedidos', order_payments: 'pagamentos', categories: 'categorias', suppliers: 'fornecedores', fin_titles: 'contas-a-pagar-e-receber', fin_moves: 'movimentos', cash_sessions: 'caixas', cash_moves: 'movimentos-do-caixa', stock_moves: 'estoque', svc_bookings: 'agenda', coupons: 'cupons', fiscal_docs: 'notas', settings: 'configuracoes' };
const cell = (v) => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d\s.,()/-]+%?$/.test(s)) s = "'" + s; return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
/** Abre a cópia numa pasta: planilhas, fotos e XML das notas, prontos para usar fora do sistema. */
async function extract(file, k, to, on = () => {}) {
  const sheets = new Map(), files = [], dir = path.join(to, `Loja ${path.basename(file, EXT).slice(5)}`), bdir = path.join(path.dirname(file), BLOBS);
  if (fs.existsSync(dir)) throw fail(`A pasta "${path.basename(dir)}" já existe ali. Escolha outro lugar.`, 'exists');
  let head = null, notes = 0, xml = 0;
  await check(file, k); // primeiro confere tudo: nada de pasta pela metade
  fs.mkdirSync(path.join(dir, 'planilhas'), { recursive: true });
  await readCopy(file, k, (o) => {
    if (o.copia) head = o;
    if (o.f) files.push(o.f);
    if (!o.t) return;
    let s = sheets.get(o.t);
    if (!s) { const cols = Object.keys(o.r).filter((c) => c !== 'xml'); s = { cols, fd: fs.openSync(path.join(dir, 'planilhas', (NAMES[o.t] || o.t) + '.csv'), 'w') }; fs.writeSync(s.fd, '\ufeff' + cols.join(';') + '\r\n'); sheets.set(o.t, s); }
    fs.writeSync(s.fd, s.cols.map((c) => cell(o.r[c])).join(';') + '\r\n');
    if (o.r.xml && /^fiscal_/.test(o.t)) { fs.mkdirSync(path.join(dir, 'notas'), { recursive: true }); fs.writeFileSync(path.join(dir, 'notas', `${String(o.r.chave || o.t + '-' + o.r.id).replace(/[^\w-]/g, '')}.xml`), String(o.r.xml)); xml++; }
    notes++;
  });
  for (const s of sheets.values()) fs.closeSync(s.fd);
  let got = 0;
  for (const [p, , , b] of files) {
    const out = path.resolve(dir, 'fotos', p.replace(/^uploads\//, ''));
    if (!out.startsWith(path.resolve(dir, 'fotos') + path.sep)) continue;
    try { const { stream, open } = await unlock(path.join(bdir, b), k); fs.mkdirSync(path.dirname(out), { recursive: true }); await pipeline(stream, open, fs.createWriteStream(out)); got++; } catch (e) { /* foto que não veio junto (só o arquivo do dia foi levado) */ }
    on('fotos', got, files.length);
  }
  return { dir, store: head.store, made: head.made, sheets: sheets.size, rows: notes, files: got, lost: files.length - got, xml };
}

module.exports = { newKey, run, check, extract, list, keepList, header, stamp, EXT };
