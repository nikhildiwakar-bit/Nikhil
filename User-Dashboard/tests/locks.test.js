'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeSystem, OFFICE } = require('./helpers');
const { runLockNotices } = require('../server/services/locks');

const A = { ...OFFICE, accuracy: 10 };
const phone = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: 'BPk_abc-123', auth: 'xyz_789' } });
// Two coaches with a phone, 15:00 to 17:00 Monday to Friday, rate 300. Starts Thu 26-Nov-2026.
async function setUp() {
  const s = await makeSystem('2026-11-26T03:00:00Z'); const one = await s.addEmployee('C1', 'coach1'); const two = await s.addEmployee('C2', 'coach2');
  const slots = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, location_id: s.office, start_time: '15:00', end_time: '17:00' }));
  for (const [i, c] of [one, two].entries()) {
    await s.admin.put(`/api/timetable/${c.id}`).send({ slots }).expect(200); await s.admin.put(`/api/pay/${c.id}/rate`).send({ rate: '300', valid_from: '2026-11-01' }).expect(200);
    await c.session.post('/api/push/subscribe').send(phone(`p${i}`)).expect(201);
  }
  const at = (date, hhmm) => s.at(hhmm ? new Date(`${date}T${hhmm}:00+05:30`).toISOString() : date);
  const go = (c, dir, code = dir === 'in' ? 201 : 200) => c.session.post(`/api/attendance/check-${dir}`).send(A).expect(code);
  const lock = (m, code = 200) => s.admin.post(`/api/months/${m}/lock`).expect(code);
  const mine = async (c, m) => (await c.session.get(`/api/pay/mine?month=${m}`).expect(200)).body;
  const fix = (c, date, code) => s.admin.put('/api/attendance/correct').send({ employee_id: c.id, work_date: date, mode: 'times', check_in: `${date}T15:00`, check_out: `${date}T16:00`, reason: 'Left early' }).expect(code);
  at('2026-11-27', '15:00'); await go(one, 'in'); at('2026-11-27', '17:00'); await go(one, 'out');
  return { ...s, slots, one, two, at, go, lock, mine, fix };
}

test('month lock: every coach is told once for each month that is locked, and what they get holds no amounts', async () => {
  const s = await setUp(); s.at('2026-12-01T04:00:00Z'); s.pushed.length = 0;
  assert.equal((await s.lock('2026-11')).body.told, 2);
  assert.deepEqual(s.pushed.map((p) => p.tag), ['lock-2026-11', 'lock-2026-11']); assert.equal(s.pushed[0].title, 'Nov-2026 is locked'); assert.equal(s.pushed[0].url, '/m/#pay?month=2026-11'); assert.ok(!/600|₹/.test(JSON.stringify(s.pushed)));
  assert.equal(await runLockNotices(s.app.ctx), 0); await s.lock('2026-11', 409); assert.equal(s.pushed.length, 2);
  assert.equal((await s.one.session.get('/api/attendance/me/today')).body.new_lock, '2026-11');
  s.at('2027-01-01T04:00:00Z'); assert.equal((await s.one.session.get('/api/attendance/me/today')).body.new_lock, null);
  assert.equal((await s.lock('2026-12')).body.told, 2); assert.deepEqual(s.pushed.slice(2).map((p) => p.tag), ['lock-2026-12', 'lock-2026-12']);
});

test('month lock: a phone that could not be reached is told later; locking still works', async () => {
  const s = await setUp(); s.at('2026-12-01T04:00:00Z'); s.pushed.length = 0; s.pushed.fail = 500;
  assert.equal((await s.lock('2026-11')).body.told, 0); s.pushed.fail = 0;
  assert.equal((await Promise.all([runLockNotices(s.app.ctx), runLockNotices(s.app.ctx)])).reduce((a, b) => a + b), 2); assert.equal(s.pushed.length, 2);
  assert.equal((await s.admin.get('/api/months')).body.months.find((m) => m.month === '2026-11').told, 2);
});

