'use strict';
/* Membaca & menulis status.json (daftar anggota + iuran + riwayat bayar).
 * - Jika GITHUB_TOKEN + GITHUB_REPOSITORY tersedia: lewat GitHub API (website ikut berubah otomatis).
 * - Jika tidak: baca/tulis file lokal STATUS_FILE (lalu commit manual). */
const fs = require('fs');
const cfg = require('./config');
const { tglWIB } = require('./util');

const useGithub = () => !!(cfg.GITHUB_TOKEN && cfg.GITHUB_REPOSITORY);
const apiUrl = () => `https://api.github.com/repos/${cfg.GITHUB_REPOSITORY}/contents/${cfg.STATUS_PATH}`;
const headers = () => ({
  Authorization: `Bearer ${cfg.GITHUB_TOKEN}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'mandor-kas-bot'
});

async function read() {
  if (useGithub()) {
    const r = await fetch(`${apiUrl()}?ref=${encodeURIComponent(cfg.GITHUB_BRANCH)}`, { headers: headers() });
    if (!r.ok) throw new Error(`GitHub GET ${r.status}`);
    const j = await r.json();
    return { data: JSON.parse(Buffer.from(j.content, 'base64').toString('utf8')), sha: j.sha };
  }
  return { data: JSON.parse(fs.readFileSync(cfg.STATUS_FILE, 'utf8')), sha: null };
}

async function write(data, sha, message) {
  data.diperbarui = new Date().toISOString();
  const text = JSON.stringify(data, null, 2) + '\n';
  if (useGithub()) {
    const r = await fetch(apiUrl(), {
      method: 'PUT', headers: { ...headers(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, content: Buffer.from(text).toString('base64'), sha, branch: cfg.GITHUB_BRANCH })
    });
    if (!r.ok) { const e = new Error(`GitHub PUT ${r.status}`); e.status = r.status; throw e; }
    return;
  }
  fs.writeFileSync(cfg.STATUS_FILE, text);
}

/** Ubah data dengan aman (ulang otomatis bila bentrok versi) */
async function update(mutator, message) {
  let lastErr;
  for (let i = 0; i < 4; i++) {
    try {
      const { data, sha } = await read();
      const out = mutator(data);
      await write(data, sha, message);
      return out;
    } catch (e) {
      lastErr = e;
      if (e.status !== 409 && e.status !== 422) throw e;
      await new Promise((r) => setTimeout(r, 700 * (i + 1)));
    }
  }
  throw lastErr;
}

/** Ringkasan satu anggota */
function summarize(a) {
  const iuran = a.iuran || 0;
  const terbayar = (a.bayar || []).reduce((s, p) => s + (p.jumlah || 0), 0);
  const sisa = Math.max(0, iuran - terbayar);
  const pct = iuran ? Math.min(100, Math.round((terbayar / iuran) * 100)) : 0;
  const status = sisa === 0 && iuran > 0 ? 'Lunas' : terbayar > 0 ? 'Dicicil' : 'Belum bayar';
  return { iuran, terbayar, sisa, pct, status };
}

async function addPayment(nama, jumlah, { ref = '', via = 'qris', catatan = '' } = {}) {
  return update((data) => {
    const a = data.anggota.find((x) => x.nama === nama);
    if (!a) throw new Error('Anggota tidak ditemukan di status.json');
    a.bayar = a.bayar || [];
    a.bayar.push({ jumlah, tanggal: tglWIB(), ref, via, ...(catatan ? { catatan } : {}) });
    return summarize(a);
  }, `Iuran: ${nama} +${jumlah}${ref ? ' ' + ref : ''}`);
}

module.exports = { read, update, summarize, addPayment, useGithub };
