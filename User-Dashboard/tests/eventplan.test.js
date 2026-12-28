'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeSystem } = require('./helpers');
const { runEventReminders } = require('../server/services/eventplan');

const phone = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: 'BPk_abc-123', auth: 'xyz_789' } });
async function setUp() { // Mon 14-Dec-2026 08:30
  const s = await makeSystem(); const one = await s.addEmployee('C1', 'coach1'); const two = await s.addEmployee('C2', 'coach2');
  const admin = async (username, role) => { await s.admin.post('/api/users').send({ username, display_name: username, role, password: 'temp12345' }).expect(201); const a = s.agent(); await a.post('/api/auth/login').send({ username, password: 'temp12345' }).expect(200); await a.post('/api/auth/password').send({ current_password: 'temp12345', new_password: 'newpass123' }).expect(200); return a; };
  const hitesh = await admin('Hitesh', 'super_admin'); const swati = await admin('Swati', 'super_admin'); const hr = await admin('Helper', 'hr_admin');
  const uid = (n) => s.db.prepare('SELECT id FROM users WHERE display_name = ?').get(n).id;
  await hitesh.post('/api/push/subscribe').send(phone('h')).expect(201);
  const id = (await hitesh.post('/api/events').send({ name: 'Y Ultimate', kind: 'tournament', venue: 'Pune', start_date: '2026-12-20', end_date: '2026-12-22', member_ids: [one.id] }).expect(201)).body.id;
  const u = `/api/events/${id}`; await hitesh.put(`${u}/manager`).send({ manager_id: uid('Hitesh'), remind_days: 7 }).expect(200);
  const plan = async (w = hitesh) => (await w.get(`${u}/plan`).expect(200)).body;
  return { ...s, one, two, hitesh, swati, hr, uid, id, u, plan };
}
const APPROVED = { planned: '60000', approved: true, approved_amount: '50000', approved_by: 'Sir', approved_on: '2026-12-14', sheet_url: 'https://docs.google.com/spreadsheets/d/abc' };

test('event money: approval, expenses, half and full money back, and the budget sum', async () => {
  const s = await setUp(); const { hitesh, u, plan } = s;
  const bad = async (body, f) => assert.ok((await hitesh.put(`${u}/budget`).send({ ...APPROVED, ...body }).expect(400)).body.fields[f], f);
  await bad({ approved_amount: '' }, 'approved_amount'); await bad({ approved_by: '' }, 'approved_by'); await bad({ approved_on: '2026-12-15' }, 'approved_on'); await bad({ sheet_url: 'javascript:alert(1)' }, 'sheet_url'); await bad({ planned: '-5' }, 'planned'); await bad({ planned: '0' }, 'planned');
  await hitesh.put(`${u}/budget`).send(APPROVED).expect(200);
  for (const [title, amount] of [['Train', '30000'], ['Hotel', 25000.5]]) await hitesh.post(`${u}/expenses`).send({ title, category: 'travel', amount, spent_on: '2026-12-14' }).expect(201);
  await hitesh.post(`${u}/expenses`).send({ title: 'X y', category: 'travel', amount: '5', spent_on: '2026-12-15' }).expect(400);
  let m = (await plan()).money; assert.deepEqual([m.approved_paise, m.spent_paise, m.used_paise, m.left_paise], [5000000, 5500050, 5500050, -500050]);
  await hitesh.post(`${u}/returns`).send({ person: `coach:${s.two.id}`, amount: '100', due_date: '2026-12-30' }).expect(400); // not in this event
  await hitesh.post(`${u}/returns`).send({ person: `coach:${s.one.id}`, amount: '10000.01', due_date: '2026-12-16', note: 'Ticket' }).expect(201);
  await hitesh.post(`${u}/returns`).send({ person: 'other', other_name: 'A Parent', amount: '2000', due_date: '2026-12-30' }).expect(201);
  let p = await plan(); const [r, o] = p.returns; assert.deepEqual([r.person_name, r.state, p.money.to_come_paise], ['Person C1', 'due', 1200001]);
  const pay = (id, body) => hitesh.post(`${u}/returns/${id}/payments`).send({ paid_on: '2026-12-14', ...body });
  await pay(r.id, { how: 'half' }).expect(201); await pay(r.id, { how: 'half' }).expect(409); p = await plan();
  assert.deepEqual([p.returns[0].received_paise, p.returns[0].state, p.money.used_paise, p.money.left_paise], [500001, 'part', 5000049, -49]);
  await pay(r.id, { how: 'full' }).expect(201); await pay(r.id, { how: 'full' }).expect(409); await pay(o.id, { how: 'other', amount: '2001' }).expect(400); await pay(o.id, { how: 'other', amount: '500' }).expect(201);
  p = await plan(); assert.deepEqual([p.money.received_paise, p.money.to_come_paise, p.money.left_paise], [1050001, 150000, 549951]); assert.equal(p.returns[0].state, 'done');
  await hitesh.delete(`${u}/returns/${o.id}`).expect(409); await hitesh.put(`${u}/returns/${o.id}`).send({ amount: '400', due_date: '2026-12-30' }).expect(400);
  await hitesh.delete(`${u}/returns/${o.id}/payments/${p.returns[1].payments[0].id}`).expect(200); await hitesh.delete(`${u}/returns/${o.id}`).expect(200);
  await hitesh.put(`${u}/budget`).send({ planned: '60000', approved: false, approved_amount: '50000' }).expect(200); assert.equal((await plan()).money.approved_paise, null);
});

