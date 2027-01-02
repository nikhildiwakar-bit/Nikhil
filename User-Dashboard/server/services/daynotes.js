'use strict';
const { takeBack } = require('./adminnotices');
const tt = require('./timetable');
// Two short lines from a coach: "I cannot come today" with the reason, and what was taught in a session.
// Also how many of their students still have no P or A for a day.
const absenceOn = (db, employeeId, date) => db.prepare('SELECT reason, created_at FROM day_absences WHERE employee_id = ? AND work_date = ?').get(employeeId, date) || null;
const clearAbsence = (db, employeeId, date) => { const was = db.prepare('DELETE FROM day_absences WHERE employee_id = ? AND work_date = ?').run(employeeId, date).changes > 0; if (was) takeBack(db, employeeId, date); return was; };

const unmarked = (db, employeeId, date) => db.prepare(`SELECT COUNT(*) c FROM students s WHERE s.employee_id = ? AND s.removed_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM student_marks m WHERE m.student_id = s.id AND m.mark_date = ?)`).get(employeeId, date).c;

// What is left to mark for the session a coach is in, and whether they may check out without it. Planned sessions need it;
// external duty and extra sessions do not. With another session still to come today, or for a coach who
// teaches at more than one ground, the students of this session are enough: at least one mark since check-in. Nobody has to
// mark A for a child of the other school. Otherwise everyone needs a P or an A.
function marking(db, employeeId, open, nowMs, tz) {
  const visit = db.prepare('SELECT * FROM attendance_visits WHERE attendance_id = ? AND check_out_at IS NULL').get(open.id);
  if (visit?.external) return { needed: false, total: 0, left: 0, must: false, more: false };
  const total = db.prepare('SELECT COUNT(*) c FROM students WHERE employee_id = ? AND removed_at IS NULL').get(employeeId).c; const left = unmarked(db, employeeId, open.work_date);
  let must = left > 0 && !(visit && !visit.start_time); let more = false;
  if (must && visit) {
    const plan = tt.load(db, employeeId).get(employeeId); const slots = tt.slotsOn(plan, open.work_date);
    more = new Set(tt.validOn(plan, open.work_date).map((s) => s.location_id)).size > 1
      || tt.sessionsFor(slots || [], tt.visitsOf(db, open.id), open.work_date, nowMs, tz).some((s) => !s.optional && (s.state === 'now' || s.state === 'next'));
    if (more) must = !db.prepare('SELECT 1 FROM student_marks WHERE employee_id = ? AND mark_date = ? AND marked_at >= ?').get(employeeId, open.work_date, visit.check_in_at);
  }
  return { needed: true, total, left, must, more };
}

// The session this coach checked out of last, today or just after midnight.
const lastSession = (db, employeeId, sinceIso) => db.prepare(`SELECT a.work_date, COALESCE(v.check_out_at, a.check_out_at) AS out_at FROM attendance a LEFT JOIN attendance_visits v ON v.attendance_id = a.id
  WHERE a.employee_id = ? AND COALESCE(v.check_out_at, a.check_out_at) >= ? ORDER BY out_at DESC LIMIT 1`).get(employeeId, sinceIso);

// Adds both to rows from buildDays.
function attach(db, rows, from, to) {
  const key = (x) => `${x.employee_id}|${x.work_date ?? x.date}`;
  const away = new Map(db.prepare('SELECT * FROM day_absences WHERE work_date BETWEEN ? AND ?').all(from, to).map((x) => [key(x), x.reason]));
  const notes = new Map();
  for (const n of db.prepare('SELECT * FROM session_notes WHERE work_date BETWEEN ? AND ? ORDER BY out_at').all(from, to)) { if (!notes.has(key(n))) notes.set(key(n), []); notes.get(key(n)).push(n.body); }
  return rows.map((r) => ({ ...r, absence: away.get(key(r)) || null, notes: notes.get(key(r)) || [] }));
}

module.exports = { absenceOn, clearAbsence, marking, lastSession, attach };
