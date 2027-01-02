'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeSystem, HERE } = require('./helpers');
const { runReminders } = require('../server/services/reminders');

const D = '2026-12-14';
const phone = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: 'BPk_abc-123', auth: 'xyz_789' } });
// Two coaches with a session 09:00 to 11:00 every day; phones for the admin (r) and the first coach (a).
async function setUp() {
  const s = await makeSystem(); const a = await s.addEmployee('C1', 'coach1'); const b = await s.addEmployee('C2', 'coach2');
  for (const c of [a, b]) for (let w = 1; w <= 7; w += 1) s.db.prepare("INSERT INTO timetable (employee_id, weekday, location_id, start_time, end_time, valid_from, created_at) VALUES (?, ?, ?, '09:00', '11:00', '2026-12-01', 'x')").run(c.id, w, s.office);
  await s.admin.post('/api/push/subscribe').send(phone('r')).expect(201); await a.session.post('/api/push/subscribe').send(phone('a')).expect(201);
  const ist = (t) => s.at(new Date(`${D}T${t}:00+05:30`).toISOString()); const me = async (c) => (await c.session.get('/api/attendance/me/today').expect(200)).body;
  const row = async (c) => (await s.admin.get(`/api/attendance?date=${D}`).expect(200)).body.rows.find((r) => r.employee_id === c.id);
  const say = (c, reason, code) => c.session.post('/api/attendance/absence').send({ reason }).expect(code);
  return { ...s, a, b, ist, me, row, say };
}

test('cannot come today: admins are told, reminders stop, checking in takes it back', async () => {
  const s = await setUp(); s.ist('08:30'); await s.say(s.a, ' ', 400); await s.say(s.a, 'x'.repeat(201), 400); await s.agent().post('/api/attendance/absence').send({ reason: 'Fever' }).expect(401);
  assert.equal((await s.say(s.a, 'SECRET fever', 201)).body.told, 1); assert.deepEqual(s.pushed.map((p) => [p.endpoint.slice(-1), p.title]), [['r', 'Person C1 cannot come today']]); assert.ok(!JSON.stringify(s.pushed).includes('SECRET'));
  await s.say(s.a, 'Again', 409); const t = await s.me(s.a); assert.equal(t.absence, 'SECRET fever'); assert.equal((await s.me(s.b)).absence, null);
  assert.deepEqual([(await s.row(s.a)).absence, (await s.row(s.a)).status, (await s.row(s.b)).absence], ['SECRET fever', 'absent', null]);
  assert.ok(!JSON.stringify((await s.b.session.get(`/api/attendance?date=${D}`)).body).includes('SECRET')); assert.ok(!JSON.stringify(s.db.prepare('SELECT * FROM audit_log').all()).includes('SECRET'));
  const state = async () => (await s.admin.get('/api/dashboard')).body.roster.find((r) => r.id === s.a.id).state; assert.equal(await state(), 'cannot');
  s.pushed.length = 0; s.ist('08:56'); await runReminders(s.app.ctx); assert.equal(s.pushed.length, 0);
  await s.a.session.delete('/api/attendance/absence').expect(200); await runReminders(s.app.ctx); assert.deepEqual(s.pushed.map((p) => p.tag), ['in_soon']);
  await s.say(s.a, 'Late bus', 201); s.ist('09:05'); await s.a.session.post('/api/attendance/check-in').send(HERE).expect(201); assert.equal((await s.me(s.a)).absence, null); assert.equal(await state(), 'in'); await s.say(s.a, 'Fever', 409);
  s.ist('11:30'); await s.say(s.b, 'Too late', 409); assert.equal((await s.me(s.b)).can_say_absent, false);
});

test('check-out knows how many students are not marked, and the reminder says so', async () => {
  const s = await setUp(); await s.a.session.post('/api/students/import').send({ students: ['Aarav Test', 'Dev Test'].map((full_name) => ({ full_name, gender: 'male' })) }).expect(201);
  s.ist('09:00'); assert.equal((await s.me(s.a)).students, null); await s.a.session.post('/api/attendance/check-in').send(HERE).expect(201); assert.equal((await s.me(s.a)).students.left, 2);
  const [one, two] = (await s.a.session.get('/api/students/mine')).body.students; const mark = (id) => s.a.session.put('/api/students/marks').send({ date: D, marks: [{ student_id: id, status: 'P' }] }).expect(200);
  await mark(one.id); assert.equal((await s.me(s.a)).students.left, 1); s.pushed.length = 0; s.ist('10:56'); await runReminders(s.app.ctx); assert.match(s.pushed[0].body, /1 student has no P or A yet/);
  await mark(two.id); assert.equal((await s.me(s.a)).students.left, 0);
});

