'use strict';
// Each coach's own student list, the daily present/absent register, and the report built from it.
// A coach only ever reaches the students of their own coach record; admins (students.manage) reach all.
const { tell } = require('../services/notices');
const express = require('express');
const ExcelJS = require('exceljs');
const { assertJpeg, sendJpeg } = require('../services/photos');
const { tx, nowIso } = require('../db');
const { validate, HttpError } = require('../validate');
const { todayLocal } = require('../services/roster');
const { addDays, isValidDate } = require('../time');
const { assertOpen } = require('../services/locks');
const skills = require('../services/skills');

const NAME_CHARS = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,&'’()/-]*$/u;
const NAME = { type: 'string', required: true, min: 2, max: 80, pattern: /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .'’()/-]*$/u, patternMessage: 'Use letters, numbers, spaces and . \' ( ) - only.', label: 'Name' };
const GENDER = { type: 'enum', required: true, values: ['male', 'female'], label: 'Gender' };
const PHONE = (label) => ({ type: 'string', max: 20, pattern: /^(?:\+?91[ -]?|0)?[6-9](?:[ -]?\d){9}$/, patternMessage: `${label} must be a 10-digit mobile number, e.g. 98765 43210.`, label });
const DETAILS = {
  school: { type: 'string', min: 2, max: 120, pattern: NAME_CHARS, patternMessage: 'Use letters, numbers, spaces and . , & \' ( ) - only.', label: 'School' },
  birth_date: { type: 'date', label: 'Birth date' },
  father_phone: PHONE('Father’s mobile'), mother_phone: PHONE('Mother’s mobile'),
};
const DETAIL_KEYS = Object.keys(DETAILS);
const digits = (p) => (p ? p.replace(/\D/g, '').slice(-10) : null);
const showPhone = (p) => (p ? `${p.slice(0, 5)} ${p.slice(5)}` : '');
// The audit log says that a parent's number was set, never the number itself.
const forLog = (v) => ({ ...v, father_phone: v.father_phone ? 'set' : null, mother_phone: v.mother_phone ? 'set' : null });
const MAX_BATCH = 200; const MAX_PER_COACH = 500; const MAX_DAYS = 93;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = (d) => `${d.slice(8, 10)}-${MONTHS[Number(d.slice(5, 7)) - 1]}-${d.slice(0, 4)}`;
const pct = (p, a) => (p + a ? Math.round((p / (p + a)) * 1000) / 10 : null);

const PHOTO = '(SELECT updated_at FROM student_photos f WHERE f.student_id = s.id) AS photo_at';