test('event money is for Super Admins only, and a coach sees only their own side', async () => {
  const s = await setUp(); const { hitesh, u } = s; await hitesh.put(`${u}/budget`).send(APPROVED).expect(200); await hitesh.post(`${u}/returns`).send({ person: 'other', other_name: 'SECRETNAME', amount: '777', due_date: '2026-12-30' }).expect(201);
  const rid = (await s.plan()).returns[0].id;
  for (const w of [s.hr, s.one.session, s.two.session]) {
    await w.put(`${u}/budget`).send(APPROVED).expect(403); await w.put(`${u}/manager`).send({}).expect(403); await w.post(`${u}/expenses`).send({}).expect(403); await w.post(`${u}/returns`).send({}).expect(403); await w.post(`${u}/returns/${rid}/payments`).send({}).expect(403); await w.delete(`${u}/returns/${rid}`).expect(403); await w.post(`${u}/close`).expect(403); await w.delete(`${u}/close`).expect(403);
  }
  const seen = JSON.stringify([await s.plan(s.hr), (await s.hr.get('/api/events')).body, (await s.hr.get('/api/dashboard')).body, (await s.hr.get('/api/audit?limit=200')).body, (await s.one.session.get('/api/events')).body, (await s.one.session.get(`${u}/mine`).expect(200)).body]);
  for (const x of ['SECRETNAME', 'paise', '5000000', 'Sir', 'docs.google']) assert.ok(!seen.includes(x), x);
  for (const w of [s.one.session, s.two.session]) { await w.get(`${u}/plan`).expect(403); await w.post(`${u}/players`).send({ names: 'Someone' }).expect(403); await w.delete(u).expect(403); }
  await s.two.session.get(`${u}/mine`).expect(404); await s.two.session.put(`${u}/mine`).send({ going: true }).expect(404);
});

