'use strict';

const stripAccents = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const normName = (s) => stripAccents(s).toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

/** "Rp50.000", "50rb", "50k", "1,5jt", "25000" -> angka rupiah (atau null) */
function parseMoney(text) {
  let t = String(text || '').toLowerCase().replace(/rp\.?/g, '').replace(/\s+/g, '');
  const m = t.match(/(\d+(?:[.,]\d+)*)(rb|ribu|k|jt|juta)?/);
  if (!m) return null;
  let num = m[1];
  const unit = m[2];
  if (unit) {
    const f = parseFloat(num.replace(',', '.'));
    if (!isFinite(f)) return null;
    return Math.round(f * (/^(jt|juta)$/.test(unit) ? 1e6 : 1e3));
  }
  num = num.replace(/[.,]\d{1,2}$/, (s) => (/^[.,]\d{3}$/.test(s) ? s : '')); // buang desimal ",00"
  const v = parseInt(num.replace(/\D/g, ''), 10);
  return isFinite(v) && v > 0 ? v : null;
}

/** Membaca pesan yang dibuat website:
 *  IURAN XI DPIB / Nama: ... / Nominal: Rp50.000 / Jenis: Pilihan|Manual */
function parseOrderMessage(text) {
  const t = String(text || '');
  const nama = (t.match(/^\s*nama\s*[:=]\s*(.+)$/im) || [])[1];
  const nom = (t.match(/^\s*nominal\s*[:=]\s*(.+)$/im) || [])[1];
  if (!nama || !nom) return null;
  const nominal = parseMoney(nom);
  if (!nominal) return null;
  const jenis = ((t.match(/^\s*jenis\s*[:=]\s*(.+)$/im) || [])[1] || '').trim().toLowerCase();
  return { nama: nama.trim(), nominal, jenis };
}

/** Cocokkan nama ketikan dengan daftar anggota. Return {member} | {candidates:[]} | {} */
function matchMember(anggota, input) {
  const q = normName(input);
  if (!q) return {};
  const exact = anggota.filter((a) => normName(a.nama) === q);
  if (exact.length === 1) return { member: exact[0] };
  const words = q.split(' ');
  const part = anggota.filter((a) => {
    const n = normName(a.nama);
    return n.includes(q) || words.every((w) => n.includes(w));
  });
  if (part.length === 1) return { member: part[0] };
  if (part.length > 1) return { candidates: part };
  return {};
}

/** "!ok 12 50000" -> {cmd:'ok', args:['12','50000'], rest:'12 50000'} */
function parseCommand(text) {
  const m = String(text || '').trim().match(/^[!\/]([a-zA-Z]+)\s*(.*)$/s);
  if (!m) return null;
  return { cmd: m[1].toLowerCase(), rest: m[2].trim(), args: m[2].trim().split(/\s+/).filter(Boolean) };
}

module.exports = { normName, parseMoney, parseOrderMessage, matchMember, parseCommand };
