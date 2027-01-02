'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeSystem, HERE } = require('./helpers');
const { runReminders } = require('../server/services/reminders');
const { validEndpoint } = require('../server/push');

const KEYS = { p256dh: 'BPk_abc-123', auth: 'xyz_789' };
const phone = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: KEYS });

// One coach on a 09:00-18:00 shift (10 min grace) with a phone. Mon 14-Dec-2026; times below are IST.
async function setUp({ start = '09:00', end = '18:00' } = {}) {
  const s = await makeSystem('2026-12-14T02:30:00Z');
  const c = await s.addEmployee('C1', 'coach1');
  s.db.prepare("INSERT INTO shifts (name, start_time, end_time, break_minutes, grace_minutes, full_day_minutes, half_day_minutes, created_at) VALUES ('Remind', ?, ?, 0, 10, 480, 240, 'x')").run(start, end);
  s.db.prepare("UPDATE employees SET shift_id = (SELECT id FROM shifts WHERE name = 'Remind') WHERE id = ?").run(c.id);
  await c.session.post('/api/push/subscribe').send(phone('a')).expect(201);
  const ist = (date, hhmm) => s.at(new Date(`${date}T${hhmm}:00+05:30`).toISOString());
  const pass = async (date, hhmm) => { ist(date, hhmm); s.pushed.length = 0; await runReminders(s.app.ctx); return s.pushed.map((p) => p.tag); };
  return { ...s, c, ist, pass };
}
const D = '2026-12-14';

test('reminders: 5 minutes before and when forgotten, once each', async () => {
  const s = await setUp();
  assert.deepEqual(await s.pass(D, '08:54'), []);
  assert.deepEqual(await s.pass(D, '08:55'), ['in_soon']);
  assert.deepEqual(await s.pass(D, '08:56'), []);
  assert.deepEqual(await s.pass(D, '09:09'), []);
  assert.deepEqual(await s.pass(D, '09:10'), ['in_forgot']);
  assert.deepEqual(await s.pass(D, '09:11'), []);
  s.ist(D, '09:20');
  await s.c.session.post('/api/attendance/check-in').send(HERE).expect(201);
  assert.deepEqual(await s.pass(D, '17:54'), []);
  assert.deepEqual(await s.pass(D, '17:55'), ['out_soon']);
  assert.deepEqual(await s.pass(D, '18:10'), ['out_forgot']);
  assert.deepEqual(await s.pass(D, '18:11'), []);
  assert.deepEqual(await s.pass('2026-12-15', '08:55'), ['in_soon']); // yesterday's forgotten check-out does not stop today
});

test('reminders: none once checked in or out', async () => {
  const s = await setUp();
  s.ist(D, '08:50');
  await s.c.session.post('/api/attendance/check-in').send(HERE).expect(201);
  assert.deepEqual(await s.pass(D, '08:55'), []);
  assert.deepEqual(await s.pass(D, '09:10'), []);
  s.ist(D, '17:50');
  await s.c.session.post('/api/attendance/check-out').send(HERE).expect(200);
  assert.deepEqual(await s.pass(D, '17:55'), []);
  assert.deepEqual(await s.pass(D, '18:10'), []);
});

test('reminders: none on a day off, on leave, on an event, or long after the time', async () => {
  let s = await setUp();
  assert.deepEqual(await s.pass('2026-12-20', '08:55'), []); // Sunday
  assert.deepEqual(await s.pass('2026-12-21', '10:10'), []); // server was off all morning

  s = await setUp();
  s.db.prepare("INSERT INTO attendance (employee_id, work_date, status, source, created_at, updated_at) VALUES (?, ?, 'on_leave', 'leave', 'x', 'x')").run(s.c.id, D);
  assert.deepEqual(await s.pass(D, '08:55'), []);

  s = await setUp();
  const ev = (await s.admin.post('/api/events').send({ name: 'Cup', kind: 'tournament', venue: 'Pune', start_date: D, end_date: D, member_ids: [s.c.id] }).expect(201)).body.id;
  s.db.prepare("INSERT INTO event_trips (event_id, employee_id, start_date, start_at, created_at) VALUES (?, ?, ?, 'x', 'x')").run(ev, s.c.id, D);
  assert.deepEqual(await s.pass(D, '08:55'), []);
});

test('reminders: a night shift checks out the next morning', async () => {
  const s = await setUp({ start: '22:00', end: '06:00' });
  assert.deepEqual(await s.pass(D, '21:55'), ['in_soon']);
  s.ist(D, '22:00');
  await s.c.session.post('/api/attendance/check-in').send(HERE).expect(201);
  assert.deepEqual(await s.pass('2026-12-15', '05:55'), ['out_soon']);
});

test('reminders: a failed send is retried, a phone that is gone is dropped', async () => {
  const s = await setUp();
  s.pushed.fail = 500;
  assert.deepEqual(await s.pass(D, '08:55'), []);
  s.pushed.fail = 0;
  assert.deepEqual(await s.pass(D, '08:56'), ['in_soon']);
  s.pushed.fail = 410;
  await s.pass(D, '09:10');
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM push_subscriptions').get().n, 0);
});

test('reminders: a shared phone belongs to whoever is signed in; only real push services are accepted', async () => {
  const s = await setUp();
  const c2 = await s.addEmployee('C2', 'coach2');
  await c2.session.post('/api/push/subscribe').send(phone('a')).expect(201);
  assert.equal(s.db.prepare('SELECT u.username FROM push_subscriptions p JOIN users u ON u.id = p.user_id').get().username, 'coach2');
  await s.c.session.post('/api/push/unsubscribe').send(phone('a')).expect(200); // not theirs any more
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM push_subscriptions').get().n, 1);
  await c2.session.post('/api/push/test').expect(200);
  await c2.session.post('/api/push/test').expect(429);
  await c2.session.post('/api/push/subscribe').send({ ...phone('a'), endpoint: 'https://localhost/x' }).expect(400);
  await s.agent().post('/api/push/subscribe').send(phone('b')).expect(401);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.com/x', 'https://169.254.169.254/', 'https://fcm.googleapis.com:8443/x', 'nope']) assert.equal(validEndpoint(bad), false, bad);
  assert.equal(validEndpoint('https://web.push.apple.com/abc'), true);
});

test('push keys are made once and are valid', () => {
  const { openDb } = require('../server/db');
  const { createPush } = require('../server/push');
  const db = openDb(':memory:');
  const key = createPush(db).publicKey;
  assert.equal(createPush(db).publicKey, key);
  assert.equal(Buffer.from(key, 'base64url').length, 65);
});
