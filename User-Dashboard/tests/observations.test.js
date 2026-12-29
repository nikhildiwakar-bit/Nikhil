'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeSystem } = require('./helpers');

const phone = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: 'BPk_abc-123', auth: 'xyz_789' } });
async function setUp() { // Mon 14-Dec-2026
  const s = await makeSystem(); const one = await s.addEmployee('C1', 'coach1'); const two = await s.addEmployee('C2', 'coach2');
  const admin = async (username, role) => { await s.admin.post('/api/users').send({ username, display_name: username, role, password: 'temp12345' }).expect(201); const a = s.agent(); await a.post('/api/auth/login').send({ username, password: 'temp12345' }).expect(200); await a.post('/api/auth/password').send({ current_password: 'temp12345', new_password: 'newpass123' }).expect(200); return a; };
  const hitesh = await admin('Hitesh', 'super_admin'); const hr = await admin('Helper', 'hr_admin');
  for (const [w, n] of [[hitesh, 'h'], [one.session, 'a'], [two.session, 'b']]) await w.post('/api/push/subscribe').send(phone(n)).expect(201);
  const obs = (over) => ({ employee_id: one.id, obs_date: '2026-12-14', place: 'KG Farm', topic: 'Throws', went_well: 'SECRET good energy', to_improve: 'More water breaks', ...over });
  const to = () => s.pushed.splice(0).map((p) => [p.endpoint.slice(-1), p.url]);
  return { ...s, one, two, hitesh, hr, obs, to };
}

test('observation: the coach is told, comments, and the observer is told back', async () => {
  const s = await setUp(); const r = (await s.hitesh.post('/api/observations').send(s.obs()).expect(201)).body;
  assert.equal(r.told, 1); assert.ok(!JSON.stringify(s.pushed).includes('SECRET')); assert.deepEqual(s.to(), [['a', `/m/#observations?id=${r.id}`]]);
  const fresh = async () => (await s.one.session.get('/api/attendance/me/today')).body.new_observations.length; const todo = async () => (await s.hitesh.get('/api/dashboard')).body.new_comments;
  assert.equal(await fresh(), 1); assert.equal((await s.one.session.get(`/api/observations/${r.id}`).expect(200)).body.went_well, 'SECRET good energy'); assert.equal(await fresh(), 0);
  s.clock.t += 60000; await s.one.session.post(`/api/observations/${r.id}/comments`).send({ body: 'Thank you, I will plan breaks' }).expect(201);
  assert.deepEqual(s.to(), [['h', `/#/observations?id=${r.id}`]]); assert.deepEqual(await todo(), [r.id]);
  s.clock.t += 60000; const seen = (await s.hitesh.get(`/api/observations/${r.id}`)).body; assert.deepEqual([seen.thread.length, seen.thread[0].coach, seen.can_edit], [1, true, false]); assert.deepEqual(await todo(), []);
  s.clock.t += 60000; await s.hitesh.post(`/api/observations/${r.id}/comments`).send({ body: 'Great' }).expect(201); assert.deepEqual(s.to(), [['a', `/m/#observations?id=${r.id}`]]); assert.equal(await fresh(), 1);
  await s.one.session.post(`/api/observations/${r.id}/comments`).send({ body: '  ' }).expect(400);
  s.pushed.fail = 500; assert.equal((await s.hitesh.post('/api/observations').send(s.obs()).expect(201)).body.told, 0); // saved even if the phone is not reached
});

test('observation: no coach or admin reaches an observation of another coach', async () => {
  const s = await setUp(); const { id } = (await s.hitesh.post('/api/observations').send(s.obs()).expect(201)).body;
  for (const w of [s.two.session, s.hr]) {
    await w.get(`/api/observations/${id}`).expect(404); await w.post(`/api/observations/${id}/comments`).send({ body: 'Hi' }).expect(404); await w.get('/api/observations').expect(403);
    await w.post('/api/observations').send(s.obs()).expect(403); await w.put(`/api/observations/${id}`).send(s.obs()).expect(403); await w.delete(`/api/observations/${id}`).expect(403);
  }
  assert.deepEqual((await s.two.session.get('/api/observations/mine').expect(200)).body, []); assert.equal((await s.one.session.get('/api/observations/mine').expect(200)).body.length, 1);
  await s.one.session.put(`/api/observations/${id}`).send(s.obs()).expect(403); await s.one.session.get('/api/observations').expect(403);
  assert.equal((await s.hr.get('/api/audit?entity=observation')).body.total, 0); assert.ok(!JSON.stringify((await s.admin.get('/api/audit?entity=observation')).body).includes('SECRET'));
});

