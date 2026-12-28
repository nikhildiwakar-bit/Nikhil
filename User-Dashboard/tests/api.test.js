'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeSystem, HERE } = require('./helpers');

test('setup runs once; login uses username; wrong password and throttling', async () => {
  const s = await makeSystem();
  await s.admin.post('/api/setup').send({ org_name: 'X', timezone: 'UTC', display_name: 'Y', username: 'other', password: 'abcdef123' }).expect(409);
  const me = await s.admin.get('/api/auth/me').expect(200);
  assert.equal(me.body.user.username, 'root');
  assert.equal(me.body.user.role, 'super_admin');
  const a = s.agent();
  for (let i = 0; i < 5; i++) await a.post('/api/auth/login').send({ username: 'root', password: 'wrongpass1' }).expect(401);
  await a.post('/api/auth/login').send({ username: 'root', password: 'rootpass123' }).expect(429);
  await a.post('/api/auth/login').send({ username: 'nobody', password: 'rootpass123' }).expect(401);
});

test('state-changing requests without the custom header are refused (CSRF)', async () => {
  const s = await makeSystem();
  await s.admin.raw.post('/api/departments').send({ name: 'Sales' }).expect(403);
});

test('new employee login must change password before anything else', async () => {
  const s = await makeSystem();
  await s.admin.post('/api/employees').send({
    code: 'E9', full_name: 'Nine', department_id: s.dept, designation: 'Dev', email: 'e9@example.com', phone: '9876543210',
    joining_date: '2026-01-01', status: 'active', create_login: true, username: 'nine', password: 'temp12345',
  }).expect(201);
  const a = s.agent();
  await a.post('/api/auth/login').send({ username: 'nine', password: 'temp12345' }).expect(200);
  await a.get('/api/attendance/me/today').expect(403);
  await a.post('/api/auth/password').send({ current_password: 'temp12345', new_password: 'short' }).expect(400);
  await a.post('/api/auth/password').send({ current_password: 'temp12345', new_password: 'better123' }).expect(200);
  await a.get('/api/attendance/me/today').expect(200);
});

test('employee validation: required fields, duplicates, field errors', async () => {
  const s = await makeSystem();
  const bad = await s.admin.post('/api/employees').send({ code: '', email: 'not-an-email', create_login: true }).expect(400);
  assert.ok(bad.body.fields.code && bad.body.fields.email && bad.body.fields.full_name);
  assert.ok(bad.body.fields.username && bad.body.fields.password, 'login errors are reported with the rest');
  await s.addEmployee('E1');
  const dup = await s.admin.post('/api/employees').send({
    code: 'e1', full_name: 'Dup', department_id: s.dept, designation: 'X', email: 'E1@example.com', phone: '9876543210', joining_date: '2026-01-01', status: 'active',
  }).expect(400);
  assert.ok(dup.body.fields.code); assert.ok(dup.body.fields.email);
});

test('check-in / check-out: one open session, late detection, early departure, half day', async () => {
  const s = await makeSystem();
  const { session: emp } = await s.addEmployee('E1', 'emp1');
  await emp.post('/api/attendance/check-out').send(HERE).expect(409); // no check-in yet
  s.at('2026-12-14T03:55:00Z'); // 09:25 IST, shift 09:00 + 10 grace
  const ci = await emp.post('/api/attendance/check-in').send(HERE).expect(201);
  assert.equal(ci.body.late_minutes, 25);
  assert.equal(ci.body.work_date, '2026-12-14');
  const again = await emp.post('/api/attendance/check-in').send(HERE).expect(409);
  assert.match(again.body.error, /already checked in/);
  s.at('2026-12-14T09:55:00Z'); // 15:25 IST → 6h span − 1h break = 300 min
  const co = await emp.post('/api/attendance/check-out').send(HERE).expect(200);
  assert.equal(co.body.worked_minutes, 300);
  assert.equal(co.body.status, 'half_day');
  assert.equal(co.body.early_minutes, 155);
  await emp.post('/api/attendance/check-out').send(HERE).expect(409);
  await emp.post('/api/attendance/check-in').send(HERE).expect(409); // already in and out today
});

