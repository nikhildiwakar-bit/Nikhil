'use strict';
// One coach's whole record for a month, a year or the last months: sessions, days, pay, children, tournaments, observations, responsibilities.
// The dashboard table, the coach page and every export read the same numbers from here.
const { LEAD_NAMES } = require('./eventplan');
const { buildDays, todayLocal } = require('./roster');
const { summarise } = require('./reports');
const { monthPay } = require('./locks');
const { HttpError } = require('../validate');

const lastDay = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).toISOString().slice(0, 10);
const shift = (m, n) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1)).toISOString().slice(0, 7);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (m) => `${MON[Number(m.slice(5)) - 1]}-${m.slice(0, 4)}`;
const avg = (n, by, digits = 1) => (by ? Math.round((n / by) * 10 ** digits) / 10 ** digits : null);

// period: 2026-12 (a month), 2026 (a year), last5 or last12 (that many months, this one included).
function periodOf(ctx, value) {
  const today = todayLocal(ctx); const now = today.slice(0, 7); const v = String(value || now);
  // Days before the first attendance record are not absences: the app was not in use yet.
  const start = ctx.db.prepare('SELECT MIN(work_date) d FROM attendance').get().d || today;
  let from; let to; let label;
  if (/^20\d{2}-(0[1-9]|1[0-2])$/.test(v)) { from = v; to = v; label = monthLabel(v); }
  else if (/^20\d{2}$/.test(v)) { from = `${v}-01`; to = `${v}-12`; label = `Year ${v}`; }
  else if (v === 'last5' || v === 'last12') { const n = Number(v.slice(4)); from = shift(now, 1 - n); to = now; label = `Last ${n} months`; }
  else throw new HttpError(400, 'Choose a month or a year.');
  if (from > now) throw new HttpError(400, 'This period has not started yet.');
  const months = []; for (let m = from; m <= to && m <= now; m = shift(m, 1)) months.push(m);
  const first = start.slice(0, 7); const options = [{ value: 'last5', label: 'Last 5 months' }, { value: 'last12', label: 'Last 12 months' }];
  for (let y = Number(now.slice(0, 4)); y >= Number(first.slice(0, 4)); y -= 1) options.push({ value: String(y), label: `Year ${y}` });
  for (let i = 0; i < 24 && shift(now, -i) >= first; i += 1) options.push({ value: shift(now, -i), label: monthLabel(shift(now, -i)) });
  if (!options.some((o) => o.value === v)) options.push({ value: v, label });
  return { value: v, label, months, from: `${from}-01`, to: lastDay(to), today, now, start, options };
}

// A day typed in by an admin can cover several planned sessions; any other line is one visit.
const sessionsIn = (l) => (l.open ? 0 : l.planned ? l.planned.split(', ').length : 1);

