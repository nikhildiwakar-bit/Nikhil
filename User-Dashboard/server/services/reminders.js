'use strict';
// Phone reminders for check-in and check-out, sent as web push so they arrive with the app closed.
// Four per shift at most: 5 minutes before start, once after the grace period if still not in,
// 5 minutes before the end, and once 10 minutes after the end if still checked in.
const { shiftFor, orgInfo, todayLocal } = require('./roster');
const { addDays, isoWeekday, hhmmToMin, localToUtcMs } = require('../time');

const MIN = 60000;
const LEAD = 5;            // minutes before start / end
const LATE_WINDOW = 60;    // a "forgot" reminder is not sent later than this (e.g. after the server was off)
const FORGOT_OUT = 10;

// Everything that should be on people's phones at this moment.
function dueReminders(ctx) {
  const { db } = ctx;
  const now = ctx.now();
  const { org, tz, workingDays } = orgInfo(ctx);
  if (!org.allow_self_checkin) return [];
  const out = [];
  const add = (e, date, kind, from, to, title, body) => {
    if (now >= from && now < to) out.push({ employee_id: e.id, work_date: date, kind, title, body, ttl: Math.ceil((to - now) / 1000) });
  };
  const today = todayLocal(ctx);
  const people = db.prepare(`SELECT e.* FROM employees e WHERE e.status <> 'inactive'
    AND EXISTS (SELECT 1 FROM users u JOIN push_subscriptions p ON p.user_id = u.id WHERE u.employee_id = e.id AND u.active = 1)
    AND NOT EXISTS (SELECT 1 FROM event_trips t WHERE t.employee_id = e.id AND t.end_at IS NULL)`).all();

  for (const e of people) {
    const open = db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND check_in_at IS NOT NULL AND check_out_at IS NULL').get(e.id);
    if (open) {
      const s = open.shift_id ? db.prepare('SELECT * FROM shifts WHERE id = ?').get(open.shift_id) : null;
      if (!s) continue;
      const end = localToUtcMs(open.work_date, hhmmToMin(s.end_time) + (s.end_time <= s.start_time ? 1440 : 0), tz);
      add(e, open.work_date, 'out_soon', end - LEAD * MIN, end, 'Check out soon', `Your shift ends at ${s.end_time}. Check out before you leave the ground.`);
      add(e, open.work_date, 'out_forgot', end + FORGOT_OUT * MIN, end + (FORGOT_OUT + LATE_WINDOW) * MIN, 'You have not checked out', `Your shift ended at ${s.end_time}. Check out now if you are still at the ground.`);
      continue;
    }
    const s = shiftFor(db, e, org);
    if (!s) continue;
    // Yesterday covers a shift just before midnight, tomorrow one just after it.
    for (const date of [addDays(today, -1), today, addDays(today, 1)]) {
      if (!workingDays.includes(isoWeekday(date)) || date < e.joining_date) continue;
      if (db.prepare('SELECT 1 FROM attendance WHERE employee_id = ? AND work_date = ?').get(e.id, date)) continue; // done, on leave or corrected
      if (db.prepare('SELECT 1 FROM event_trips WHERE employee_id = ? AND start_date <= ? AND end_date >= ?').get(e.id, date, date)) continue;
      const start = localToUtcMs(date, hhmmToMin(s.start_time), tz);
      const forgot = start + Math.max(LEAD, s.grace_minutes) * MIN;
      add(e, date, 'in_soon', start - LEAD * MIN, start, 'Check in soon', `Your shift starts at ${s.start_time}. Check in when you reach the ground.`);
      add(e, date, 'in_forgot', forgot, forgot + LATE_WINDOW * MIN, 'You have not checked in', `Your shift started at ${s.start_time}. Check in now if you are at the ground.`);
    }
  }
  return out;
}

// Sends to every phone of one user. A phone that has gone away is forgotten. Returns how many were reached.
async function sendToUser(ctx, userId, message) {
  const { db } = ctx;
  let reached = 0;
  for (const p of db.prepare('SELECT * FROM push_subscriptions WHERE user_id = ?').all(userId)) {
    try {
      await ctx.push.send({ endpoint: p.endpoint, keys: { p256dh: p.p256dh, auth: p.auth } }, JSON.stringify({ title: message.title, body: message.body, tag: message.kind }), message.ttl);
      reached += 1;
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(p.id);
      else console.error(`Reminder not delivered (${err.statusCode || err.code || err.message}); it is tried again while it still matters.`);
    }
  }
  return reached;
}

// One pass. Each reminder goes out once per coach, day and kind; a failed one is retried on the next pass.
async function runReminders(ctx) {
  const { db } = ctx;
  let sent = 0;
  for (const r of dueReminders(ctx)) {
    if (db.prepare('SELECT 1 FROM reminders_sent WHERE employee_id = ? AND work_date = ? AND kind = ?').get(r.employee_id, r.work_date, r.kind)) continue;
    let reached = 0;
    for (const u of db.prepare('SELECT id FROM users WHERE employee_id = ? AND active = 1').all(r.employee_id)) reached += await sendToUser(ctx, u.id, r);
    if (!reached) continue;
    db.prepare('INSERT OR IGNORE INTO reminders_sent (employee_id, work_date, kind, sent_at) VALUES (?, ?, ?, ?)').run(r.employee_id, r.work_date, r.kind, new Date(ctx.now()).toISOString());
    sent += 1;
  }
  return sent;
}

function startReminders(ctx, everyMs = 20000) {
  let running = false;
  const pass = async () => {
    if (running) return;
    running = true;
    try { await runReminders(ctx); } catch (err) { console.error('Reminder check failed:', err); } finally { running = false; }
  };
  pass();
  return setInterval(pass, everyMs);
}

module.exports = { dueReminders, runReminders, sendToUser, startReminders };
