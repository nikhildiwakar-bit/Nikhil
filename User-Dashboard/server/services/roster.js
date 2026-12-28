'use strict';
// Builds the per-employee, per-day attendance picture for a date range.
// Stored rows are used as they are; a working day with no row (on or after joining, not in the future)
// is reported as 'absent'. Non-working days with no row are left out.
const { toLocal, dateRange, isoWeekday } = require('../time');
const tt = require('./timetable');

function orgInfo(ctx) {
  const org = ctx.org();
  return { org, tz: org.timezone, workingDays: org.working_days.split(',').map(Number) };
}

function todayLocal(ctx) { return toLocal(ctx.now(), ctx.tz()).date; }

function shiftFor(db, employee, org) {
  const id = employee.shift_id || org.default_shift_id;
  return id ? db.prepare('SELECT * FROM shifts WHERE id = ?').get(id) : null;
}

// Late allowance for timetable sessions: the coach's shift, else the default shift, else 10 minutes.
const graceFor = (db, employee, org) => shiftFor(db, employee, org)?.grace_minutes ?? 10;

// The dates a coach is expected: timetable days, or the organization's working days.
function workDates(ctx, employeeId, from, to) {
  const { workingDays } = orgInfo(ctx); const plan = tt.load(ctx.db, employeeId).get(employeeId);
  return dateRange(from, to).filter((d) => { const s = tt.slotsOn(plan, d); return s ? s.length > 0 : workingDays.includes(isoWeekday(d)); });
}