test('coaches answer and fill their checklist; players are final and signed', async () => {
  const s = await setUp(); const { hitesh, u, plan } = s; const me = s.one.session;
  const fill = async () => (await me.get('/api/attendance/me/today')).body.events_to_fill.length; assert.equal(await fill(), 1);
  const items = (await me.get(`${u}/mine`)).body.items; assert.ok(items.length > 2); const all = items.map((i) => i.id);
  await me.put(`${u}/mine`).send({ note: 'x' }).expect(400); await me.put(`${u}/mine`).send({ going: true, done: [99999] }).expect(409);
  assert.equal((await me.put(`${u}/mine`).send({ going: true, note: 'By train', done: all.slice(1) }).expect(200)).body.filled, false); assert.equal(await fill(), 1);
  assert.equal((await me.put(`${u}/mine`).send({ going: true, note: 'By train', done: all }).expect(200)).body.filled, true); assert.equal(await fill(), 0);
  let c = (await plan()).coaches[0]; assert.deepEqual([c.going, c.note, c.filled], [true, 'By train', true]);
  await hitesh.put(`${u}/coaches/${s.one.id}`).send({ going: false, note: 'Unwell' }).expect(200); assert.equal((await me.get(`${u}/mine`)).body.going, false); await hitesh.put(`${u}/coaches/${s.two.id}`).send({ going: true }).expect(404);
  const stud = async (w, name) => { const r = await w.post('/api/students').send({ full_name: name, gender: 'male' }); assert.ok(r.status < 300, JSON.stringify(r.body)); return s.db.prepare('SELECT id FROM students WHERE full_name = ?').get(name).id; };
  const mineId = await stud(me, 'Aarav One'); const otherId = await stud(s.two.session, 'Kabir Two');
  assert.deepEqual((await hitesh.post(`${u}/players`).send({ student_ids: [mineId, otherId], names: 'Guest  Player\nguest player\n' }).expect(201)).body, { added: 3, skipped: 1 });
  assert.equal((await hitesh.post(`${u}/players`).send({ student_ids: [mineId], names: 'Guest Player' }).expect(201)).body.added, 0); await hitesh.post(`${u}/players`).send({ student_ids: [9999] }).expect(400);
  await hitesh.put(`${u}/players-final`).send({ final: true }).expect(409); const players = (await plan()).players;
  await hitesh.put(`${u}/players/${players[0].id}`).send({ signed: true }).expect(409);
  for (const p of players) await hitesh.put(`${u}/players/${p.id}`).send({ status: p.full_name === 'Guest Player' ? 'not_going' : 'going' }).expect(200);
  await hitesh.put(`${u}/players-final`).send({ final: true }).expect(200); await hitesh.post(`${u}/players`).send({ names: 'Late One' }).expect(409); await hitesh.put(`${u}/players/${players[0].id}`).send({ status: 'not_going' }).expect(409);
  await hitesh.put(`${u}/players/${players[0].id}`).send({ signed: true }).expect(200); const now = await plan(); assert.equal(now.players_going, 2); assert.ok(now.players.some((x) => x.signed_on)); assert.ok(!now.steps.some((x) => /signature/i.test(x.label))); // optional
  const m = (await me.get(`${u}/mine`)).body; assert.deepEqual([m.players_going, m.my_players], [2, ['Aarav One']]); assert.ok(!JSON.stringify(m).includes('Kabir'));
  const adm = now.checklist.find((x) => x.side === 'admin'); await hitesh.put(`${u}/checklist/${adm.id}`).send({ done: true }).expect(200); await hitesh.put(`${u}/checklist/${all[0]}`).send({ done: true }).expect(409);
  await hitesh.post(`${u}/checklist`).send({ side: 'admin', title: adm.title }).expect(400); await hitesh.post(`${u}/checklist`).send({ side: 'coach', title: 'Whistle' }).expect(201); await hitesh.delete(`${u}/checklist/${adm.id}`).expect(200);
});

test('an event closes only after its last day, with all money back, by two people', async () => {
  const s = await setUp(); const { hitesh, swati, u, plan } = s;
  await hitesh.post(`${u}/close`).expect(409); s.at('2026-12-22T06:00:00Z');
  await hitesh.post(`${u}/returns`).send({ person: 'other', other_name: 'A Parent', amount: '200', due_date: '2026-12-21' }).expect(201); await hitesh.post(`${u}/close`).expect(409);
  assert.deepEqual((await hitesh.get('/api/dashboard')).body.event_todo, { overdue: [s.id], approve: [], budget: [], confirm: [], checklist: [] });
  await hitesh.post(`${u}/returns/${(await plan()).returns[0].id}/payments`).send({ how: 'full', paid_on: '2026-12-22' }).expect(201);
  assert.equal((await hitesh.post(`${u}/close`).expect(200)).body.closed, false); await hitesh.post(`${u}/close`).expect(409); assert.deepEqual((await swati.get('/api/dashboard')).body.event_todo.approve, [s.id]);
  await hitesh.post(`${u}/checklist`).send({ side: 'admin', title: 'Late change' }).expect(201); assert.equal((await plan()).closing.first, null); // a change clears the approval
  assert.equal((await swati.post(`${u}/close`).expect(200)).body.closed, false); await s.admin.post(`${u}/close`).expect(409); assert.equal((await hitesh.post(`${u}/close`).expect(200)).body.closed, true);
  await hitesh.put(`${u}/budget`).send(APPROVED).expect(409); await s.one.session.put(`${u}/mine`).send({ going: true }).expect(409); await hitesh.delete(u).expect(409); await hitesh.put(u).send({}).expect(409);
  s.at('2027-01-20T06:00:00Z'); assert.equal(await runEventReminders(s.app.ctx), 0);
  await swati.delete(`${u}/close`).expect(200); assert.equal((await plan()).closed, false); await hitesh.delete(u).expect(409); // money recorded
});

