'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { makeSystem, HERE, SELFIE } = require('./helpers');
const backup = require('../server/backup');

test('selfie: no check-in, check-out or event duty without one, and nothing is saved', async () => {
  const s = await makeSystem(); const { session: c, id } = await s.addEmployee('C1', 'coach1');
  const ev = (await s.admin.post('/api/events').send({ name: 'Cup', kind: 'tournament', start_date: '2026-12-15', end_date: '2026-12-16', member_ids: [id] }).expect(201)).body.id;
  s.at('2026-12-14T03:30:00Z'); const n = (t) => s.db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
  for (const selfie of ['', null, 'not a picture', Buffer.alloc(300, 1).toString('base64'), Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(71 * 1024)]).toString('base64')]) await c.post('/api/attendance/check-in').send({ ...HERE, selfie }).expect(400);
  assert.match((await c.post('/api/attendance/check-in').send({ ...HERE, mode: 'external', place: 'Pune league', selfie: '' }).expect(400)).body.error, /selfie is needed/);
  await c.post(`/api/events/${ev}/start`).send({ selfie: '' }).expect(400); assert.equal(n('attendance') + n('event_trips') + n('selfies'), 0);
  await c.post('/api/attendance/check-in').send({ latitude: 19, longitude: 72, accuracy: 10 }).expect(403); assert.equal(n('selfies'), 0); // refused for the place: no picture is kept
  await c.post('/api/attendance/check-in').send(HERE).expect(201); s.at('2026-12-14T12:00:00Z');
  await c.post('/api/attendance/check-out').send({ ...HERE, selfie: '' }).expect(400); await c.post('/api/attendance/check-out').send(HERE).expect(200);
  s.at('2026-12-15T04:00:00Z'); await c.post(`/api/events/${ev}/start`).expect(201); s.at('2026-12-16T04:00:00Z');
  await c.post('/api/trips/end').send({ selfie: '' }).expect(400); await c.post('/api/trips/end').expect(200);
  const rows = (await s.admin.get('/api/attendance?from=2026-12-14&to=2026-12-16').expect(200)).body.rows;
  assert.deepEqual(rows.map((r) => [r.date, r.selfies.map((x) => x.kind)]), [['2026-12-16', ['event_end']], ['2026-12-15', ['event_start']], ['2026-12-14', ['check_in', 'check_out']]]);
});

test('selfie: admins and the coach can see it, another coach cannot; daily copies leave them out', async (t) => {
  const s = await makeSystem(); const a = await s.addEmployee('C1', 'coach1'); const b = await s.addEmployee('C2', 'coach2');
  s.at('2026-12-14T03:30:00Z'); await a.session.post('/api/attendance/check-in').send(HERE).expect(201);
  const { id } = (await a.session.get('/api/attendance?date=2026-12-14').expect(200)).body.rows[0].selfies[0];
  for (const w of [s.admin, a.session]) { const r = await w.get(`/api/selfies/${id}`).expect(200); assert.equal(r.headers['content-type'], 'image/jpeg'); assert.equal(r.body.toString('base64'), SELFIE); }
  await b.session.get(`/api/selfies/${id}`).expect(404); await s.agent().get(`/api/selfies/${id}`).expect(401);
  assert.ok(!JSON.stringify((await b.session.get('/api/attendance?date=2026-12-14')).body).includes('check_in"'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'selfie-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  backup.daily(s.db, dir, '2026-12-14'); const copy = new DatabaseSync(path.join(dir, 'attendance-2026-12-14.db'));
  assert.deepEqual([copy.prepare('SELECT COUNT(*) c FROM selfies').get().c, copy.prepare('SELECT COUNT(*) c FROM attendance').get().c, s.db.prepare('SELECT COUNT(*) c FROM selfies').get().c], [0, 1, 1]); copy.close();
});
