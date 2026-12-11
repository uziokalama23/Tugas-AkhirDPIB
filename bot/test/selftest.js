'use strict';
/* Uji alur bot tanpa WhatsApp sungguhan (io palsu + status.json salinan sementara). */
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mk-'));
process.env.STATE_DIR = path.join(tmp, 'state');
process.env.STATUS_FILE = path.join(tmp, 'status.json');
process.env.ADMIN_NUMBERS = '6281111111111';
process.env.ADMIN_PIN = 'rahasia';
process.env.GITHUB_TOKEN = '';
fs.copyFileSync(path.join(__dirname, '..', '..', 'status.json'), process.env.STATUS_FILE);

const store = require('../lib/store'), roster = require('../lib/roster'), { createBot } = require('../lib/bot');
const { parseMoney, parseOrderMessage, matchMember } = require('../lib/parse');
store.load();

const out = []; // {to, type, text}
const io = {
  send: async (to, text) => out.push({ to, type: 'text', text }),
  sendImage: async (to, buf, text) => out.push({ to, type: 'image', text, size: buf.length }),
  getImage: async () => Buffer.from('FAKEIMAGE')
};
const bot = createBot(io);
const ADMIN = '6281111111111@s.whatsapp.net', USER = '6282222222222@s.whatsapp.net';
let n = 0;
const say = (jid, text, extra = {}) => bot.onMessage({ id: 'm' + ++n, jid, text, hasImage: false, numbers: [jid.split('@')[0]], ...extra });
const take = () => out.splice(0);
const web = (nama, nom, jenis = 'Pilihan') => `IURAN XI DPIB\nNama: ${nama}\nNominal: Rp${nom.toLocaleString('id-ID')}\nJenis: ${jenis}`;
let ok = 0; const t = (name, fn) => Promise.resolve(fn()).then(() => { ok++; console.log('  ✓', name); });

