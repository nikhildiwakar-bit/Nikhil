'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeSystem, HERE } = require('./helpers');
const { runBudgetNotices } = require('../server/services/eventplan');

const phone = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: 'BPk_abc-123', auth: 'xyz_789' } });
async function setUp() { // Mon 02-Nov-2026
  const s = await makeSystem('2026-11-02T03:00:00Z'); const one = await s.addEmployee('C1', 'coach1'); const two = await s.addEmployee('C2', 'coach2');
  await s.admin.post('/api/users').send({ username: 'helper', display_name: 'Helper', role: 'hr_admin', password: 'temp12345' }).expect(201);
  const hr = s.agent(); await hr.post('/api/auth/login').send({ username: 'helper', password: 'temp12345' }).expect(200); await hr.post('/api/auth/password').send({ current_password: 'temp12345', new_password: 'newpass123' }).expect(200);
  for (const [w, n] of [[one.session, 'a'], [two.session, 'b'], [s.admin, 'r']]) await w.post('/api/push/subscribe').send(phone(n)).expect(201);
  // External duty: paid from check-in to check-out, so the sums are easy to follow.
  const work = async (w, day, hrs, place = 'KG Farm') => { s.at(`${day}T04:00:00Z`); await w.post('/api/attendance/check-in').send({ ...HERE, mode: 'external', place }).expect(201); s.at(`${day}T${String(4 + hrs).padStart(2, '0')}:00:00Z`); await w.post('/api/attendance/check-out').send(HERE).expect(200); };
  const rate = (id, r) => s.admin.put(`/api/pay/${id}/rate`).send({ rate: r, valid_from: '2026-01-01' }).expect(200);
  const to = () => s.pushed.splice(0).map((p) => [p.endpoint.slice(-1), p.title, p.url]);
  return { ...s, one, two, hr, work, rate, to };
}

test('coach report: pay, averages, days, children, and salary processed or pending', async () => {
  const s = await setUp(); await s.rate(s.one.id, 300); const get = async (p, id = s.one.id) => (await s.admin.get(`/api/coach-reports/${id}?period=${p}`).expect(200)).body.coach;
  await s.work(s.one.session, '2026-11-02', 2); await s.work(s.one.session, '2026-11-03', 2, 'Umra'); await s.work(s.one.session, '2026-12-01', 4); s.at('2026-12-03T03:00:00Z');
  for (const name of ['Aarav', 'Diya']) await s.one.session.post('/api/students').send({ full_name: name, gender: 'male' }).expect(201);
  const [a, d] = s.db.prepare('SELECT id FROM students ORDER BY id').all().map((r) => r.id); const mark = s.db.prepare("INSERT INTO student_marks (student_id, mark_date, status, employee_id, marked_at) VALUES (?, ?, ?, ?, 'x')");
  for (const m of [[a, '2026-11-02', 'P'], [d, '2026-11-02', 'P'], [a, '2026-11-03', 'P'], [d, '2026-11-03', 'A']]) mark.run(...m, s.one.id);
  const nov = await get('2026-11'); assert.deepEqual([nov.sessions, nov.amount_paise, nov.session_paise, nov.came, nov.children, nov.children_per_day, nov.salary], [2, 120000, 60000, 2, 2, 1.5, 'pending']);
  assert.deepEqual(nov.places.map((p) => [p.place, p.sessions, p.children]).sort(), [['KG Farm', 1, 2], ['Umra', 1, 1]]);
  assert.deepEqual(nov.days.filter((x) => x.children.length).map((x) => [x.date, x.place, x.children]), [['2026-11-02', 'KG Farm', ['Aarav', 'Diya']], ['2026-11-03', 'Umra', ['Aarav']]]);
  const working = 26 - 5; assert.ok(nov.absent > 10 && nov.absent <= working + 4); // working days without a record
  const y = await get('2026'); assert.deepEqual([y.sessions, y.amount_paise, y.average.months, y.average.amount_paise, y.average.sessions, y.months.map((m) => m.state)], [3, 240000, 1, 120000, 2, ['pending', 'running']]); // December is running, so it is not in the average
  assert.equal((await get('last5')).amount_paise, 240000); assert.equal((await get('2026-12')).average.amount_paise, 120000); assert.equal((await get('2026-12')).absent, 1); // 2 Dec; today is not over
  const p = (id, month) => s.admin.post(`/api/pay/${id}/processed`).send({ month });
  await p(s.one.id, '2026-12').expect(409); await p(s.two.id, '2026-11').expect(409); await p(s.one.id, 'x').expect(400); await p(s.one.id, '2026-11').expect(201); await p(s.one.id, '2026-11').expect(409);
  const done = await get('2026-11'); assert.deepEqual([done.salary, done.months[0].processed_by, done.months[0].processed_paise], ['processed', 'Root Admin', 120000]);
  await s.rate(s.one.id, 600); const changed = (await get('2026-11')).months[0]; assert.deepEqual([changed.amount_paise, changed.processed_paise], [240000, 120000]);
  await s.admin.delete(`/api/pay/${s.one.id}/processed/2026-11`).expect(200); assert.equal((await get('2026-11')).salary, 'pending'); await s.admin.delete(`/api/pay/${s.one.id}/processed/2026-11`).expect(404);
  await s.admin.get('/api/coach-reports?period=2027').expect(400); await s.admin.get('/api/coach-reports?period=abc').expect(400);
});

