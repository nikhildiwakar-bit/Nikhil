'use strict';
// Weekly timetable: each coach's sessions by weekday, with their own ground and timing, several a day if needed.
// A coach with a timetable follows it instead of a shift. Changes start today; earlier days keep the old one.
const { isoWeekday, hhmmToMin, minToHhmm, localToUtcMs } = require('../time');
const rules = require('../rules');

const EARLY_MIN = 60; // check-in opens this long before a session
const SELECT = `SELECT t.*, l.name AS location_name, l.address, l.latitude, l.longitude, l.radius_m, l.active AS location_active
  FROM timetable t JOIN locations l ON l.id = t.location_id`;

// All sessions ever planned, per coach.
function load(db, employeeId = null) {
  const m = new Map();
  for (const s of db.prepare(`${SELECT} ${employeeId ? 'WHERE t.employee_id = ?' : ''} ORDER BY t.weekday, t.start_time`).all(...(employeeId ? [employeeId] : []))) {
    if (!m.has(s.employee_id)) m.set(s.employee_id, []);
    m.get(s.employee_id).push(s);
  }
  return m;
}
const validOn = (list, date) => (list || []).filter((s) => s.valid_from <= date && (!s.valid_to || s.valid_to >= date));

// null: no timetable on this date, so the shift applies. []: a timetable, but no session on this weekday.
function slotsOn(list, date) {
  const v = validOn(list, date);
  return v.length ? v.filter((s) => s.weekday === isoWeekday(date)) : null;
}

// Rules for one session: present from 80% of it, half from 40%.
function slotShift(s, grace) {
  const len = hhmmToMin(s.end_time) - hhmmToMin(s.start_time);
  return { start_time: s.start_time, end_time: s.end_time, break_minutes: 0, grace_minutes: grace, full_day_minutes: Math.max(1, Math.floor(len * 0.8)), half_day_minutes: Math.max(1, Math.floor(len * 0.4)) };
}
// Rules for a whole day, used when an admin types in one check-in and check-out: gaps between sessions are a break.
function dayShift(slots, grace) {
  if (!slots || !slots.length) return null;
  const planned = slots.reduce((n, s) => n + hhmmToMin(s.end_time) - hhmmToMin(s.start_time), 0);
  const start = slots[0].start_time; const end = slots.map((s) => s.end_time).sort().pop();
  return { start_time: start, end_time: end, break_minutes: Math.max(0, hhmmToMin(end) - hhmmToMin(start) - planned), grace_minutes: grace, full_day_minutes: Math.max(1, Math.floor(planned * 0.8)), half_day_minutes: Math.max(1, Math.floor(planned * 0.4)) };
}

const externalName = (v) => `External: ${v.external}`;

// The day's sessions with what happened in each. state: next, now, missed, in, done.
function sessionsFor(slots, visits, date, nowMs, tz) {
  const left = visits.slice(); const away = visits.some((v) => v.external); // on external duty the day's sessions are not owed
  const of = (v) => ({ state: v.check_out_at ? 'done' : 'in', status: v.status, check_in_at: v.check_in_at, check_out_at: v.no_checkout ? null : v.check_out_at, ...(v.no_checkout ? { no_checkout: true } : {}), late_minutes: v.late_minutes, worked_minutes: v.worked_minutes, ...(v.external ? { external: v.external } : {}) });
  const out = (slots || []).map((s) => {
    const i = left.findIndex((v) => v.start_time && v.location_id === s.location_id && v.start_time < s.end_time && v.end_time > s.start_time);
    const base = { location_id: s.location_id, location_name: s.location_name, start_time: s.start_time, end_time: s.end_time };
    if (i >= 0) return { ...base, ...of(left.splice(i, 1)[0]) };
    const start = localToUtcMs(date, hhmmToMin(s.start_time), tz); const end = localToUtcMs(date, hhmmToMin(s.end_time), tz);
    if (away && nowMs >= end) return null;
    return { ...base, ...(away ? { optional: true } : {}), state: nowMs >= end ? 'missed' : nowMs >= start ? 'now' : 'next', opens_at: minToHhmm(Math.max(0, hhmmToMin(s.start_time) - EARLY_MIN)), open: nowMs >= start - EARLY_MIN * 60000 && nowMs < end };
  }).filter(Boolean);
  for (const v of left) out.push({ location_id: v.location_id, location_name: v.external ? externalName(v) : v.location_name, start_time: v.start_time, end_time: v.end_time, extra: true, ...of(v) });
  return out;
}