(async () => {
  console.log('Parser');
  await t('parseMoney', () => {
    assert.equal(parseMoney('Rp50.000'), 50000); assert.equal(parseMoney('50rb'), 50000);
    assert.equal(parseMoney('25000'), 25000); assert.equal(parseMoney('1,5jt'), 1500000); assert.equal(parseMoney('Rp 5.000,-'), 5000);
    assert.equal(parseMoney('abc'), null);
  });
  await t('parseOrderMessage + matchMember', () => {
    const o = parseOrderMessage(web('DIMAS AJI NUGROHO', 50000)); assert.equal(o.nominal, 50000);
    const d = JSON.parse(fs.readFileSync(process.env.STATUS_FILE, 'utf8')).anggota;
    assert.equal(matchMember(d, 'dimas aji nugroho').member.nama, 'DIMAS AJI NUGROHO');
    assert.ok(matchMember(d, 'dimas').candidates.length >= 2);
    assert.equal(matchMember(d, 'zzz').member, undefined);
  });

  console.log('Admin & QRIS');
  await t('daftar admin lewat PIN (jid LID)', async () => {
    await say('9999@lid', '!admin salah'); assert.match(take()[0].text, /PIN salah/);
    await say('9999@lid', '!admin rahasia', { numbers: [] }); assert.match(take()[0].text, /terdaftar/);
    await say('9999@lid', '!menu', { numbers: [] }); assert.match(take()[0].text, /Panel Admin/);
    store.db.admins.length = 0; // kembalikan ke mode nomor
  });
  await t('tagihan nominal pilihan tanpa QRIS -> menunggu & admin diberi tahu', async () => {
    await say(USER, web('DIMAS AJI NUGROHO', 50000));
    const o = take();
    assert.match(o[0].text, /10 menit hingga 1 jam/); assert.equal(o[0].to, USER);
    assert.match(o[1].text, /Permintaan QRIS baru #1/); assert.equal(o[1].to, ADMIN);
  });
  await t('!setqris otomatis mengirim QRIS ke tagihan yang menunggu', async () => {
    await say(ADMIN, '!setqris 50000', { hasImage: true });
    const o = take();
    assert.equal(o[0].type, 'image'); assert.equal(o[0].to, USER); assert.match(o[0].text, /Tagihan Iuran #1/);
    assert.match(o[1].text, /QRIS Rp50\.000 dipasang/);
  });

  console.log('Alur bayar');
  await t('bukti -> "diproses" + diteruskan ke admin', async () => {
    await say(USER, '', { hasImage: true });
    const o = take();
    assert.match(o[0].text, /Transaksimu diproses, tunggu beberapa menit/);
    assert.equal(o[1].to, ADMIN); assert.equal(o[1].type, 'image'); assert.match(o[1].text, /!ok 1/);
  });
  await t('!ok -> status.json bertambah + pembayar diberi kabar (cicilan)', async () => {
    await say(ADMIN, '!ok 1');
    const o = take();
    assert.match(o.find((x) => x.to === USER).text, /Sisa: \*Rp130\.000\*/);
    const d = JSON.parse(fs.readFileSync(process.env.STATUS_FILE, 'utf8')).anggota.find((a) => a.nama === 'DIMAS AJI NUGROHO');
    assert.equal(d.iuran, 180000); assert.equal(d.bayar.length, 1); assert.equal(d.bayar[0].jumlah, 50000);
  });
  await t('nominal manual -> admin kirim QRIS lewat !kirim -> bukti -> !ok', async () => {
    await say(USER, web('RAFLI ADITIYA FAHREZA', 25000, 'Manual'));
    const a = take(); assert.match(a[0].text, /10 menit hingga 1 jam/); assert.match(a[1].text, /Nominal manual/);
    await say(ADMIN, '!kirim 2', { hasImage: true });
    const b = take(); assert.equal(b[0].to, USER); assert.equal(b[0].type, 'image');
    await say(USER, '', { hasImage: true }); take();
    await say(ADMIN, '!ok 2'); take();
    await say(USER, 'cek rafli');
    assert.match(take()[0].text, /Dicicil[\s\S]*Rp175\.000/);
  });
  await t('QRIS pilihan valid -> terkirim otomatis tanpa admin', async () => {
    await say(USER, web('DIMAS BANYU AJI', 50000));
    const o = take(); assert.equal(o.length, 1); assert.equal(o[0].type, 'image'); assert.match(o[0].text, /berlaku sampai/);
  });

  console.log('Validasi');
  await t('nama salah / terlalu kecil / melebihi sisa / sudah lunas', async () => {
    await say(USER, web('NAMA NGAWUR', 50000)); assert.match(take()[0].text, /tidak ketemu/);
    await say(USER, web('SULTAN RAMDHANI PUTRA', 4000)); assert.match(take()[0].text, /Minimal/);
    await say(USER, web('DIMAS AJI NUGROHO', 200000)); assert.match(take()[0].text, /melebihi sisa/);
    await roster.addPayment('SULTAN RAMDHANI PUTRA', 200000);
    await say(USER, web('SULTAN RAMDHANI PUTRA', 10000)); assert.match(take()[0].text, /LUNAS/);
  });
  await t('tolak, batal, rekap, catat tunai, fallback', async () => {
    await say(ADMIN, '!daftar'); take();
    await say(USER, 'batal'); assert.match(take()[0].text, /dibatalkan/);
    await say(ADMIN, '!catat 1 100000'); assert.match(take()[0].text, /Dicicil/);
    await say(ADMIN, '!rekap'); assert.match(take()[0].text, /Rekap Kas/);
    await say(USER, 'blablabla'); assert.match(take()[0].text, /belum paham/);
    await say(USER, 'hehe'); assert.equal(take().length, 0); // dibatasi agar tidak spam
  });
  await t('pengingat admin (QRIS belum dipasang)', async () => {
    const r = await bot.tick(); assert.ok(r.join().includes('QRIS perlu diperbarui'));
    assert.equal((await bot.tick()).length, 0);
  });
  await t('enkripsi state bolak-balik', () => {
    const { encrypt, decrypt } = require('../tools/state.js');
    const back = decrypt(encrypt({ 'a/b.txt': Buffer.from('halo').toString('base64') }, 'kunci'), 'kunci');
    assert.equal(Buffer.from(back['a/b.txt'], 'base64').toString(), 'halo');
    assert.throws(() => decrypt(encrypt({ x: 'y' }, 'kunci'), 'salah'));
  });
  store.flush();
  console.log(`\n${ok} pengujian lulus ✅`);
})().catch((e) => { console.error('\n❌ GAGAL:', e.message, '\n', e.stack.split('\n').slice(0, 4).join('\n')); process.exit(1); });