test('database refuses a second open session even if code is bypassed', async () => {
  const s = await makeSystem();
  const { id } = await s.addEmployee('E1');
  const ins = s.db.prepare(`INSERT INTO attendance (employee_id, work_date, check_in_at, status, source, created_at, updated_at) VALUES (?, ?, ?, 'present', 'self', 'x', 'x')`);
  ins.run(id, '2026-12-10', '2026-12-10T03:30:00Z');
  assert.throws(() => ins.run(id, '2026-12-11', '2026-12-11T03:30:00Z'), /UNIQUE/);
  assert.throws(() => s.db.prepare(`UPDATE attendance SET check_out_at = '2026-12-10T01:00:00Z' WHERE employee_id = ?`).run(id), /CHECK/);
});

test('employee cannot reach admin data; sees only own attendance', async () => {
  const s = await makeSystem();
  const { session: emp, id } = await s.addEmployee('E1', 'emp1');
  await s.addEmployee('E2');
  await emp.get('/api/employees').expect(403);
  await emp.get('/api/dashboard').expect(403);
  await emp.get('/api/reports/monthly').expect(403);
  await emp.put('/api/attendance/correct').send({}).expect(403);
  const list = await emp.get('/api/attendance?from=2026-12-14&to=2026-12-14').expect(200);
  assert.ok(list.body.rows.every((r) => r.employee_id === id));
  await emp.get(`/api/employees/${id}`).expect(200);
});

test('manual correction recalculates and writes an audit row with before, after and reason', async () => {
  const s = await makeSystem();
  const { id } = await s.addEmployee('E1');
  s.at('2026-12-15T13:00:00Z');
  const noReason = await s.admin.put('/api/attendance/correct').send({ employee_id: id, work_date: '2026-12-14', mode: 'times', check_in: '2026-12-14T09:00' }).expect(400);
  assert.ok(noReason.body.fields.reason);
  await s.admin.put('/api/attendance/correct').send({ employee_id: id, work_date: '2026-12-14', mode: 'times', check_in: '2026-12-14T09:00', check_out: '2026-12-14T08:00', reason: 'Device was down' }).expect(400);
  await s.admin.put('/api/attendance/correct').send({ employee_id: id, work_date: '2026-12-20', mode: 'absent', reason: 'Future date' }).expect(400);
  const r = await s.admin.put('/api/attendance/correct').send({ employee_id: id, work_date: '2026-12-14', mode: 'times', check_in: '2026-12-14T09:05', check_out: '2026-12-14T18:10', reason: 'Biometric device was down' }).expect(200);
  assert.equal(r.body.status, 'present'); assert.equal(r.body.worked_minutes, 485); // 9h05m − 60 = 485
  assert.equal(r.body.corrected, 1);
  const audit = s.db.prepare("SELECT * FROM audit_log WHERE action = 'correct'").get();
  assert.equal(audit.reason, 'Biometric device was down');
  assert.equal(audit.before_json, null);
  assert.equal(JSON.parse(audit.after_json).worked_minutes, 485);
  await s.admin.put('/api/attendance/correct').send({ employee_id: id, work_date: '2026-12-14', mode: 'absent', reason: 'Was not actually present' }).expect(200);
  const second = s.db.prepare("SELECT * FROM audit_log WHERE action = 'correct' ORDER BY id DESC").get();
  assert.equal(JSON.parse(second.before_json).status, 'present');
  assert.equal(JSON.parse(second.after_json).status, 'absent');
  assert.throws(() => s.db.prepare('UPDATE audit_log SET reason = 1').run(), /append-only/);
  assert.throws(() => s.db.prepare('DELETE FROM audit_log').run(), /append-only/);
});

