'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeSystem } = require('./helpers');

test('home notices: each new thing shows only to its coach, and goes once it is opened', async () => {
  const s = await makeSystem(); const a = await s.addEmployee('C1', 'coach1'); const b = await s.addEmployee('C2', 'coach2');
  const news = async (c) => (await c.session.get('/api/attendance/me/today').expect(200)).body.news.map((n) => [n.kind, n.url]);
  assert.deepEqual(await news(a), []);
  const o = (await s.admin.post('/api/observations').send({ employee_id: a.id, obs_date: '2026-12-14', place: 'KG Farm', topic: '', went_well: 'SECRET words', to_improve: '' }).expect(201)).body.id;
  const d = (await s.admin.post('/api/duties').send({ employee_id: a.id, title: 'Bring the cones' }).expect(201)).body.id;
  const event = { name: 'Cup', kind: 'tournament', start_date: '2026-12-20', end_date: '2026-12-21', member_ids: [a.id] };
  const e = (await s.admin.post('/api/events').send(event).expect(201)).body.id;
  assert.deepEqual(await news(a), [['observation', `observations?id=${o}`], ['duty', `duties?id=${d}`], ['event', `event?id=${e}`]]); assert.deepEqual(await news(b), []);
  assert.ok(!JSON.stringify((await a.session.get('/api/attendance/me/today')).body.news).includes('SECRET'));
  await b.session.get(`/api/observations/${o}`).expect(404); await b.session.get(`/api/events/${e}/mine`).expect(404); await b.session.get('/api/duties/mine').expect(200); assert.equal((await news(a)).length, 3); // nobody else can take it away
  s.clock.t += 60000; await a.session.get(`/api/observations/${o}`).expect(200); assert.deepEqual((await news(a)).map((n) => n[0]), ['duty', 'event']);
  await a.session.get('/api/duties/mine').expect(200); assert.deepEqual((await news(a)).map((n) => n[0]), ['event']);
  assert.equal((await a.session.get('/api/attendance/me/today')).body.duties.length, 1); // opened, but still to do
  await a.session.get(`/api/events/${e}/mine`).expect(200); assert.deepEqual(await news(a), []);
  await s.admin.put(`/api/events/${e}`).send({ ...event, lead_ids: [a.id] }).expect(200); assert.deepEqual(await news(a), [['event', `event?id=${e}`]]); // now in charge: that is new
  await a.session.get(`/api/events/${e}/mine`).expect(200); assert.deepEqual(await news(a), []);
  s.clock.t += 60000; await s.admin.post(`/api/observations/${o}/comments`).send({ body: 'Well done' }).expect(201); assert.deepEqual((await news(a)).map((n) => n[0]), ['observation']);
});

test('home notices: a locked month shows until the coach opens that month of pay', async () => {
  const s = await makeSystem('2026-12-01T04:00:00Z'); const a = await s.addEmployee('C1', 'coach1'); await s.admin.post('/api/months/2026-11/lock').expect(200);
  const today = async () => (await a.session.get('/api/attendance/me/today').expect(200)).body; const t = await today();
  assert.deepEqual([t.new_lock, t.news.map((n) => n.url)], ['2026-11', ['pay?month=2026-11']]);
  await a.session.get('/api/pay/mine?month=2026-12').expect(200); assert.equal((await today()).news.length, 1);
  await a.session.get('/api/pay/mine?month=2026-11').expect(200); const after = await today(); assert.deepEqual([after.new_lock, after.news], [null, []]);
});