module.exports = function studentRoutes(api, ctx) {
  const { db, can } = ctx;
  const either = can('students.own', 'students.manage');
  const own = can('students.own');
  const manage = can('students.manage');
  const fieldErr = (f) => new HttpError(400, 'Please fix the highlighted fields.', f);

  // The phone app always works on the signed-in person's own coach record, even for an admin.
  function myCoach(req) {
    if (!req.user.employee_id) throw new HttpError(409, 'Your account is not linked to a coach record.');
    return req.user.employee_id;
  }
  const coachExists = (id) => { if (!db.prepare('SELECT 1 FROM employees WHERE id = ?').get(id)) throw fieldErr({ employee_id: 'This coach was not found.' }); return id; };

  function find(req) {
    const s = db.prepare('SELECT * FROM students WHERE id = ? AND removed_at IS NULL').get(Number(req.params.id) || 0);
    // Somebody else's student reads as "not found", so ids give nothing away.
    if (!s || (!req.perms.has('students.manage') && s.employee_id !== req.user.employee_id)) throw new HttpError(404, 'Student not found.');
    return s;
  }
  const taken = (coach, name, except = 0) => db.prepare('SELECT 1 FROM students WHERE employee_id = ? AND name_key = ? AND removed_at IS NULL AND id <> ?').get(coach, keyOf(name), except);
  const keyOf = (name) => name.normalize('NFC').toLowerCase().replace(/\s+/g, ' ');

  function details(body, extra) {
    const v = validate(body, { ...extra, ...DETAILS });
    if (v.birth_date && (v.birth_date > todayLocal(ctx) || v.birth_date < '1940-01-01')) throw fieldErr({ birth_date: 'Check the birth date.' });
    if (v.school) v.school = v.school.replace(/\s+/g, ' ');
    v.father_phone = digits(v.father_phone); v.mother_phone = digits(v.mother_phone);
    if (v.full_name) v.full_name = v.full_name.replace(/\s+/g, ' ');
    return v;
  }

  function day(value) {
    const d = String(value || todayLocal(ctx));
    if (!isValidDate(d)) throw new HttpError(400, 'Choose a valid date.');
    if (d > todayLocal(ctx)) throw new HttpError(400, 'Attendance cannot be marked for a future date.');
    return d;
  }

  // ---------- Lists ----------
  // Admin: every coach (also those with no students yet) and every student.
  api.get('/students', manage, (req, res) => {
    const today = todayLocal(ctx);
    const month = today.slice(0, 7);
    const students = db.prepare(`SELECT s.id, s.full_name, s.gender, s.school, s.birth_date, s.father_phone, s.mother_phone, s.employee_id, e.full_name AS coach_name, ${skills.COLUMNS}, ${PHOTO},
        (SELECT status FROM student_marks m WHERE m.student_id = s.id AND m.mark_date = ?) AS today,
        (SELECT COUNT(*) FROM student_marks m WHERE m.student_id = s.id AND m.status = 'P' AND m.mark_date LIKE ?) AS present,
        (SELECT COUNT(*) FROM student_marks m WHERE m.student_id = s.id AND m.status = 'A' AND m.mark_date LIKE ?) AS absent
      FROM students s JOIN employees e ON e.id = s.employee_id ${skills.JOIN} WHERE s.removed_at IS NULL ORDER BY s.full_name COLLATE NOCASE, s.id`).all(today, `${month}-%`, `${month}-%`)
      .map((s) => ({ ...skills.read(s), pct: pct(s.present, s.absent) }));
    const coaches = db.prepare(`SELECT e.id, e.code, e.full_name, e.status, p.updated_at AS photo_at FROM employees e LEFT JOIN employee_photos p ON p.employee_id = e.id
      WHERE e.status <> 'inactive' OR EXISTS (SELECT 1 FROM students s WHERE s.employee_id = e.id AND s.removed_at IS NULL) ORDER BY e.code COLLATE NOCASE`).all();
    res.json({ today, month, coaches, students });
  });

  // Coach: own register for one day.
  api.get('/students/mine', own, (req, res) => {
    const coach = myCoach(req);
    const date = day(req.query.date);
    res.json({ date, today: todayLocal(ctx), students: db.prepare(`SELECT s.id, s.full_name, s.gender, s.school, s.birth_date, s.father_phone, s.mother_phone, m.status AS mark, ${skills.COLUMNS}, ${PHOTO},
        (SELECT COUNT(*) FROM student_marks x WHERE x.student_id = s.id AND x.status = 'P' AND x.mark_date LIKE ? AND x.mark_date <> ?) AS other_present,
        (SELECT COUNT(*) FROM student_marks x WHERE x.student_id = s.id AND x.status = 'A' AND x.mark_date LIKE ? AND x.mark_date <> ?) AS other_absent FROM students s ${skills.JOIN}
      LEFT JOIN student_marks m ON m.student_id = s.id AND m.mark_date = ? WHERE s.employee_id = ? AND s.removed_at IS NULL
      ORDER BY s.full_name COLLATE NOCASE, s.id`).all(`${date.slice(0, 7)}-%`, date, `${date.slice(0, 7)}-%`, date, date, coach).map(skills.read) });
  });

  // ---------- Add, edit, delete ----------
  // Whose list a new student goes to: a coach's own, or the one an admin chose.
  function targetCoach(req) {
    if (!req.perms.has('students.manage') || req.body?.employee_id == null) return myCoach(req);
    return coachExists(validate(req.body, { employee_id: { type: 'int', required: true, min: 1, label: 'Coach' } }).employee_id);
  }
  function insert(req, coach, list) {
    tx(db, () => {
      const ins = db.prepare(`INSERT INTO students (employee_id, full_name, name_key, gender, ${DETAIL_KEYS.join(', ')}, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const v of list) {
        const id = Number(ins.run(coach, v.full_name, keyOf(v.full_name), v.gender, ...DETAIL_KEYS.map((k) => v[k]), nowIso()).lastInsertRowid);
        ctx.audit(req, 'create', 'student', id, null, forLog({ ...v, employee_id: coach }));
      }
    });
  }
  const room = (coach, n) => db.prepare('SELECT COUNT(*) n FROM students WHERE employee_id = ? AND removed_at IS NULL').get(coach).n + n <= MAX_PER_COACH;
  const FULL = `A coach can have at most ${MAX_PER_COACH} students.`;

  api.post('/students', either, (req, res) => {
    const coach = targetCoach(req);
    const v = details(req.body, { full_name: NAME, gender: GENDER });
    if (taken(coach, v.full_name)) throw fieldErr({ full_name: 'This name is already in the list. Add a surname or initial.' });
    if (!room(coach, 1)) throw fieldErr({ full_name: FULL });
    insert(req, coach, [v]);
    res.status(201).json({ added: 1 });
  });

  // A pasted list. The phone or website has already split it into fields; everything is checked again here,
  // and either the whole list is saved or none of it.
  api.post('/students/import', either, (req, res) => {
    const coach = targetCoach(req);
    const rows = req.body?.students;
    if (!Array.isArray(rows) || !rows.length) throw fieldErr({ list: 'Paste at least one student.' });
    if (rows.length > MAX_BATCH) throw fieldErr({ list: `Paste at most ${MAX_BATCH} students at a time.` });
    const seen = new Set();
    const list = rows.map((r) => {
      const who = String(r?.full_name ?? '').slice(0, 40) || 'A row';
      let v;
      try { v = details(r, { full_name: NAME, gender: GENDER }); } catch (e) { throw e.fields ? fieldErr({ list: `${who}: ${Object.values(e.fields)[0]}` }) : e; }
      if (seen.has(keyOf(v.full_name))) throw fieldErr({ list: `${who} is written twice.` });
      if (taken(coach, v.full_name)) throw fieldErr({ list: `${who} is already in the list.` });
      seen.add(keyOf(v.full_name));
      return v;
    });
    if (!room(coach, list.length)) throw fieldErr({ list: FULL });
    insert(req, coach, list);
    res.status(201).json({ added: list.length });
  });

  api.put('/students/:id(\\d+)', either, (req, res) => {
    const before = find(req);
    const v = details(req.body, { full_name: NAME, gender: GENDER, employee_id: { type: 'int', min: 1, label: 'Coach' } });
    // Only an admin can move a student to another coach.
    v.employee_id = req.perms.has('students.manage') && v.employee_id ? coachExists(v.employee_id) : before.employee_id;
    if (taken(v.employee_id, v.full_name, before.id)) throw fieldErr({ full_name: 'This name is already in the list. Add a surname or initial.' });
    tx(db, () => {
      db.prepare('UPDATE students SET full_name = ?, name_key = ?, gender = ?, employee_id = ?, school = ?, birth_date = ?, father_phone = ?, mother_phone = ? WHERE id = ?')
        .run(v.full_name, keyOf(v.full_name), v.gender, v.employee_id, ...DETAIL_KEYS.map((k) => v[k]), before.id);
      ctx.audit(req, 'update', 'student', before.id, forLog(Object.fromEntries(Object.keys(v).map((k) => [k, before[k]]))),
        { ...forLog(v), ...Object.fromEntries(['father_phone', 'mother_phone'].filter((k) => v[k] && before[k] && v[k] !== before[k]).map((k) => [k, 'changed'])) });
    });
    res.json({ ok: true });
  });

  // Level and strengths: the student's own coach or an admin. Everything empty takes the entry away.
  api.put('/students/:id(\\d+)/skills', either, (req, res) => {
    const s = find(req);
    const v = validate(req.body, { skill: { type: 'enum', values: Object.keys(skills.STAGES), label: 'Level' }, level: { type: 'enum', values: Object.keys(skills.LEVELS), label: 'Can play up to' }, improve: { type: 'string', max: 300, default: '', label: 'Work on next' } });
    const list = req.body?.strengths ?? [];
    if (!Array.isArray(list) || list.some((x) => typeof x !== 'string' || !Object.hasOwn(skills.STRENGTHS, x))) throw fieldErr({ strengths: 'Choose strengths from the list.' });
    const strengths = Object.keys(skills.STRENGTHS).filter((k) => list.includes(k)); const skill = v.skill || null; const level = v.level || null; const improve = v.improve || '';
    const was = db.prepare('SELECT skill, level, strengths, improve FROM student_skills WHERE student_id = ?').get(s.id) || null;
    tx(db, () => {
      if (!skill && !level && !strengths.length && !improve) db.prepare('DELETE FROM student_skills WHERE student_id = ?').run(s.id);
      else db.prepare(`INSERT INTO student_skills (student_id, skill, level, strengths, improve, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(student_id) DO UPDATE SET skill = excluded.skill, level = excluded.level, strengths = excluded.strengths, improve = excluded.improve, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
        .run(s.id, skill, level, JSON.stringify(strengths), improve, new Date(ctx.now()).toISOString(), req.user.id);
      ctx.audit(req, 'update', 'student_skills', s.id, was && { ...was, strengths: JSON.parse(was.strengths) }, { full_name: s.full_name, skill, level, strengths, improve });
    });
    res.json({ ok: true });
  });

  // A student with attendance leaves the list but stays in past reports, so old totals never change.
  // The birth date, the parents' numbers and the photo are erased either way.
  api.delete('/students/:id(\\d+)', either, (req, res) => {
    const s = find(req);
    const kept = !!db.prepare('SELECT 1 FROM student_marks WHERE student_id = ?').get(s.id);
    tx(db, () => {
      if (kept) db.prepare('UPDATE students SET removed_at = ?, birth_date = NULL, father_phone = NULL, mother_phone = NULL WHERE id = ?').run(nowIso(), s.id);
      else db.prepare('DELETE FROM students WHERE id = ?').run(s.id);
      db.prepare('DELETE FROM student_skills WHERE student_id = ?').run(s.id);
      db.prepare('DELETE FROM student_photos WHERE student_id = ?').run(s.id);
      ctx.audit(req, 'delete', 'student', s.id, { full_name: s.full_name, gender: s.gender, employee_id: s.employee_id }, null);
      tell(ctx, req, s.employee_id, { title: 'A student was deleted from your list', body: `${s.full_name}.` });
    });
    res.json({ ok: true, kept_in_reports: kept });
  });

  // The photo on the player card: the student's own coach and the admins only. It arrives already cropped to a small JPEG.
  api.put('/students/:id(\\d+)/photo', either, express.raw({ type: 'image/jpeg', limit: '300kb' }), (req, res) => {
    const s = find(req); assertJpeg(req.body); const at = nowIso();
    tx(db, () => {
      db.prepare('INSERT INTO student_photos (student_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(student_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at').run(s.id, req.body, at);
      ctx.audit(req, 'update_photo', 'student', s.id, null, { full_name: s.full_name });
    });
    res.json({ photo_at: at });
  });
  api.delete('/students/:id(\\d+)/photo', either, (req, res) => {
    const s = find(req);
    tx(db, () => { if (db.prepare('DELETE FROM student_photos WHERE student_id = ?').run(s.id).changes) ctx.audit(req, 'delete_photo', 'student', s.id, { full_name: s.full_name }, null); });
    res.json({ ok: true });
  });
  api.get('/students/:id(\\d+)/photo', either, (req, res) => {
    const p = db.prepare('SELECT data FROM student_photos WHERE student_id = ?').get(find(req).id);
    if (!p) throw new HttpError(404, 'No photo.');
    sendJpeg(res, p.data);
  });

  // ---------- Register ----------
  // marks: [{ student_id, status: 'P' | 'A' | null }]; null clears a mark.
  api.put('/students/marks', own, (req, res) => {
    const coach = myCoach(req);
    const date = day(req.body?.date);
    const marks = req.body?.marks;
    assertOpen(db, date);
    if (!Array.isArray(marks) || !marks.length || marks.length > MAX_PER_COACH) throw new HttpError(400, 'Nothing to save.');
    const mine = new Set(db.prepare('SELECT id FROM students WHERE employee_id = ? AND removed_at IS NULL').all(coach).map((s) => s.id));
    for (const m of marks) {
      if (!m || !mine.has(m.student_id)) throw new HttpError(404, 'A student is no longer in your list. Open the page again.');
      if (!['P', 'A', null].includes(m.status)) throw new HttpError(400, 'Mark each student P or A.');
    }
    tx(db, () => {
      const get = db.prepare('SELECT status FROM student_marks WHERE student_id = ? AND mark_date = ?');
      const put = db.prepare(`INSERT INTO student_marks (student_id, mark_date, status, employee_id, marked_by, marked_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(student_id, mark_date) DO UPDATE SET status = excluded.status, employee_id = excluded.employee_id, marked_by = excluded.marked_by, marked_at = excluded.marked_at`);
      const del = db.prepare('DELETE FROM student_marks WHERE student_id = ? AND mark_date = ?');
      const changes = [];
      for (const m of marks) {
        const was = get.get(m.student_id, date)?.status ?? null;
        if (was === m.status) { if (was) db.prepare('UPDATE student_marks SET marked_at = ? WHERE student_id = ? AND mark_date = ?').run(new Date(ctx.now()).toISOString(), m.student_id, date); continue; }
        if (m.status) put.run(m.student_id, date, m.status, coach, req.user.id, new Date(ctx.now()).toISOString()); else del.run(m.student_id, date);
        if (was || date !== todayLocal(ctx)) changes.push({ student_id: m.student_id, from: was, to: m.status });
      }
      // First marks for today are routine; a changed mark or a past day is worth a line in the audit log.
      if (changes.length) ctx.audit(req, 'update', 'student_attendance', null, null, { date, changes });
    });
    res.json({ ok: true });
  });

  // ---------- Report ----------
  function report(req) {
    const all = req.perms.has('students.manage') && req.query.scope === 'all';
    const coach = all ? (req.query.employee_id ? Number(req.query.employee_id) : null) : myCoach(req);
    const today = todayLocal(ctx);
    const from = String(req.query.from || `${today.slice(0, 7)}-01`); const to = String(req.query.to || today);
    if (!isValidDate(from) || !isValidDate(to) || from > to) throw new HttpError(400, 'Choose a valid period.');
    if (addDays(from, MAX_DAYS) < to) throw new HttpError(400, `Choose a period of up to ${MAX_DAYS} days.`);
    const marks = db.prepare(`SELECT m.student_id, m.mark_date, m.status, m.employee_id FROM student_marks m
      WHERE m.mark_date BETWEEN ? AND ? ${coach ? 'AND m.employee_id = ?' : ''} ORDER BY m.mark_date`).all(from, to, ...(coach ? [coach] : []));
    const names = new Map(db.prepare('SELECT id, full_name FROM employees').all().map((e) => [e.id, e.full_name]));
    // One line per student and coach: a student who changed coach is counted with the coach who took that day.
    const rows = new Map(); const days = new Map();
    const row = (s, coachId) => {
      const k = `${coachId}:${s.id}`;
      if (!rows.has(k)) rows.set(k, { id: s.id, full_name: s.full_name, gender: s.gender, school: s.school, removed: !!s.removed_at, coach_id: coachId, coach_name: names.get(coachId), marks: {}, present: 0, absent: 0 });
      return rows.get(k);
    };
    const students = new Map(db.prepare('SELECT * FROM students').all().map((s) => [s.id, s]));
    for (const s of students.values()) if (!s.removed_at && (!coach || s.employee_id === coach)) row(s, s.employee_id);
    for (const m of marks) {
      const r = row(students.get(m.student_id), m.employee_id);
      const dk = `${m.mark_date}:${m.employee_id}`;
      if (!days.has(dk)) days.set(dk, { date: m.mark_date, coach_id: m.employee_id, coach_name: names.get(m.employee_id), present: 0, absent: 0 });
      const key = m.status === 'P' ? 'present' : 'absent';
      r.marks[m.mark_date] = m.status; r[key] += 1; days.get(dk)[key] += 1;
    }
    const out = [...rows.values()].map((r) => ({ ...r, pct: pct(r.present, r.absent) }))
      .sort((a, b) => a.coach_name.localeCompare(b.coach_name) || a.full_name.localeCompare(b.full_name));
    return { from, to, coach_id: coach, coach_name: coach ? names.get(coach) || null : null, dates: [...new Set(marks.map((m) => m.mark_date))], students: out,
      days: [...days.values()].sort((a, b) => b.date.localeCompare(a.date) || a.coach_name.localeCompare(b.coach_name)) };
  }

  api.get('/students/report', either, (req, res) => res.json(report(req)));

  api.get('/students/report/export', either, async (req, res, next) => {
    try {
      const r = report(req);
      const wb = new ExcelJS.Workbook();
      wb.creator = ctx.org().name;
      const title = `${ctx.org().name} · ${r.coach_name || 'All coaches'} · ${fmtDate(r.from)} to ${fmtDate(r.to)}`;
      const sheet = (name, header, rows, widths) => {
        const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 2, xSplit: 1 }] });
        ws.addRow([title]).font = { bold: true };
        const h = ws.addRow(header); h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        h.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2F4C97' } }; });
        rows.forEach((x) => ws.addRow(x));
        header.forEach((_, i) => { ws.getColumn(i + 1).width = widths[i] || 13; });
        return ws;
      };
      const p = sheet('Students', ['Student', 'Gender', 'School', 'Coach', 'Present', 'Absent', 'Attendance', ...r.dates.map(fmtDate)],
        r.students.map((s) => [s.full_name + (s.removed ? ' (removed)' : ''), s.gender === 'male' ? 'Male' : 'Female', s.school || '', s.coach_name, s.present, s.absent, s.pct == null ? '' : s.pct / 100, ...r.dates.map((d) => s.marks[d] || '')]), [28, 10, 26, 22]);
      p.getColumn(7).numFmt = '0.0%';
      sheet('Day by day', ['Date', 'Coach', 'Present', 'Absent', 'Marked'], r.days.map((d) => [fmtDate(d.date), d.coach_name, d.present, d.absent, d.present + d.absent]), [14, 22]);
      // Contact details only for students who are in the list now, and only with the coach they are with now.
      const now = db.prepare(`SELECT s.*, e.full_name AS coach_name, ${skills.COLUMNS} FROM students s JOIN employees e ON e.id = s.employee_id ${skills.JOIN} WHERE s.removed_at IS NULL ${r.coach_id ? 'AND s.employee_id = ?' : ''}
        ORDER BY e.full_name COLLATE NOCASE, s.full_name COLLATE NOCASE`).all(...(r.coach_id ? [r.coach_id] : [])).map(skills.read);
      sheet('Student details', ['Student', 'Gender', 'Birth date', 'School', 'Father mobile', 'Mother mobile', 'Coach', 'Level', 'Can play up to', 'Strengths', 'Work on next'],
        now.map((s) => [s.full_name, s.gender === 'male' ? 'Male' : 'Female', s.birth_date ? fmtDate(s.birth_date) : '', s.school || '', showPhone(s.father_phone), showPhone(s.mother_phone), s.coach_name, skills.STAGES[s.skill] || '', skills.LEVELS[s.level] || '', s.strengths.map((k) => skills.STRENGTHS[k]).join(', '), s.improve || '']), [28, 10, 14, 26, 16, 16, 22, 14, 16, 44, 44]);
      const buf = await wb.xlsx.writeBuffer();
      ctx.audit(req, 'export', 'student_report', null, null, { from: r.from, to: r.to, coach: r.coach_name || 'all', rows: r.students.length });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="students-${r.from}_${r.to}.xlsx"`);
      res.send(Buffer.from(buf));
    } catch (e) { next(e); }
  });
};