test('leave: apply, balance, approval writes on_leave days, blocks check-in, cancel removes them', async () => {
  const s = await makeSystem();
  const { session: emp, id } = await s.addEmployee('E1', 'emp1');
  const types = (await emp.get('/api/leave-types').expect(200)).body;
  const casual = types.find((t) => t.name === 'Casual Leave');
  // Fri 18-Dec to Mon 21-Dec = 2 working days (weekend excluded)
  const ap = await emp.post('/api/leave').send({ leave_type_id: casual.id, from_date: '2026-12-18', to_date: '2026-12-21', reason: 'Family function' }).expect(201);
  assert.equal(ap.body.days, 2);
  await emp.post('/api/leave').send({ leave_type_id: casual.id, from_date: '2026-12-21', to_date: '2026-12-21', reason: 'Overlap' }).expect(409);
  await emp.post('/api/leave').send({ leave_type_id: casual.id, from_date: '2026-12-19', to_date: '2026-12-20', reason: 'Weekend only' }).expect(400);
  let me = (await emp.get('/api/leave/me').expect(200)).body;
  assert.deepEqual(me.balances.find((b) => b.name === 'Casual Leave'), { leave_type_id: casual.id, name: 'Casual Leave', paid: true, quota: 12, used: 0, pending: 2, available: 10 });
  await emp.post(`/api/leave/${ap.body.id}/decide`).send({ decision: 'approve' }).expect(403); // employee lacks permission
  await s.admin.post(`/api/leave/${ap.body.id}/decide`).send({ decision: 'reject' }).expect(400); // reject needs a note
  const dec = await s.admin.post(`/api/leave/${ap.body.id}/decide`).send({ decision: 'approve' }).expect(200);
  assert.deepEqual(dec.body.attendance_days, ['2026-12-18', '2026-12-21']);
  const rows = s.db.prepare("SELECT work_date, status FROM attendance WHERE employee_id = ? ORDER BY work_date").all(id).map((r) => ({ ...r }));
  assert.deepEqual(rows, [{ work_date: '2026-12-18', status: 'on_leave' }, { work_date: '2026-12-21', status: 'on_leave' }]);
  await s.admin.post(`/api/leave/${ap.body.id}/decide`).send({ decision: 'approve' }).expect(409); // already decided
  me = (await emp.get('/api/leave/me').expect(200)).body;
  assert.equal(me.balances.find((b) => b.name === 'Casual Leave').used, 2);
  s.at('2026-12-18T03:30:00Z');
  const blocked = await emp.post('/api/attendance/check-in').send(HERE).expect(409);
  assert.match(blocked.body.error, /approved leave/);
  await emp.post(`/api/leave/${ap.body.id}/cancel`).expect(403); // applicant cannot cancel approved leave
  const c = await s.admin.post(`/api/leave/${ap.body.id}/cancel`).expect(200);
  assert.equal(c.body.removed, 2);
  await emp.post('/api/attendance/check-in').send(HERE).expect(201);
});

test('leave approval is refused when the employee already checked in on a leave day; quota is enforced', async () => {
  const s = await makeSystem();
  const { session: emp } = await s.addEmployee('E1', 'emp1');
  const casual = (await emp.get('/api/leave-types')).body.find((t) => t.name === 'Casual Leave');
  s.at('2026-12-14T03:30:00Z');
  await emp.post('/api/attendance/check-in').send(HERE).expect(201);
  const req = await emp.post('/api/leave').send({ leave_type_id: casual.id, from_date: '2026-12-14', to_date: '2026-12-14', reason: 'Felt unwell' }).expect(201);
  const r = await s.admin.post(`/api/leave/${req.body.id}/decide`).send({ decision: 'approve' }).expect(409);
  assert.match(r.body.error, /check-ins on 2026-12-14/);
  const big = await emp.post('/api/leave').send({ leave_type_id: casual.id, from_date: '2027-01-04', to_date: '2027-01-29', reason: 'Long trip' }).expect(409);
  assert.match(big.body.error, /Not enough Casual Leave balance/);
});

