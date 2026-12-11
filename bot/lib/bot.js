'use strict';
/* Otak bot: tidak bergantung pada Baileys. `io` disuntikkan agar mudah diuji.
 * io = { send(jid,text), sendImage(jid,buffer,caption), getImage(msg) -> Buffer } */
const cfg = require('./config');
const store = require('./store');
const roster = require('./roster');
const M = require('./messages');
const { rp, jamWIB } = require('./util');
const { parseOrderMessage, matchMember, parseCommand, parseMoney, normName } = require('./parse');

function createBot(io) {
  const digits = (s) => String(s || '').replace(/\D/g, '');

  /* ---------- admin ---------- */
  const isAdmin = (m) =>
    store.admins().includes(m.jid) || (m.numbers || []).some((n) => cfg.ADMIN_NUMBERS.includes(n));
  const adminTargets = () => {
    const learned = store.admins();
    return learned.length ? learned : cfg.ADMIN_NUMBERS.map((n) => `${n}@s.whatsapp.net`);
  };
  const toAdmins = async (text) => { for (const j of adminTargets()) await io.send(j, text).catch(() => {}); };
  const imgToAdmins = async (buf, cap) => { for (const j of adminTargets()) await io.sendImage(j, buf, cap).catch(() => {}); };
  const fromNumber = (o) => digits(o.jid.split('@')[0].split(':')[0]);

  /* ---------- pesan masuk ---------- */
  async function onMessage(m) {
    if (store.seen(m.id)) return;
    const text = (m.text || '').trim();
    const cmd = parseCommand(text);

    // daftarkan HP admin lewat PIN (aman untuk JID tipe LID)
    if (cmd && cmd.cmd === 'admin') {
      if (cfg.ADMIN_PIN && cmd.rest === cfg.ADMIN_PIN) { store.addAdminJid(m.jid); return io.send(m.jid, '✅ HP ini terdaftar sebagai *admin*. Ketik *!menu* untuk panel admin.'); }
      return io.send(m.jid, '❌ PIN salah.');
    }

    const admin = isAdmin(m);
    if (admin && !store.admins().includes(m.jid) && (m.numbers || []).some((n) => cfg.ADMIN_NUMBERS.includes(n))) store.addAdminJid(m.jid);

    if (admin && cmd) return adminCommand(m, cmd);

    if (m.hasImage) return userProof(m, text);

    const order = parseOrderMessage(text);
    if (order) return userOrder(m, order);

    return userText(m, text, cmd);
  }

  /* ---------- pengguna ---------- */
  async function userOrder(m, req) {
    const { data } = await roster.read();
    const mt = matchMember(data.anggota, req.nama);
    if (!mt.member) return io.send(m.jid, M.notFound(req.nama, mt.candidates));
    const member = mt.member;
    const s = roster.summarize(member);
    if (s.sisa <= 0) return io.send(m.jid, M.alreadyPaid(member));
    if (req.nominal < Math.min(cfg.MIN_MANUAL, s.sisa)) return io.send(m.jid, M.minNominal(cfg.MIN_MANUAL));
    if (req.nominal > s.sisa) return io.send(m.jid, M.overNominal(s.sisa));

    const mine = store.openOrdersOf(m.jid);
    const busy = mine.find((o) => o.nama === member.nama && o.status === 'diproses');
    if (busy) return io.send(m.jid, M.stillProcessing(busy));
    for (const o of mine.filter((o) => o.nama === member.nama && o.status !== 'diproses')) store.setOrder(o, { status: 'dibatalkan' }); // tagihan lama diganti

    const preset = cfg.NOMINAL_PILIHAN.includes(req.nominal);
    const q = preset ? store.getQris(req.nominal) : null;

    if (q && q.valid) {
      const o = store.newOrder({ jid: m.jid, nama: member.nama, nominal: req.nominal, tipe: 'pilihan', status: 'menunggu_bukti' });
      return io.sendImage(m.jid, store.readQris(req.nominal), M.qrisCaption(o, s, q));
    }
    const o = store.newOrder({ jid: m.jid, nama: member.nama, nominal: req.nominal, tipe: preset ? 'pilihan' : 'manual', status: 'menunggu_qris' });
    await io.send(m.jid, M.waitQris(o, s));
    const note = preset ? `QRIS ${rp(req.nominal)} belum ada/kedaluwarsa. Pasang dengan *!setqris ${req.nominal}* agar berikutnya otomatis.` : 'Nominal manual.';
    return toAdmins(M.adminNewRequest(o, fromNumber(o), note));
  }

  async function userProof(m, caption) {
    const mine = store.openOrdersOf(m.jid);
    const wanted = (caption.match(/#(\d+)/) || [])[1];
    let o = wanted ? store.getOrder(wanted) : null;
    if (o && o.jid !== m.jid) o = null;
    const ready = mine.filter((x) => x.status === 'menunggu_bukti');
    if (!o) o = ready[0];

    let buf = null;
    try { buf = await io.getImage(m); } catch (e) { /* abaikan */ }

    if (!o) {
      const wait = mine.find((x) => x.status === 'menunggu_qris');
      if (wait) return io.send(m.jid, M.proofWaitingQris(wait));
      await io.send(m.jid, M.proofNoOrder());
      if (buf) await imgToAdmins(buf, M.adminProofNoOrder(fromNumber(m)));
      return;
    }
    store.setOrder(o, { status: 'diproses', proofAt: Date.now(), nudged: false });
    await io.send(m.jid, M.proofReceived(o));
    if (!wanted && ready.length > 1) await io.send(m.jid, M.proofMultiple(o));
    const { data } = await roster.read().catch(() => ({ data: { anggota: [] } }));
    const mem = data.anggota.find((a) => a.nama === o.nama);
    if (buf) await imgToAdmins(buf, M.adminProof(o, mem ? roster.summarize(mem) : null));
    else await toAdmins(M.adminProof(o, null) + '\n⚠️ (gambar bukti gagal diunduh — minta kirim ulang)');
  }

  async function userText(m, text, cmd) {
    const t = text.toLowerCase();
    if (/^(menu|help|bantuan|halo|hai|hi|hello|p|assalamualaikum|assalamu'?alaikum|iuran|bayar|info)\b/.test(t) || (cmd && ['menu', 'help', 'bantuan', 'start'].includes(cmd.cmd))) return io.send(m.jid, M.menu());

    if (/^(batal|cancel)\b/.test(t)) {
      const o = store.openOrdersOf(m.jid).find((x) => x.status !== 'diproses');
      if (!o) return io.send(m.jid, M.nothingToCancel());
      store.setOrder(o, { status: 'dibatalkan' });
      return io.send(m.jid, M.cancelled(o));
    }

    const cek = t.match(/^(?:cek|status)\s*(.*)$/);
    if (cek) {
      const { data } = await roster.read();
      let name = cek[1].trim();
      if (!name) {
        const last = store.orders().filter((o) => o.jid === m.jid).sort((a, b) => b.createdAt - a.createdAt)[0];
        if (!last) return io.send(m.jid, 'Ketik *cek <nama>*, contoh: *cek Dimas*');
        name = last.nama;
      }
      const mt = matchMember(data.anggota, name);
      if (mt.candidates) return io.send(m.jid, M.notFound(name, mt.candidates));
      if (!mt.member) return io.send(m.jid, M.notFound(name));
      const s = roster.summarize(mt.member);
      const riwayat = (mt.member.bayar || []).length
        ? '\n\n🧾 *Riwayat*\n' + mt.member.bayar.map((p) => `• ${p.tanggal} — ${rp(p.jumlah)}`).join('\n') : '';
      return io.send(m.jid, M.cek(mt.member, s, riwayat));
    }

    if (store.canFallback(m.jid)) return io.send(m.jid, M.fallback());
  }

  /* ---------- perintah admin ---------- */
  async function adminCommand(m, c) {
    const reply = (t) => io.send(m.jid, t);
    switch (c.cmd) {
      case 'menu': case 'help': case 'bantuan': return reply(M.adminMenu());
      case 'ping': return reply(`🏓 Bot hidup. Tagihan aktif: ${store.openOrders().length}. Penyimpanan status: ${roster.useGithub() ? 'GitHub (website otomatis)' : 'file lokal'}.`);

      case 'daftar': {
        const list = store.openOrders().sort((a, b) => a.createdAt - b.createdAt);
        return reply(list.length ? `📋 *Tagihan aktif (${list.length})*\n\n` + list.map(M.line).join('\n') : '✨ Tidak ada tagihan aktif.');
      }

      case 'kirim': {
        const o = store.getOrder(c.args[0]);
        if (!o) return reply('Nomor tagihan tidak ditemukan. Contoh: *!kirim 12* (kirim bersama gambar QRIS).');
        if (!m.hasImage) return reply('Kirim *gambar QRIS* dengan caption *!kirim ' + o.id + '*');
        const buf = await io.getImage(m);
        const { data } = await roster.read().catch(() => ({ data: { anggota: [] } }));
        const mem = data.anggota.find((a) => a.nama === o.nama);
        store.setOrder(o, { status: 'menunggu_bukti', qrisAt: Date.now() });
        await io.sendImage(o.jid, buf, M.qrisCaption(o, mem ? roster.summarize(mem) : null, null));
        return reply(`✅ QRIS terkirim ke ${o.nama} (#${o.id}).`);
      }

      case 'ok': {
        const o = store.getOrder(c.args[0]);
        if (!o) return reply('Nomor tagihan tidak ditemukan. Contoh: *!ok 12*');
        if (!['diproses', 'menunggu_bukti'].includes(o.status)) return reply(`Tagihan #${o.id} berstatus *${o.status}*, tidak bisa dikonfirmasi.`);
        const jumlah = c.args[1] ? parseMoney(c.args[1]) : o.nominal;
        if (!jumlah) return reply('Jumlah tidak valid.');
        const { data } = await roster.read();
        const mem = data.anggota.find((a) => a.nama === o.nama);
        if (mem && jumlah > roster.summarize(mem).sisa) return reply(`⚠️ ${rp(jumlah)} melebihi sisa iuran (${rp(roster.summarize(mem).sisa)}). Tidak dicatat.`);
        let s;
        try { s = await roster.addPayment(o.nama, jumlah, { ref: `#${o.id}`, via: 'qris' }); }
        catch (e) { return reply(`❌ Gagal menyimpan ke status.json: ${e.message}\nCoba lagi dalam semenit.`); }
        store.setOrder(o, { status: 'selesai', nominal: jumlah, doneAt: Date.now() });
        await io.send(o.jid, M.confirmed({ ...o, nominal: jumlah }, s, o.nama));
        return reply(`✅ #${o.id} dikonfirmasi: ${o.nama} +${rp(jumlah)} → ${s.status} (${rp(s.terbayar)}/${rp(s.iuran)}).`);
      }

      case 'tolak': {
        const o = store.getOrder(c.args[0]);
        if (!o) return reply('Contoh: *!tolak 12 bukti buram*');
        const alasan = c.args.slice(1).join(' ');
        store.setOrder(o, { status: 'menunggu_bukti' });
        await io.send(o.jid, M.rejected(o, alasan));
        return reply(`↩️ #${o.id} ditolak, ${o.nama} diminta kirim ulang bukti.`);
      }

      case 'batal': {
        const o = store.getOrder(c.args[0]);
        if (!o) return reply('Contoh: *!batal 12*');
        store.setOrder(o, { status: 'dibatalkan' });
        await io.send(o.jid, M.cancelled(o)).catch(() => {});
        return reply(`🗑️ #${o.id} dibatalkan.`);
      }

      case 'setqris': {
        const nominal = parseMoney(c.args[0]);
        if (!nominal || !cfg.NOMINAL_PILIHAN.includes(nominal)) return reply(`Pakai salah satu nominal: ${cfg.NOMINAL_PILIHAN.join(', ')}.\nContoh: kirim gambar dengan caption *!setqris 50000*`);
        if (!m.hasImage) return reply(`Kirim *gambar QRIS* dengan caption *!setqris ${nominal}*`);
        const hours = c.args[1] ? parseFloat(c.args[1]) : cfg.QRIS_TTL_HOURS;
        const buf = await io.getImage(m);
        const q = store.setQris(nominal, buf, hours);
        let sent = 0;
        for (const o of store.orders().filter((x) => x.status === 'menunggu_qris' && x.nominal === nominal && x.tipe === 'pilihan')) {
          const { data } = await roster.read().catch(() => ({ data: { anggota: [] } }));
          const mem = data.anggota.find((a) => a.nama === o.nama);
          store.setOrder(o, { status: 'menunggu_bukti' });
          await io.sendImage(o.jid, buf, M.qrisCaption(o, mem ? roster.summarize(mem) : null, q)); sent++;
        }
        return reply(`✅ QRIS ${rp(nominal)} dipasang, berlaku sampai *${jamWIB(q.expiresAt)}*.${sent ? `\n📤 Otomatis dikirim ke ${sent} tagihan yang menunggu.` : ''}`);
      }

      case 'qris': {
        const lines = cfg.NOMINAL_PILIHAN.map((n) => {
          const q = store.getQris(n);
          if (!q) return `• ${rp(n)} — ❌ belum dipasang`;
          return `• ${rp(n)} — ${q.valid ? '✅ sampai ' + jamWIB(q.expiresAt) : '⚠️ kedaluwarsa sejak ' + jamWIB(q.expiresAt)}`;
        });
        return reply('🧾 *Status QRIS pilihan*\n' + lines.join('\n') + '\n\nPerbarui: kirim gambar + caption *!setqris <nominal>*');
      }

      case 'rekap': {
        const { data } = await roster.read();
        let kum = 0, tgt = 0;
        const rows = data.anggota.map((a, i) => {
          const s = roster.summarize(a); kum += s.terbayar; tgt += s.iuran;
          const ic = s.status === 'Lunas' ? '✅' : s.status === 'Dicicil' ? '🟡' : '⚪';
          return `${i + 1}. ${ic} ${a.nama} — ${rp(s.terbayar)}/${rp(s.iuran)}`;
        });
        return reply(`📊 *Rekap Kas*\nTerkumpul *${rp(kum)}* dari ${rp(tgt)} (${tgt ? Math.round((kum / tgt) * 100) : 0}%)\nKurang: ${rp(tgt - kum)}\n\n${rows.join('\n')}`);
      }

      case 'catat': {
        if (c.args.length < 2) return reply('Contoh: *!catat 3 50000* atau *!catat dimas 25000*  (lihat nomor di *!rekap*)');
        const { data } = await roster.read();
        const jumlah = parseMoney(c.args[c.args.length - 1]);
        const who = c.args.slice(0, -1).join(' ');
        const member = /^\d+$/.test(who) ? data.anggota[parseInt(who, 10) - 1] : matchMember(data.anggota, who).member;
        if (!member) return reply('Anggota tidak ditemukan / nama ambigu. Pakai nomor dari *!rekap*.');
        if (!jumlah) return reply('Jumlah tidak valid.');
        const sisa = roster.summarize(member).sisa;
        if (jumlah > sisa) return reply(`⚠️ ${rp(jumlah)} melebihi sisa iuran ${member.nama} (${rp(sisa)}).`);
        const s = await roster.addPayment(member.nama, jumlah, { via: 'tunai', catatan: 'dicatat admin' });
        return reply(`✅ ${member.nama} +${rp(jumlah)} → ${s.status} (${rp(s.terbayar)}/${rp(s.iuran)}).`);
      }

      default: return reply('Perintah tidak dikenal. Ketik *!menu*.');
    }
  }

  /* ---------- pengingat berkala untuk admin ---------- */
  async function tick(now = Date.now()) {
    const out = [];
    // 1) QRIS pilihan yang belum ada / segera kedaluwarsa
    const need = [];
    for (const n of cfg.NOMINAL_PILIHAN) {
      const q = store.getQris(n);
      const exp = q ? q.expiresAt : 0;
      const soon = !q || exp - now < 3 * 3600e3;
      if (soon && store.db.alerts['q' + n] !== exp) { need.push(n); store.db.alerts['q' + n] = exp; }
    }
    if (need.length) out.push(`⏰ *QRIS perlu diperbarui:* ${need.map(rp).join(', ')}\nKirim gambar + caption *!setqris <nominal>* (cek *!qris*).`);
    // 2) permintaan menunggu QRIS > 45 menit, bukti belum dicek > 60 menit
    const late = store.openOrders().filter((o) =>
      (o.status === 'menunggu_qris' && now - o.createdAt > 45 * 60e3 && !o.nudged) ||
      (o.status === 'diproses' && now - (o.proofAt || o.updatedAt) > 60 * 60e3 && !o.nudged));
    if (late.length) { late.forEach((o) => store.setOrder(o, { nudged: true })); out.push('🔔 *Menunggu tindakanmu:*\n' + late.map(M.line).join('\n')); }
    if (out.length) { store.save(); await toAdmins(out.join('\n\n')); }
    return out;
  }

  return { onMessage, tick };
}

module.exports = { createBot };