test('coach report: exports open, and only a Super Admin reaches any of it', async () => {
  const s = await setUp(); await s.rate(s.one.id, 300); await s.work(s.one.session, '2026-11-02', 2);
  await s.admin.post('/api/observations').send({ employee_id: s.one.id, obs_date: '2026-11-02', place: 'KG Farm', went_well: 'Good work' }).expect(201);
  const all = (await s.admin.get('/api/coach-reports').expect(200)).body; assert.deepEqual([all.coaches.length, all.observers.find((o) => o.name === 'Root Admin').count, all.coaches[0].observed], [2, 1, 1]);
  const file = (u) => s.admin.raw.get(u).buffer(true).parse((r, cb) => { const c = []; r.on('data', (x) => c.push(x)); r.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
  for (const u of ['/api/coach-reports/export', `/api/coach-reports/${s.one.id}/export`]) {
    assert.equal((await file(`${u}?format=pdf&period=2026`)).body.subarray(0, 5).toString(), '%PDF-');
    const wb = new (require('exceljs').Workbook)(); await wb.xlsx.load((await file(`${u}?format=xlsx&period=2026`)).body); assert.ok(wb.worksheets.length >= 3); assert.ok(JSON.stringify(wb.worksheets[u.endsWith('s/export') ? 0 : 1].getSheetValues()).includes('600'));
    await s.admin.get(`${u}?format=doc`).expect(400);
  }
  for (const w of [s.hr, s.one.session]) { for (const u of ['/api/coach-reports', '/api/coach-reports/export?format=pdf', `/api/coach-reports/${s.one.id}`, `/api/coach-reports/${s.one.id}/export?format=pdf`]) await w.get(u).expect(403); await w.post(`/api/pay/${s.one.id}/processed`).send({ month: '2026-11' }).expect(403); await w.delete(`/api/pay/${s.one.id}/processed/2026-11`).expect(403); }
});

test('tournaments: main in charge is told, counted, and the result is confirmed', async () => {
  const s = await setUp(); const body = { name: 'Christmas Hat', kind: 'tournament', venue: 'Surat', start_date: '2026-12-25', end_date: '2026-12-25', hosted: true, lead_ids: [s.one.id], member_ids: [s.two.id] };
  const r = (await s.admin.post('/api/events').send(body).expect(201)).body; assert.deepEqual([r.told, r.people], [2, 2]); const u = `/api/events/${r.id}`;
  assert.deepEqual(s.to().sort(), [['a', 'You are in charge of Christmas Hat', `/m/#event?id=${r.id}`], ['b', 'You are on the team for Christmas Hat', `/m/#event?id=${r.id}`]]);
  assert.equal((await s.admin.get(u)).body.members.length, 2); assert.equal((await s.one.session.get(`${u}/mine`)).body.in_charge, true); assert.match((await s.admin.get('/api/calendar?scope=all&month=2026-12')).body.items[0].detail, /in charge: Person C1/);
  await s.admin.put(u).send({ ...body, member_ids: [s.one.id, s.two.id] }).expect(200); assert.deepEqual(s.to(), []); // nothing new to say
  await s.admin.put(u).send({ ...body, lead_ids: [s.two.id], member_ids: [s.one.id, s.two.id] }).expect(200); assert.deepEqual(s.to().map((x) => x.slice(0, 2)), [['b', 'You are in charge of Christmas Hat']]);
  await s.admin.put(u).send({ name: 'Christmas Hat', kind: 'tournament', start_date: '2026-12-25', end_date: '2026-12-25', member_ids: [s.one.id, s.two.id] }).expect(200); const kept = (await s.admin.get(u)).body; assert.deepEqual([kept.hosted, kept.lead_ids], [true, [s.two.id]]);
  await s.admin.put(`${u}/outcome`).send({ outcome: 'held' }).expect(409); s.at('2026-12-26T06:00:00Z'); const rep = async (id) => { const c = (await s.admin.get(`/api/coach-reports/${id}?period=2026-12`)).body.coach; return [c.hosted, c.in_charge, c.held, c.events[0].state]; };
  assert.deepEqual(await rep(s.two.id), [1, 1, 0, 'unsaid']); await s.admin.put(`${u}/outcome`).send({ outcome: 'held' }).expect(200); assert.deepEqual(await rep(s.two.id), [1, 1, 1, 'held']); assert.deepEqual(await rep(s.one.id), [1, 0, 1, 'held']);
  await s.admin.put(`${u}/outcome`).send({ outcome: 'cancelled' }).expect(200); assert.deepEqual(await rep(s.two.id), [0, 0, 0, 'cancelled']);
});

test('a cancelled event leaves the phone; a new event takes over the last checklist', async () => {
  const s = await setUp(); const ev = (name) => s.admin.post('/api/events').send({ name, kind: 'tournament', start_date: '2026-11-03', end_date: '2026-11-04', hosted: true, member_ids: [s.one.id] }).expect(201);
  const id = (await ev('One')).body.id; const list = async (x) => (await s.admin.get(`/api/events/${x}/plan`)).body.checklist.map((c) => c.title); for (const t of ['Transport informed', 'Food vendor informed']) assert.ok((await list(id)).includes(t));
  const phoneSees = async () => { const t = (await s.one.session.get('/api/attendance/me/today')).body; return [t.events_to_fill.length, t.events_to_start.length]; }; assert.deepEqual(await phoneSees(), [1, 1]);
  await s.admin.put(`/api/events/${id}/outcome`).send({ outcome: 'cancelled' }).expect(200); assert.deepEqual(await phoneSees(), [0, 0]); await s.one.session.post(`/api/events/${id}/start`).expect(409);
  await s.admin.post(`/api/events/${id}/checklist`).send({ side: 'admin', title: 'Trophies ordered' }).expect(201); assert.ok((await list((await ev('Two')).body.id)).includes('Trophies ordered'));
});

test('responsibility: the coach is told, sees only their own, and ticks it', async () => {
  const s = await setUp(); const r = (await s.admin.post('/api/duties').send({ employee_id: s.one.id, title: 'Bring the discs', due_date: '2026-11-05' }).expect(201)).body; assert.equal(r.told, true);
  assert.deepEqual(s.to(), [['a', 'You have a new responsibility', `/m/#duties?id=${s.db.prepare('SELECT MAX(id) id FROM duties').get().id}`]]); assert.equal((await s.one.session.get('/api/attendance/me/today')).body.duties.length, 1);
  assert.deepEqual((await s.two.session.get('/api/duties/mine')).body, []); await s.two.session.put(`/api/duties/mine/${r.id}`).send({ done: true }).expect(404);
  for (const w of [s.one.session, s.two.session]) { await w.get('/api/duties').expect(403); await w.post('/api/duties').send({}).expect(403); await w.delete(`/api/duties/${r.id}`).expect(403); }
  await s.one.session.put(`/api/duties/mine/${r.id}`).send({ done: true }).expect(200); assert.equal((await s.admin.get('/api/duties')).body[0].state, 'done');
  await s.admin.post('/api/duties').send({ employee_id: s.one.id, title: 'Late', due_date: '2026-11-01' }).expect(400); await s.admin.post('/api/duties').send({ employee_id: 99, title: 'Who' }).expect(400); await s.admin.put(`/api/duties/${r.id}`).send({ done: false }).expect(200); await s.admin.delete(`/api/duties/${r.id}`).expect(200);
});

test('budget date: a week before a hosted event, a month before one away; told 3 days before and once when late', async () => {
  const s = await setUp(); const me = s.db.prepare("SELECT id FROM users WHERE username = 'root'").get().id; const run = async (at) => { s.at(at); await runBudgetNotices(s.app.ctx); return s.pushed.splice(0).map((p) => p.body); };
  const make = async (name, hosted) => { const { id } = (await s.admin.post('/api/events').send({ name, kind: 'tournament', start_date: '2026-12-25', end_date: '2026-12-25', hosted, member_ids: [s.one.id] }).expect(201)).body; await s.admin.put(`/api/events/${id}/manager`).send({ manager_id: me, remind_days: 7 }).expect(200); return id; };
  const away = await make('Away', false); const home = await make('Home', true); const due = async (id) => (await s.admin.get(`/api/events/${id}/plan`)).body.budget_due; assert.deepEqual([await due(away), await due(home)], ['2026-11-25', '2026-12-18']); s.pushed.splice(0);
  assert.deepEqual(await run('2026-11-21T06:00:00Z'), []); assert.deepEqual(await run('2026-11-22T06:00:00Z'), ['It is due by 25-Nov-2026.']); assert.deepEqual(await run('2026-11-23T06:00:00Z'), []); assert.deepEqual(await run('2026-11-26T06:00:00Z'), ['It was due on 25-Nov-2026. The event starts on 25-Dec-2026.']); assert.deepEqual(await run('2026-11-27T06:00:00Z'), []);
  await s.admin.put(`/api/events/${home}/budget`).send({ planned: '5000' }).expect(200); assert.deepEqual(await run('2026-12-16T06:00:00Z'), []);
});

test('an event can have several coaches in charge', async () => {
  const s = await setUp(); const { one, two } = s; const body = { name: 'Beach Cup', kind: 'tournament', start_date: '2026-12-25', end_date: '2026-12-25', hosted: true, member_ids: [one.id] };
  const u = `/api/events/${(await s.admin.post('/api/events').send({ ...body, lead_ids: [one.id] }).expect(201)).body.id}`; s.to();
  await s.admin.put(u).send({ ...body, lead_ids: [one.id, two.id, two.id] }).expect(200); assert.deepEqual(s.to().map((x) => x.slice(0, 2)), [['b', 'You are in charge of Beach Cup']]); // only the new one
  const e = (await s.admin.get(u)).body; assert.deepEqual([e.lead_ids, e.members.length, e.lead_name], [[one.id, two.id], 2, 'Person C1, Person C2']);
  const mine = (await s.one.session.get(`${u}/mine`)).body; assert.deepEqual([mine.in_charge, mine.others_in_charge], [true, 'Person C2']);
  for (const bad of [[9999], ['x'], 'x', null]) await s.admin.put(u).send({ ...body, lead_ids: bad }).expect(400);
  s.at('2026-12-26T06:00:00Z'); for (const c of [one, two]) assert.equal((await s.admin.get(`/api/coach-reports/${c.id}?period=2026-12`)).body.coach.in_charge, 1);
  await s.admin.put(u).send(body).expect(200); assert.deepEqual((await s.admin.get(u)).body.lead_ids, [one.id]); // no longer going, no longer in charge
  await s.admin.put(u).send({ ...body, lead_ids: [] }).expect(200); assert.equal((await s.admin.get(u)).body.lead_name, null);
});
