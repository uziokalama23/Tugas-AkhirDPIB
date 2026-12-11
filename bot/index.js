'use strict';
const fs = require('fs');
const path = require('path');
const pino = require('pino');
const baileys = require('@whiskeysockets/baileys');
const makeWASocket = baileys.default || baileys;
const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, downloadMediaMessage, Browsers } = baileys;

const cfg = require('./lib/config');
const store = require('./lib/store');
const { createBot } = require('./lib/bot');
const { sleep } = require('./lib/util');

const logger = pino({ level: 'silent' });
let sock = null;
let bot = null;
let stopping = false;
let pairingAsked = false;

/* ----- pembungkus Baileys -> io sederhana ----- */
const unwrap = (msg) => {
  let m = msg || {};
  for (let i = 0; i < 4; i++) {
    m = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message || m.documentWithCaptionMessage?.message || m;
  }
  return m;
};
const io = {
  async send(jid, text) {
    await sock.sendPresenceUpdate('composing', jid).catch(() => {});
    await sleep(Math.min(1800, 400 + text.length * 6));
    await sock.sendPresenceUpdate('paused', jid).catch(() => {});
    return sock.sendMessage(jid, { text });
  },
  async sendImage(jid, buffer, caption) {
    await sock.sendPresenceUpdate('composing', jid).catch(() => {});
    await sleep(900);
    return sock.sendMessage(jid, { image: buffer, caption });
  },
  async getImage(m) {
    return downloadMediaMessage(m.raw, 'buffer', {}, { logger, reuploadRequest: sock.updateMediaMessage });
  }
};

function toIncoming(msg) {
  const key = msg.key || {};
  const jid = key.remoteJid || '';
  const inner = unwrap(msg.message);
  const text = inner.conversation || inner.extendedTextMessage?.text || inner.imageMessage?.caption || '';
  const hasImage = !!inner.imageMessage;
  const alts = [jid, key.remoteJidAlt, key.senderPn, key.participantAlt, key.participantPn].filter(Boolean);
  const numbers = alts.filter((j) => /@s\.whatsapp\.net$/.test(j)).map((j) => j.split('@')[0].split(':')[0]);
  return { id: key.id, jid, text, hasImage, numbers, raw: msg, ts: Number(msg.messageTimestamp) || 0 };
}

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState(path.join(cfg.STATE_DIR, 'auth'));
  let version;
  try { ({ version } = await fetchLatestBaileysVersion()); } catch (e) { /* pakai bawaan */ }

  sock = makeWASocket({
    auth: state, version, logger,
    browser: Browsers ? Browsers.ubuntu('Chrome') : ['Mandor Kas', 'Chrome', '1.0.0'],
    printQRInTerminal: false, markOnlineOnConnect: false, syncFullHistory: false, generateHighQualityLinkPreview: false
  });
  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (u) => {
    const { connection, lastDisconnect, qr } = u;

    if (qr && !sock.authState.creds.registered && !pairingAsked) {
      pairingAsked = true;
      if (!cfg.PAIRING_NUMBER) { console.log('❗ Isi PAIRING_NUMBER (nomor WA bot, format 62...) lalu jalankan ulang.'); return; }
      try {
        const code = await sock.requestPairingCode(cfg.PAIRING_NUMBER);
        console.log('\n==================================================');
        console.log('  KODE PAIRING:  ' + (code.match(/.{1,4}/g) || [code]).join('-'));
        console.log('  WhatsApp bot → Perangkat tertaut → Tautkan perangkat');
        console.log('  → "Tautkan dengan nomor telepon" → masukkan kode di atas');
        console.log('==================================================\n');
      } catch (e) { console.log('Gagal meminta kode pairing:', e.message); pairingAsked = false; }
    }

    if (connection === 'open') { console.log('✅ Bot terhubung ke WhatsApp.'); bot.tick().catch((e) => console.log('tick:', e.message)); }

    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (stopping) return;
      if (code === DisconnectReason.loggedOut) { console.log('🚪 Sesi keluar (logged out). Hapus folder state/auth lalu pairing ulang.'); store.flush(); process.exit(3); }
      if (code === DisconnectReason.connectionReplaced) { console.log('⚠️ Sesi dipakai di tempat lain (bot ganda?).'); store.flush(); process.exit(4); }
      console.log('🔌 Terputus (kode ' + code + '), menyambung ulang...');
      pairingAsked = false;
      setTimeout(() => start().catch((e) => console.log('start:', e.message)), 3000);
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) {
      try {
        const jid = msg.key?.remoteJid || '';
        if (msg.key.fromMe || !msg.message) continue;
        if (jid.endsWith('@g.us') || jid === 'status@broadcast' || jid.endsWith('@newsletter') || jid.endsWith('@broadcast')) continue;
        const m = toIncoming(msg);
        if (m.ts && Date.now() / 1000 - m.ts > 12 * 3600) continue; // abaikan pesan sangat lama
        await sock.readMessages([msg.key]).catch(() => {});
        await bot.onMessage(m);
      } catch (e) { console.log('❌ error pesan:', e.message); }
    }
  });
}

function shutdown(sig) {
  if (stopping) return;
  stopping = true;
  console.log(`\n${sig} diterima, menyimpan data...`);
  try { store.flush(); sock && sock.end(undefined); } catch (e) { /* abaikan */ }
  setTimeout(() => process.exit(0), 500);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (e) => console.log('unhandledRejection:', e && e.message));

store.load();
bot = createBot(io);
setInterval(() => bot.tick().catch((e) => console.log('tick:', e.message)), 10 * 60 * 1000);
console.log(`🏗️  ${cfg.BOT_NAME} dimulai. Penyimpanan status: ${require('./lib/roster').useGithub() ? 'GitHub API' : 'file lokal'}`);
start().catch((e) => { console.error(e); process.exit(1); });