test('reports: monthly summary, absences computed, exports are real xlsx and pdf files', async () => {
  const s = await makeSystem();
  const { session: emp } = await s.addEmployee('E1', 'emp1');
  s.at('2026-12-14T03:30:00Z'); await emp.post('/api/attendance/check-in').send(HERE).expect(201);
  s.at('2026-12-14T12:30:00Z'); await emp.post('/api/attendance/check-out').send(HERE).expect(200);
  s.at('2026-12-15T04:00:00Z'); await emp.post('/api/attendance/check-in').send(HERE).expect(201); // late 30
  s.at('2026-12-15T13:00:00Z'); await emp.post('/api/attendance/check-out').send(HERE).expect(200); // 09:30–18:30 = 480 net
  s.at('2026-12-16T06:00:00Z'); // Wed: no check-in → absent
  const m = (await s.admin.get('/api/reports/weekly?date=2026-12-16').expect(200)).body;
  assert.equal(m.from, '2026-12-14'); assert.equal(m.to, '2026-12-20');
  const row = m.rows.find((r) => r.code === 'E1');
  assert.equal(row.present, 2); assert.equal(row.absent, 1); assert.equal(row.late_count, 1);
  assert.equal(row.attendance_pct, 66.7);
  const late = (await s.admin.get('/api/reports/late?from=2026-12-01&to=2026-12-31').expect(200)).body;
  assert.equal(late.rows.length, 1); assert.equal(late.rows[0].late_minutes, 30);
  const dash = (await s.admin.get('/api/dashboard').expect(200)).body;
  assert.equal(dash.kpis.total_employees, 1); assert.equal(dash.kpis.absent, 1);
  const parse = (res, cb) => { const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); };
  const x = await s.admin.get('/api/reports/monthly/export?format=xlsx&month=2026-12').buffer(true).parse(parse).expect(200);
  assert.equal(x.body.subarray(0, 2).toString(), 'PK');
  const p = await s.admin.get('/api/reports/monthly/export?format=pdf&month=2026-12').buffer(true).parse(parse).expect(200);
  assert.equal(p.body.subarray(0, 5).toString(), '%PDF-');
});

test('permissions matrix: super-only permissions cannot be granted; revoking takes effect', async () => {
  const s = await makeSystem();
  await s.admin.put('/api/permissions').send({ matrix: { hr_admin: ['users.manage'], employee: [] } }).expect(400);
  const { session: emp } = await s.addEmployee('E1', 'emp1');
  await emp.get('/api/leave/me').expect(200);
  await s.admin.put('/api/permissions').send({ matrix: { hr_admin: ['employees.view'], employee: ['attendance.self'] } }).expect(200);
  await emp.get('/api/leave/me').expect(403);
});

test('the last active Super Admin cannot be demoted or disabled', async () => {
  const s = await makeSystem();
  const me = (await s.admin.get('/api/auth/me')).body.user;
  await s.admin.put(`/api/users/${me.id}`).send({ display_name: 'Root', role: 'hr_admin', active: true }).expect(409);
});

test('shift rules: full-day minimum cannot exceed working time; overnight allowed', async () => {
  const s = await makeSystem();
  const bad = await s.admin.post('/api/shifts').send({ name: 'Bad', start_time: '09:00', end_time: '13:00', break_minutes: 30, grace_minutes: 5, full_day_minutes: 480, half_day_minutes: 120 }).expect(400);
  assert.ok(bad.body.fields.full_day_minutes);
  await s.admin.post('/api/shifts').send({ name: 'Night', start_time: '22:00', end_time: '06:00', break_minutes: 30, grace_minutes: 5, full_day_minutes: 420, half_day_minutes: 210 }).expect(201);
});

test('an administrator cannot correct their own attendance', async () => {
  const s = await makeSystem();
  const { id, session: hr } = await s.addEmployee('E1', 'hr1');
  const uid = s.db.prepare("SELECT id FROM users WHERE username = 'hr1'").get().id;
  await s.admin.put(`/api/users/${uid}`).send({ display_name: 'HR One', role: 'hr_admin', employee_id: id, active: true }).expect(200);
  await hr.post('/api/auth/login').send({ username: 'hr1', password: 'newpass123' }).expect(200);
  s.at('2026-12-15T13:00:00Z');
  const r = await hr.put('/api/attendance/correct').send({ employee_id: id, work_date: '2026-12-14', mode: 'absent', reason: 'Self edit attempt' }).expect(403);
  assert.match(r.body.error, /own attendance/);
});

