'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { makeSystem } = require('./helpers');

const D = '2026-12-14'; // Monday, "today" in these tests
async function setUp() {
  const s = await makeSystem();
  const a = await s.addEmployee('C1', 'coach1'); const b = await s.addEmployee('C2', 'coach2');
  await a.session.post('/api/students').send({ gender: 'male', names: ['Aarav Test', ' Dev  Test ', ''] }).expect(201);
  await a.session.post('/api/students').send({ gender: 'female', names: ['Tara Test'] }).expect(201);
  await b.session.post('/api/students').send({ gender: 'female', names: ['Mira Test'] }).expect(201);
  const mine = async (c, date = D) => (await c.session.get(`/api/students/mine?date=${date}`).expect(200)).body.students;
  return { ...s, a, b, mine };
}
const mark = (c, date, marks) => c.session.put('/api/students/marks').send({ date, marks });

test('a coach sees and changes only their own students', async () => {
  const s = await setUp();
  assert.deepEqual((await s.mine(s.a)).map((x) => x.full_name), ['Aarav Test', 'Dev Test', 'Tara Test']);
  const [mira] = await s.mine(s.b);
  await s.a.session.put(`/api/students/${mira.id}`).send({ full_name: 'Hacked', gender: 'male' }).expect(404);
  await s.a.session.delete(`/api/students/${mira.id}`).expect(404);
  await mark(s.a, D, [{ student_id: mira.id, status: 'P' }]).expect(404);
  await s.a.session.get('/api/students').expect(403);
  // Asking for everyone, or for another coach, still gives only their own.
  const r = (await s.a.session.get(`/api/students/report?scope=all&employee_id=${s.b.id}`).expect(200)).body;
  assert.deepEqual([...new Set(r.students.map((x) => x.coach_id))], [s.a.id]);
  // A coach can neither add to another coach nor move a student away.
  await s.a.session.post('/api/students').send({ employee_id: s.b.id, gender: 'male', names: ['Extra Test'] }).expect(201);
  assert.equal((await s.mine(s.b)).length, 1);
  const extra = (await s.mine(s.a)).find((x) => x.full_name === 'Extra Test');
  await s.a.session.put(`/api/students/${extra.id}`).send({ full_name: 'Extra Test', gender: 'male', employee_id: s.b.id }).expect(200);
  assert.equal((await s.mine(s.b)).length, 1);
  await s.agent().get('/api/students/mine').expect(401);
});

test('admin sees every coach with totals, and can add, move, edit and delete', async () => {
  const s = await setUp();
  let all = (await s.admin.get('/api/students').expect(200)).body;
  const of = (id) => all.students.filter((x) => x.employee_id === id);
  assert.deepEqual([of(s.a.id).length, of(s.a.id).filter((x) => x.gender === 'male').length, of(s.b.id).length], [3, 2, 1]);
  assert.equal(all.coaches.length, 2);
  const dev = of(s.a.id).find((x) => x.full_name === 'Dev Test');
  await s.admin.put(`/api/students/${dev.id}`).send({ full_name: 'Dev New', gender: 'male', employee_id: s.b.id }).expect(200);
  assert.deepEqual((await s.mine(s.b)).map((x) => x.full_name), ['Dev New', 'Mira Test']);
  await s.admin.post('/api/students').send({ employee_id: s.b.id, gender: 'male', names: ['Added Test'] }).expect(201);
  await s.admin.delete(`/api/students/${dev.id}`).expect(200);
  all = (await s.admin.get('/api/students').expect(200)).body;
  assert.equal(of(s.b.id).length, 2);
});

test('names are checked: empty, repeated, already in the list, odd characters', async () => {
  const s = await setUp();
  const add = (names, gender = 'male') => s.a.session.post('/api/students').send({ gender, names });
  await add([]).expect(400); await add(['One Two', 'one  two']).expect(400); await add(['aarav test']).expect(400);
  await add(['=HYPERLINK(1)']).expect(400); await add(['Ok Name'], 'x').expect(400); await add(Array.from({ length: 61 }, (_, i) => `N ${i}`)).expect(400);
  assert.equal((await s.mine(s.a)).length, 3);
  await add(['રાહુલ પટેલ', "D'Souza A."]).expect(201);
});

