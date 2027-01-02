'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeSystem, OFFICE } = require('./helpers');
const { runReminders } = require('../server/services/reminders');
const { fromUrl, readLink } = require('../server/maps');

const A = { ...OFFICE, accuracy: 10 }; const B = { latitude: 21.2, longitude: 72.8, accuracy: 10 };
// Mon 14-Dec-2026. Two sessions on Monday: 10:30-11:30 at A, 15:00-17:00 at B. Tuesday only B.
async function setUp() {
  const s = await makeSystem('2026-12-14T03:00:00Z'); const c = await s.addEmployee('C1', 'coach1');
  const b = (await s.admin.post('/api/locations').send({ name: 'School B', ...B, radius_m: 15 }).expect(201)).body.id;
  const slots = [{ weekday: 1, location_id: s.office, start_time: '10:30', end_time: '11:30' }, { weekday: 1, location_id: b, start_time: '15:00', end_time: '17:00' }, { weekday: 2, location_id: b, start_time: '15:00', end_time: '17:00' }];
  await s.admin.put(`/api/timetable/${c.id}`).send({ slots }).expect(200);
  const ist = (hhmm, date = '2026-12-14') => s.at(new Date(`${date}T${hhmm}:00+05:30`).toISOString());
  const go = async (hhmm, what, pos, code, date) => { ist(hhmm, date); return (await c.session.post(`/api/attendance/${what}`).send(pos).expect(code)).body; };
  const day = async (date = '2026-12-14') => (await s.admin.get(`/api/attendance?from=${date}&to=${date}&employee_id=${c.id}`).expect(200)).body.rows[0];
  return { ...s, c, b, slots, ist, go, day };
}

test('timetable: two sessions in one day, each at its own ground and time', async () => {
  const s = await setUp();
  assert.match((await s.go('09:00', 'check-in', A, 409)).error, /opens at 09:30/);
  assert.match((await s.go('10:25', 'check-in', B, 403)).error, /Head Office/); // the other ground
  await s.go('10:25', 'check-in', A, 201);
  await s.go('10:30', 'check-in', A, 409);
  assert.equal((await s.go('11:30', 'check-out', A, 200)).status, 'present');
  assert.equal((await s.day()).status, 'present'); // the afternoon is still to come
  assert.match((await s.go('12:00', 'check-in', B, 409)).error, /opens at 14:00/);
  const late = await s.go('15:20', 'check-in', B, 201); assert.equal(late.late_minutes, 20);
  assert.equal((await s.c.session.get('/api/attendance/me/today')).body.open, true);
  assert.match((await s.go('16:00', 'check-out', A, 403)).error, /School B/);
  await s.go('17:00', 'check-out', B, 200);
  const d = await s.day();
  assert.deepEqual([d.status, d.late_minutes, d.worked_minutes, d.open, d.sessions.map((x) => x.state), d.location_ids.length], ['present', 20, 165, false, ['done', 'done'], 2]);
  await s.go('17:05', 'check-in', B, 409);
});

test('timetable: a missed session makes a half day; none at all is absent; days off are not absences', async () => {
  const s = await setUp();
  await s.go('10:30', 'check-in', A, 201); await s.go('11:30', 'check-out', A, 200);
  s.ist('17:01'); assert.deepEqual([(await s.day()).status, (await s.day()).sessions[1].state], ['half_day', 'missed']);
  const dash = (await s.admin.get('/api/dashboard').expect(200)).body; assert.equal(dash.roster[0].sessions.length, 2);
  s.ist('20:00', '2026-12-18');
  assert.equal((await s.day('2026-12-15')).status, 'absent');
  assert.equal(await s.day('2026-12-16'), undefined); // Wednesday: no session
  s.ist('10:00', '2026-12-16'); const off = (await s.admin.get('/api/dashboard').expect(200)).body.roster[0]; assert.deepEqual([off.state, off.sessions], ['off', []]);
  await s.go('10:00', 'check-in', B, 201, '2026-12-19'); await s.go('11:00', 'check-out', B, 200, '2026-12-19'); // an extra one
  assert.equal((await s.day('2026-12-19')).status, 'present');
  await s.go('12:00', 'check-in', B, 409, '2026-12-19');
  for (const t of ['daily', 'monthly', 'location', 'late', 'hours']) await s.admin.get(`/api/reports/${t}?from=2026-12-14&to=2026-12-18&month=2026-12&employee_id=${s.c.id}`).expect((r) => assert.ok(r.status < 500, t));
});