test('event reminder: once every 7 days to the person in charge while the event is open', async () => {
  const s = await setUp(); const { hitesh, u } = s; const run = () => runEventReminders(s.app.ctx);
  await hitesh.post(`${u}/returns`).send({ person: 'other', other_name: 'SECRETNAME', amount: '12000', due_date: '2026-12-25' }).expect(201);
  assert.equal(await run(), 0); s.at('2026-12-21T04:00:00Z'); assert.equal(await run(), 0); // 09:30
  s.at('2026-12-21T04:30:00Z'); s.pushed.fail = 500; assert.equal(await run(), 0); s.pushed.fail = 0; assert.equal(await run(), 1); assert.equal(await run(), 0);
  const [m] = s.pushed.splice(0); assert.deepEqual([m.endpoint.slice(-1), m.url, m.title], ['h', `/#/events/${s.id}`, 'Y Ultimate is still open']); assert.match(m.body, /₹12,000 to take back from 1 person, next by 25-Dec-2026/); assert.ok(!m.body.includes('SECRETNAME'));
  s.at('2026-12-27T06:00:00Z'); assert.equal(await run(), 0); s.at('2026-12-28T06:00:00Z'); assert.equal(await run(), 1); assert.match(s.pushed.pop().body, /1 past the deadline/);
  await hitesh.put(`${u}/manager`).send({ manager_id: s.uid('Hitesh'), remind_days: 15 }).expect(200); s.at('2027-01-11T06:00:00Z'); assert.equal(await run(), 0); s.at('2027-01-12T06:00:00Z'); assert.equal(await run(), 1);
  await hitesh.put(`${u}/manager`).send({ manager_id: s.uid('Helper'), remind_days: 7 }).expect(400); await hitesh.put(`${u}/manager`).send({ manager_id: s.uid('Hitesh'), remind_days: 8 }).expect(400);
  const next = (await hitesh.post('/api/events').send({ name: 'Next', kind: 'camp', start_date: '2027-02-01', end_date: '2027-02-01', member_ids: [s.one.id] }).expect(201)).body.id;
  assert.equal((await hitesh.get(`/api/events/${next}/plan`)).body.manager_name, 'Hitesh'); await hitesh.delete(`/api/events/${next}`).expect(200); await hitesh.get(`/api/events/${next}`).expect(404);
});

test('money is taken back from several players at once; the list shows who took part', async () => {
  const s = await setUp(); const { hitesh, hr, u, plan } = s; await hitesh.post(`${u}/players`).send({ names: 'Aarav\nDiya\nKabir' }).expect(201);
  const [a, d, k] = (await plan()).players; const body = { amount: '500', due_date: '2026-12-30' }; const add = (x, code) => hitesh.post(`${u}/returns`).send({ ...body, ...x }).expect(code);
  await add({ people: [] }, 400); await add({ people: [`player:${a.id}`, 'player:999'] }, 400); assert.equal((await plan()).returns.length, 0); // all or nothing
  assert.equal((await add({ people: [`player:${a.id}`, `player:${d.id}`, `player:${a.id}`, `coach:${s.one.id}`] }, 201)).body.added, 3);
  let p = await plan(); assert.deepEqual(p.returns.map((r) => [r.person_name, r.person_kind, r.left_paise]), [['Aarav', 'player', 50000], ['Diya', 'player', 50000], ['Person C1', 'coach', 50000]]);
  await hitesh.post(`${u}/returns/${p.returns[0].id}/payments`).send({ how: 'full', paid_on: '2026-12-14' }).expect(201); p = await plan();
  assert.deepEqual(p.players.map((x) => [x.return_count, x.return_left_paise]), [[1, 0], [1, 50000], [0, 0]]); assert.ok(!JSON.stringify((await plan(hr)).players).includes('return_'));
  const put = (x, b, code) => hitesh.put(`${u}/players/${x.id}`).send(b).expect(code); await put(a, { played: true }, 409); await hitesh.post(`${u}/players-played`).expect(409);
  s.at('2026-12-20T06:00:00Z'); await hitesh.post(`${u}/players-played`).expect(409); await put(a, { status: 'going' }, 200); await put(d, { played: true }, 200); await put(k, { status: 'not_going' }, 200);
  assert.equal((await hitesh.post(`${u}/players-played`).expect(200)).body.players, 2); const took = async () => (await plan()).players.map((x) => [x.status, x.played]); assert.deepEqual(await took(), [['going', true], ['going', true], ['not_going', false]]);
  await put(a, { played: false }, 200); await hitesh.put(`${u}/players-final`).send({ final: true }).expect(200); await put(k, { played: true }, 409); await put(a, { signed: true }, 200); assert.deepEqual(await took(), [['going', false], ['going', true], ['not_going', false]]);
  await s.one.session.post(`${u}/players-played`).expect(403);
});
