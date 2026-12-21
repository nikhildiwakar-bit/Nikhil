'use strict';
// Creates the Ultimate Frisbee team's starting data by driving the real API (every rule and audit entry applies).
// Only the six real people are created: no invented attendance, leave or history.
// Usage: npm run seed:demo   (refuses to touch a database that already has users)
const path = require('node:path');
const fs = require('node:fs');
const { openDb } = require('../server/db');
const { createApp } = require('../server/app');

const dbFile = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'attendance.db');
fs.mkdirSync(path.dirname(dbFile), { recursive: true });
const db = openDb(dbFile);
if (db.prepare('SELECT COUNT(*) c FROM users').get().c > 0) {
  console.error(`Refusing to seed: ${dbFile} already has users. Use a fresh DB_FILE.`);
  process.exit(1);
}

let fakeNow = Date.now();
const app = createApp({ db, now: () => fakeNow });
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;

function client() {
  let cookie = '';
  return async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ams', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const data = await res.json().catch(() => null);
    if (!res.ok) { const e = new Error(`${method} ${url} → ${res.status} ${data && data.error} ${JSON.stringify(data && data.fields)}`); e.status = res.status; throw e; }
    return data;
  };
}


const PASSWORD = 'Welcome12345'; // everyone is forced to choose their own at first sign-in
const PEOPLE = [
  ['UF-001', 'Krishna Damor', 'krishna.damor'],
  ['UF-002', 'Sagar Sharma', 'sagar.sharma'],
  ['UF-003', 'Nikhil Diwakar', 'nikhil.diwakar'],
  ['UF-004', 'Ritika Solanki', 'ritika.solanki'],
  ['UF-005', 'Shraddha Chaudhary', 'shraddha.chaudhary'],
  ['UF-006', 'Vishal Rathod', 'vishal.rathod'],
];

(async () => {
  const admin = client();
  const today = new Date().toISOString().slice(0, 10);
  // Nikhil is the Super Admin; his employee record is linked below so he can also check in on the phone.
  await admin('POST', '/setup', { org_name: 'Ultimate Sports and Education Trust', timezone: 'Asia/Kolkata', display_name: 'Nikhil Diwakar', username: 'nikhil.diwakar', password: PASSWORD });
  await admin('POST', '/auth/login', { username: 'nikhil.diwakar', password: PASSWORD });
  await admin('POST', '/auth/password', { current_password: PASSWORD, new_password: PASSWORD }).catch(() => {});
  // The three admins who see every coach. Swati and Hitesh are not coaches, so they have no employee record.
  const ADMIN_EMAILS = { 'nikhil.diwakar': 'nikhil.diwakar@fsksurat.in', 'swati.lamba': 'swati.lamba@fountainheadschools.org', 'hitesh.surati': 'hitesh.surati@suratultimate.org' };
  db.prepare('UPDATE users SET email = ? WHERE username = ?').run(ADMIN_EMAILS['nikhil.diwakar'], 'nikhil.diwakar');
  await admin('POST', '/users', { username: 'swati.lamba', display_name: 'Swati Lamba', email: ADMIN_EMAILS['swati.lamba'], role: 'super_admin', password: PASSWORD });
  await admin('POST', '/users', { username: 'hitesh.surati', display_name: 'Hitesh Surati', email: ADMIN_EMAILS['hitesh.surati'], role: 'super_admin', password: PASSWORD });
  const dept = (await admin('POST', '/departments', { name: 'Ultimate Frisbee' })).id;
  // PLACEHOLDER position (Surat city centre). Replace it in Locations with the real ground: stand there and press "Use my current location".
  const loc = (await admin('POST', '/locations', { name: 'Practice Ground', address: 'Set the real ground location in Locations', latitude: 21.1702, longitude: 72.8311, radius_m: 150 })).id;

  for (const [code, name, username] of PEOPLE) {
    const isAdmin = username === 'nikhil.diwakar';
    const r = await admin('POST', '/employees', {
      code, full_name: name, department_id: dept, designation: 'Coach',
      // The app requires an email and a contact number. These are NOT real: fill them in under Employees → Edit.
      email: `${username}@update-me.invalid`, phone: '+91 00000 00000', joining_date: today, status: 'active', location_id: loc,
      ...(isAdmin ? {} : { create_login: true, username, password: PASSWORD }),
    });
    if (isAdmin) {
      const uid = db.prepare('SELECT id FROM users WHERE username = ?').get(username).id;
      await admin('PUT', `/users/${uid}`, { display_name: name, role: 'super_admin', employee_id: r.id, active: true });
    }
  }
  server.close();
  console.log(`Created ${dbFile} with 8 accounts and no invented records.
  Admins (web, see every coach): nikhil.diwakar@fsksurat.in, swati.lamba@fountainheadschools.org, hitesh.surati@suratultimate.org
     (sign in with the email or the part before the @), password ${PASSWORD}
  Coaches (phone, see only themselves): krishna.damor, sagar.sharma, ritika.solanki, shraddha.chaudhary, vishal.rathod / ${PASSWORD}
  Nikhil is both: admin on the web and a coach on the phone.
  PLACEHOLDERS to replace: the ground location (Locations), each coach's email and contact number, and each coach's timing
  (Employees → Edit → Shift; make one under Shifts per timing).`);
})().catch((e) => { console.error(e); server.close(); process.exit(1); });