test('timetable: a change starts today, past days keep the old one; a correction replaces the visits', async () => {
  const s = await setUp();
  s.db.prepare("UPDATE organization SET live_from = '2026-12-14'").run();
  s.ist('08:00', '2026-12-16'); await s.admin.put(`/api/timetable/${s.c.id}`).send({ slots: [{ weekday: 3, location_id: s.b, start_time: '08:00', end_time: '09:00' }] }).expect(200);
  assert.equal((await s.day('2026-12-15')).status, 'absent');
  s.ist('20:00', '2026-12-22'); assert.equal(await s.day('2026-12-22'), undefined); assert.equal((await s.day('2026-12-16')).status, 'absent');
  await s.admin.put('/api/attendance/correct').send({ employee_id: s.c.id, work_date: '2026-12-16', mode: 'times', check_in: '2026-12-16T08:00', check_out: '2026-12-16T09:00', reason: 'Phone was broken' }).expect(200);
  assert.equal((await s.day('2026-12-16')).status, 'present');
  await s.admin.put(`/api/timetable/${s.c.id}`).send({ slots: [] }).expect(200); // back to the shift
  s.ist('20:00', '2026-12-28'); assert.equal((await s.day('2026-12-28')).status, 'absent');
});

test('timetable: reminders for each session', async () => {
  const s = await setUp();
  await s.c.session.post('/api/push/subscribe').send({ endpoint: 'https://fcm.googleapis.com/fcm/send/a', keys: { p256dh: 'BPk_abc-123', auth: 'xyz_789' } }).expect(201);
  const pass = async (t) => { s.ist(t); s.pushed.length = 0; await runReminders(s.app.ctx); return s.pushed.map((p) => p.tag); };
  assert.deepEqual(await pass('09:00'), []); assert.deepEqual(await pass('10:25'), ['in_soon']);
  await s.go('10:30', 'check-in', A, 201); assert.deepEqual(await pass('11:25'), ['out_soon']); await s.go('11:30', 'check-out', A, 200);
  assert.deepEqual(await pass('14:55'), ['in_soon']); assert.match(s.pushed[0].body, /School B starts at 15:00/); assert.deepEqual(await pass('15:10'), ['in_forgot']);
  await s.go('15:15', 'check-in', B, 201); assert.deepEqual(await pass('16:55'), ['out_soon']); assert.deepEqual(await pass('17:10'), ['out_forgot']);
});