test('month lock: nothing in a locked month can change and its pay stays; unlocking opens it again', async () => {
  const s = await setUp(); s.at('2026-12-01T04:00:00Z');
  await s.two.session.post('/api/leave').send({ leave_type_id: 1, from_date: '2026-11-26', to_date: '2026-11-26', reason: 'Was ill' }).expect(201);
  const lv = (await s.admin.get('/api/leave/requests')).body[0].id;
  const st = (await s.one.session.post('/api/students').send({ full_name: 'Asha', gender: 'female' })).body.id || (await s.one.session.get('/api/students/mine')).body.students[0].id;
  const mark = (date, code) => s.one.session.put('/api/students/marks').send({ date, marks: [{ student_id: st, status: 'P' }] }).expect(code);
  await s.lock('2026-11'); assert.equal((await s.mine(s.one, '2026-11')).amount_paise, 60000);
  await s.fix(s.one, '2026-11-27', 409); await mark('2026-11-30', 409); await mark('2026-12-01', 200);
  await s.admin.post(`/api/leave/${lv}/decide`).send({ decision: 'approve' }).expect(409);
  await s.two.session.post('/api/leave').send({ leave_type_id: 1, from_date: '2026-11-30', to_date: '2026-12-02', reason: 'Was ill' }).expect(409);
  await s.admin.put(`/api/pay/${s.one.id}/rate`).send({ rate: '900', valid_from: '2026-11-15' }).expect(400); await s.admin.delete(`/api/pay/${s.one.id}/rate/2026-11-01`).expect(409);
  await s.admin.put(`/api/pay/${s.one.id}/rate`).send({ rate: '900', valid_from: '2026-10-01' }).expect(200); await s.admin.put(`/api/timetable/${s.one.id}`).send({ slots: [] }).expect(200);
  const p = await s.mine(s.one, '2026-11'); assert.deepEqual([p.amount_paise, !!p.locked_at, p.lines.length], [60000, true, 1]);
  await s.admin.post('/api/months/2026-11/unlock').send({}).expect(400); await s.admin.post('/api/months/2026-11/unlock').send({ reason: 'Wrong hours' }).expect(200); await s.admin.post('/api/months/2026-11/unlock').send({ reason: 'Wrong hours' }).expect(409);
  await s.admin.put(`/api/timetable/${s.one.id}`).send({ slots: s.slots }).expect(200);
  await s.fix(s.one, '2026-11-27', 200); assert.equal((await s.mine(s.one, '2026-11')).amount_paise, 30000);
  s.pushed.length = 0; await s.lock('2026-11'); assert.equal(s.pushed.length, 2);
});

test('month lock: this month closes check-in until it ends, and waits for a coach who is still in', async () => {
  const s = await setUp(); s.at('2026-11-30T09:30:00Z'); await s.go(s.one, 'in'); // Mon 30-Nov 15:00
  assert.match((await s.lock('2026-11', 409)).body.error, /Person C1 is still checked in/);
  s.at('2026-11-30T11:30:00Z'); await s.go(s.one, 'out'); await s.lock('2026-11'); assert.match((await s.go(s.two, 'in', 409)).body.error, /locked/);
  await s.two.session.post('/api/attendance/check-in').send({ ...A, mode: 'external', place: 'Pune league' }).expect(409); assert.equal((await s.two.session.get('/api/attendance/me/today')).body.month_locked, true);
  s.at('2026-12-01T09:30:00Z'); await s.go(s.two, 'in'); await s.lock('2027-01', 400); await s.lock('x', 400);
});

test('month lock: only a Super Admin can lock, unlock or see the list', async () => {
  const s = await setUp();
  await s.admin.post('/api/users').send({ username: 'helper', display_name: 'Helper', role: 'hr_admin', password: 'temp12345' }).expect(201);
  const hr = s.agent(); await hr.post('/api/auth/login').send({ username: 'helper', password: 'temp12345' }).expect(200); await hr.post('/api/auth/password').send({ current_password: 'temp12345', new_password: 'newpass123' }).expect(200);
  for (const w of [hr, s.one.session]) { await w.get('/api/months').expect(403); await w.post('/api/months/2026-10/lock').expect(403); await w.post('/api/months/2026-10/unlock').send({ reason: 'Because' }).expect(403); }
});