// All sessions attended: present. None: absent. Anything between: half day. Sessions still to come do not count yet.
function dayStatus(sessions) {
  if (sessions.some((s) => s.state === 'in' || s.external)) return 'present';
  const st = sessions.map((s) => (s.state === 'missed' ? 'absent' : s.state === 'done' ? s.status : null)).filter(Boolean);
  if (!st.length) return null;
  return st.every((x) => x === 'present') ? 'present' : st.every((x) => x === 'absent') ? 'absent' : 'half_day';
}

const visitsOf = (db, attendanceId) => db.prepare('SELECT v.*, l.name AS location_name FROM attendance_visits v LEFT JOIN locations l ON l.id = v.location_id WHERE v.attendance_id = ? ORDER BY v.check_in_at').all(attendanceId);

// Late and early by the clock; present / half / absent by the time spent inside the session.
function evaluateVisit({ inMs, outMs, visit, grace, workDate, tz }) {
  const shift = visit.start_time ? slotShift(visit, grace) : null;
  const ev = rules.evaluate({ checkInMs: inMs, checkOutMs: outMs, shift, workDate, tz });
  if (shift && outMs != null) {
    const start = localToUtcMs(workDate, hhmmToMin(visit.start_time), tz); const o = Math.min(outMs, localToUtcMs(workDate, hhmmToMin(visit.end_time), tz));
    ev.status = rules.evaluate({ checkInMs: Math.min(o, Math.max(inMs, start)), checkOutMs: o, shift, workDate, tz }).status;
  }
  return ev;
}

// Same coach, same weekday, times that cross. Returns the first pair, or null.
function clash(slots) {
  for (let i = 0; i < slots.length; i += 1) for (let j = i + 1; j < slots.length; j += 1) {
    const [a, b] = [slots[i], slots[j]];
    if (a.weekday === b.weekday && a.start_time < b.end_time && b.start_time < a.end_time) return [a, b];
  }
  return null;
}

// Replace a coach's timetable from `today` on. Unchanged sessions stay as they are.
function save(db, employeeId, slots, today, nowIso) {
  const same = (a, b) => a.weekday === b.weekday && a.location_id === b.location_id && a.start_time === b.start_time && a.end_time === b.end_time;
  const current = db.prepare('SELECT * FROM timetable WHERE employee_id = ? AND valid_to IS NULL').all(employeeId);
  for (const c of current) {
    if (slots.some((s) => same(s, c))) continue;
    if (c.valid_from >= today) db.prepare('DELETE FROM timetable WHERE id = ?').run(c.id);
    else db.prepare("UPDATE timetable SET valid_to = date(?, '-1 day') WHERE id = ?").run(today, c.id);
  }
  for (const s of slots) {
    if (current.some((c) => same(s, c))) continue;
    db.prepare('INSERT INTO timetable (employee_id, location_id, weekday, start_time, end_time, valid_from, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(employeeId, s.location_id, s.weekday, s.start_time, s.end_time, today, nowIso);
  }
  // The coach's main ground follows the timetable.
  if (slots.length) db.prepare(`UPDATE employees SET location_id = ? WHERE id = ? AND (location_id IS NULL OR location_id NOT IN (${slots.map(() => '?').join(',')}))`).run(slots[0].location_id, employeeId, ...slots.map((s) => s.location_id));
}

module.exports = { load, validOn, slotsOn, dayShift, sessionsFor, dayStatus, visitsOf, externalName, evaluateVisit, clash, save };
