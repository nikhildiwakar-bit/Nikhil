'use strict';
// Month lock. A locked month is final: no check-in, correction, leave, event duty, student mark or rate change can touch it,
// and its pay is the copy saved at the moment of locking. Every coach is told on the phone.
const { HttpError } = require('../validate');
const { payFor } = require('./pay');
const { sendToUser } = require('./reminders');

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthName = (m) => `${MON[Number(m.slice(5)) - 1]}-${m.slice(0, 4)}`;
const lockOf = (db, month) => db.prepare('SELECT month, locked_at, pay_json FROM month_locks WHERE month = ?').get(month) || null;
const isLocked = (db, date) => !!db.prepare('SELECT 1 FROM month_locks WHERE month = ?').get(date.slice(0, 7));

// Refuses when any day from..to falls in a locked month.
function assertOpen(db, from, to = from) {
  const m = db.prepare('SELECT month FROM month_locks WHERE month BETWEEN ? AND ? ORDER BY month LIMIT 1').get(from.slice(0, 7), to.slice(0, 7));
  if (m) throw new HttpError(409, `${monthName(m.month)} is locked by the Super Admin, so nothing in it can be changed.`);
}

// Pay of a month: the saved copy when it is locked, otherwise worked out now. employeeId returns that coach only.
function monthPay(ctx, { month, employeeId = null }) {
  const lock = lockOf(ctx.db, month);
  if (!lock) return { locked_at: null, coaches: payFor(ctx, { month, employeeId }) };
  const saved = JSON.parse(lock.pay_json).filter((c) => !employeeId || c.employee_id === employeeId);
  return { locked_at: lock.locked_at, coaches: employeeId && !saved.length ? payFor(ctx, { month, employeeId }) : saved };
}

const COACH_USERS = `FROM users u JOIN employees e ON e.id = u.employee_id WHERE u.active = 1 AND e.status <> 'inactive'`;
const DAYS = 3; // a phone that cannot be reached is tried again for this long

// Tells every coach about a new lock, once each. Runs right after locking and with the reminder timer; passes never overlap.
function runLockNotices(ctx) {
  const pass = async () => {
    const { db } = ctx; const since = new Date(ctx.now() - DAYS * 86400000).toISOString(); let sent = 0;
    for (const l of db.prepare('SELECT month, locked_at FROM month_locks WHERE locked_at >= ? ORDER BY locked_at').all(since)) {
      const users = db.prepare(`SELECT u.id ${COACH_USERS} AND EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.user_id = u.id)
        AND NOT EXISTS (SELECT 1 FROM month_lock_notices n WHERE n.user_id = u.id AND n.month = ? AND n.locked_at = ?)`).all(l.month, l.locked_at);
      await Promise.all(users.map(async (u) => {
        const n = await sendToUser(ctx, u.id, { title: `${monthName(l.month)} is locked`, body: 'Your attendance and pay for this month are final. Tap to see them.', kind: `lock-${l.month}`, ttl: DAYS * 86400, url: `/m/#pay?month=${l.month}` });
        if (!n) return;
        db.prepare('INSERT OR IGNORE INTO month_lock_notices (month, locked_at, user_id, sent_at) VALUES (?, ?, ?, ?)').run(l.month, l.locked_at, u.id, new Date(ctx.now()).toISOString());
        sent += 1;
      }));
    }
    return sent;
  };
  ctx.lockNotices = (ctx.lockNotices || Promise.resolve()).catch(() => {}).then(pass);
  return ctx.lockNotices;
}

module.exports = { assertOpen, isLocked, lockOf, monthPay, monthName, runLockNotices, COACH_USERS };
