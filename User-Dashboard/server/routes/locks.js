'use strict';
// Month lock: Super Admin only (pay.manage can never be granted to another role).
const { tx } = require('../db');
const { validate, HttpError } = require('../validate');
const { toLocal } = require('../time');
const { monthPay, monthName, lockOf, runLockNotices, COACH_USERS } = require('../services/locks');

const OPEN_HOURS = 20; // a newer open check-in can still be checked out by the coach

module.exports = function lockRoutes(api, ctx) {
  const { db, can } = ctx;
  const manage = can('pay.manage');
  const thisMonth = () => toLocal(ctx.now(), ctx.tz()).date.slice(0, 7);
  const back = (m, n) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 - n, 1)).toISOString().slice(0, 7);
  const monthOf = (req) => {
    const m = String(req.params.month);
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(m)) throw new HttpError(400, 'Choose a month.');
    if (m > thisMonth()) throw new HttpError(400, 'This month has not started yet.');
    return m;
  };
  const stillIn = (month) => db.prepare(`SELECT e.full_name FROM attendance a JOIN employees e ON e.id = a.employee_id
    WHERE a.work_date LIKE ? AND a.check_in_at IS NOT NULL AND a.check_out_at IS NULL AND a.check_in_at > ? ORDER BY e.full_name`)
    .all(`${month}-%`, new Date(ctx.now() - OPEN_HOURS * 3600000).toISOString()).map((r) => r.full_name);

  api.get('/months', manage, (req, res) => {
    const now = thisMonth();
    const months = Array.from({ length: 12 }, (_, i) => back(now, i)).map((month) => {
      const { coaches } = monthPay(ctx, { month }); const sum = (k) => coaches.reduce((n, c) => n + c[k], 0);
      const l = db.prepare('SELECT l.locked_at, u.display_name AS locked_by FROM month_locks l LEFT JOIN users u ON u.id = l.locked_by WHERE l.month = ?').get(month);
      return { month, days: new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate(), current: month === now, locked: !!l, locked_at: l?.locked_at || null, locked_by: l?.locked_by || null,
        told: l ? db.prepare('SELECT COUNT(*) c FROM month_lock_notices WHERE month = ? AND locked_at = ?').get(month, l.locked_at).c : 0,
        sessions: coaches.reduce((n, c) => n + c.lines.length, 0), amount_paise: sum('amount_paise'), open_count: sum('open_count'), still_in: l ? [] : stillIn(month), no_rate: coaches.filter((c) => c.unpriced_minutes > 0).map((c) => c.full_name),
        pending_leave: l ? 0 : db.prepare("SELECT COUNT(*) c FROM leave_requests WHERE status = 'pending' AND from_date <= ? AND to_date >= ?").get(`${month}-31`, `${month}-01`).c };
    });
    const coaches = db.prepare(`SELECT COUNT(*) c ${COACH_USERS}`).get().c;
    const phones = db.prepare(`SELECT COUNT(*) c ${COACH_USERS} AND EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.user_id = u.id)`).get().c;
    res.json({ coaches, phones, months });
  });

  api.post('/months/:month/lock', manage, async (req, res, next) => {
    try {
      const month = monthOf(req);
      tx(db, () => {
        if (lockOf(db, month)) throw new HttpError(409, `${monthName(month)} is already locked.`);
        const inside = stillIn(month);
        if (inside.length) throw new HttpError(409, `${inside.join(', ')} ${inside.length === 1 ? 'is' : 'are'} still checked in. Lock the month after check-out.`);
        const { coaches } = monthPay(ctx, { month });
        db.prepare('INSERT INTO month_locks (month, locked_at, locked_by, pay_json) VALUES (?, ?, ?, ?)').run(month, new Date(ctx.now()).toISOString(), req.user.id, JSON.stringify(coaches));
        ctx.audit(req, 'lock', 'month_lock', null, null, { month });
      });
      // The month is locked whatever happens to the notifications; missed phones are tried again by the timer.
      const told = await runLockNotices(ctx).catch((e) => { console.error('Lock notifications failed:', e); return 0; });
      res.json({ ok: true, told });
    } catch (e) { next(e); }
  });

  api.post('/months/:month/unlock', manage, (req, res) => {
    const month = monthOf(req);
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, min: 5, max: 500, label: 'Reason' } });
    tx(db, () => {
      if (!db.prepare('DELETE FROM month_locks WHERE month = ?').run(month).changes) throw new HttpError(409, `${monthName(month)} is not locked.`);
      db.prepare('DELETE FROM month_lock_notices WHERE month = ?').run(month); // the next lock tells everyone again
      ctx.audit(req, 'unlock', 'month_lock', null, { month }, null, reason);
    });
    res.json({ ok: true });
  });
};
