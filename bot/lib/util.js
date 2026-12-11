'use strict';
const cfg = require('./config');

const rp = (n) => 'Rp' + Math.round(n).toLocaleString('id-ID');

const tglWIB = (d = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: cfg.TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); // 2026-12-09

const jamWIB = (d) =>
  new Intl.DateTimeFormat('id-ID', {
    timeZone: cfg.TZ, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
  }).format(new Date(d)).replace(/\./g, ':').replace(',', '') + ' WIB';

const bar = (pct, len = 10) => {
  const f = Math.max(0, Math.min(len, Math.round((pct / 100) * len)));
  return '▰'.repeat(f) + '▱'.repeat(len - f);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = { rp, tglWIB, jamWIB, bar, sleep };
