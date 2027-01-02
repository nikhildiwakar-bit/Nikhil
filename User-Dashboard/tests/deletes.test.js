'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeSystem, HERE } = require('./helpers');
const tick = () => new Promise((r) => { setTimeout(r, 20); });

async function setUp() {
  const s = await makeSystem(); const a = await s.addEmployee('C1', 'coach1'); const b = await s.addEmployee('C2', 'coach2');
  await a.session.post('/api/push/subscribe').send({ endpoint: 'https://fcm.googleapis.com/fcm/send/a', keys: { p256dh: 'BPk_abc-123', auth: 'xyz_789' } }).expect(201);
  const news = async (x = a) => (await x.session.get('/api/attendance/me/today').expect(200)).body.news.filter((n) => n.kind === 'notice');
  return { ...s, a, b, news };
}

test('a deleted student goes from the coach app, and the coach is told until they have read it', async () => {
  const s = await setUp(); for (const n of ['Asha Patel', 'Ravi Shah']) await s.a.session.post('/api/students').send({ full_name: n, gender: 'female' }).expect(201);
  const id = (n) => s.db.prepare('SELECT id FROM students WHERE full_name = ?').get(n).id;
  s.pushed.length = 0; await s.admin.delete(`/api/students/${id('Asha Patel')}`).expect(200); await tick();
  assert.equal(s.pushed.length, 1); assert.match(s.pushed[0].title, /student was deleted/); assert.equal(s.pushed[0].url, '/m/#notices');
  assert.ok(!JSON.stringify((await s.a.session.get('/api/students/mine').expect(200)).body).includes('Asha'));
  const n = await s.news(); assert.equal(n.length, 1); assert.match(n[0].text, /Asha Patel.*Root Admin/); assert.deepEqual(await s.news(s.b), []);
  assert.equal((await s.b.session.get('/api/notices/mine').expect(200)).body.length, 0); assert.equal((await s.a.session.get('/api/notices/mine').expect(200)).body.length, 1); assert.deepEqual(await s.news(), []);
  await s.a.session.delete(`/api/students/${id('Ravi Shah')}`).expect(200); await tick(); assert.equal(s.pushed.length, 1); assert.deepEqual(await s.news(), []); // their own doing
});

test('only a Super Admin deletes an attendance day; a locked month is safe; the coach can check in again', async () => {
  const s = await setUp(); await s.a.session.post('/api/attendance/check-in').send(HERE).expect(201);
  const url = `/api/attendance/day/${s.a.id}/2026-12-14`; const body = { reason: 'Checked in by mistake' };
  for (const x of [s.a, s.b]) await x.session.delete(url).send(body).expect(403);
  await s.admin.delete(url).send({}).expect(400);
  s.db.prepare("INSERT INTO month_locks (month, locked_at, pay_json) VALUES ('2026-12', 'x', '[]')").run(); await s.admin.delete(url).send(body).expect(409); s.db.prepare('DELETE FROM month_locks').run();
  await s.admin.delete(url).send(body).expect(200); assert.equal(s.db.prepare('SELECT COUNT(*) c FROM selfies').get().c, 0);
  assert.match((await s.news())[0].text, /14-Dec-2026.*Checked in by mistake/); await s.admin.delete(url).send(body).expect(404);
  await s.a.session.post('/api/attendance/check-in').send(HERE).expect(201);
});

