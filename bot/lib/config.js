'use strict';
const fs = require('fs');
const path = require('path');

// Pembaca .env sederhana (tanpa dependensi tambahan)
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const env = (k, d = '') => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);
const digits = (s) => String(s || '').replace(/\D/g, '');

module.exports = {
  BOT_NAME: env('BOT_NAME', 'Mandor Kas XI DPIB'),
  ADMIN_NUMBERS: env('ADMIN_NUMBERS').split(',').map(digits).filter(Boolean),
  ADMIN_PIN: env('ADMIN_PIN'),
  PAIRING_NUMBER: digits(env('PAIRING_NUMBER')),
  SITE_URL: env('SITE_URL', 'https://xi-dpib.github.io/tugasakhirxidpib/'),
  NOMINAL_PILIHAN: env('NOMINAL_PILIHAN', '10000,50000,100000,200000').split(',').map((n) => parseInt(digits(n), 10)).filter(Boolean),
  MIN_MANUAL: parseInt(env('MIN_MANUAL', '5000'), 10),
  QRIS_TTL_HOURS: parseFloat(env('QRIS_TTL_HOURS', '24')),
  WAIT_TEXT: env('WAIT_TEXT', '10 menit hingga 1 jam'),
  GITHUB_TOKEN: env('GITHUB_TOKEN'),
  GITHUB_REPOSITORY: env('GITHUB_REPOSITORY'),
  GITHUB_BRANCH: env('GITHUB_BRANCH', 'main'),
  STATUS_PATH: env('STATUS_PATH', 'status.json'),
  STATUS_FILE: env('STATUS_FILE', path.join(__dirname, '..', '..', 'status.json')), // dipakai bila tanpa token GitHub
  STATE_DIR: env('STATE_DIR', path.join(__dirname, '..', 'state')),
  TZ: 'Asia/Jakarta'
};