test('geofence: inside allowed, outside refused and logged, poor GPS refused, missing location refused', async () => {
  const s = await makeSystem();
  const far = (await s.admin.post('/api/locations').send({ name: 'Warehouse', latitude: 21.2, longitude: 72.9, radius_m: 15 }).expect(201)).body.id;
  const { session: emp } = await s.addEmployee('E1', 'emp1', { location_id: far });
  s.at('2026-12-14T03:30:00Z');
  const none = await emp.post('/api/attendance/check-in').expect(400);
  assert.match(none.body.error, /location is needed/);
  // Standing at Head Office, but assigned to Warehouse (~7.8 km away)
  const out = await emp.post('/api/attendance/check-in').send(HERE).expect(403);
  assert.match(out.body.error, /km from Warehouse/);
  const refused = s.db.prepare("SELECT * FROM audit_log WHERE action = 'check_in_refused'").get();
  assert.ok(refused && JSON.parse(refused.after_json).distance_m > 7000);
  const blurry = await emp.post('/api/attendance/check-in').send({ latitude: 21.2, longitude: 72.9, accuracy: 500 }).expect(403);
  assert.match(blurry.body.error, /too imprecise/);
  await emp.post('/api/attendance/check-in').send({ latitude: 21.2, longitude: 72.9, accuracy: 'x' }).expect(400);
  // ~60 m from the centre is refused, ~11 m is inside the 15 m
  await emp.post('/api/attendance/check-in').send({ latitude: 21.20054, longitude: 72.9, accuracy: 20 }).expect(403);
  const ok = await emp.post('/api/attendance/check-in').send({ latitude: 21.2001, longitude: 72.9, accuracy: 20 }).expect(201);
  assert.equal(ok.body.check_in_location_id, far);
  assert.ok(ok.body.check_in_distance_m >= 10 && ok.body.check_in_distance_m <= 12);
  s.at('2026-12-14T12:40:00Z');
  await emp.post('/api/attendance/check-out').send(HERE).expect(403); // check-out is geofenced too
  const co = await emp.post('/api/attendance/check-out').send({ latitude: 21.2, longitude: 72.9, accuracy: 10 }).expect(200);
  assert.equal(co.body.check_out_distance_m, 0);
});

test('geofence can be switched off; location is then recorded when sent but not required', async () => {
  const s = await makeSystem();
  const org = (await s.admin.get('/api/settings')).body;
  await s.admin.put('/api/settings').send({ ...org, require_location: false, max_accuracy_m: 100 }).expect(200);
  const { session: emp } = await s.addEmployee('E1', 'emp1');
  s.at('2026-12-14T03:30:00Z');
  const r = await emp.post('/api/attendance/check-in').expect(201);
  assert.equal(r.body.check_in_lat, null);
});

test('location-wise report and filters', async () => {
  const s = await makeSystem();
  const { session: emp } = await s.addEmployee('E1', 'emp1', { location_id: s.office });
  s.at('2026-12-14T03:30:00Z'); await emp.post('/api/attendance/check-in').send(HERE).expect(201);
  s.at('2026-12-14T12:30:00Z'); await emp.post('/api/attendance/check-out').send(HERE).expect(200);
  const r = (await s.admin.get('/api/reports/location?from=2026-12-14&to=2026-12-14').expect(200)).body;
  const row = r.rows.find((x) => x.location_name === 'Head Office');
  assert.equal(row.present, 1);
  const list = (await s.admin.get(`/api/employees?location_id=${s.office}`).expect(200)).body;
  assert.equal(list.length, 1);
});

