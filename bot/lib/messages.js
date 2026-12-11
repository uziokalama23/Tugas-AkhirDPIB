'use strict';
const cfg = require('./config');
const { rp, bar, jamWIB } = require('./util');

const progres = (s) => `${bar(s.pct)} ${s.pct}%`;

module.exports = {
  menu: () =>
`👷 *${cfg.BOT_NAME}* siap bertugas!

Aku bantu urusan iuran maket kelas biar rapi dan transparan 🏗️

*Cara bayar iuran*
1️⃣ Buka website → menu *Bayar Iuran*
2️⃣ Pilih nama & nominal → tekan *Lanjut ke WhatsApp*
3️⃣ Kirim pesan otomatis itu ke chat ini
4️⃣ Aku kirim QRIS → kamu bayar → kirim *screenshot bukti*
5️⃣ Admin cek, status di website ikut berubah ✅

*Perintah cepat*
• *cek <nama>* → lihat progres iuran
• *batal* → batalkan tagihan terakhir
• *menu* → tampilkan pesan ini

🌐 ${cfg.SITE_URL}`,

  fallback: () => `Hmm, aku belum paham maksudmu 🙏\nKetik *menu* untuk melihat cara bayar iuran, atau buat tagihan lewat website:\n🌐 ${cfg.SITE_URL}`,

  notFound: (input, cands) =>
    `🔎 Nama *${input}* tidak ketemu di daftar anggota.` +
    (cands && cands.length ? `\n\nMaksudmu salah satu ini?\n${cands.slice(0, 5).map((c) => '• ' + c.nama).join('\n')}\n\nSalin nama persis dari website ya.` : '\n\nPakai website supaya nama terisi otomatis dan persis.'),

  alreadyPaid: (m) => `🎉 *${m.nama}* sudah *LUNAS*. Terima kasih sudah ikut membangun maket kelas! 🏠`,
  minNominal: (min) => `⚠️ Nominal terlalu kecil. Minimal pembayaran *${rp(min)}*.`,
  overNominal: (sisa) => `⚠️ Nominal melebihi sisa iuran. Sisa yang perlu dibayar: *${rp(sisa)}*.\nSilakan buat tagihan lagi dengan nominal maksimal segitu.`,
  stillProcessing: (o) => `⏳ Tagihan *#${o.id}* (${rp(o.nominal)}) masih diproses admin. Tunggu sebentar ya, nanti kukabari begitu selesai.`,

  qrisCaption: (o, s, q) =>
`🧱 *Tagihan Iuran #${o.id}*
👤 ${o.nama}
💰 *${rp(o.nominal)}*${s ? `\n📉 Sisa iuran setelah ini: ${rp(Math.max(0, s.sisa - o.nominal))}` : ''}

Scan QRIS di atas lewat e-wallet atau m-banking apa pun. Pastikan nominal di aplikasi tepat *${rp(o.nominal)}*.
${q ? `⏳ QRIS berlaku sampai *${jamWIB(q.expiresAt)}*.\n` : ''}
Sudah bayar? Kirim *screenshot bukti transfer* ke chat ini 📸`,

  waitQris: (o, s) =>
`📝 *Permintaan #${o.id} diterima!*
👤 ${o.nama}
💰 Nominal: *${rp(o.nominal)}*${s ? `\n📉 Sisa iuran setelah ini: ${rp(Math.max(0, s.sisa - o.nominal))}` : ''}

⏳ Mohon tunggu *${cfg.WAIT_TEXT}*. Admin sedang membuatkan QRIS dengan nominal yang pas, nanti langsung kukirim ke chat ini.

Mau batal? Ketik *batal*.`,

  proofReceived: (o) =>
`🧾 *Bukti diterima!*
Transaksimu diproses, tunggu beberapa menit — status pembayaran akan terproses ya ⏳
_(Tagihan #${o.id} · ${rp(o.nominal)})_`,

  proofNoOrder: () =>
`📸 Bukti kuterima, tapi aku belum menemukan tagihan aktif atas nomor ini.
Aku teruskan ke admin untuk dicek manual. Biar lebih cepat, buat tagihan lewat website:
🌐 ${cfg.SITE_URL}`,

  proofWaitingQris: (o) => `⏳ Tagihan *#${o.id}* masih menunggu QRIS dari admin. Tunggu sebentar ya, nanti kukirim — bayarnya setelah QRIS-nya datang 🙏`,
  proofMultiple: (o) => `ℹ️ Bukti ini kucatat untuk tagihan *#${o.id}* (${o.nama}, ${rp(o.nominal)}). Kalau ternyata untuk tagihan lain, kirim ulang bukti dengan caption *#nomor*.`,

  confirmed: (o, s, nama) =>
`✅ *Pembayaran dikonfirmasi!* (#${o.id})
👤 ${nama}
💵 Masuk: *${rp(o.nominal)}*

📊 Progres iuran
${progres(s)}
💳 Terbayar ${rp(s.terbayar)} dari ${rp(s.iuran)}
${s.sisa > 0 ? `🔻 Sisa: *${rp(s.sisa)}*\n\nBisa dicicil lagi kapan saja lewat website 🌐 ${cfg.SITE_URL}` : '🎉 *LUNAS!* Terima kasih, kamu keren! 🏠✨'}

Status di website diperbarui dalam 1–2 menit.`,

  rejected: (o, alasan) =>
`❌ *Bukti untuk tagihan #${o.id} belum bisa diterima.*
${alasan ? `Alasan: ${alasan}\n` : ''}
Silakan kirim ulang *screenshot bukti transfer* yang jelas ke chat ini 🙏`,

  cancelled: (o) => `🗑️ Tagihan *#${o.id}* (${rp(o.nominal)}) dibatalkan.`,
  nothingToCancel: () => 'Tidak ada tagihan aktif yang bisa dibatalkan.',

  cek: (m, s, riwayat) =>
`📋 *${m.nama}*
${progres(s)}
Status: *${s.status}*
Iuran: ${rp(s.iuran)} · Terbayar: ${rp(s.terbayar)} · Sisa: ${rp(s.sisa)}${riwayat}`,

  /* ----- untuk admin ----- */
  adminMenu: () =>
`🛠️ *Panel Admin — ${cfg.BOT_NAME}*

*Alur harian*
• *!daftar* → tagihan yang sedang aktif
• *!kirim <no>* (+gambar QRIS) → kirim QRIS ke pembayar
• *!ok <no>* [jumlah] → konfirmasi pembayaran
• *!tolak <no>* [alasan] → minta bukti ulang
• *!batal <no>* → batalkan tagihan

*QRIS nominal pilihan (atur harga)*
• *!setqris <nominal>* (+gambar) → pasang/perbarui QRIS 24 jam
• *!qris* → cek masa berlaku QRIS

*Lainnya*
• *!rekap* → ringkasan kas & daftar anggota bernomor
• *!catat <no|nama> <jumlah>* → catat bayar tunai
• *!ping* → cek bot hidup
• *!admin <PIN>* → daftarkan HP ini sebagai admin`,

  adminNewRequest: (o, from, note) =>
`🔔 *Permintaan QRIS baru #${o.id}*
👤 ${o.nama}
💰 ${rp(o.nominal)}${note ? `\n📝 ${note}` : ''}
📱 wa.me/${from}

Kirim gambar QRIS dengan caption:
*!kirim ${o.id}*`,

  adminProof: (o, s) =>
`🧾 *Bukti bayar #${o.id}*
👤 ${o.nama}
💰 ${rp(o.nominal)}${s ? ` (sisa sebelum bayar ${rp(s.sisa)})` : ''}

Cek mutasi dulu, lalu balas:
✅ *!ok ${o.id}*
❌ *!tolak ${o.id}* alasan`,

  adminProofNoOrder: (from) => `🧾 *Bukti tanpa tagihan aktif*\n📱 wa.me/${from}\n\nKalau valid, catat manual: *!catat <no|nama> <jumlah>*`,

  line: (o) => `#${o.id} · ${o.nama} · ${rp(o.nominal)} · ${({ menunggu_qris: '⏳ butuh QRIS', menunggu_bukti: '💳 menunggu bukti', diproses: '🧾 cek bukti' })[o.status] || o.status}`
};
