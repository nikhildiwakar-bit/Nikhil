'use strict';
// A check-in the coach never closed. It must not stop the next session, so the next check-in closes it: the session
// stays on the record as "No check-out", with no time and no pay, until an admin corrects the day.
const tt = require('./timetable');
const { localToUtcMs, hhmmToMin, toLocal } = require('../time');
const { nowIso } = require('../db');
const HOUR = 3600000;

const openSession = (db, employeeId) => db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND check_in_at IS NOT NULL AND check_out_at IS NULL').get(employeeId);
const openVisit = (db, rec) => (rec ? db.prepare('SELECT * FROM attendance_visits WHERE attendance_id = ? AND check_out_at IS NULL').get(rec.id) : undefined);

// Too long ago for the coach to still check out of it: over 20 hours, or an earlier day and over 12 hours.
function isOld(db, rec, nowMs, tz) {
  if (!rec) return false;
  const age = nowMs - Date.parse(openVisit(db, rec)?.check_in_at || rec.check_in_at);
  return age > 20 * HOUR || (age > 12 * HOUR && rec.work_date < toLocal(nowMs, tz).date);
}
// The planned session is over, so another one may start.
function isOver(db, rec, nowMs, tz) {
  const v = openVisit(db, rec);
  return isOld(db, rec, nowMs, tz) || !!(v?.end_time && nowMs >= localToUtcMs(rec.work_date, hhmmToMin(v.end_time), tz));
}

// Call inside a transaction. Returns the closed record, or null when nothing was left open.
function closeForgotten(ctx, req, employeeId) {
  const { db } = ctx; const rec = openSession(db, employeeId);
  if (!rec || !isOver(db, rec, ctx.now(), ctx.tz())) return null;
  const v = openVisit(db, rec); const end = (iso) => new Date(Date.parse(iso) + 1).toISOString(); // never shown: no_checkout hides it
  if (v) db.prepare('UPDATE attendance_visits SET check_out_at = ?, no_checkout = 1, worked_minutes = 0, early_minutes = 0 WHERE id = ?').run(end(v.check_in_at), v.id);
  db.prepare('UPDATE attendance SET check_out_at = ?, no_checkout = ?, updated_at = ? WHERE id = ?').run(end(v ? v.check_in_at : rec.check_in_at), v ? 0 : 1, nowIso(), rec.id);
  ctx.audit(req, 'no_check_out', 'attendance', rec.id, null, { employee_id: employeeId, work_date: rec.work_date, check_in_at: v ? v.check_in_at : rec.check_in_at });
  return rec;
}

module.exports = { openSession, openVisit, isOld, isOver, closeForgotten };
