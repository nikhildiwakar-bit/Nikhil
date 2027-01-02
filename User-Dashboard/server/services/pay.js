'use strict';
// Pay from attendance: minutes coached × the hourly rate valid on that day. Nothing is stored, so a corrected day corrects the pay.
// Regular: the time between check-in and check-out that falls inside the session. External and extra sessions: all of it.
// Money is counted in paise, whole numbers only, and each line is rounded once.
const tt = require('./timetable');
const { toLocal, hhmmToMin, localToUtcMs } = require('../time');

const minute = (ms) => Math.floor(ms / 60000);
// Whole clock minutes of [in, out] inside [from, to]; without limits, all of them.
const span = (inMs, outMs, from = -Infinity, to = Infinity) => Math.max(0, minute(Math.min(outMs, to)) - minute(Math.max(inMs, from)));
const amountFor = (minutes, ratePaise) => (ratePaise == null ? null : Math.round((minutes * ratePaise) / 60));

function ratesOf(db, employeeId = null) {
  const m = new Map();
  for (const r of db.prepare(`SELECT employee_id, valid_from, rate_paise FROM pay_rates ${employeeId ? 'WHERE employee_id = ?' : ''} ORDER BY valid_from`).all(...(employeeId ? [employeeId] : []))) {
    if (!m.has(r.employee_id)) m.set(r.employee_id, []);
    m.get(r.employee_id).push({ valid_from: r.valid_from, rate_paise: r.rate_paise });
  }
  return m;
}
const rateOn = (list, date) => (list || []).filter((r) => r.valid_from <= date).pop()?.rate_paise ?? null;

const lastDay = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);

// One entry per coach with their lines and totals. employeeId limits every query to that coach.
function payFor(ctx, { month, employeeId = null }) {
  const { db } = ctx; const tz = ctx.tz(); const today = toLocal(ctx.now(), tz).date;
  const from = `${month}-01`; const to = lastDay(month); const one = employeeId ? [employeeId] : [];
  const rates = ratesOf(db, employeeId); const plans = tt.load(db, employeeId);
  const recs = db.prepare(`SELECT a.*, l.name AS location_name FROM attendance a LEFT JOIN locations l ON l.id = a.check_in_location_id
    WHERE a.work_date BETWEEN ? AND ? AND a.check_in_at IS NOT NULL ${employeeId ? 'AND a.employee_id = ?' : ''} ORDER BY a.work_date`).all(from, to, ...one);
  const lines = new Map();
  for (const a of recs) {
    const rate = rateOn(rates.get(a.employee_id), a.work_date);
    const add = (l) => {
      if (!lines.has(a.employee_id)) lines.set(a.employee_id, []);
      lines.get(a.employee_id).push({ date: a.work_date, corrected: !!a.corrected, rate_paise: rate, ...l, open: !l.check_out_at, no_checkout: !l.check_out_at && (!!l.no_checkout || ctx.now() - Date.parse(l.check_in_at) > 20 * 3600000), amount_paise: l.check_out_at ? amountFor(l.minutes, rate) : null });
    };
    const at = (hhmm) => localToUtcMs(a.work_date, hhmmToMin(hhmm), tz);
    const visits = tt.visitsOf(db, a.id);
    for (const v of visits) {
      const [i, o] = [Date.parse(v.check_in_at), !v.no_checkout && v.check_out_at && Date.parse(v.check_out_at)];
      add({ kind: v.external ? 'external' : v.start_time ? 'regular' : 'extra', place: v.external || v.location_name || '', planned: v.start_time ? `${v.start_time} to ${v.end_time}` : null, status: v.status,
        check_in_at: v.check_in_at, check_out_at: o ? v.check_out_at : null, no_checkout: v.no_checkout, minutes: !o ? 0 : v.start_time ? span(i, o, at(v.start_time), at(v.end_time)) : span(i, o) });
    }
    if (visits.length) continue;
    // A day an admin typed in, or a coach on a plain shift.
    const slots = a.shift_id ? [] : tt.slotsOn(plans.get(a.employee_id), a.work_date) || [];
    const [i, o] = [Date.parse(a.check_in_at), !a.no_checkout && a.check_out_at && Date.parse(a.check_out_at)];
    add({ kind: 'regular', place: slots.length ? [...new Set(slots.map((s) => s.location_name))].join(' + ') : a.location_name || '', planned: slots.map((s) => `${s.start_time} to ${s.end_time}`).join(', ') || null, status: a.status,
      check_in_at: a.check_in_at, check_out_at: o ? a.check_out_at : null, no_checkout: a.no_checkout, minutes: !o ? 0 : slots.length ? slots.reduce((n, s) => n + span(i, o, at(s.start_time), at(s.end_time)), 0) : a.worked_minutes });
  }
  const people = db.prepare(`SELECT id, code, full_name, status FROM employees ${employeeId ? 'WHERE id = ?' : ''} ORDER BY full_name COLLATE NOCASE`).all(...one);
  return people.filter((e) => employeeId || e.status !== 'inactive' || lines.has(e.id)).map((e) => {
    const list = lines.get(e.id) || []; const sum = (k, f = () => true) => list.filter(f).reduce((n, l) => n + (l[k] || 0), 0);
    const on = to < today ? to : today < from ? from : today;
    return { employee_id: e.id, code: e.code, full_name: e.full_name, rate_paise: rateOn(rates.get(e.id), on), rates: rates.get(e.id) || [], lines: list,
      regular_minutes: sum('minutes', (l) => l.kind === 'regular'), external_minutes: sum('minutes', (l) => l.kind === 'external'), extra_minutes: sum('minutes', (l) => l.kind === 'extra'),
      minutes: sum('minutes'), amount_paise: sum('amount_paise'), unpriced_minutes: sum('minutes', (l) => l.rate_paise == null), open_count: list.filter((l) => l.open).length };
  });
}

module.exports = { payFor, ratesOf };
