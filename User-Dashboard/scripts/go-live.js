'use strict';
// Sends the data on this computer to the live server, once.
//   node scripts/go-live.js key           shows the key to save on the server as SETUP_KEY
//   node scripts/go-live.js send <link>   sends a copy; accounts that never chose a password get a new one each
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword, verifyPassword, DEFAULT_PASSWORD } = require('../server/auth');

const dbFile = path.resolve(process.env.DB_FILE || path.join(__dirname, '..', 'data', 'demo.db'));
const dir = path.dirname(dbFile); const keyFile = path.join(dir, 'golive-key.txt'); const listFile = path.join(dir, 'live-passwords.txt'); const copy = path.join(dir, 'live-copy.db');
const stop = (m) => { fs.rmSync(copy, { force: true }); console.error(`\nSTOPPED: ${m}`); process.exit(1); };
const pick = (set, n) => Array.from({ length: n }, () => set[crypto.randomInt(set.length)]).join('');
const newPassword = () => `${pick('abcdefghjkmnpqrstuvwxyz', 4)}-${pick('23456789', 4)}-${pick('abcdefghjkmnpqrstuvwxyz', 4)}`;

const HAS_DATA = `The live app already has its data. The first passwords are in ${listFile}.`;

async function main() {
  const [what, link] = process.argv.slice(2);
  if (!fs.existsSync(dbFile)) stop(`No data file at ${dbFile}.`);
  if (what === 'key') {
    if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, crypto.randomBytes(24).toString('hex'), { mode: 0o600 });
    console.log(`\nName:   SETUP_KEY\nValue:  ${fs.readFileSync(keyFile, 'utf8').trim()}\n`); return;
  }
  if (what !== 'send' || !link) stop('Use: node scripts/go-live.js key   or   node scripts/go-live.js send https://your-link');
  if (!fs.existsSync(keyFile)) stop('Run "node scripts/go-live.js key" first and save the key on the server.');
  let url; try { url = new URL(/^https?:/.test(link) ? link : `https://${link}`); } catch { stop('The link is not valid.'); }
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) stop('The link must start with https://');

  fs.rmSync(copy, { force: true }); const db = new DatabaseSync(dbFile); db.exec('PRAGMA busy_timeout = 5000'); db.prepare('VACUUM INTO ?').run(copy); db.close(); fs.chmodSync(copy, 0o600);
  // A second try sends the same passwords, so a list already given out stays right.
  const before = new Map(fs.existsSync(listFile) ? fs.readFileSync(listFile, 'utf8').split('\n').map((l) => l.trim().split(/ {2,}/)).filter((x) => x.length === 3 && /^[a-z]{4}-\d{4}-[a-z]{4}$/.test(x[2])).map((x) => [x[1], x[2]]) : []);
  const live = new DatabaseSync(copy); const given = [];
  // Practice on this computer does not count: from tomorrow a missed session is an absence.
  if (!live.prepare('PRAGMA table_info(organization)').all().some((c) => c.name === 'live_from')) stop('Start the app on this computer once after the update, then try again.');
  const tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: live.prepare('SELECT timezone FROM organization').get().timezone }).format(new Date(Date.now() + 86400000));
  live.prepare('UPDATE organization SET live_from = ?').run(tomorrow);
  // Sign-ins and phone subscriptions belong to this computer's address and do not work on the live one.
  live.exec('DELETE FROM sessions; DELETE FROM push_subscriptions;');
  for (const u of live.prepare('SELECT id, username, display_name, password_hash, must_change_password, active FROM users ORDER BY display_name').all()) {
    if (!u.must_change_password && !verifyPassword(DEFAULT_PASSWORD, u.password_hash)) { if (u.active) given.push([u.display_name, u.username, '(their own password)']); continue; }
    const p = before.get(u.username) || newPassword(); live.prepare('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?').run(hashPassword(p), u.id); if (u.active) given.push([u.display_name, u.username, p]);
  }
  live.exec('VACUUM'); live.close();

  const text = given.map(([n, u, p]) => `${n.padEnd(22)}  ${u.padEnd(22)}  ${p}`).join('\n');
  fs.writeFileSync(listFile, `${url.origin}\n\n${text}\n`, { mode: 0o600 }); // before sending: if the answer gets lost, the passwords are not
  console.log('Sending…');
  let res; try { res = await fetch(new URL('/api/go-live', url), { method: 'POST', headers: { 'X-Setup-Key': fs.readFileSync(keyFile, 'utf8').trim(), 'Content-Type': 'application/octet-stream' }, body: fs.readFileSync(copy) }); } catch (e) { stop(`The server could not be reached (${e.cause?.code || e.message}).`); }
  const answer = await res.json().catch(() => ({}));
  if (res.status !== 201) stop((answer.error === 'Missing request header.' ? HAS_DATA : answer.error) || (res.status === 404 || res.status === 401 ? HAS_DATA : `The server answered ${res.status}. Wait a minute and try again.`));
  fs.rmSync(copy, { force: true });
  console.log(`\nLIVE: ${url.origin}\n\n${'Name'.padEnd(22)}  ${'Username'.padEnd(22)}  First password\n${text}\n\nGive each person only their own line. Everyone chooses a new password at the first sign-in.\nThis list is also saved in ${listFile}`);
}
main().catch((e) => stop(e.message));