test('deleting a coach: signed out at once, records kept, can be brought back; one without records goes completely', async () => {
  const s = await setUp(); await s.a.session.post('/api/attendance/check-in').send(HERE).expect(201);
  await s.b.session.delete(`/api/employees/${s.a.id}`).expect(403);
  assert.equal((await s.admin.delete(`/api/employees/${s.a.id}`).expect(200)).body.kept, true); await s.a.session.get('/api/attendance/me/today').expect(401);
  assert.equal(s.db.prepare('SELECT COUNT(*) c FROM attendance').get().c, 1); const e = (await s.admin.get(`/api/employees/${s.a.id}`).expect(200)).body; assert.ok(e.removed_at);
  await s.admin.put(`/api/employees/${s.a.id}`).send({ ...e, status: 'active' }).expect(200);
  await s.a.session.post('/api/auth/login').send({ username: 'coach1', password: 'newpass123' }).expect(200);
  const c = await s.addEmployee('C3'); await s.admin.put(`/api/employees/${c.id}`).send({ ...(await s.admin.get(`/api/employees/${c.id}`)).body, full_name: 'Typed Wrong' }).expect(200);
  assert.equal((await s.admin.delete(`/api/employees/${c.id}`).expect(200)).body.kept, false); await s.admin.get(`/api/employees/${c.id}`).expect(404);
  const boss = s.db.prepare("SELECT id FROM users WHERE username = 'root'").get().id; s.db.prepare('UPDATE users SET employee_id = NULL WHERE employee_id = ?').run(s.a.id); s.db.prepare('UPDATE users SET employee_id = ? WHERE id = ?').run(s.a.id, boss);
  await s.admin.delete(`/api/employees/${s.a.id}`).expect(409); // also an admin
});

test('event with duty and money, commented observation, responsibility and rate: deleted and told', async () => {
  const s = await setUp(); const emp = s.a.id; const count = (t) => s.db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
  const ev = Number(s.db.prepare("INSERT INTO events (name, kind, venue, start_date, end_date, created_at) VALUES ('Cup', 'tournament', 'Pune', '2026-12-10', '2026-12-11', 'x')").run().lastInsertRowid);
  s.db.prepare('INSERT INTO event_members (event_id, employee_id) VALUES (?, ?)').run(ev, emp);
  s.db.prepare("INSERT INTO event_trips (event_id, employee_id, start_date, end_date, start_at, end_at, source, created_at) VALUES (?, ?, '2026-12-10', '2026-12-11', '2026-12-10T07:00:00Z', '2026-12-11T15:00:00Z', 'self', 'x')").run(ev, emp);
  await s.admin.delete(`/api/events/${ev}`).expect(409); await s.b.session.delete(`/api/events/${ev}?force=1`).expect(403); await s.admin.delete(`/api/events/${ev}?force=1`).expect(200); assert.equal(count('event_trips'), 0);
  const o = (await s.admin.post('/api/observations').send({ employee_id: emp, obs_date: '2026-12-14', place: 'Head Office', went_well: 'Good energy' }).expect(201)).body.id;
  await s.a.session.post(`/api/observations/${o}/comments`).send({ body: 'Thank you' }).expect(201); await s.admin.delete(`/api/observations/${o}`).expect(200); await s.a.session.get(`/api/observations/${o}`).expect(404);
  const d = (await s.admin.post('/api/duties').send({ employee_id: emp, title: 'Bring cones' }).expect(201)).body.id; await s.admin.delete(`/api/duties/${d}`).expect(200);
  s.db.prepare("INSERT INTO pay_rates (employee_id, valid_from, rate_paise, set_at) VALUES (?, '2026-12-01', 30000, 'x')").run(emp); await s.admin.delete(`/api/pay/${emp}/rate/2026-12-01`).expect(200);
  const list = (await s.a.session.get('/api/notices/mine').expect(200)).body.map((n) => n.title); assert.deepEqual(list, ['A pay rate was deleted', 'A responsibility was deleted', 'An observation was deleted', 'An event was deleted']);
});

test('a location or shift goes only when it was never used', async () => {
  const s = await setUp(); const id = (await s.admin.post('/api/locations').send({ name: 'Spare', address: '', latitude: 21.3, longitude: 72.9, radius_m: 15 }).expect(201)).body.id;
  await s.b.session.delete(`/api/locations/${id}`).expect(403); await s.admin.delete(`/api/locations/${id}`).expect(200);
  await s.a.session.post('/api/attendance/check-in').send(HERE).expect(201); await s.admin.delete(`/api/locations/${s.office}`).expect(409);
  const sh = s.db.prepare('SELECT default_shift_id d FROM organization').get().d; await s.admin.delete(`/api/shifts/${sh}`).expect(409);
});