function buildDays(ctx, { from, to, departmentId = null, employeeId = null, locationId = null }) {
  const { db } = ctx;
  const { workingDays, tz } = orgInfo(ctx);
  const today = todayLocal(ctx);
  const end = to > today ? today : to;
  const out = [];
  if (from > end) return out;

  const where = []; const args = [];
  if (departmentId) { where.push('e.department_id = ?'); args.push(departmentId); }
  if (employeeId) { where.push('e.id = ?'); args.push(employeeId); }
  if (locationId) { where.push('(e.location_id = ? OR EXISTS (SELECT 1 FROM timetable t WHERE t.employee_id = e.id AND t.location_id = ?))'); args.push(locationId, locationId); }
  const employees = db.prepare(`
    SELECT e.id, e.code, e.full_name, e.department_id, e.designation, e.joining_date, e.status, d.name AS department_name,
           e.location_id, l.name AS location_name
    FROM employees e LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN locations l ON l.id = e.location_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY e.code COLLATE NOCASE`).all(...args);

  const recs = db.prepare(`
    SELECT a.*, s.name AS shift_name, li.name AS check_in_location_name, lo.name AS check_out_location_name
    FROM attendance a LEFT JOIN shifts s ON s.id = a.shift_id
    LEFT JOIN locations li ON li.id = a.check_in_location_id LEFT JOIN locations lo ON lo.id = a.check_out_location_id
    WHERE a.work_date BETWEEN ? AND ? ${employeeId ? 'AND a.employee_id = ?' : ''}`)
    .all(from, end, ...(employeeId ? [employeeId] : []));
  const byKey = new Map(recs.map((r) => [`${r.employee_id}|${r.work_date}`, r]));

  // Event duty: every calendar day from the day they left to the day they returned (or today while still away).
  const trips = db.prepare(`SELECT t.*, ev.name AS event_name FROM event_trips t JOIN events ev ON ev.id = t.event_id
    WHERE t.start_date <= ? AND COALESCE(t.end_date, '9999-12-31') >= ? ${employeeId ? 'AND t.employee_id = ?' : ''}`)
    .all(end, from, ...(employeeId ? [employeeId] : []));
  const tripsBy = new Map();
  for (const t of trips) { if (!tripsBy.has(t.employee_id)) tripsBy.set(t.employee_id, []); tripsBy.get(t.employee_id).push(t); }

  const plans = tt.load(db, employeeId);
  const visits = new Map();
  for (const v of db.prepare(`SELECT v.*, l.name AS location_name FROM attendance_visits v JOIN attendance a ON a.id = v.attendance_id LEFT JOIN locations l ON l.id = v.location_id
    WHERE a.work_date BETWEEN ? AND ? ORDER BY v.check_in_at`).all(from, end)) { if (!visits.has(v.attendance_id)) visits.set(v.attendance_id, []); visits.get(v.attendance_id).push(v); }

  const dates = dateRange(from, end);
  for (const e of employees) {
    for (const d of dates) {
      const r = byKey.get(`${e.id}|${d}`);
      const slots = tt.slotsOn(plans.get(e.id), d);
      if (locationId && (slots?.length ? !slots.some((s) => s.location_id === locationId) : e.location_id !== locationId)) continue;
      const working = slots ? slots.length > 0 : workingDays.includes(isoWeekday(d));
      const seen = (r && visits.get(r.id)) || [];
      const plan = slots ? { sessions: tt.sessionsFor(slots, seen, d, ctx.now(), tz) } : {};
      if (slots?.length) {
        plan.location_ids = [...new Set(slots.map((s) => s.location_id))]; plan.location_id = plan.location_ids[0];
        plan.location_name = [...new Set(slots.map((s) => s.location_name))].join(' + ');
      }
      const planName = slots?.length ? slots.map((s) => `${s.start_time} to ${s.end_time}`).join(', ') : null;
      if (r) {
        // A session missed after the last check-out changes the day, so the status is worked out here, not read.
        const [first, last] = [seen[0], seen[seen.length - 1]];
        const status = seen.length && !r.corrected ? tt.dayStatus(plan.sessions || []) || r.status : r.status;
        out.push({ ...pick(e), ...plan, date: d, working_day: working, record_id: r.id, status, check_in_at: r.check_in_at,
          check_out_at: r.check_out_at, late_minutes: r.late_minutes, early_minutes: r.early_minutes,
          worked_minutes: r.worked_minutes, shift_name: r.shift_name || planName, corrected: !!r.corrected, source: r.source, external: [...new Set(seen.map((v) => v.external).filter(Boolean))].join(', ') || null,
          open: !!(r.check_in_at && !r.check_out_at),
          check_in_location_name: first?.external ? tt.externalName(first) : r.check_in_location_name, check_in_lat: r.check_in_lat, check_in_lng: r.check_in_lng,
          check_in_accuracy_m: r.check_in_accuracy_m, check_in_distance_m: r.check_in_distance_m,
          check_out_location_name: last?.external ? tt.externalName(last) : r.check_out_location_name, check_out_lat: r.check_out_lat, check_out_lng: r.check_out_lng,
          check_out_accuracy_m: r.check_out_accuracy_m, check_out_distance_m: r.check_out_distance_m });
      } else if ((tripsBy.get(e.id) || []).find((t) => t.start_date <= d && d <= (t.end_date || today))) {
        const t = tripsBy.get(e.id).find((x) => x.start_date <= d && d <= (x.end_date || today));
        out.push({ ...pick(e), ...plan, date: d, working_day: working, record_id: null, status: 'on_event', event_name: t.event_name, check_in_at: null, check_out_at: null,
          late_minutes: 0, early_minutes: 0, worked_minutes: 0, shift_name: null, corrected: false, source: 'event', open: false });
      } else if (working && d >= e.joining_date && e.status !== 'inactive') {
        out.push({ ...pick(e), ...plan, date: d, working_day: true, record_id: null, status: 'absent', check_in_at: null, check_out_at: null,
          late_minutes: 0, early_minutes: 0, worked_minutes: 0, shift_name: planName, corrected: false, source: null, open: false });
      }
    }
  }
  return out;
}

function pick(e) {
  return { employee_id: e.id, code: e.code, full_name: e.full_name, department_id: e.department_id,
    department_name: e.department_name, designation: e.designation, employee_status: e.status,
    location_id: e.location_id, location_name: e.location_name };
}

module.exports = { graceFor, workDates, buildDays, todayLocal, shiftFor, orgInfo };
