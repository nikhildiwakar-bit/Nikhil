'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeSystem, HERE } = require('./helpers');

test('dates are read day first and shown as 29-Dec-2026', async () => {
  const { dateText, parseDate } = await import('../public/js/dates.js');
  for (const [type, v, text] of [['date', '2026-12-29', '29-Dec-2026'], ['month', '2026-12', 'Dec-2026'], ['datetime-local', '2026-12-29T09:05', '29-Dec-2026 09:05'], ['date', '', '']]) {
    assert.equal(dateText(type, v), text); if (v) assert.equal(parseDate(type, text), v);
  }
  const ok = { '5/3/2026': '2026-03-05', '05-03-2026': '2026-03-05', '5 march 2026': '2026-03-05', '2026-3-5': '2026-03-05', '29/02/2024': '2024-02-29', ' 1.1.2010 ': '2010-01-01' };
  for (const [t, v] of Object.entries(ok)) assert.equal(parseDate('date', t), v, t);
  for (const t of ['12/29/2026', '31-Feb-2026', '29/02/2026', '5/3/26', '0/1/2026', '5-Foo-2026', 'tomorrow']) assert.equal(parseDate('date', t), null, t);
  assert.equal(parseDate('month', '7/2026'), '2026-07'); assert.equal(parseDate('datetime-local', '5/3/2026 9:30'), '2026-03-05T09:30');
  for (const t of ['05-Mar-2026', '05-Mar-2026 24:00', '05-Mar-2026 09:60']) assert.equal(parseDate('datetime-local', t), null, t);
});

test('dashboard graph: finished days only, who came out of who was expected', async () => {
  const s = await makeSystem(); const a = await s.addEmployee('C1', 'coach1'); await s.addEmployee('C2', 'coach2');
  for (const e of s.db.prepare('SELECT id FROM employees').all()) for (let w = 1; w <= 7; w += 1) s.db.prepare("INSERT INTO timetable (employee_id, weekday, location_id, start_time, end_time, valid_from, created_at) VALUES (?, ?, ?, '09:00', '11:00', '2026-12-01', 'x')").run(e.id, w, s.office);
  const ist = (d, t) => s.at(new Date(`${d}T${t}:00+05:30`).toISOString());
  ist('2026-12-14', '08:58'); await a.session.post('/api/attendance/check-in').send(HERE).expect(201);
  ist('2026-12-14', '11:00'); await a.session.post('/api/attendance/check-out').send(HERE).expect(200);
  const graph = async () => (await s.admin.get('/api/dashboard').expect(200)).body.graph;
  assert.ok(!(await graph()).some((x) => x.date === '2026-12-14'));
  ist('2026-12-15', '08:00'); const day = (await graph()).at(-1);
  assert.deepEqual([day.date, day.came, day.expected, day.pct], ['2026-12-14', 1, 2, 50]);
});
