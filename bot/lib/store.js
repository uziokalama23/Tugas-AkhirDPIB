'use strict';
const fs = require('fs');
const path = require('path');
const cfg = require('./config');

const DB_FILE = path.join(cfg.STATE_DIR, 'db.json');
const QRIS_DIR = path.join(cfg.STATE_DIR, 'qris');

const fresh = () => ({ nextId: 1, orders: {}, admins: [], qris: {}, seen: [], lastFallback: {}, alerts: {} });
let db = fresh();
let timer = null;

function load() {
  fs.mkdirSync(QRIS_DIR, { recursive: true });
  try { db = { ...fresh(), ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) }; } catch (e) { db = fresh(); }
  return db;
}

function flush() {
  clearTimeout(timer); timer = null;
  fs.mkdirSync(cfg.STATE_DIR, { recursive: true });
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DB_FILE);
}
const save = () => { if (!timer) timer = setTimeout(flush, 800); };

/* ---------- pesanan ---------- */
const OPEN = ['menunggu_qris', 'menunggu_bukti', 'diproses'];

function newOrder(o) {
  const id = db.nextId++;
  db.orders[id] = { id, createdAt: Date.now(), updatedAt: Date.now(), ...o };
  save();
  return db.orders[id];
}
const getOrder = (id) => db.orders[parseInt(String(id).replace(/\D/g, ''), 10)];
function setOrder(o, patch) { Object.assign(o, patch, { updatedAt: Date.now() }); save(); return o; }
const orders = () => Object.values(db.orders);
const openOrders = () => orders().filter((o) => OPEN.includes(o.status));
const openOrdersOf = (jid) => openOrders().filter((o) => o.jid === jid).sort((a, b) => b.createdAt - a.createdAt);

/* ---------- admin ---------- */
const admins = () => db.admins;
function addAdminJid(jid) { if (!db.admins.includes(jid)) { db.admins.push(jid); save(); } }

/* ---------- QRIS ---------- */
const qrisPath = (nominal) => path.join(QRIS_DIR, `${nominal}.jpg`);
function setQris(nominal, buf, ttlHours) {
  fs.mkdirSync(QRIS_DIR, { recursive: true });
  fs.writeFileSync(qrisPath(nominal), buf);
  const now = Date.now();
  db.qris[nominal] = { updatedAt: now, expiresAt: now + ttlHours * 3600e3 };
  save();
  return db.qris[nominal];
}
function getQris(nominal) {
  const q = db.qris[nominal];
  if (!q || !fs.existsSync(qrisPath(nominal))) return null;
  return { ...q, valid: q.expiresAt > Date.now(), file: qrisPath(nominal) };
}
const readQris = (nominal) => fs.readFileSync(qrisPath(nominal));

/* ---------- dedupe & rate-limit ---------- */
function seen(id) {
  if (!id) return false;
  if (db.seen.includes(id)) return true;
  db.seen.push(id); if (db.seen.length > 600) db.seen.splice(0, 100);
  save();
  return false;
}
function canFallback(jid, gapMs = 120000) {
  const now = Date.now();
  if (db.lastFallback[jid] && now - db.lastFallback[jid] < gapMs) return false;
  db.lastFallback[jid] = now; save();
  return true;
}

module.exports = {
  load, flush, save, get db() { return db; },
  newOrder, getOrder, setOrder, orders, openOrders, openOrdersOf, OPEN,
  admins, addAdminJid, setQris, getQris, readQris, seen, canFallback
};