test('P / A register: mark, change, clear, past day, no future day', async () => {
  const s = await setUp();
  const [x, y, z] = await s.mine(s.a);
  await mark(s.a, D, [{ student_id: x.id, status: 'P' }, { student_id: y.id, status: 'A' }]).expect(200);
  assert.deepEqual((await s.mine(s.a)).map((m) => m.mark), ['P', 'A', null]);
  await mark(s.a, D, [{ student_id: y.id, status: 'P' }, { student_id: x.id, status: null }]).expect(200);
  assert.deepEqual((await s.mine(s.a)).map((m) => m.mark), [null, 'P', null]);
  await mark(s.a, '2026-12-11', [{ student_id: z.id, status: 'A' }]).expect(200);
  await mark(s.a, '2026-12-15', [{ student_id: z.id, status: 'P' }]).expect(400);
  await mark(s.a, D, [{ student_id: z.id, status: 'X' }]).expect(400);
  const log = s.db.prepare("SELECT COUNT(*) n FROM audit_log WHERE entity = 'student_attendance'").get().n;
  assert.equal(log, 2); // the changed marks and the past day, not today's first marks
});

test('report: day totals, a deleted student stays in the past, Excel matches', async () => {
  const s = await setUp();
  const [x, y, z] = await s.mine(s.a); const [m] = await s.mine(s.b);
  await mark(s.a, '2026-12-11', [{ student_id: x.id, status: 'P' }, { student_id: y.id, status: 'P' }, { student_id: z.id, status: 'A' }]).expect(200);
  await mark(s.a, D, [{ student_id: x.id, status: 'P' }, { student_id: y.id, status: 'A' }]).expect(200);
  await mark(s.b, D, [{ student_id: m.id, status: 'P' }]).expect(200);
  assert.equal((await s.a.session.delete(`/api/students/${y.id}`).expect(200)).body.kept_in_reports, true);
  const r = (await s.a.session.get('/api/students/report?from=2026-12-01&to=2026-12-14').expect(200)).body;
  assert.deepEqual(r.days.map((d) => [d.date, d.present, d.absent]), [[D, 1, 1], ['2026-12-11', 2, 1]]);
  assert.deepEqual(r.students.map((q) => [q.full_name, q.present, q.absent, q.pct, q.removed]), [['Aarav Test', 2, 0, 100, false], ['Dev Test', 1, 1, 50, true], ['Tara Test', 0, 1, 0, false]]);
  const all = (await s.admin.get('/api/students/report?scope=all&from=2026-12-01&to=2026-12-14').expect(200)).body;
  assert.equal(all.days.length, 3);
  const file = await s.a.session.get('/api/students/report/export?from=2026-12-01&to=2026-12-14').buffer(true)
    .parse((res, cb) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(file.body);
  assert.deepEqual(wb.getWorksheet('Students').getRow(3).values.slice(1), ['Aarav Test', 'Male', '', 'Person C1', 2, 0, 1, 'P', 'P']);
  assert.equal(wb.getWorksheet('Students').rowCount, 5);
  assert.deepEqual(wb.getWorksheet('Day by day').getRow(3).values.slice(1), ['14-Dec-2026', 'Person C1', 1, 1, 2]);
  await s.a.session.get('/api/students/report?from=2026-01-01&to=2026-12-14').expect(400);
});

test('student details: saved, checked, private, exported, erased on delete', async () => {
  const s = await setUp();
  const full = { full_name: 'Kabir Test', gender: 'male', school: "St. Mary's  School, Surat", birth_date: '2014-05-09', father_phone: '+91 98765 43210', mother_phone: '09123456789' };
  const add = (x) => s.a.session.post('/api/students').send({ ...full, ...x });
  await add().expect(201);
  const k = (await s.mine(s.a)).find((x) => x.full_name === 'Kabir Test');
  assert.deepEqual([k.school, k.birth_date, k.father_phone, k.mother_phone], ["St. Mary's School, Surat", '2014-05-09', '9876543210', '9123456789']);
  for (const [f, v] of [['father_phone', '12345'], ['mother_phone', '1234567890'], ['birth_date', '2027-01-01'], ['birth_date', '2014-02-30'], ['school', '=SUM(1)'], ['full_name', 'kabir test']]) {
    const r = await add({ full_name: 'Other Test', [f]: v }).expect(400); assert.ok(r.body.fields[f], f);
  }
  await s.a.session.put(`/api/students/${k.id}`).send({ ...full, father_phone: '98765 00000', mother_phone: '' }).expect(200);
  assert.deepEqual((await s.mine(s.a)).filter((x) => x.id === k.id).map((x) => [x.father_phone, x.mother_phone]), [['9876500000', null]]);
  assert.ok(!JSON.stringify(s.db.prepare("SELECT before_json, after_json FROM audit_log WHERE entity = 'student'").all()).match(/9876500000|9876543210|98765 |9123456789/));
  const load = async (c, q) => { const f = await c.get(`/api/students/report/export?from=2026-12-01&to=2026-12-14${q}`).buffer(true).parse((res, cb) => { const p = []; res.on('data', (d) => p.push(d)); res.on('end', () => cb(null, Buffer.concat(p))); }).expect(200);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(f.body); const ws = wb.getWorksheet('Student details'); return ws.getSheetValues().slice(3).map((r) => r.slice(1)); };
  const rows = await load(s.a.session, '');
  assert.deepEqual(rows.find((r) => r[0] === 'Kabir Test'), ['Kabir Test', 'Male', '09-May-2014', "St. Mary's School, Surat", '98765 00000', '', 'Person C1']);
  assert.ok(!(await load(s.b.session, '&scope=all')).some((r) => r[0] === 'Kabir Test'));
  await mark(s.a, D, [{ student_id: k.id, status: 'P' }]).expect(200);
  await s.a.session.delete(`/api/students/${k.id}`).expect(200);
  assert.deepEqual({ ...s.db.prepare('SELECT birth_date, father_phone, mother_phone FROM students WHERE id = ?').get(k.id) }, { birth_date: null, father_phone: null, mother_phone: null });
});

test('the coach role can never hold an admin permission', async () => {
  const s = await setUp();
  const { matrix } = (await s.admin.get('/api/permissions').expect(200)).body;
  await s.admin.put('/api/permissions').send({ matrix: { ...matrix, employee: [...matrix.employee, 'employees.view'] } }).expect(400);
  s.db.prepare("INSERT INTO role_permissions (role, permission) VALUES ('employee', 'employees.view')").run(); // e.g. given before this rule
  await s.a.session.get('/api/employees').expect(403);
  assert.deepEqual((await s.a.session.get('/api/auth/me')).body.permissions.sort(), ['attendance.self', 'leave.apply', 'students.own']);
});

test('coach photo: own only, real JPEG only, removable', async () => {
  const s = await setUp();
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(500, 1)]);
  const put = (b, type = 'image/jpeg') => s.a.session.put('/api/me/photo').set('Content-Type', type).send(b);
  await put(Buffer.from('<svg onload=alert(1)>'.repeat(20))).expect(400);
  await put(Buffer.concat([jpg, Buffer.alloc(310 * 1024)])).expect(413);
  await put(jpg).expect(200);
  const got = await s.admin.get(`/api/employees/${s.a.id}/photo`).expect(200).expect('Content-Type', 'image/jpeg');
  assert.ok(got.body.equals(jpg));
  assert.ok((await s.a.session.get('/api/auth/me')).body.user.employee.photo_at);
  await s.b.session.get(`/api/employees/${s.a.id}/photo`).expect(403);
  await s.a.session.delete('/api/me/photo').expect(200);
  await s.admin.get(`/api/employees/${s.a.id}/photo`).expect(404);
});

test('an existing database gets the new permissions for coaches and admins', () => {
  const os = require('node:os'); const path = require('node:path'); const fs = require('node:fs');
  const { openDb } = require('../server/db');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ams-')), 'old.db');
  let db = openDb(file);
  db.exec("DELETE FROM role_permissions; INSERT INTO role_permissions (role, permission) VALUES ('employee', 'attendance.self'); DROP TABLE student_marks; DROP TABLE students; DROP TABLE employee_photos; PRAGMA user_version = 6");
  db.close(); db = openDb(file);
  assert.deepEqual(db.prepare('SELECT role, permission FROM role_permissions ORDER BY role, permission').all().map((r) => `${r.role}:${r.permission}`),
    ['employee:attendance.self', 'employee:students.own', 'hr_admin:students.manage', 'hr_admin:students.own']);
  db.close();
});