test('session note: only after check-out, one line per session, seen by admins and not by other coaches', async () => {
  const s = await setUp(); const note = (c, n, code) => c.session.put('/api/attendance/session-note').send({ note: n }).expect(code);
  s.ist('09:00'); await s.a.session.post('/api/attendance/check-in').send(HERE).expect(201); await note(s.a, 'Too early', 409); s.ist('11:00'); await s.a.session.post('/api/attendance/check-out').send(HERE).expect(200);
  await note(s.a, 'x'.repeat(201), 400); await note(s.a, 'Throws', 200); await note(s.a, 'Forehand throws', 200); assert.deepEqual((await s.row(s.a)).notes, ['Forehand throws']);
  s.ist('12:00'); await s.a.session.post('/api/attendance/check-in').send({ ...HERE, mode: 'external', place: 'Pune league' }).expect(201); s.ist('13:00'); await s.a.session.post('/api/attendance/check-out').send(HERE).expect(200); await note(s.a, 'Match play', 200);
  assert.deepEqual((await s.row(s.a)).notes, ['Forehand throws', 'Match play']); assert.ok(!JSON.stringify((await s.b.session.get(`/api/attendance?date=${D}`)).body).includes('Match play'));
  await note(s.a, '', 200); assert.deepEqual((await s.row(s.a)).notes, ['Forehand throws']);
});

test('a planned session cannot be checked out before the students are marked; external and extra ones can', async () => {
  const s = await setUp(); await s.a.session.post('/api/students/import').send({ students: ['Aarav Test', 'Dev Test'].map((full_name) => ({ full_name, gender: 'male' })) }).expect(201);
  const list = (await s.a.session.get('/api/students/mine')).body.students; const mark = (i, status) => s.a.session.put('/api/students/marks').send({ date: D, marks: [{ student_id: list[i].id, status }] }).expect(200);
  const go = async (c, t, what, code, extra = {}) => { s.ist(t); return (await c.session.post(`/api/attendance/${what}`).send({ ...HERE, ...extra }).expect(code)).body; };
  s.db.prepare("INSERT INTO timetable (employee_id, weekday, location_id, start_time, end_time, valid_from, created_at) VALUES (?, 1, ?, '15:00', '17:00', '2026-12-01', 'x')").run(s.a.id, s.office);
  await go(s.b, '09:00', 'check-in', 201); await go(s.b, '11:00', 'check-out', 200); // a coach without students is not held up
  // Two sessions: after the first one a single mark is enough, and it has to be from this session.
  await go(s.a, '09:00', 'check-in', 201); assert.match((await go(s.a, '11:00', 'check-out', 409)).error, /students of this session/); assert.equal((await s.me(s.a)).open, true);
  await mark(0, 'P'); assert.deepEqual([(await s.me(s.a)).students.must, (await s.me(s.a)).students.left], [false, 1]); await go(s.a, '11:01', 'check-out', 200);
  await go(s.a, '15:00', 'check-in', 201); assert.match((await go(s.a, '17:00', 'check-out', 409)).error, /1 more student first/);
  await mark(1, 'A'); await mark(1, null); await go(s.a, '17:01', 'check-out', 409); await mark(1, 'A'); await go(s.a, '17:02', 'check-out', 200);
  await mark(0, null); await go(s.a, '18:00', 'check-in', 201, { mode: 'external', place: 'Pune league' }); assert.equal((await s.me(s.a)).students.must, false); await go(s.a, '19:00', 'check-out', 200);
  s.db.prepare('DELETE FROM timetable WHERE employee_id = ? AND weekday = 2').run(s.a.id); // the next day has no planned session
  const next = async (t, what, code) => { s.at(new Date(`2026-12-15T${t}:00+05:30`).toISOString()); await s.a.session.post(`/api/attendance/${what}`).send(HERE).expect(code); };
  await next('09:00', 'check-in', 201); assert.deepEqual([(await s.me(s.a)).students.left, (await s.me(s.a)).students.must], [2, false]); await next('11:00', 'check-out', 200);
});
