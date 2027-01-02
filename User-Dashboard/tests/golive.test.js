'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { openDb } = require('../server/db');
const { hashPassword, DEFAULT_PASSWORD } = require('../server/auth');
const backup = require('../server/backup');
const { makeSystem } = require('./helpers');

const root = path.join(__dirname, '..');
const run = (file, args, env) => { const p = spawn(process.execPath, [path.join(root, file), ...args], { env: { PATH: process.env.PATH, NODE_PATH: process.env.NODE_PATH || '', ...env } }); let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; }); return { p, text: () => out, end: new Promise((r) => { p.on('close', (code) => r({ code, out })); }), sees: async (re) => { for (let i = 0; i < 200 && !re.test(out); i += 1) await new Promise((r) => { setTimeout(r, 50); }); assert.match(out, re); } }; };
const temp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'golive-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

test('go live: closed until the data arrives, new passwords, data kept over a restart', async (t) => {
  const home = temp(t); const vol = temp(t); const port = 20000 + Math.floor(Math.random() * 20000); const at = `http://127.0.0.1:${port}`; const DB_FILE = path.join(home, 'demo.db');
  const db = openDb(DB_FILE); const add = (name, role, pw, must) => db.prepare('INSERT INTO users (username, password_hash, role, display_name, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(name, hashPassword(pw), role, name, must, 'x');
  db.prepare("INSERT INTO organization (id, name, timezone, working_days, default_shift_id, updated_at) VALUES (1, 'Org', 'Asia/Kolkata', '1,2,3', NULL, 'x')").run(); add('boss', 'super_admin', DEFAULT_PASSWORD, 1); add('own', 'super_admin', 'myown12345', 0); db.close();
  const env = { RAILWAY_ENVIRONMENT_ID: 'x', RAILWAY_VOLUME_MOUNT_PATH: vol, PORT: String(port) };
  const none = await run('server/index.js', [], { RAILWAY_ENVIRONMENT_ID: 'x', PORT: String(port) }).end; assert.equal(none.code, 1); assert.match(none.out, /add a volume/);
  const key = (await run('scripts/go-live.js', ['key'], { DB_FILE }).end).out.match(/Value: +(\w+)/)[1]; assert.equal(key.length, 48);
  let live = run('server/index.js', [], { ...env, SETUP_KEY: key }); t.after(() => live.p.kill('SIGKILL')); await live.sees(/WAITING FOR DATA/);
  const post = (url, headers, body) => fetch(at + url, { method: 'POST', headers: { 'X-Requested-With': 'ams', ...headers }, body });
  const login = (username, password) => post('/api/auth/login', { 'Content-Type': 'application/json' }, JSON.stringify({ username, password }));
  assert.equal((await fetch(at)).status, 503); assert.equal((await post('/api/setup', {}, '{}')).status, 503);
  assert.equal((await post('/api/go-live', { 'X-Setup-Key': 'wrong' }, fs.readFileSync(DB_FILE))).status, 403); assert.equal((await post('/api/go-live', { 'X-Setup-Key': key }, 'not a database')).status, 400);
  const weak = await post('/api/go-live', { 'X-Setup-Key': key }, fs.readFileSync(DB_FILE)); assert.equal(weak.status, 400); assert.match((await weak.json()).error, /first password/);
  const sent = await run('scripts/go-live.js', ['send', at], { DB_FILE }).end; assert.equal(sent.code, 0, sent.out); await live.sees(/Attendance Management System/); await live.sees(/Backup made/);
  const fresh = sent.out.match(/boss +boss +(\S+)/)[1]; assert.match(sent.out, /own +own +\(their own/); assert.ok(!fs.existsSync(path.join(home, 'live-copy.db')));
  assert.equal((await login('boss', DEFAULT_PASSWORD)).status, 401); assert.equal((await login('own', 'myown12345')).status, 200);
  const ok = await login('boss', fresh); assert.equal(ok.status, 200); assert.match(ok.headers.get('set-cookie'), /Secure/); assert.ok(ok.headers.get('strict-transport-security')); const cookie = ok.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(`${at}/api/users`, { headers: { cookie } })).status, 403); // must choose a password first
  const change = (n) => post('/api/auth/password', { cookie, 'Content-Type': 'application/json' }, JSON.stringify({ current_password: fresh, new_password: n })); assert.equal((await change(DEFAULT_PASSWORD)).status, 400); assert.equal((await change('brandnew123')).status, 200);
  const list = fs.readFileSync(path.join(home, 'live-passwords.txt'), 'utf8'); assert.ok(list.includes(fresh));
  const again = await run('scripts/go-live.js', ['send', at], { DB_FILE }).end; assert.equal(again.code, 1); assert.match(again.out, /already has its data/); assert.equal(fs.readFileSync(path.join(home, 'live-passwords.txt'), 'utf8'), list); // never overwritten
  live.p.kill('SIGTERM'); assert.equal((await live.end).code, 0); live = run('server/index.js', [], env); await live.sees(/Attendance Management System/); assert.equal((await login('boss', 'brandnew123')).status, 200);
  assert.equal(fs.readdirSync(path.join(vol, 'backups')).length, 1); live.p.kill('SIGTERM'); await live.end;
});

test('daily backup: one a day, the newest seven are kept and can be opened', async (t) => {
  const dir = temp(t); const s = await makeSystem(); for (let d = 1; d <= 9; d += 1) assert.equal(backup.daily(s.db, dir, `2026-12-0${d}`), true); assert.equal(backup.daily(s.db, dir, '2026-12-09'), false);
  assert.equal(backup.list(dir).length, 7); assert.equal(backup.list(dir)[0], 'attendance-2026-12-09.db'); const c = openDb(path.join(dir, 'attendance-2026-12-09.db')); assert.ok(c.prepare('SELECT COUNT(*) c FROM users').get().c > 0); c.close();
});

test('only a Super Admin can download the backup', async () => {
  const s = await makeSystem(); const one = await s.addEmployee('C1', 'coach1'); const r = await s.admin.get('/api/backup').buffer(true).parse((res, cb) => { const b = []; res.on('data', (d) => b.push(d)); res.on('end', () => cb(null, Buffer.concat(b))); }).expect(200);
  assert.equal(r.body.subarray(0, 15).toString(), 'SQLite format 3'); assert.match(r.headers['content-disposition'], /attendance-2026-12-14\.db/); await one.session.get('/api/backup').expect(403); await one.session.get('/api/backup/status').expect(403);
  await s.admin.post('/api/users').send({ username: 'helper', display_name: 'Helper', role: 'hr_admin', password: 'temp12345' }).expect(201); const h = s.agent(); await h.post('/api/auth/login').send({ username: 'helper', password: 'temp12345' }).expect(200); await h.post('/api/auth/password').send({ current_password: 'temp12345', new_password: 'newpass123' }).expect(200); await h.get('/api/backup').expect(403);
});
