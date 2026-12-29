'use strict';
// Two short lines from a coach: "I cannot come today" with the reason, and what was taught in a session.
// Also how many of their students still have no P or A for a day.
const absenceOn = (db, employeeId, date) => db.prepare('SELECT reason, created_at FROM day_absences WHERE employee_id = ? AND work_date = ?').get(employeeId, date) || null;
const clearAbsence = (db, employeeId, date) => db.prepare('DELETE FROM day_absences WHERE employee_id = ? AND work_date = ?').run(employeeId, date).changes > 0;

const unmarked = (db, employeeId, date) => db.prepare(`SELECT COUNT(*) c FROM students s WHERE s.employee_id = ? AND s.removed_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM student_marks m WHERE m.student_id = s.id AND m.mark_date = ?)`).get(employeeId, date).c;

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

module.exports = { absenceOn, clearAbsence, unmarked, lastSession, attach };
