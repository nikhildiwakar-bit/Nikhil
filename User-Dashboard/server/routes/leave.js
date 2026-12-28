'use strict';
const { tx, nowIso } = require('../db');
const { validate, HttpError } = require('../validate');
const { addDays } = require('../time');
const { todayLocal, workDates } = require('../services/roster');

const { assertOpen } = require('../services/locks');

const BACKDATE_DAYS = 30;

module.exports = function leaveRoutes(api, ctx) {
  const { db, can } = ctx;
  const fieldErr = (f) => new HttpError(400, 'Please fix the highlighted fields.', f);

  const workingDaysIn = (employeeId, from, to) => workDates(ctx, employeeId, from, to);

  // Balance per leave type for an employee and calendar year. Unpaid types have no limit.
  function balances(employeeId, year) {
    const types = db.prepare('SELECT * FROM leave_types WHERE active = 1 ORDER BY name COLLATE NOCASE').all();
    const sum = db.prepare(`SELECT COALESCE(SUM(days), 0) s FROM leave_requests
                            WHERE employee_id = ? AND leave_type_id = ? AND status = ? AND substr(from_date, 1, 4) = ?`);
    return types.map((t) => {
      const used = sum.get(employeeId, t.id, 'approved', String(year)).s;
      const pending = sum.get(employeeId, t.id, 'pending', String(year)).s;
      return { leave_type_id: t.id, name: t.name, paid: !!t.paid, quota: t.paid ? t.annual_quota : null, used, pending,
        available: t.paid ? t.annual_quota - used - pending : null };
    });
  }

  const LIST_SQL = `
    SELECT r.*, t.name AS leave_type, e.code, e.full_name, e.department_id, d.name AS department_name, u.display_name AS decided_by_name
    FROM leave_requests r
    JOIN leave_types t ON t.id = r.leave_type_id
    JOIN employees e ON e.id = r.employee_id
    LEFT JOIN departments d ON d.id = e.department_id
    LEFT JOIN users u ON u.id = r.decided_by`;

  api.get('/leave/me', can('leave.apply'), (req, res) => {
    if (!req.user.employee_id) return res.json({ linked: false });
    const year = /^\d{4}$/.test(req.query.year || '') ? req.query.year : todayLocal(ctx).slice(0, 4);
    res.json({
      linked: true, year,
      balances: balances(req.user.employee_id, year),
      requests: db.prepare(`${LIST_SQL} WHERE r.employee_id = ? ORDER BY r.from_date DESC, r.id DESC`).all(req.user.employee_id),
    });
  });

  api.get('/leave/balance/:employeeId', can('leave.approve', 'employees.view'), (req, res) => {
    const year = /^\d{4}$/.test(req.query.year || '') ? req.query.year : todayLocal(ctx).slice(0, 4);
    res.json(balances(Number(req.params.employeeId), year));
  });

  api.post('/leave', can('leave.apply'), (req, res) => {
    if (!req.user.employee_id) throw new HttpError(409, 'Your account is not linked to a coach record.');
    const v = validate(req.body, {
      leave_type_id: { type: 'int', required: true, min: 1, label: 'Leave type' },
      from_date: { type: 'date', required: true, label: 'From' },
      to_date: { type: 'date', required: true, label: 'To' },
      reason: { type: 'string', required: true, min: 3, max: 500, label: 'Reason' },
    });
    const empId = req.user.employee_id;
    const type = db.prepare('SELECT * FROM leave_types WHERE id = ? AND active = 1').get(v.leave_type_id);
    if (!type) throw fieldErr({ leave_type_id: 'Choose a leave type.' });
    if (v.to_date < v.from_date) throw fieldErr({ to_date: '"To" must be on or after "From".' });
    if (v.from_date.slice(0, 4) !== v.to_date.slice(0, 4)) throw fieldErr({ to_date: 'A request cannot span two calendar years. Split it into two requests.' });
    const today = todayLocal(ctx);
    if (v.from_date < addDays(today, -BACKDATE_DAYS)) throw fieldErr({ from_date: `Leave can be back-dated by at most ${BACKDATE_DAYS} days.` });
    if (v.to_date > addDays(today, 365)) throw fieldErr({ to_date: 'Leave can be applied at most a year ahead.' });
    const emp = db.prepare('SELECT joining_date FROM employees WHERE id = ?').get(empId);
    if (v.from_date < emp.joining_date) throw fieldErr({ from_date: 'Leave cannot start before your joining date.' });
    const days = workingDaysIn(empId, v.from_date, v.to_date).length;
    if (!days) throw fieldErr({ to_date: 'These dates contain no working days.' });

    assertOpen(db, v.from_date, v.to_date);

    const id = tx(db, () => {
      const overlap = db.prepare(`SELECT from_date, to_date FROM leave_requests WHERE employee_id = ? AND status IN ('pending','approved')
                                  AND from_date <= ? AND to_date >= ?`).get(empId, v.to_date, v.from_date);
      if (overlap) throw new HttpError(409, `You already have a leave request for ${overlap.from_date} to ${overlap.to_date}.`);
      if (type.paid) {
        const b = balances(empId, v.from_date.slice(0, 4)).find((x) => x.leave_type_id === type.id);
        if (b.available < days) throw new HttpError(409, `Not enough ${type.name} balance: ${b.available} day(s) available (including pending requests), ${days} requested.`);
      }
      const r = db.prepare(`INSERT INTO leave_requests (employee_id, leave_type_id, from_date, to_date, days, reason, status, created_at)
                            VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`).run(empId, type.id, v.from_date, v.to_date, days, v.reason, nowIso());
      const id = Number(r.lastInsertRowid);
      ctx.audit(req, 'apply', 'leave_request', id, null, { ...v, days });
      return id;
    });
    res.status(201).json({ id, days });
  });

  api.get('/leave/requests', can('leave.approve'), (req, res) => {
    const where = []; const args = [];
    if (req.query.status) { where.push('r.status = ?'); args.push(String(req.query.status)); }
    if (req.query.department_id) { where.push('e.department_id = ?'); args.push(Number(req.query.department_id)); }
    if (req.query.leave_type_id) { where.push('r.leave_type_id = ?'); args.push(Number(req.query.leave_type_id)); }
    if (req.query.q) { where.push('(e.full_name LIKE ? OR e.code LIKE ?)'); const q = `%${String(req.query.q).slice(0, 100)}%`; args.push(q, q); }
    res.json(db.prepare(`${LIST_SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
                         ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.from_date DESC, r.id DESC LIMIT 1000`).all(...args));
  });

  // Approve or reject. Approval writes an 'on_leave' attendance row for every working day in the range.
  api.post('/leave/:id/decide', can('leave.approve'), (req, res) => {
    const v = validate(req.body, {
      decision: { type: 'enum', required: true, values: ['approve', 'reject'], label: 'Decision' },
      note: { type: 'string', max: 500, label: 'Note' },
    });
    const out = tx(db, () => {
      const r = db.prepare('SELECT * FROM leave_requests WHERE id = ?').get(req.params.id);
      if (!r) throw new HttpError(404, 'Leave request not found.');
      if (r.status !== 'pending') throw new HttpError(409, `This request is already ${r.status}.`);
      if (req.user.employee_id && req.user.employee_id === r.employee_id) throw new HttpError(403, 'You cannot decide your own leave request.');
      if (v.decision === 'reject' && !v.note) throw fieldErr({ note: 'Please give a reason for rejecting.' });
      let markedDays = [];
      if (v.decision === 'approve') {
        assertOpen(db, r.from_date, r.to_date);
        const type = db.prepare('SELECT * FROM leave_types WHERE id = ?').get(r.leave_type_id);
        if (type.paid) {
          const used = db.prepare(`SELECT COALESCE(SUM(days),0) s FROM leave_requests WHERE employee_id = ? AND leave_type_id = ? AND status = 'approved' AND substr(from_date,1,4) = ?`)
            .get(r.employee_id, r.leave_type_id, r.from_date.slice(0, 4)).s;
          if (used + r.days > type.annual_quota) throw new HttpError(409, `Approving would exceed the ${type.name} quota (${used} of ${type.annual_quota} used).`);
        }
        const days = workingDaysIn(r.employee_id, r.from_date, r.to_date);
        const worked = db.prepare(`SELECT work_date FROM attendance WHERE employee_id = ? AND work_date BETWEEN ? AND ? AND check_in_at IS NOT NULL`)
          .all(r.employee_id, r.from_date, r.to_date).map((x) => x.work_date);
        if (worked.length) throw new HttpError(409, `This coach has check-ins on ${worked.join(', ')}. Correct those days or ask them to change the request.`);
        const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(r.employee_id);
        const shiftId = emp.shift_id || ctx.org().default_shift_id;
        for (const d of days) {
          const existing = db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND work_date = ?').get(r.employee_id, d);
          if (existing) {
            db.prepare(`UPDATE attendance SET status='on_leave', leave_request_id=?, source='leave', late_minutes=0, early_minutes=0, worked_minutes=0, updated_at=? WHERE id=?`)
              .run(r.id, nowIso(), existing.id);
            ctx.audit(req, 'leave_applied', 'attendance', existing.id, existing, { status: 'on_leave', leave_request_id: r.id });
          } else {
            db.prepare(`INSERT INTO attendance (employee_id, work_date, shift_id, status, leave_request_id, source, created_at, updated_at)
                        VALUES (?, ?, ?, 'on_leave', ?, 'leave', ?, ?)`).run(r.employee_id, d, shiftId, r.id, nowIso(), nowIso());
          }
          markedDays.push(d);
        }
      }
      const status = v.decision === 'approve' ? 'approved' : 'rejected';
      db.prepare('UPDATE leave_requests SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?')
        .run(status, req.user.id, nowIso(), v.note, r.id);
      ctx.audit(req, v.decision, 'leave_request', r.id, { status: r.status }, { status, note: v.note, attendance_days: markedDays });
      return { status, attendance_days: markedDays };
    });
    res.json(out);
  });

  // Cancel: the employee may cancel their own pending request; an approver may cancel an approved one,
  // which removes the leave days from attendance.
  api.post('/leave/:id/cancel', (req, res) => {
    const out = tx(db, () => {
      const r = db.prepare('SELECT * FROM leave_requests WHERE id = ?').get(req.params.id);
      if (!r) throw new HttpError(404, 'Leave request not found.');
      const own = req.user.employee_id === r.employee_id;
      if (r.status === 'pending') {
        if (!own && !req.perms.has('leave.approve')) throw new HttpError(403, 'You do not have permission to do this.');
      } else if (r.status === 'approved') {
        if (!req.perms.has('leave.approve') || own) throw new HttpError(403, 'Only an approver (not the applicant) can cancel approved leave.');
      } else {
        throw new HttpError(409, `This request is already ${r.status}.`);
      }
      let removed = 0;
      if (r.status === 'approved') {
        assertOpen(db, r.from_date, r.to_date);
        removed = Number(db.prepare(`DELETE FROM attendance WHERE leave_request_id = ? AND status = 'on_leave' AND check_in_at IS NULL`).run(r.id).changes);
      }
      db.prepare("UPDATE leave_requests SET status = 'cancelled', decided_by = ?, decided_at = ? WHERE id = ?").run(req.user.id, nowIso(), r.id);
      ctx.audit(req, 'cancel', 'leave_request', r.id, { status: r.status }, { status: 'cancelled', attendance_days_removed: removed });
      return { removed };
    });
    res.json({ ok: true, ...out });
  });
};