test('timetable: pasted sheet is read, clashes are found, import is all or nothing', async () => {
  const { parseTimetable, clashes, readSessions } = await import('../public/js/parse-timetable.js');
  const p = parseTimetable('Coach Name\tSchool/Ground Name\tTime Duration\tLocation\tContact Number\tEmail ID\nPerson C1\tSchool One, East\t"1:30pm to 4:30pm (Tuesday), \n2:30pm to 4:30pm (Friday)"\thttps://maps.app.goo.gl/x\t9876543210\tone@example.com\nPerson C1\tSchool Two\t"3:15pm to 5:15pm\n(Wednesday - Friday)"\thttps://maps.app.goo.gl/y\t9876543210\tone@example.com\nNew Person\tSchool Two \t"3:00pm to 5:00pm (Monday - Friday)\n8:30am to 10:30am (Saturday)"\t\t9876500000\tnew@example.com\n');
  assert.deepEqual(p.problems, []); assert.equal(p.coaches.length, 2); assert.equal(p.grounds.length, 2); assert.equal(p.coaches[1].slots.length, 6);
  assert.deepEqual(p.coaches[0].slots[0], { weekday: 2, start_time: '13:30', end_time: '16:30', location: 'schooloneeast' });
  assert.equal(clashes(p.coaches[0].slots).size, 2); // Friday
  assert.deepEqual(readSessions('10:30am to 11:30am (Monday, Tuesday, Thursday)').map((x) => x.weekday), [1, 2, 4]);
  assert.equal(readSessions('evening'), null); assert.equal(readSessions('5pm to 3pm (Monday)'), null);
  const s = await makeSystem(); const c = await s.addEmployee('C1', 'coach1');
  const body = (coaches) => ({ password: 'first12345', locations: p.grounds.map((g, i) => ({ key: g.key, name: g.name, latitude: 21.1 + i, longitude: 72.8 })), coaches });
  const list = p.coaches.map((x, i) => ({ ...x, employee_id: i ? undefined : c.id }));
  assert.match((await s.admin.post('/api/timetable/import').send(body(list)).expect(400)).body.fields.list, /same time on Friday/);
  assert.equal((await s.admin.get('/api/locations')).body.length, 1); // nothing was saved
  list[0].slots = list[0].slots.filter((x) => !(x.weekday === 5 && x.location === 'schooltwo'));
  assert.equal((await s.admin.post('/api/timetable/import').send(body(list)).expect(201)).body.added, 1);
  const tt = (await s.admin.get('/api/timetable').expect(200)).body; assert.deepEqual(tt.map((x) => x.slots.length).sort(), [4, 6]);
  await s.agent().post('/api/auth/login').send({ username: 'new.person', password: 'first12345' }).expect(200);
  await s.agent().post('/api/auth/login').send({ username: 'one@example.com', password: 'newpass123' }).expect(200);
  await c.session.get('/api/timetable').expect(403); await c.session.post('/api/timetable/import').send(body(list)).expect(403);
});

test('map links: position from the pin, redirects followed only to Google Maps', async () => {
  assert.deepEqual(fromUrl('https://www.google.com/maps/place/X/@21.1,72.7,17z/data=!3m1!8m2!3d21.123456!4d72.654321!16s'), { latitude: 21.123456, longitude: 72.654321, approx: false });
  assert.equal(fromUrl('https://www.google.com/maps/@21.1,72.7,17z').approx, true); assert.equal(fromUrl('https://www.google.com/maps?q=School&ftid=0x1:0x2'), null);
  const hops = []; const to = (location) => async (u) => { hops.push(u); return { status: 302, headers: new Headers({ location }) }; };
  assert.equal((await readLink('https://maps.app.goo.gl/x', to('https://maps.google.com/?q=21.17,72.83'))).latitude, 21.17);
  assert.ok((await readLink('https://maps.app.goo.gl/x', to('http://127.0.0.1/'))).error); assert.ok((await readLink('http://localhost:3000/', to('x'))).error); assert.ok((await readLink('https://maps.app.goo.gl.evil.com/x', to('x'))).error);
  assert.equal(hops.length, 2);
});

