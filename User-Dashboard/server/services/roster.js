'use strict';
// Builds the per-employee, per-day attendance picture for a date range.
// Stored rows are used as they are; a working day with no row (on or after joining, not in the future)
// is reported as 'absent'. Non-working days with no row are left out.
const { toLocal, dateRange, isoWeekday } = require('../time');

function orgInfo(ctx) {
  const org = ctx.org();
  return { org, tz: org.timezone, workingDays: org.working_days.split(',').map(Number) };
}

function todayLocal(ctx) { return toLocal(ctx.now(), ctx.tz()).date; }

function shiftFor(db, employee, org) {
  const id = employee.shift_id || org.default_shift_id;
  return id ? db.prepare('SELECT * FROM shifts WHERE id = ?').get(id) : null;
}

function buildDays(ctx, { from, to, departmentId = null, employeeId = null, locationId = null }) {
  const { db } = ctx;
  const { workingDays } = orgInfo(ctx);
  const today = todayLocal(ctx);
  const end = to > today ? today : to;
  const out = [];
  if (from > end) return out;

  const where = []; const args = [];
  if (departmentId) { where.push('e.department_id = ?'); args.push(departmentId); }
  if (employeeId) { where.push('e.id = ?'); args.push(employeeId); }
  if (locationId) { where.push('e.location_id = ?'); args.push(locationId); }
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

  const dates = dateRange(from, end);
  for (const e of employees) {
    for (const d of dates) {
      const r = byKey.get(`${e.id}|${d}`);
      const working = workingDays.includes(isoWeekday(d));
      if (r) {
        out.push({ ...pick(e), date: d, working_day: working, record_id: r.id, status: r.status, check_in_at: r.check_in_at,
          check_out_at: r.check_out_at, late_minutes: r.late_minutes, early_minutes: r.early_minutes,
          worked_minutes: r.worked_minutes, shift_name: r.shift_name, corrected: !!r.corrected, source: r.source,
          open: !!(r.check_in_at && !r.check_out_at),
          check_in_location_name: r.check_in_location_name, check_in_lat: r.check_in_lat, check_in_lng: r.check_in_lng,
          check_in_accuracy_m: r.check_in_accuracy_m, check_in_distance_m: r.check_in_distance_m,
          check_out_location_name: r.check_out_location_name, check_out_lat: r.check_out_lat, check_out_lng: r.check_out_lng,
          check_out_accuracy_m: r.check_out_accuracy_m, check_out_distance_m: r.check_out_distance_m });
      } else if ((tripsBy.get(e.id) || []).find((t) => t.start_date <= d && d <= (t.end_date || today))) {
        const t = tripsBy.get(e.id).find((x) => x.start_date <= d && d <= (x.end_date || today));
        out.push({ ...pick(e), date: d, working_day: working, record_id: null, status: 'on_event', event_name: t.event_name, check_in_at: null, check_out_at: null,
          late_minutes: 0, early_minutes: 0, worked_minutes: 0, shift_name: null, corrected: false, source: 'event', open: false });
      } else if (working && d >= e.joining_date && e.status !== 'inactive') {
        out.push({ ...pick(e), date: d, working_day: true, record_id: null, status: 'absent', check_in_at: null, check_out_at: null,
          late_minutes: 0, early_minutes: 0, worked_minutes: 0, shift_name: null, corrected: false, source: null, open: false });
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

module.exports = { buildDays, todayLocal, shiftFor, orgInfo };
