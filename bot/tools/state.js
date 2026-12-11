'use strict';
/* Mengemas folder state/ (sesi WhatsApp + data bot) menjadi satu file terenkripsi (AES-256-GCM),
 * agar aman disimpan di cache GitHub Actions maupun di repo publik.
 *   node tools/state.js export            -> buat seed/state.enc dari state/ (kunci acak dicetak sekali)
 *   node tools/state.js restore           -> (dipakai workflow) buka .cache/state.enc atau seed/state.enc ke state/
 *   node tools/state.js save              -> (dipakai workflow) simpan state/ ke .cache/state.enc
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const STATE = process.env.STATE_DIR || path.join(ROOT, 'state');
const CACHE = path.join(ROOT, '.cache', 'state.enc');
const SEED = path.join(ROOT, 'seed', 'state.enc');
const MAGIC = Buffer.from('MKS1');

function walk(dir, base = dir, out = {}) {
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p, base, out);
    else if (!f.name.endsWith('.tmp')) out[path.relative(base, p).split(path.sep).join('/')] = fs.readFileSync(p).toString('base64');
  }
  return out;
}

function encrypt(files, pass) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(pass, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(zlib.gzipSync(JSON.stringify({ v: 1, files }))), c.final()]);
  return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), enc]);
}

function decrypt(buf, pass) {
  if (!buf.subarray(0, 4).equals(MAGIC)) throw new Error('Format file tidak dikenali');
  const salt = buf.subarray(4, 20), iv = buf.subarray(20, 32), tag = buf.subarray(32, 48), enc = buf.subarray(48);
  const key = crypto.scryptSync(pass, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv); d.setAuthTag(tag);
  return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(enc), d.final()]))).files;
}

function unpack(file, pass) {
  const files = decrypt(fs.readFileSync(file), pass);
  fs.rmSync(STATE, { recursive: true, force: true });
  for (const [rel, b64] of Object.entries(files)) {
    const p = path.join(STATE, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, Buffer.from(b64, 'base64'));
  }
  return Object.keys(files).length;
}

function pack(file, pass) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, encrypt(walk(STATE), pass));
}

const cmd = process.argv[2];
const pass = process.env.SESSION_KEY;
if (require.main === module) try {
  if (cmd === 'export') {
    const key = pass || crypto.randomBytes(24).toString('base64url');
    pack(SEED, key);
    console.log('✅ Dibuat: ' + path.relative(process.cwd(), SEED));
    if (!pass) console.log('\n🔑 SESSION_KEY (simpan di GitHub Secrets, JANGAN dibagikan):\n\n    ' + key + '\n');
  } else if (cmd === 'restore') {
    if (!pass) throw new Error('SESSION_KEY belum diisi di Secrets');
    const src = fs.existsSync(CACHE) ? CACHE : fs.existsSync(SEED) ? SEED : null;
    if (!src) { console.log('Belum ada sesi tersimpan. Bot akan meminta pairing baru.'); process.exit(0); }
    try { console.log(`Sesi dipulihkan dari ${path.basename(path.dirname(src))}/ (${unpack(src, pass)} berkas)`); }
    catch (e) {
      if (src === CACHE && fs.existsSync(SEED)) { console.log('Cache tidak terbaca, pakai seed.'); console.log(`${unpack(SEED, pass)} berkas dari seed`); }
      else throw e;
    }
  } else if (cmd === 'save') {
    if (!pass) throw new Error('SESSION_KEY belum diisi di Secrets');
    if (!fs.existsSync(STATE)) { console.log('Tidak ada state untuk disimpan.'); process.exit(0); }
    pack(CACHE, pass);
    console.log('Sesi disimpan (terenkripsi).');
  } else {
    console.log('Pakai: node tools/state.js export | restore | save');
  }
} catch (e) { console.error('❌ ' + e.message); process.exit(1); }

module.exports = { encrypt, decrypt };