function build(ctx, period, employeeId = null) {
  const { db } = ctx; const { months, today, now, start } = period; const one = employeeId ? [employeeId] : [];
  const pays = new Map(months.map((m) => [m, new Map(monthPay(ctx, { month: m, employeeId }).coaches.map((c) => [c.employee_id, c]))]));
  const paid = new Map(db.prepare(`SELECT p.*, u.display_name AS by_name FROM pay_processed p LEFT JOIN users u ON u.id = p.processed_by WHERE p.month BETWEEN ? AND ?`).all(months[0], months[months.length - 1]).map((r) => [`${r.employee_id}|${r.month}`, r]));
  const from = period.from > start ? period.from : start; const days = new Map();
  for (const r of buildDays(ctx, { from, to: period.to, employeeId })) {
    if (r.date === today && r.status === 'absent' && !r.record_id) continue; // today is not over
    if (!days.has(r.employee_id)) days.set(r.employee_id, []); days.get(r.employee_id).push(r);
  }
  const locked = new Set(db.prepare('SELECT month FROM month_locks').all().map((r) => r.month));
  const people = db.prepare(`SELECT id, code, full_name, status, joining_date FROM employees ${employeeId ? 'WHERE id = ?' : ''} ORDER BY full_name COLLATE NOCASE`).all(...one);
  return people.filter((e) => employeeId || e.status !== 'inactive' || months.some((m) => pays.get(m).get(e.id)?.lines.length)).map((e) => {
    const lines = []; const mine = days.get(e.id) || [];
    const rows = months.filter((m) => (m >= start.slice(0, 7) && m >= e.joining_date.slice(0, 7)) || pays.get(m).get(e.id)?.lines.length).map((m) => {
      const p = pays.get(m).get(e.id); const list = p?.lines || []; lines.push(...list); const done = paid.get(`${e.id}|${m}`); const amount = p?.amount_paise || 0; const d = summarise(mine.filter((r) => r.date.startsWith(m)));
      return { month: m, sessions: list.reduce((n, l) => n + sessionsIn(l), 0), minutes: p?.minutes || 0, came: d.present + d.half_day, absent: d.absent, on_leave: d.on_leave, on_event: d.on_event, rate_paise: p?.rate_paise ?? null, amount_paise: amount, unpriced_minutes: p?.unpriced_minutes || 0,
        state: done ? 'processed' : m === now && !locked.has(m) ? 'running' : amount ? 'pending' : p?.unpriced_minutes ? 'norate' : 'none', processed_at: done?.processed_at || null, processed_by: done ? done.by_name || 'Removed user' : null, processed_paise: done?.amount_paise ?? null };
    });
    const sum = (k) => rows.reduce((n, r) => n + r[k], 0); const d = summarise(mine);
    // Averages count finished months. The running month counts only when there is no other.
    const full = rows.filter((r) => r.month !== now); const base = full.length ? full : rows; const mean = (k, digits) => avg(base.reduce((n, r) => n + r[k], 0), base.length, digits);
    const marks = db.prepare("SELECT k.student_id, k.mark_date, s.full_name FROM student_marks k JOIN students s ON s.id = k.student_id WHERE k.employee_id = ? AND k.status = 'P' AND k.mark_date BETWEEN ? AND ? ORDER BY s.full_name COLLATE NOCASE").all(e.id, period.from, period.to);
    const places = new Map();
    for (const l of lines) if (!l.open) for (const name of (l.place || 'No place recorded').split(' + ')) { if (!places.has(name)) places.set(name, { place: name, sessions: 0, minutes: 0, dates: new Set() }); const x = places.get(name); x.sessions += l.place?.includes(' + ') ? 1 : sessionsIn(l); x.minutes += l.place?.includes(' + ') ? 0 : l.minutes; x.dates.add(l.date); }
    const events = db.prepare(`SELECT ev.id, ev.name, ev.kind, ev.venue, ev.start_date, ev.end_date, i.hosted, i.outcome, EXISTS (SELECT 1 FROM event_leads l WHERE l.event_id = ev.id AND l.employee_id = ?) AS in_charge, ${LEAD_NAMES('ev.id')} AS lead_name FROM events ev JOIN event_info i ON i.event_id = ev.id
      WHERE ev.start_date BETWEEN ? AND ? AND (in_charge OR EXISTS (SELECT 1 FROM event_members m WHERE m.event_id = ev.id AND m.employee_id = ?)) ORDER BY ev.start_date DESC, ev.id DESC`).all(e.id, period.from, period.to, e.id)
      .map((ev) => ({ ...ev, hosted: !!ev.hosted, in_charge: !!ev.in_charge, state: ev.outcome || (today < ev.start_date ? 'upcoming' : 'unsaid') }));
    const kids = new Map(); for (const k of marks) { if (!kids.has(k.mark_date)) kids.set(k.mark_date, []); kids.get(k.mark_date).push(k.full_name); }
    const past = events.filter((ev) => ev.state === 'held' || ev.state === 'unsaid'); const sessions = sum('sessions'); const amount = sum('amount_paise');
    const observations = db.prepare('SELECT o.id, o.obs_date, o.place, u.display_name AS observer_name FROM observations o LEFT JOIN users u ON u.id = o.observer_id WHERE o.employee_id = ? AND o.obs_date BETWEEN ? AND ? ORDER BY o.obs_date DESC, o.id DESC').all(e.id, period.from, period.to);
    const duties = db.prepare(`SELECT d.id, d.title, d.due_date, d.done_at, d.created_at, ev.name AS event_name FROM duties d LEFT JOIN events ev ON ev.id = d.event_id WHERE d.employee_id = ? AND (d.done_at IS NULL OR substr(d.created_at, 1, 10) BETWEEN ? AND ?) ORDER BY d.done_at IS NOT NULL, d.id DESC`).all(e.id, period.from, period.to);
    const pending = rows.filter((r) => r.state === 'pending');
    return {
      employee_id: e.id, code: e.code, full_name: e.full_name, status: e.status, rate_paise: rows[rows.length - 1]?.rate_paise ?? null,
      sessions, minutes: sum('minutes'), external_sessions: lines.filter((l) => l.kind === 'external' && !l.open).length, amount_paise: amount, unpriced_minutes: sum('unpriced_minutes'), session_paise: sessions ? Math.round(amount / sessions) : null,
      came: d.present + d.half_day, half_day: d.half_day, absent: d.absent, on_leave: d.on_leave, on_event: d.on_event, late: d.late_count, attendance_pct: d.attendance_pct,
      average: { months: base.length, amount_paise: mean('amount_paise', 0), sessions: mean('sessions'), minutes: mean('minutes', 0), came: mean('came'), absent: mean('absent') },
      children: new Set(marks.map((x) => x.student_id)).size, children_per_day: avg(marks.length, new Set(marks.map((x) => x.mark_date)).size), student_days: new Set(marks.map((x) => x.mark_date)).size,
      hosted: past.filter((ev) => ev.hosted).length, in_charge: past.filter((ev) => ev.in_charge).length, held: past.filter((ev) => ev.state === 'held').length, travelled: past.filter((ev) => !ev.hosted).length, cancelled: events.filter((ev) => ev.state === 'cancelled').length,
      observed: observations.length, duties_open: duties.filter((x) => !x.done_at).length, processed: rows.filter((r) => r.state === 'processed').length, pending: pending.length, pending_paise: pending.reduce((n, r) => n + r.amount_paise, 0), salary: pending.length ? 'pending' : rows.some((r) => r.state === 'norate') ? 'norate' : rows.some((r) => r.state === 'processed') ? 'processed' : rows.some((r) => r.state === 'running' && r.minutes) ? 'running' : 'none',
      days: mine.map((r) => ({ date: r.date, status: r.status, place: lines.filter((l) => l.date === r.date).map((l) => l.place).filter((v, i, all) => v && all.indexOf(v) === i).join(', ') || r.event_name || (r.check_in_at ? r.check_in_location_name : '') || '', check_in_at: r.check_in_at, check_out_at: r.check_out_at, children: kids.get(r.date) || [] })),
      months: rows, lines, events, observations, duties,
      places: [...places.values()].map(({ dates, ...x }) => ({ ...x, days: dates.size, children: new Set(marks.filter((k) => dates.has(k.mark_date)).map((k) => k.student_id)).size })).sort((a, b) => b.sessions - a.sessions),
    };
  });
}

// How many observations each person wrote in the period. Everyone who ever wrote one, or looks after the coaches' social media and events, is listed.
const observers = (ctx, period) => ctx.db.prepare(`SELECT u.id, u.display_name AS name, (SELECT COUNT(*) FROM observations o WHERE o.observer_id = u.id AND o.obs_date BETWEEN ? AND ?) AS count FROM users u
  WHERE EXISTS (SELECT 1 FROM observations o WHERE o.observer_id = u.id) OR u.id IN (SELECT user_id FROM social_plan) ORDER BY count DESC, name`).all(period.from, period.to);

module.exports = { periodOf, build, observers, monthLabel };