// ---------- Events and event duty (tournament travel) ----------
test('event duty: In the day they leave, Out the day they return; days between count as On event', async () => {
  const s = await makeSystem(); // Mon 14-Dec-2026
  const a = await s.addEmployee('C-1', 'coach.one', { location_id: s.office });
  const b = await s.addEmployee('C-2', 'coach.two', { location_id: s.office });
  const ev = (await s.admin.post('/api/events').send({ name: 'Nationals', kind: 'tournament', venue: 'Pune', start_date: '2026-12-14', end_date: '2026-12-17', member_ids: [a.id] }).expect(201)).body;
  // Only the assigned coach sees the event; the other coach neither sees nor can start it.
  assert.equal((await a.session.get('/api/events').expect(200)).body.length, 1);
  assert.equal((await b.session.get('/api/events').expect(200)).body.length, 0);
  await b.session.post(`/api/events/${ev.id}/start`).expect(404);
  await b.session.get(`/api/events/${ev.id}`).expect(403);
  // In
  await a.session.post(`/api/events/${ev.id}/start`).expect(201);
  await a.session.post(`/api/events/${ev.id}/start`).expect(409);
  // A normal session check-in is refused while away; the phone shows the trip.
  await a.session.post('/api/attendance/check-in').send(HERE).expect(409);
  assert.equal((await a.session.get('/api/attendance/me/today').expect(200)).body.trip.event_name, 'Nationals');
  // Two days later the days in between are On event, not absent.
  s.at('2026-12-16T05:00:00Z');
  const rows = (await s.admin.get(`/api/attendance?from=2026-12-14&to=2026-12-16&employee_id=${a.id}`).expect(200)).body.rows;
  assert.deepEqual(rows.map((r) => r.status).sort(), ['on_event', 'on_event', 'on_event']);
  // Out
  await a.session.post('/api/trips/end').expect(200);
  await a.session.post('/api/trips/end').expect(409);
  const after = (await s.admin.get(`/api/attendance?from=2026-12-17&to=2026-12-17&employee_id=${a.id}`).expect(200)).body.rows;
  assert.equal(after.length, 0); // not yet 17th; nothing recorded beyond the return day
  // An admin correction needs a reason.
  const trip = (await s.admin.get(`/api/events/${ev.id}`).expect(200)).body.members[0];
  await s.admin.put(`/api/trips/${trip.trip_id}`).send({ start_date: '2026-12-14', end_date: '2026-12-15' }).expect(400);
  await s.admin.put(`/api/trips/${trip.trip_id}`).send({ start_date: '2026-12-14', end_date: '2026-12-15', reason: 'Travel dates fixed' }).expect(200);
  assert.equal((await s.admin.get('/api/audit?q=event_trip_set').expect(200)).body.rows.length >= 1, true);
});

test('social tracker: rules, numbers only once posted, admin only, audited', async () => {
  const s = await makeSystem(); // Mon 14-Dec-2026
  const a = await s.addEmployee('C-1', 'coach.one', { location_id: s.office });
  const base = { title: 'Practice highlights', platform: 'instagram', format: 'reel', status: 'planned', post_date: '2026-12-13', employee_id: a.id };
  await a.session.get('/api/social').expect(403);
  await a.session.post('/api/social').send(base).expect(403);
  const { id } = (await s.admin.post('/api/social').send(base).expect(201)).body;
  let row = (await s.admin.get('/api/social').expect(200)).body[0];
  assert.equal(row.overdue, true); assert.equal(row.employee_name, 'Person C-1');
  const bad = async (over, f) => assert.ok((await s.admin.post('/api/social').send({ ...base, ...over }).expect(400)).body.fields[f], f);
  await bad({ post_date: '' }, 'post_date');
  await bad({ views: 10 }, 'views');
  await bad({ status: 'posted', post_date: '2026-12-15' }, 'post_date');
  await bad({ status: 'posted', likes: -1 }, 'likes');
  await bad({ link: 'javascript:alert(1)' }, 'link');
  await bad({ employee_id: 9999 }, 'employee_id');
  await s.admin.post('/api/social').send({ title: 'Jersey reveal', platform: 'youtube', format: 'video', status: 'idea' }).expect(201);
  await s.admin.put(`/api/social/${id}`).send({ ...base, status: 'posted', post_date: '2026-12-14', views: 0, likes: 12 }).expect(200);
  row = (await s.admin.get('/api/social').expect(200)).body.find((p) => p.id === id);
  assert.equal(row.views, 0); assert.equal(row.likes, 12); assert.equal(row.comments, null); assert.equal(row.overdue, false); assert.ok(row.numbers_at);
  await s.admin.delete(`/api/social/${id}`).expect(200);
  await s.admin.delete(`/api/social/${id}`).expect(404);
  assert.equal((await s.admin.get('/api/audit?entity=social_post').expect(200)).body.total, 4);
});

