'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeSystem, OFFICE } = require('./helpers');

const A = { ...OFFICE, accuracy: 10 }; const FAR = { latitude: 19.076, longitude: 72.8777, accuracy: 30 };
// Two coaches, both 15:00 to 17:00 at the office Monday to Friday. Starts Mon 14-Dec-2026.
async function setUp() {
  const s = await makeSystem('2026-12-14T03:00:00Z'); const one = await s.addEmployee('C1', 'coach1'); const two = await s.addEmployee('C2', 'coach2', { phone: '+91 91111 22222' });
  const slots = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, location_id: s.office, start_time: '15:00', end_time: '17:00' }));
  for (const c of [one, two]) await s.admin.put(`/api/timetable/${c.id}`).send({ slots }).expect(200);
  const at = (date, hhmm) => s.at(new Date(`${date}T${hhmm}:00+05:30`).toISOString());
  const day = async (c, date, from, to, extra = null) => {
    at(date, from); await c.session.post('/api/attendance/check-in').send(extra ? { ...FAR, mode: 'external', place: extra } : A).expect(201);
    if (to) { at(date, to); await c.session.post('/api/attendance/check-out').send(extra ? FAR : A).expect(200); }
  };
  const rate = (c, value, from, code = 200) => s.admin.put(`/api/pay/${c.id}/rate`).send({ rate: value, valid_from: from }).expect(code);
  const mine = async (c, m = '2026-12') => (await c.session.get(`/api/pay/mine?month=${m}`).expect(200)).body;
  return { ...s, one, two, at, day, rate, mine };
}

test('pay: 2 hours at 300 is 600; early and late minutes outside the session are not paid; half days and external by the time', async () => {
  const s = await setUp(); await s.rate(s.one, '300', '2026-12-01');
  await s.day(s.one, '2026-12-14', '14:30', '17:40'); assert.equal((await s.mine(s.one)).amount_paise, 60000);
  await s.day(s.one, '2026-12-15', '15:00', '16:00'); // left after one hour: half day, one hour paid
  await s.day(s.one, '2026-12-16', '15:20', '17:00'); // 1 h 40 min
  await s.day(s.one, '2026-12-17', '08:00', '13:30', 'Mumbai tournament'); // 5 h 30 min
  await s.day(s.one, '2026-12-19', '10:00', '11:00'); // Saturday, an extra session
  const p = await s.mine(s.one);
  assert.deepEqual(p.lines.map((l) => [l.kind, l.minutes, l.amount_paise]), [['regular', 120, 60000], ['regular', 60, 30000], ['regular', 100, 50000], ['external', 330, 165000], ['extra', 60, 30000]]);
  assert.equal(p.lines[1].status, 'half_day'); assert.deepEqual([p.regular_minutes, p.external_minutes, p.extra_minutes, p.minutes, p.amount_paise], [280, 330, 60, 670, 335000]);
  await s.day(s.one, '2026-12-21', '15:00', null); const open = await s.mine(s.one); assert.deepEqual([open.open_count, open.amount_paise, open.lines.at(-1).amount_paise], [1, 335000, null]);
});

test('pay: a new rate counts from its date; no rate means no pay but it is shown; odd amounts round to the paisa', async () => {
  const s = await setUp(); await s.day(s.one, '2026-12-14', '15:00', '17:00');
  let p = await s.mine(s.one); assert.deepEqual([p.rate_paise, p.amount_paise, p.unpriced_minutes], [null, 0, 120]);
  await s.rate(s.one, 300, '2026-12-01'); await s.rate(s.one, '349.50', '2026-12-15'); await s.day(s.one, '2026-12-15', '15:07', '17:00');
  p = await s.mine(s.one); assert.deepEqual(p.lines.map((l) => l.amount_paise), [60000, Math.round((113 * 34950) / 60)]); assert.equal(p.amount_paise, p.lines[0].amount_paise + p.lines[1].amount_paise);
  await s.rate(s.one, '310', '2026-12-01'); assert.equal((await s.mine(s.one)).lines[0].amount_paise, 62000);
  await s.admin.delete(`/api/pay/${s.one.id}/rate/2026-12-15`).expect(200); await s.admin.delete(`/api/pay/${s.one.id}/rate/2026-12-15`).expect(404); assert.equal((await s.mine(s.one)).rate_paise, 31000);
  for (const bad of ['', '0', '-5', '3e2', 'abc', '100001', '1.234']) await s.rate(s.one, bad, '2026-12-01', 400);
  await s.rate(s.one, '300', '2019-01-01', 400); await s.admin.put('/api/pay/9999/rate').send({ rate: '300', valid_from: '2026-12-01' }).expect(404);
  await s.admin.get('/api/pay?month=2027-01').expect(400); await s.admin.get('/api/pay?month=x').expect(400);
});

