'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeSystem } = require('./helpers');

test('calendar: admins see everything, a coach only their own, leap-day birthdays, bad months', async () => {
  const s = await makeSystem();
  const a = await s.addEmployee('C1', 'coach1'); const b = await s.addEmployee('C2', 'coach2');
  const add = (c, full_name, birth_date) => c.session.post('/api/students').send({ full_name, gender: 'male', birth_date }).expect(201);
  await add(a, 'Leap Test', '2016-02-29'); await add(b, 'Other Test', '2015-02-10'); await add(a, 'Undated Test', '');
  await s.admin.post('/api/events').send({ name: 'Winter Cup', kind: 'tournament', venue: 'Pune', start_date: '2027-01-30', end_date: '2027-02-02', member_ids: [a.id] }).expect(201);
  const type = (await a.session.get('/api/leave-types').expect(200)).body[0].id;
  await b.session.post('/api/leave/requests').send({ leave_type_id: type, from_date: '2027-02-08', to_date: '2027-02-09', reason: 'Family' });
  s.db.prepare("INSERT OR IGNORE INTO leave_requests (id, employee_id, leave_type_id, from_date, to_date, days, reason, status, created_at) VALUES (900, ?, ?, '2027-02-11', '2027-02-11', 1, 'x', 'rejected', 'x')").run(b.id, type);
  s.db.prepare("INSERT INTO leave_requests (employee_id, leave_type_id, from_date, to_date, days, reason, status, created_at) VALUES (?, ?, '2027-02-15', '2027-02-16', 2, 'x', 'approved', 'x')").run(b.id, type);
  await s.admin.post('/api/social').send({ title: 'Cup photos', platform: 'instagram', format: 'photo', status: 'planned', post_date: '2027-02-03' }).expect(201);
  const get = async (c, q) => (await c.get(`/api/calendar?${q}`).expect(200)).body.items.map((i) => `${i.type}:${i.title}:${i.from}`);
  const all = await get(s.admin, 'scope=all&month=2027-02');
  for (const x of ['event:Winter Cup:2027-01-30', 'birthday:Leap Test’s birthday:2027-02-28', 'birthday:Other Test’s birthday:2027-02-10', 'leave:Person C2 on leave:2027-02-15', 'post:Cup photos:2027-02-03']) assert.ok(all.includes(x), x);
  assert.ok(!all.some((x) => x.includes('2027-02-11')));
  assert.deepEqual(await get(a.session, 'month=2027-02'), ['event:Winter Cup:2027-01-30', 'birthday:Leap Test’s birthday:2027-02-28']);
  assert.deepEqual(await get(a.session, 'month=2028-02'), ['birthday:Leap Test’s birthday:2028-02-29']);
  assert.ok(!(await get(b.session, 'month=2027-02')).some((x) => /Winter|Leap|Cup/.test(x)));
  await a.session.get('/api/calendar?scope=all&month=2027-02').expect(403);
  await a.session.get('/api/calendar?month=2027-13').expect(400);
  await s.admin.get('/api/calendar?month=2027-02').expect(409); // not a coach
  await s.agent().get('/api/calendar').expect(401);
});
