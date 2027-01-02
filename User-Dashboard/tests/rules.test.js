'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../server/rules');
const time = require('../server/time');

const TZ = 'Asia/Kolkata';
const general = { start_time: '09:00', end_time: '18:00', break_minutes: 60, grace_minutes: 10, full_day_minutes: 480, half_day_minutes: 240 };
const night = { start_time: '22:00', end_time: '06:00', break_minutes: 30, grace_minutes: 5, full_day_minutes: 420, half_day_minutes: 210 };
const ms = (iso) => Date.parse(iso);

test('local time conversion is independent of server timezone', () => {
  assert.deepEqual(time.toLocal(ms('2026-12-14T03:30:00Z'), TZ).date, '2026-12-14');
  assert.equal(time.toLocal(ms('2026-12-14T03:30:00Z'), TZ).minutes, 9 * 60);
  assert.equal(new Date(time.localToUtcMs('2026-12-14', 9 * 60, TZ)).toISOString(), '2026-12-14T03:30:00.000Z');
  // DST zone round trip
  assert.equal(new Date(time.localToUtcMs('2026-07-01', 9 * 60, 'America/New_York')).toISOString(), '2026-07-01T13:00:00.000Z');
  assert.equal(new Date(time.localToUtcMs('2026-12-01', 9 * 60, 'America/New_York')).toISOString(), '2026-12-01T14:00:00.000Z');
});

test('within grace is on time, beyond grace counts late from shift start', () => {
  assert.equal(rules.lateMinutes(ms('2026-12-14T03:40:00Z'), general, '2026-12-14', TZ), 0);  // 09:10
  assert.equal(rules.lateMinutes(ms('2026-12-14T03:41:00Z'), general, '2026-12-14', TZ), 11); // 09:11
});

test('full day, half day, absent and early departure', () => {
  const day = '2026-12-14';
  const full = rules.evaluate({ checkInMs: ms('2026-12-14T03:30:00Z'), checkOutMs: ms('2026-12-14T12:30:00Z'), shift: general, workDate: day, tz: TZ });
  assert.deepEqual(full, { status: 'present', late_minutes: 0, early_minutes: 0, worked_minutes: 480 });
  const half = rules.evaluate({ checkInMs: ms('2026-12-14T03:30:00Z'), checkOutMs: ms('2026-12-14T09:30:00Z'), shift: general, workDate: day, tz: TZ });
  assert.equal(half.status, 'half_day'); assert.equal(half.worked_minutes, 300); assert.equal(half.early_minutes, 180);
  const short = rules.evaluate({ checkInMs: ms('2026-12-14T03:30:00Z'), checkOutMs: ms('2026-12-14T05:30:00Z'), shift: general, workDate: day, tz: TZ });
  assert.equal(short.status, 'absent'); assert.equal(short.worked_minutes, 60); // 120-minute span minus 60-minute break
});

test('break is not deducted from a span shorter than the break', () => {
  assert.equal(rules.workedMinutes(0, 45 * 60000, 60), 45);
  assert.equal(rules.workedMinutes(0, 180 * 60000, 60), 120);
});

test('overnight shift: a 02:00 check-in belongs to the previous work date', () => {
  // 15-Dec 02:00 IST = 14-Dec 20:30Z
  assert.equal(rules.workDateFor(ms('2026-12-14T20:30:00Z'), night, TZ), '2026-12-14');
  // 14-Dec 21:55 IST belongs to 14-Dec
  assert.equal(rules.workDateFor(ms('2026-12-14T16:25:00Z'), night, TZ), '2026-12-14');
  // late and early on the overnight shift
  const ev = rules.evaluate({ checkInMs: ms('2026-12-14T16:50:00Z'), checkOutMs: ms('2026-12-15T00:00:00Z'), shift: night, workDate: '2026-12-14', tz: TZ });
  assert.equal(ev.late_minutes, 20); // 22:20
  assert.equal(ev.early_minutes, 30); // left 05:30
  assert.equal(ev.worked_minutes, 400); // 430 - 30 break
  assert.equal(ev.status, 'half_day');
});

test('haversine distance and geofence decision', () => {
  const geo = require('../server/geo');
  assert.equal(geo.distanceM(21.17024, 72.831062, 21.17024, 72.831062), 0);
  const d = geo.distanceM(21.17024, 72.831062, 21.17114, 72.831062); // 0.0009° latitude ≈ 100 m
  assert.ok(d >= 99 && d <= 101, String(d));
  const loc = { id: 1, name: 'HQ', latitude: 21.17024, longitude: 72.831062, radius_m: 150 };
  assert.equal(geo.checkGeofence({ lat: 21.17114, lng: 72.831062, accuracy: 20 }, [loc], 100).ok, true);
  assert.equal(geo.checkGeofence({ lat: 21.17204, lng: 72.831062, accuracy: 20 }, [loc], 100).ok, false);
  assert.equal(geo.checkGeofence({ lat: 21.17024, lng: 72.831062, accuracy: 300 }, [loc], 100).ok, false);
  assert.equal(geo.checkGeofence({ lat: 21.17024, lng: 72.831062, accuracy: 5 }, [], 100).ok, false);
  assert.match(geo.readPosition({}).error, /location is needed/);
});

test('reports list every coach: no session, not in yet, absent once the day is over', async () => {
  const { makeSystem } = require('./helpers'); const s = await makeSystem(); const a = await s.addEmployee('C1'); const b = await s.addEmployee('C2'); await s.addEmployee('C3', null, { joining_date: '2026-12-20' });
  const slot = (id, day) => s.db.prepare("INSERT INTO timetable (employee_id, weekday, location_id, start_time, end_time, valid_from, created_at) VALUES (?, ?, ?, '16:30', '18:30', '2026-12-01', 'x')").run(id, day, s.office);
  slot(a.id, 1); slot(b.id, 2); // 14-Dec-2026 is a Monday
  const report = async (type) => (await s.admin.get(`/api/reports/${type}`).expect(200)).body; const states = (r) => r.rows.map((x) => [x.code, x.status]);
  s.at('2026-12-14T06:00:00Z'); let r = await report('daily'); assert.deepEqual(states(r), [['C1', 'waiting'], ['C2', 'no_session']]); assert.deepEqual([r.summary.absent, r.summary.attendance_pct], [0, null]);
  s.at('2026-12-14T13:01:00Z'); r = await report('daily'); assert.deepEqual(states(r), [['C1', 'absent'], ['C2', 'no_session']]); assert.deepEqual([r.summary.absent, r.summary.attendance_pct], [1, 0]);
  assert.deepEqual(states((await s.admin.get(`/api/reports/daily?location_id=${s.office}`).expect(200)).body), [['C1', 'absent']]); assert.equal((await s.admin.get('/api/reports/daily?date=2026-12-16').expect(200)).body.rows.length, 0);
  for (const type of ['weekly', 'hours']) { const rows = (await report(type)).rows; assert.ok(rows.some((x) => x.code === 'C2'), type); }
  await s.admin.get('/api/reports/daily/export?format=pdf').expect(200);
});
