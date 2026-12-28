'use strict';
// First start on a live server. Until the organization's own data has arrived, nothing else is reachable:
// no sign-in and no set-up page a stranger could use. The data is sent once by scripts/go-live.js with SETUP_KEY.
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const { DatabaseSync } = require('node:sqlite');
const { verifyPassword, DEFAULT_PASSWORD } = require('./auth');

const MAX_BYTES = 500 * 1024 * 1024;

function hasUsers(file) {
  if (!fs.existsSync(file)) return false;
  const db = new DatabaseSync(file);
  try {
    return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'").get() && db.prepare('SELECT COUNT(*) c FROM users').get().c > 0;
  } finally { db.close(); }
}

// Why this file may not become the live data, or null when it is fine.
function problemWith(file) {
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    if (db.prepare('PRAGMA quick_check').get().quick_check !== 'ok') return 'The file is damaged.';
    const users = db.prepare('SELECT password_hash, role, active FROM users').all();
    if (!users.some((u) => u.role === 'super_admin' && u.active)) return 'There is no active Super Admin in this data.';
    if (users.some((u) => verifyPassword(DEFAULT_PASSWORD, u.password_hash))) return 'An account still has the first password. Send the data with scripts/go-live.js.';
    return null;
  } catch { return 'This is not a data file of this app.'; } finally { db?.close(); }
}

const sameKey = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(String(a)).digest(), crypto.createHash('sha256').update(String(b)).digest());

// An app that only waits for the data; onReady runs once it is in place.
function waitingApp({ file, key, onReady }) {
  const app = express(); let busy = false; let ready = false;
  app.disable('x-powered-by');
  app.post('/api/go-live', (req, res) => {
    const no = (code, error) => { req.resume(); res.status(code).json({ error }); };
    if (!key || key.length < 20) return no(503, 'SETUP_KEY is not set on the server.');
    if (!sameKey(req.get('X-Setup-Key') || '', key)) return no(403, 'The key is wrong.');
    if (busy || ready) return no(409, 'Data has already been sent.');
    busy = true; const part = `${file}.part`; const out = fs.createWriteStream(part, { mode: 0o600 }); let size = 0; let over = false;
    const fail = (code, error) => { if (over) return; over = true; busy = false; req.unpipe(out); out.destroy(); req.resume(); fs.rmSync(part, { force: true }); if (!res.headersSent && !res.destroyed) res.status(code).json({ error }); };
    req.on('data', (d) => { size += d.length; if (size > MAX_BYTES) fail(413, 'The file is too large.'); });
    req.on('aborted', () => fail(400, 'The upload stopped.')); out.on('error', () => fail(500, 'The file could not be saved.'));
    out.on('finish', () => {
      if (over) return; const problem = problemWith(part); if (problem) return fail(400, problem);
      over = true; ready = true; for (const x of ['', '-wal', '-shm']) fs.rmSync(file + x, { force: true });
      fs.renameSync(part, file); res.on('close', onReady); res.set('Connection', 'close').status(201).json({ ok: true });
    });
    req.pipe(out);
  });
  app.use((req, res) => res.status(503).set('Cache-Control', 'no-store').type('text').send('This app is being set up. Please come back later.'));
  return app;
}

module.exports = { hasUsers, problemWith, waitingApp };
