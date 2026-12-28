'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeSystem } = require('./helpers');
const { runSocialReminder } = require('../server/services/social');

const post = (over) => ({ title: 'Practice story', platform: 'instagram', format: 'story', status: 'posted', ...over });
// Hitesh looks after social media: Thursday 10:00. Starts Mon 14-Dec-2026.
async function setUp() {
  const s = await makeSystem('2026-12-14T03:00:00Z'); s.db.prepare("UPDATE social_plan SET created_at = '2026-12-14T03:00:00Z'").run();
  const user_id = (await s.admin.post('/api/users').send({ username: 'hitesh', display_name: 'Hitesh', role: 'super_admin', password: 'temp12345' }).expect(201)).body.id;
  const h = s.agent(); await h.post('/api/auth/login').send({ username: 'hitesh', password: 'temp12345' }).expect(200); await h.post('/api/auth/password').send({ current_password: 'temp12345', new_password: 'newpass123' }).expect(200);
  const uid = user_id || s.db.prepare("SELECT id FROM users WHERE username = 'hitesh'").get().id;
  await s.admin.put('/api/social/plan').send({ user_id: uid, weekday: 4, time: '10:00' }).expect(200);
  await h.post('/api/push/subscribe').send({ endpoint: 'https://fcm.googleapis.com/fcm/send/h', keys: { p256dh: 'BPk_abc-123', auth: 'xyz_789' } }).expect(201);
  const ist = (date, t) => s.at(new Date(`${date}T${t}:00+05:30`).toISOString());
  const pass = async (date, t) => { ist(date, t); s.pushed.length = 0; await runSocialReminder(s.app.ctx); return s.pushed.map((p) => p.title); };
  return { ...s, h, uid, ist, pass };
}

test('social reminder: once a week to the chosen person, on the day and time', async () => {
  const s = await setUp(); const NONE = 'Post something on social media this week';
  assert.deepEqual(await s.pass('2026-12-16', '12:00'), []); assert.deepEqual(await s.pass('2026-12-17', '09:59'), []);
  assert.deepEqual(await s.pass('2026-12-17', '10:00'), [NONE]); assert.equal(s.pushed[0].url, '/#/social');
  for (const [d, t] of [['2026-12-17', '10:01'], ['2026-12-19', '12:00'], ['2026-12-21', '10:00']]) assert.deepEqual(await s.pass(d, t), []);
  await s.h.post('/api/social').send(post({ post_date: '2026-12-21' })).expect(201);
  assert.deepEqual(await s.pass('2026-12-24', '10:00'), ['One more social media post this week?']);
  s.ist('2026-12-29', '10:00'); for (const d of ['2026-12-28', '2026-12-29']) await s.h.post('/api/social').send(post({ post_date: d })).expect(201);
  assert.deepEqual(await s.pass('2026-12-31', '10:00'), []); // two are done
  s.pushed.fail = 500; assert.deepEqual(await s.pass('2027-01-07', '10:00'), []); s.pushed.fail = 0; // not reached: later that week, not at night
  assert.deepEqual(await s.pass('2027-01-07', '23:00'), []); assert.deepEqual(await s.pass('2027-01-08', '07:00'), []); assert.deepEqual(await s.pass('2027-01-08', '08:00'), [NONE]);
});

test('social tracker: a week that is over can be read but not filled in or changed, by anyone', async () => {
  const s = await setUp(); const { id } = (await s.h.post('/api/social').send(post({ post_date: '2026-12-14' })).expect(201)).body;
  const plan = (await s.h.post('/api/social').send(post({ status: 'planned', post_date: '2026-12-18' })).expect(201)).body.id;
  await s.h.put(`/api/social/${id}`).send(post({ post_date: '2026-12-14', likes: 5 })).expect(200);
  s.ist('2026-12-20', '23:00'); await s.h.put(`/api/social/${id}`).send(post({ post_date: '2026-12-14', likes: 6 })).expect(200); // Sunday still counts
  s.ist('2026-12-28', '09:00');
  for (const w of [s.h, s.admin]) {
    await w.put(`/api/social/${id}`).send(post({ post_date: '2026-12-28' })).expect(409); await w.delete(`/api/social/${id}`).expect(409);
    assert.ok((await w.post('/api/social').send(post({ post_date: '2026-12-22' })).expect(400)).body.fields.post_date);
    assert.ok((await w.put(`/api/social/${plan}`).send(post({ post_date: '2026-12-18' })).expect(400)).body.fields.post_date);
  }
  await s.h.put(`/api/social/${plan}`).send(post({ post_date: '2026-12-28' })).expect(200);
  const w = (await s.h.get('/api/social/weeks').expect(200)).body; assert.deepEqual(w.weeks.map((x) => [x.from, x.state, x.count]), [['2026-12-28', 'done', 1], ['2026-12-21', 'missed', 0], ['2026-12-14', 'done', 1]]);
  const row = (await s.h.get('/api/social')).body.find((p) => p.id === id); assert.deepEqual([row.locked, row.added_by, row.likes], [true, 'Hitesh', 6]);
});

test('social reminder settings: Super Admin only; coaches see nothing', async () => {
  const s = await setUp(); const c = await s.addEmployee('C1', 'coach1');
  await c.session.get('/api/social/weeks').expect(403); await c.session.put('/api/social/plan').send({ user_id: s.uid, weekday: 1, time: '10:00' }).expect(403);
  const coach = s.db.prepare("SELECT id FROM users WHERE username = 'coach1'").get().id;
  for (const bad of [{ user_id: coach }, { weekday: 8 }, { time: '07:30' }, { time: '25:00' }]) await s.admin.put('/api/social/plan').send({ user_id: s.uid, weekday: 1, time: '10:00', ...bad }).expect(400);
});