test('observation: rules for writing, changing and counting', async () => {
  const s = await setUp(); const bad = async (over, f) => assert.ok((await s.hitesh.post('/api/observations').send(s.obs(over)).expect(400)).body.fields[f], f);
  await bad({ player_level: 'expert' }, 'player_level'); const lv = (await s.hitesh.post('/api/observations').send(s.obs({ player_level: 'intermediate' })).expect(201)).body; assert.equal((await s.one.session.get(`/api/observations/${lv.id}`)).body.player_level, 'intermediate'); await s.hitesh.delete(`/api/observations/${lv.id}`).expect(200);
  await bad({ obs_date: '2026-12-15' }, 'obs_date'); await bad({ obs_date: '2025-12-01' }, 'obs_date'); await bad({ went_well: '' }, 'went_well'); await bad({ place: '' }, 'place'); await bad({ employee_id: 999 }, 'employee_id');
  s.db.prepare("UPDATE users SET employee_id = ? WHERE username = 'root'").run((await s.addEmployee('C3')).id); const me = s.db.prepare("SELECT employee_id FROM users WHERE username = 'root'").get().employee_id;
  assert.ok((await s.admin.post('/api/observations').send(s.obs({ employee_id: me })).expect(400)).body.fields.employee_id);
  const { id } = (await s.hitesh.post('/api/observations').send(s.obs()).expect(201)).body;
  await s.admin.put(`/api/observations/${id}`).send(s.obs()).expect(403); await s.hitesh.put(`/api/observations/${id}`).send(s.obs({ employee_id: s.two.id })).expect(400); await s.hitesh.put(`/api/observations/${id}`).send(s.obs({ place: 'Umra' })).expect(200);
  await s.one.session.post(`/api/observations/${id}/comments`).send({ body: 'Ok' }).expect(201); await s.hitesh.put(`/api/observations/${id}`).send(s.obs()).expect(409); await s.hitesh.delete(`/api/observations/${id}`).expect(409);
  const second = (await s.admin.post('/api/observations').send(s.obs({ employee_id: s.two.id, obs_date: '2026-12-10' })).expect(201)).body.id;
  assert.deepEqual((await s.hitesh.get('/api/observations')).body.observations.map((o) => [o.coach_name, o.observer_name, o.place, o.mine]), [['Person C1', 'Hitesh', 'Umra', true], ['Person C2', 'Root Admin', 'KG Farm', false]]);
  await s.admin.delete(`/api/observations/${second}`).expect(200); await s.two.session.get(`/api/observations/${second}`).expect(404);
});

test('the observation form gets each coach\'s own grounds only', async () => {
  const s = await setUp(); const loc = (name, n) => Number(s.db.prepare("INSERT INTO locations (name, latitude, longitude, radius_m, created_at) VALUES (?, ?, 72.7, 15, 'x')").run(name, 21 + n).lastInsertRowid);
  const [a, b, c] = [loc('School A', 0.1), loc('School B', 0.2), loc('School C', 0.3)]; const add = s.db.prepare("INSERT INTO timetable (employee_id, weekday, location_id, start_time, end_time, valid_from, valid_to, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'x')");
  add.run(s.one.id, 1, b, '09:00', '10:00', '2026-12-01', null); add.run(s.one.id, 2, a, '09:00', '10:00', '2026-12-01', null); add.run(s.one.id, 3, a, '09:00', '10:00', '2026-12-01', null); add.run(s.one.id, 4, c, '09:00', '10:00', '2026-11-01', '2026-11-30'); add.run(s.two.id, 1, c, '09:00', '10:00', '2026-12-01', null);
  const of = async () => Object.fromEntries((await s.hitesh.get('/api/observations').expect(200)).body.coaches.map((x) => [x.id, x.places]));
  const p = await of(); assert.deepEqual([p[s.one.id], p[s.two.id]], [['School A', 'School B'], ['School C']]);
});