test('15 m rule: an older database moves every ground to 15 m; 14 m is in, 17 m is not, for in and out', async () => {
  const { openDb } = require('../server/db'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ams-')), 'a.db');
  let db = openDb(file);
  db.exec("ALTER TABLE locations DROP COLUMN radius_m; ALTER TABLE locations ADD COLUMN radius_m INTEGER NOT NULL DEFAULT 50 CHECK (radius_m BETWEEN 20 AND 5000); INSERT INTO locations (name, latitude, longitude, created_at) VALUES ('Old', 21, 72, 'x'); ALTER TABLE attendance_visits DROP COLUMN external; PRAGMA user_version = 9"); db.close();
  db = openDb(file); assert.equal(db.prepare('SELECT radius_m r FROM locations').get().r, 15); db.close();
  const s = await setUp(); const north = (m) => ({ ...A, latitude: A.latitude + m / 111195 });
  await s.admin.put(`/api/locations/${s.office}`).send({ name: 'Head Office', address: '', ...OFFICE, radius_m: 16, active: true }).expect(400);
  await s.admin.put(`/api/locations/${s.office}`).send({ name: 'Head Office', address: '', ...OFFICE, radius_m: 15, active: true }).expect(200);
  assert.match((await s.go('10:30', 'check-in', north(17), 403)).error, /within 15 m/); await s.go('10:31', 'check-in', north(14), 201);
  await s.go('11:30', 'check-out', north(17), 403); await s.go('11:31', 'check-out', north(14), 200);
});

test('timetable: the coach list, the profile and the ground filter show every ground of a coach', async () => {
  const s = await setUp(); const names = ['Head Office', 'School B'];
  const row = (await s.admin.get('/api/employees').expect(200)).body.find((e) => e.id === s.c.id); assert.deepEqual(row.location_names.sort(), names);
  for (const l of [s.office, s.b]) assert.ok((await s.admin.get(`/api/employees?location_id=${l}`).expect(200)).body.some((e) => e.id === s.c.id));
  const me = (await s.c.session.get(`/api/employees/${s.c.id}`).expect(200)).body; assert.deepEqual([me.week.length, me.location_names.sort()], [3, names]);
});

test('external duty: in and out anywhere, any time, with a place; the regular rules stay for everything else', async () => {
  const s = await setUp(); const far = { latitude: 19.076, longitude: 72.8777, accuracy: 400 }; const ext = (place) => ({ ...far, mode: 'external', place });
  await s.go('06:00', 'check-in', far, 409); // regular: too early
  await s.go('06:00', 'check-in', ext(' x '), 400); await s.go('06:00', 'check-in', { mode: 'external', place: 'Mumbai tournament' }, 400); await s.go('06:00', 'check-in', { ...far, mode: 'other' }, 400);
  assert.equal((await s.go('06:00', 'check-in', ext('Mumbai tournament'), 201)).external, 'Mumbai tournament');
  const me = async () => (await s.c.session.get('/api/attendance/me/today').expect(200)).body;
  let t = await me(); assert.deepEqual([t.open, t.external.now, t.external.can], [true, 'Mumbai tournament', false]);
  await s.go('06:05', 'check-in', ext('Again'), 409);
  await s.go('09:00', 'check-out', { latitude: 18.5, longitude: 73.8, accuracy: 30 }, 200);
  let d = await s.day(); assert.deepEqual([d.status, d.external, d.check_in_location_name, d.worked_minutes, d.check_in_lat], ['present', 'Mumbai tournament', 'External: Mumbai tournament', 180, 19.076]);
  s.ist('10:50'); let r = (await s.admin.get('/api/dashboard').expect(200)).body.roster[0]; assert.equal(r.state, 'done'); assert.match(r.event_name, /^External/);
  // coming back for the afternoon still works, at the right ground only
  await s.go('15:00', 'check-in', far, 403); await s.go('15:00', 'check-in', B, 201); await s.go('17:00', 'check-out', far, 403); await s.go('17:00', 'check-out', B, 200);
  await s.go('21:00', 'check-in', ext('Late camp'), 201); await s.go('22:00', 'check-out', far, 200);
  s.ist('23:00'); d = await s.day(); assert.deepEqual([d.status, d.external, d.sessions.length], ['present', 'Mumbai tournament, Late camp', 3]); // the missed morning is not held against them
  await s.go('10:00', 'check-in', ext('Sunday final'), 201, '2026-12-20'); await s.go('12:00', 'check-out', far, 200, '2026-12-20'); // a day without sessions
  t = await me(); assert.equal(t.external.last, 'Sunday final');
  assert.equal((await s.day('2026-12-20')).status, 'present'); assert.equal((await s.day('2026-12-15')).status, 'absent');
  const rep = (await s.admin.get('/api/reports/daily?date=2026-12-14').expect(200)).body; assert.equal(rep.rows[0].external, 'Mumbai tournament, Late camp'); for (const f of ['xlsx', 'pdf']) await s.admin.get(`/api/reports/daily/export?format=${f}&date=2026-12-14`).expect(200);
});

test('external duty: a coach on a plain shift; refused on leave and after a correction', async () => {
  const s = await makeSystem('2026-12-14T03:00:00Z'); const { id, session } = await s.addEmployee('S1', 'shift1'); const ext = { latitude: 19, longitude: 72.8, accuracy: 20, mode: 'external', place: 'Pune league' };
  await session.post('/api/attendance/check-in').send(ext).expect(201); s.at('2026-12-14T06:00:00Z'); await session.post('/api/attendance/check-out').send(ext).expect(200);
  const day = async () => (await s.admin.get(`/api/attendance?from=2026-12-14&to=2026-12-14&employee_id=${id}`)).body.rows[0];
  assert.deepEqual([(await day()).status, (await day()).check_out_location_name], ['present', 'External: Pune league']);
  await s.admin.put('/api/attendance/correct').send({ employee_id: id, work_date: '2026-12-14', mode: 'absent', reason: 'Did not travel' }).expect(200);
  assert.equal((await day()).external, null); await session.post('/api/attendance/check-in').send(ext).expect(409);
});

const correct = (s, date, from, to, code = 200) => s.admin.put('/api/attendance/correct').send({ employee_id: s.c.id, work_date: date, mode: 'times', check_in: `${date}T${from}`, ...(to ? { check_out: `${date}T${to}` } : {}), reason: 'Forgot to check out' }).expect(code);
const rate = (s) => s.db.prepare("INSERT INTO pay_rates (employee_id, valid_from, rate_paise, set_at) VALUES (?, '2026-12-01', 30000, 'x')").run(s.c.id);
const pay = async (s, month = '2026-12') => (await s.admin.get(`/api/pay?month=${month}`).expect(200)).body.coaches.find((x) => x.employee_id === s.c.id);

test('a forgotten check-out does not stop the next session the same day, and is not paid', async () => {
  const s = await setUp(); rate(s); const me = async (q = '') => (await s.c.session.get(`/api/attendance/me/today${q}`).expect(200)).body;
  await s.go('10:30', 'check-in', A, 201); s.ist('11:20'); assert.equal((await me()).forgot, null); await s.go('11:20', 'check-in', B, 409);
  s.ist('11:40'); let t = await me(); assert.equal(t.open, true); assert.deepEqual(t.forgot, { date: '2026-12-14', next: false }); // can still check out
  s.ist('14:30'); t = await me(); assert.equal(t.open, true); assert.equal(t.forgot.next, true); t = await me('?next=1'); assert.equal(t.open, false); assert.equal(t.can_check_in, true); assert.equal(t.locations[0].name, 'School B');
  await s.go('15:00', 'check-in', B, 201); await s.go('17:00', 'check-out', B, 200);
  const d = await s.day(); assert.equal(d.no_checkout, true); assert.equal(d.sessions[0].check_out_at, null); assert.equal(d.sessions[1].status, 'present'); assert.equal(d.status, 'present');
  let p = await pay(s); assert.deepEqual([p.minutes, p.amount_paise, p.open_count], [120, 60000, 1]);
  await correct(s, '2026-12-14', '10:30', '17:00'); p = await pay(s); assert.deepEqual([p.minutes, p.open_count], [180, 0]); assert.equal((await s.day()).no_checkout, false);
});

test('a forgotten check-out yesterday does not stop today; a past day needs a check-out', async () => {
  const s = await setUp(); await s.go('15:00', 'check-in', B, 201);
  s.ist('08:00', '2026-12-15'); const t = (await s.c.session.get('/api/attendance/me/today').expect(200)).body; assert.equal(t.open, false); assert.equal(t.forgot.date, '2026-12-14');
  await s.go('15:00', 'check-in', B, 201, '2026-12-15'); await s.go('17:00', 'check-out', B, 200, '2026-12-15');
  const d = await s.day(); assert.equal(d.no_checkout, true); assert.equal(d.check_out_at, null); assert.equal(d.open, false);
  assert.match((await correct(s, '2026-12-14', '15:00', null, 400)).body.fields.check_out, /check-out is needed/);
});

test('after an admin corrects the first session, the second one of the day can still start', async () => {
  const s = await setUp(); rate(s); await s.go('10:30', 'check-in', A, 201); s.ist('12:00'); await correct(s, '2026-12-14', '10:30', '11:30');
  await s.go('15:00', 'check-in', B, 201); await s.go('17:00', 'check-out', B, 200);
  const d = await s.day(); assert.equal(d.status, 'present'); assert.equal(d.sessions.length, 2); assert.equal((await pay(s)).minutes, 180);
});

test('a month with an open check-in cannot be locked, however old it is', async () => {
  const s = await setUp(); await s.go('15:00', 'check-in', B, 201); s.ist('10:00', '2027-01-04');
  assert.match((await s.admin.post('/api/months/2026-12/lock').send({}).expect(409)).body.error, /still checked in/);
  await correct(s, '2026-12-14', '15:00', '17:00'); await s.admin.post('/api/months/2026-12/lock').send({}).expect(200);
});

test('no absences before the app was in use, no credit after the session, travel days count as present', async () => {
  const s = await setUp(); s.ist('20:00', '2026-12-15'); assert.equal(await s.day(), undefined); // nobody has used the app yet
  const t = await setUp(); await t.go('11:25', 'check-in', A, 201); assert.equal((await t.go('12:20', 'check-out', A, 200)).status, 'absent'); // 5 minutes inside the session
  const r = await setUp(); await r.go('10:30', 'check-in', A, 201); await r.go('11:30', 'check-out', A, 200);
  const ev = r.db.prepare("INSERT INTO events (name, kind, venue, start_date, end_date, created_at) VALUES ('Cup', 'tournament', 'Pune', '2026-12-14', '2026-12-15', 'x')").run().lastInsertRowid;
  r.db.prepare("INSERT INTO event_trips (event_id, employee_id, start_date, end_date, start_at, end_at, source, created_at) VALUES (?, ?, '2026-12-14', '2026-12-15', '2026-12-14T07:00:00Z', '2026-12-15T15:00:00Z', 'self', 'x')").run(ev, r.c.id);
  r.ist('20:00'); assert.equal((await r.day()).status, 'present');
});

test('two schools: only the children who were there are marked, and an early mark counts when saved again', async () => {
  const s = await setUp(); const add = async (n) => { await s.c.session.post('/api/students').send({ full_name: n, gender: 'male' }).expect(201); return s.db.prepare('SELECT id FROM students WHERE full_name = ?').get(n).id; };
  const one = await add('Asha Patel'); await add('Ravi Shah'); const mark = () => s.c.session.put('/api/students/marks').send({ date: '2026-12-14', marks: [{ student_id: one, status: 'P' }] }).expect(200);
  s.ist('10:00'); await mark(); await s.go('10:30', 'check-in', A, 201); await s.go('11:30', 'check-out', A, 409); await mark(); await s.go('11:30', 'check-out', A, 200);
  await s.go('15:00', 'check-in', B, 201); await s.go('17:00', 'check-out', B, 409); await mark(); await s.go('17:00', 'check-out', B, 200); // the last session: nobody is forced to A
});
