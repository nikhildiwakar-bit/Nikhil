'use strict';
// What only a Super Admin can delete: a coach's attendance day, and a coach. Also the coach's own list of what was deleted.
const { absenceKind } = require('../services/adminnotices');
const { tx, nowIso } = require('../db');
const { validate, HttpError } = require('../validate');
const { isValidDate } = require('../time');
const { assertOpen } = require('../services/locks');
const { tell } = require('../services/notices');
const { showDate } = require('../services/eventplan');

module.exports = function deleteRoutes(api, ctx) {
  const { db, can } = ctx;
  const superOnly = (req, res, next) => next(req.user.role === 'super_admin' ? undefined : new HttpError(403, 'Only a Super Admin can delete this.'));

  // The whole day of one coach: times, sessions, selfies, the session note and "I cannot come". The pay follows by itself.
  api.delete('/attendance/day/:emp(\\d+)/:date', superOnly, (req, res) => {
    const emp = Number(req.params.emp); const { date } = req.params;
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, min: 5, max: 200, label: 'Reason' } });
    if (req.user.employee_id === emp) throw new HttpError(403, 'You cannot delete your own attendance. Ask another Super Admin.');
    const rec = isValidDate(date) && db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND work_date = ?').get(emp, date);
    if (!rec) throw new HttpError(404, 'This attendance was not found.');
    assertOpen(db, date);
    tx(db, () => {
      const visits = db.prepare('SELECT * FROM attendance_visits WHERE attendance_id = ?').all(rec.id);
      db.prepare('DELETE FROM attendance WHERE id = ?').run(rec.id);
      for (const t of ['selfies', 'session_notes', 'day_absences']) db.prepare(`DELETE FROM ${t} WHERE employee_id = ? AND work_date = ?`).run(emp, date);
      db.prepare('DELETE FROM admin_notices WHERE kind = ?').run(absenceKind(emp, date)); // it holds the reason
      ctx.audit(req, 'delete', 'attendance', rec.id, { ...rec, visits }, null, reason);
      tell(ctx, req, emp, { title: 'Your attendance was deleted', body: `${showDate(date)}. Reason: ${reason.replace(/[.\s]+$/, '')}.` });
    });
    res.json({ ok: true });
  });

  // A coach added by mistake goes completely. One with records leaves every list and can no longer sign in; what they did
  // stays in past reports and pay, and they can be brought back by setting the status to Active.
  const HISTORY = [['attendance', 'employee_id'], ['students', 'employee_id'], ['student_marks', 'employee_id'], ['event_trips', 'employee_id'], ['observations', 'employee_id'], ['pay_processed', 'employee_id'], ['social_posts', 'employee_id'], ['duties', 'employee_id']];
  api.delete('/employees/:id(\\d+)', superOnly, (req, res) => {
    const e = db.prepare('SELECT * FROM employees WHERE id = ?').get(Number(req.params.id));
    if (!e || e.removed_at) throw new HttpError(404, 'Coach not found.');
    const u = db.prepare('SELECT * FROM users WHERE employee_id = ?').get(e.id);
    if (u && u.role !== 'employee') throw new HttpError(409, `${e.full_name} is also an admin. Change their role under Settings first.`);
    const kept = HISTORY.some(([t, c]) => db.prepare(`SELECT 1 FROM ${t} WHERE ${c} = ? LIMIT 1`).get(e.id)) || !!(u && db.prepare('SELECT 1 FROM audit_log WHERE user_id = ? LIMIT 1').get(u.id)); // the audit log keeps naming who did what
    tx(db, () => {
      if (kept) {
        db.prepare("UPDATE employees SET status = 'inactive', removed_at = ?, updated_at = ? WHERE id = ?").run(nowIso(), nowIso(), e.id);
        if (u) { db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(u.id); db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id); db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(u.id); }
      } else { if (u) db.prepare('DELETE FROM users WHERE id = ?').run(u.id); db.prepare('DELETE FROM employees WHERE id = ?').run(e.id); }
      ctx.audit(req, 'delete', 'employee', e.id, e, null);
    });
    res.json({ ok: true, kept });
  });

  const mine = can('attendance.self');
  api.get('/notices/mine', mine, (req, res) => {
    const emp = req.user.employee_id; if (!emp) return res.json([]);
    const rows = db.prepare('SELECT id, title, body, created_at, seen_at FROM coach_notices WHERE employee_id = ? ORDER BY id DESC LIMIT 50').all(emp);
    db.prepare('UPDATE coach_notices SET seen_at = ? WHERE employee_id = ? AND seen_at IS NULL AND id <= ?').run(new Date(ctx.now()).toISOString(), emp, rows[0]?.id ?? 0);
    return res.json(rows);
  });
};