test('dashboard: each coach shows their own timings and state', async () => {
  const s = await makeSystem('2026-12-14T03:00:00Z'); // 08:30 IST, shift 09:00-18:00
  const a = await s.addEmployee('C-1', 'coach.one', { location_id: s.office });
  await s.addEmployee('C-2', null, { location_id: s.office });
  const states = async () => Object.fromEntries((await s.admin.get('/api/dashboard').expect(200)).body.roster.map((r) => [r.full_name, r.state]));
  assert.deepEqual(await states(), { 'Person C-1': 'due', 'Person C-2': 'due' });
  await a.session.post('/api/attendance/check-in').send(HERE).expect(201);
  s.at('2026-12-14T05:00:00Z');
  assert.deepEqual(await states(), { 'Person C-1': 'in', 'Person C-2': 'missing' });
  const d = (await s.admin.get('/api/dashboard').expect(200)).body;
  assert.equal(d.register.rows[1].days.at(-1).status, 'waiting');
  s.at('2026-12-14T13:30:00Z');
  await a.session.post('/api/attendance/check-out').send(HERE).expect(200);
  assert.deepEqual(await states(), { 'Person C-1': 'done', 'Person C-2': 'absent' });
});

test('KG Farm upgrade: placeholder ground becomes KG Farm with its coaches, every radius is 15 m', () => {
  const { openDb } = require('../server/db');
  const file = require('node:path').join(require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'ams-')), 'old.db');
  let db = openDb(file);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM locations').get().c, 0); // new installs stay empty
  const add = db.prepare("INSERT INTO locations (name, latitude, longitude, radius_m, created_at) VALUES (?, ?, ?, ?, 'x')");
  const id = Number(add.run('Practice Ground', 21.1702, 72.8311, 150).lastInsertRowid);
  add.run('School', 21.2, 72.8, 200);
  db.exec('DROP TABLE student_marks; DROP TABLE students; ALTER TABLE attendance_visits DROP COLUMN external; PRAGMA user_version = 4'); db.close();
  db = openDb(file);
  const rows = db.prepare('SELECT * FROM locations ORDER BY id').all();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].id, id); assert.equal(rows[0].name, 'KG Farm'); assert.equal(rows[0].latitude, 21.241944);
  assert.deepEqual(rows.map((r) => r.radius_m), [15, 15]);
  const { checkGeofence } = require('../server/geo');
  const at = (m) => checkGeofence({ lat: 21.241944 + m / 111195, lng: 72.750667, accuracy: 10 }, [rows[0]], 100).ok;
  assert.equal(at(14), true); assert.equal(at(17), false);
  db.close();
});

test('temporary passwords: change is forced when live, not on a local run', async () => {
  const { createApp } = require('../server/app');
  const s = await makeSystem();
  await s.admin.post('/api/users').send({ username: 'temp.admin', display_name: 'Temp', role: 'hr_admin', password: 'Welcome12345' }).expect(201);
  for (const [force, status] of [[true, 403], [false, 200]]) {
    const a = require('supertest').agent(createApp({ db: s.db, now: () => s.clock.t, forcePasswordChange: force }));
    await a.post('/api/auth/login').set('X-Requested-With', 'ams').send({ username: 'temp.admin', password: 'Welcome12345' }).expect(200);
    assert.equal((await a.get('/api/auth/me').expect(200)).body.user.must_change_password, force);
    await a.get('/api/employees').expect(status);
  }
});

test('sign in with the email as well as the username', async () => {
  const s = await makeSystem();
  await s.admin.post('/api/users').send({ username: 'mail.admin', display_name: 'Mail Admin', email: 'Mail.Admin@example.org', role: 'hr_admin', password: 'Welcome12345' }).expect(201);
  await s.agent().post('/api/auth/login').send({ username: 'MAIL.admin@example.org', password: 'Welcome12345' }).expect(200);
  await s.agent().post('/api/auth/login').send({ username: 'mail.admin', password: 'Welcome12345' }).expect(200);
  await s.admin.post('/api/users').send({ username: 'second.one', display_name: 'S', email: 'mail.admin@example.org', role: 'hr_admin', password: 'Welcome12345' }).expect(409);
});