test('pay: an admin correction changes the pay, for regular and external days', async () => {
  const s = await setUp(); await s.rate(s.one, '300', '2026-12-01'); await s.day(s.one, '2026-12-14', '15:00', null); s.at('2026-12-15', '08:30');
  const fix = (date, a, b, external, code = 200) => s.admin.put('/api/attendance/correct').send({ employee_id: s.one.id, work_date: date, mode: 'times', check_in: `${date}T${a}`, check_out: `${date}T${b}`, external, reason: 'Forgot to check out' }).expect(code);
  await fix('2026-12-14', '14:00', '18:00'); assert.equal((await s.mine(s.one)).amount_paise, 60000);
  await fix('2026-12-14', '08:00', '18:00', 'Pune league'); let p = await s.mine(s.one); assert.deepEqual([p.lines[0].kind, p.lines[0].minutes, p.amount_paise], ['external', 600, 300000]);
  const row = (await s.admin.get(`/api/attendance?from=2026-12-14&to=2026-12-14&employee_id=${s.one.id}`)).body.rows[0]; assert.deepEqual([row.status, row.external, row.corrected], ['present', 'Pune league', true]);
  await fix('2026-12-14', '15:00', '16:00', ''); p = await s.mine(s.one); assert.deepEqual([p.lines.length, p.lines[0].kind, p.amount_paise], [1, 'regular', 30000]);
  await s.admin.put('/api/attendance/correct').send({ employee_id: s.one.id, work_date: '2026-12-14', mode: 'absent', reason: 'Was not there' }).expect(200); assert.equal((await s.mine(s.one)).amount_paise, 0);
});

test('pay: only Super Admins see everyone; an admin cannot, not even in the audit log; exports open', async () => {
  const s = await setUp(); await s.rate(s.one, '300', '2026-12-01'); await s.rate(s.two, '777', '2026-12-01'); await s.day(s.one, '2026-12-14', '15:00', '17:00'); await s.day(s.two, '2026-12-15', '15:00', '17:00');
  const all = (await s.admin.get('/api/pay').expect(200)).body.coaches; assert.deepEqual(all.map((c) => c.amount_paise), [60000, 155400]);
  await s.admin.post('/api/users').send({ username: 'helper', display_name: 'Helper', role: 'hr_admin', password: 'temp12345' }).expect(201);
  const hr = s.agent(); await hr.post('/api/auth/login').send({ username: 'helper', password: 'temp12345' }).expect(200); await hr.post('/api/auth/password').send({ current_password: 'temp12345', new_password: 'newpass123' }).expect(200);
  const paths = ['/api/pay', '/api/pay/export', `/api/pay/export?employee_id=${s.two.id}`];
  for (const who of [hr, s.one.session]) { for (const u of paths) await who.get(u).expect(403); await who.put(`/api/pay/${s.one.id}/rate`).send({ rate: '900', valid_from: '2026-12-01' }).expect(403); await who.delete(`/api/pay/${s.one.id}/rate/2026-12-01`).expect(403); }
  assert.ok(!JSON.stringify((await hr.get('/api/audit').expect(200)).body).includes('rate_paise')); assert.equal((await hr.get('/api/audit?entity=pay')).body.total, 0);
  assert.equal((await s.admin.get('/api/audit?entity=pay')).body.total, 2);
  const m = (await s.admin.get('/api/permissions')).body.matrix; await s.admin.put('/api/permissions').send({ ...m, hr_admin: [...(m.hr_admin || []), 'pay.manage'] }).expect(400);
  const ExcelJS = require('exceljs'); const raw = (r, cb) => { const c = []; r.on('data', (d) => c.push(d)); r.on('end', () => cb(null, Buffer.concat(c))); };
  const read = async (q) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load((await q.buffer(true).parse(raw).expect(200)).body); return wb; };
  const w = await read(s.admin.get('/api/pay/export')); assert.deepEqual(w.getWorksheet('Pay').lastRow.values.slice(1), ['Total', '', 4, 0, 0, 4, 2154]);
  const own = JSON.stringify((await read(s.one.session.get(`/api/pay/mine/export?employee_id=${s.two.id}`))).getWorksheet('Day by day').getSheetValues()); assert.ok(own.includes('Person C1') && !own.includes('Person C2'));
});

test('privacy: whatever address a coach opens, nothing of another coach comes back', async () => {
  const s = await setUp(); await s.rate(s.two, '777', '2026-12-01'); await s.day(s.two, '2026-12-14', '15:00', '17:00'); const id = s.two.id;
  await s.two.session.post('/api/students').send({ full_name: 'Secret Child', gender: 'male' }).expect((r) => assert.ok(r.status < 300, JSON.stringify(r.body)));
  const ev = await s.admin.post('/api/events').send({ name: 'State meet', venue: 'Pune', start_date: '2026-12-14', end_date: '2026-12-20', employee_ids: [s.one.id, id] }); assert.ok(ev.status < 500);
  const fs = require('node:fs'); const path = require('node:path'); const dir = path.join(__dirname, '..', 'server', 'routes');
  const urls = fs.readdirSync(dir).flatMap((f) => [...fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/api\.get\('([^']+)'/g)].map((m) => m[1]));
  assert.ok(urls.length > 30 && urls.includes('/pay/mine')); let opened = 0;
  for (const u of urls) for (const q of ['', `?employee_id=${id}&scope=all&from=2026-12-01&to=2026-12-31`, `?coach=${id}&month=2026-12&employeeId=${id}`]) {
    const r = await s.one.session.get(`/api${u.replace(/:type/, 'daily').replace(/:from/, '2026-12-01').replace(/:\w+/g, id)}${q}`);
    if (r.status !== 200) { assert.ok([400, 403, 404, 409].includes(r.status), `${u} ${r.status}`); continue; }
    opened += 1; const text = JSON.stringify(r.body) + (r.text || ''); for (const secret of ['Person C2', 'c2@example.com', '91111 22222', 'Secret Child', '77700', 'coach2']) assert.ok(!text.includes(secret), `${u}${q} shows ${secret}`);
  }
  assert.ok(opened > 10);
});
