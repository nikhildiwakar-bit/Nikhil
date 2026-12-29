'use strict';
const request = require('supertest');
const { openDb } = require('../server/db');
const { createApp } = require('../server/app');

// Phone positions used by the tests: the office itself, and a point inside / outside its 150 m radius.
const OFFICE = { latitude: 21.17024, longitude: 72.831062 };
const HERE = { ...OFFICE, accuracy: 15 };

const SELFIE = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200, 7)]).toString('base64');

// A fresh in-memory system with a controllable clock. IST = UTC+05:30.
async function makeSystem(startIso = '2026-12-14T03:00:00Z', options = {}) { // Mon 14-Dec-2026 08:30 IST
  const clock = { t: Date.parse(startIso) };
  const db = openDb(':memory:');
  const pushed = []; // what would have gone to phones; set pushed.fail to a status code to refuse
  const push = { publicKey: 'test-key', send: async (sub, payload) => { if (pushed.fail) throw Object.assign(new Error('refused'), { statusCode: pushed.fail }); pushed.push({ endpoint: sub.endpoint, ...JSON.parse(payload) }); } };
  const app = createApp({ db, now: () => clock.t, push, ...options });
  const agent = () => {
    const a = request.agent(app);
    // Check-in and check-out always need a selfie; send selfie: '' to leave it out.
    const wrap = (m) => (url) => { const r = a[m](url).set('X-Requested-With', 'ams'); return m === 'post' && /check-(in|out)$|events\/\d+\/start$|trips\/end$/.test(url) ? r.send({ selfie: SELFIE }) : r; };
    return { get: (url) => a.get(url), post: wrap('post'), put: wrap('put'), delete: wrap('delete'), raw: a };
  };
  const admin = agent();
  await admin.post('/api/setup').send({ org_name: 'Test Org', timezone: 'Asia/Kolkata', display_name: 'Root Admin', username: 'root', password: 'rootpass123' }).expect(201);
  await admin.post('/api/auth/login').send({ username: 'root', password: 'rootpass123' }).expect(200);
  const dept = (await admin.post('/api/departments').send({ name: 'Operations' }).expect(201)).body.id;
  const office = (await admin.post('/api/locations').send({ name: 'Head Office', address: 'Test address', latitude: OFFICE.latitude, longitude: OFFICE.longitude, radius_m: 15 }).expect(201)).body.id;
  db.prepare('UPDATE locations SET radius_m = 150').run(); // wider than the app allows, so other tests can stand nearby

  async function addEmployee(code, username, extra = {}) {
    const res = await admin.post('/api/employees').send({
      code, full_name: `Person ${code}`, department_id: dept, designation: 'Associate', email: `${code.toLowerCase()}@example.com`,
      phone: '+91 98765 43210', joining_date: '2026-01-01', status: 'active',
      create_login: !!username, username, password: 'temp12345', ...extra,
    }).expect(201);
    let session = null;
    if (username) {
      session = agent();
      await session.post('/api/auth/login').send({ username, password: 'temp12345' }).expect(200);
      await session.post('/api/auth/password').send({ current_password: 'temp12345', new_password: 'newpass123' }).expect(200);
    }
    return { id: res.body.id, session };
  }
  const at = (iso) => { clock.t = Date.parse(iso); };
  return { db, app, pushed, clock, at, admin, agent, dept, office, addEmployee };
}

module.exports = { makeSystem, HERE, OFFICE, SELFIE };
