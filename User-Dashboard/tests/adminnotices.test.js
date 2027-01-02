'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeSystem, HERE } = require('./helpers');
const { runSocialReminder } = require('../server/services/social');

async function setUp() {
  const s = await makeSystem(); const a = await s.addEmployee('C1', 'coach1'); // 08:30, before the 09:00 shift
  const list = async (q = '') => (await s.admin.get(`/api/notifications${q}`).expect(200)).body;
  const say = (reason) => a.session.post('/api/attendance/absence').send({ reason }).expect(201);
  return { ...s, a, list, say };
}

test('an absence is saved for the admin with its reason, without any phone, until read and after', async () => {
  const s = await setUp(); await s.say('High fever'); assert.equal(s.pushed.length, 0);
  let l = await s.list(); assert.equal(l.unread, 1); assert.equal(l.rows[0].title, 'Person C1 cannot come today'); assert.match(l.rows[0].body, /^Reason: High fever\. Session /); assert.match(l.rows[0].url, /^\/attendance\?.*status=cannot$/);
  assert.equal((await s.admin.put(`/api/notifications/${l.rows[0].id}/read`).expect(200)).body.unread, 0);
  assert.equal((await s.list('?state=new')).rows.length, 0); l = await s.list('?q=fever&type=absence'); assert.equal(l.total, 1); assert.equal((await s.list('?type=event')).total, 0); assert.equal((await s.list('?q=%25')).total, 0);
});

test('coaches cannot read admin notifications, and an admin sees only their own', async () => {
  const s = await setUp(); await s.say('High fever'); await s.a.session.get('/api/notifications').expect(403); await s.a.session.put('/api/notifications/read').expect(403);
  const root = s.db.prepare("SELECT id FROM users WHERE username = 'root'").get().id; const coach = s.db.prepare("SELECT id FROM users WHERE username = 'coach1'").get().id;
  const other = Number(s.db.prepare("INSERT INTO admin_notices (user_id, kind, title, body, created_at) VALUES (?, 'x', 't', 'b', 'x')").run(coach).lastInsertRowid);
  await s.admin.put(`/api/notifications/${other}/read`).expect(200); await s.admin.put('/api/notifications/read').expect(200);
  assert.equal(s.db.prepare('SELECT seen_at FROM admin_notices WHERE id = ?').get(other).seen_at, null); assert.equal((await s.list()).total, 1); assert.ok(root);
});

test('taken back, by hand or by checking in: shown again as news, kept in history; gone with a deleted day', async () => {
  const s = await setUp(); await s.say('High fever'); await s.admin.put('/api/notifications/read').expect(200);
  await s.a.session.delete('/api/attendance/absence').expect(200); let l = await s.list(); assert.equal(l.unread, 1); assert.match(l.rows[0].title, /can come after all/); assert.match(l.rows[0].body, /High fever.*Taken back/); assert.equal(l.rows[0].url, null);
  await s.say('Bus late'); await s.a.session.post('/api/attendance/check-in').send(HERE).expect(201); l = await s.list(); assert.equal(l.total, 2); assert.ok(l.rows.every((r) => /after all/.test(r.title)));
  await s.admin.delete(`/api/attendance/day/${s.a.id}/2026-12-14`).send({ reason: 'Wrong entry' }).expect(200); assert.equal((await s.list()).total, 0);
});

test('a comment is read once the observation is opened; a repeated reminder is saved once', async () => {
  const s = await setUp(); const o = (await s.admin.post('/api/observations').send({ employee_id: s.a.id, obs_date: '2026-12-14', place: 'Head Office', went_well: 'Good energy' }).expect(201)).body.id;
  await s.a.session.post(`/api/observations/${o}/comments`).send({ body: 'Thank you' }).expect(201); assert.equal((await s.list()).unread, 1);
  await s.admin.get(`/api/observations/${o}`).expect(200); assert.equal((await s.list()).unread, 0);
  await s.admin.delete(`/api/observations/${o}`).expect(200); assert.equal((await s.list()).rows[0].url, null);
  const root = s.db.prepare("SELECT id FROM users WHERE username = 'root'").get().id; await s.admin.put('/api/social/plan').send({ user_id: root, weekday: 1, time: '08:00', active: true }).expect(200);
  for (let i = 0; i < 3; i += 1) await runSocialReminder(s.app.ctx); // never reaches a phone, so it is tried again
  assert.equal((await s.list('?type=social')).total, 1);
});
