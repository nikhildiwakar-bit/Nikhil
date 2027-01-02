'use strict';
// Report builder shared by the Reports screen and the Excel/PDF exports, so both show the same numbers.
// Attendance % = (present + 0.5 × half day) / (present + half day + absent) × 100. Leave days are excluded.
const { buildDays, todayLocal } = require('./roster');
const { addDays, startOfWeek, monthBounds, isValidDate } = require('../time');
const { HttpError } = require('../validate');

const REPORT_TYPES = {
  daily: 'Daily attendance',
  weekly: 'Weekly summary',
  monthly: 'Monthly summary',
  employee: 'Coach-wise report',
  department: 'Department-wise report',
  location: 'Location-wise report',
  late: 'Late arrivals',
  hours: 'Working hours',
};

function pct(present, half, absent) {
  const base = present + half + absent;
  return base ? Math.round(((present + half * 0.5) / base) * 1000) / 10 : null;
}

function summarise(rows) {
  const s = { working_days: 0, present: 0, half_day: 0, absent: 0, on_leave: 0, on_event: 0, late_count: 0, late_minutes: 0, early_count: 0, worked_minutes: 0 };
  for (const r of rows) {
    if (r.working_day) s.working_days += 1;
    if (r.status === 'present') s.present += 1;
    else if (r.status === 'half_day') s.half_day += 1;
    else if (r.status === 'absent') s.absent += 1;
    else if (r.status === 'on_leave') s.on_leave += 1;
    else if (r.status === 'on_event') s.on_event += 1;
    if (r.late_minutes > 0) { s.late_count += 1; s.late_minutes += r.late_minutes; }
    if (r.early_minutes > 0) s.early_count += 1;
    s.worked_minutes += r.worked_minutes;
  }
  const daysWorked = s.present + s.half_day;
  s.avg_worked_minutes = daysWorked ? Math.round(s.worked_minutes / daysWorked) : 0;
  s.attendance_pct = pct(s.present + s.on_event, s.half_day, s.absent); // event duty counts as present
  return s;
}

function groupBy(rows, keyFn) {
  const m = new Map();
  for (const r of rows) { const k = keyFn(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
  return m;
}

const C = (key, label, type = 'text') => ({ key, label, type });
const SUMMARY_COLS = [
  C('present', 'Present', 'int'), C('half_day', 'Half day', 'int'), C('absent', 'Absent', 'int'), C('on_event', 'On event', 'int'),
  C('late_count', 'Late', 'int'), C('early_count', 'Left early', 'int'), C('worked_minutes', 'Hours worked', 'minutes'),
  C('attendance_pct', 'Attendance %', 'pct'),
];

function resolveRange(ctx, type, q) {
  const today = todayLocal(ctx);
  if (type === 'daily') {
    const d = isValidDate(q.date) ? q.date : today;
    return { from: d, to: d };
  }
  if (type === 'weekly') {
    const start = startOfWeek(isValidDate(q.date) ? q.date : today);
    return { from: start, to: addDays(start, 6) };
  }
  if (type === 'monthly') {
    const ym = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.month || '') ? q.month : today.slice(0, 7);
    return monthBounds(ym);
  }
  const from = isValidDate(q.from) ? q.from : today.slice(0, 7) + '-01';
  const to = isValidDate(q.to) ? q.to : today;
  if (to < from) throw new HttpError(400, '"To" date must be on or after "From" date.');
  if (addDays(from, 366) < to) throw new HttpError(400, 'Choose a range of at most one year.');
  return { from, to };
}

function buildReport(ctx, type, q) {
  if (!REPORT_TYPES[type]) throw new HttpError(404, 'Unknown report.');
  const { from, to } = resolveRange(ctx, type, q);
  const departmentId = q.department_id ? Number(q.department_id) : null;
  const employeeId = q.employee_id ? Number(q.employee_id) : null;
  const locationId = q.location_id ? Number(q.location_id) : null;
  if (type === 'employee' && !employeeId) throw new HttpError(400, 'Choose a coach.');
  const days = buildDays(ctx, { from, to, departmentId, employeeId, locationId });
  const today = todayLocal(ctx);
  // Every active coach is listed, also one without a session in this period. With a location chosen, only who teaches there.
  const seen = new Set(days.map((r) => r.employee_id));
  const others = locationId || employeeId || from > today ? [] : ctx.db.prepare(`SELECT e.id AS employee_id, e.code, e.full_name, d.name AS department_name, l.name AS location_name FROM employees e
      LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN locations l ON l.id = e.location_id WHERE e.status <> 'inactive' AND e.joining_date <= ? AND (? IS NULL OR e.department_id = ?)`)
    .all(to, departmentId, departmentId).filter((e) => !seen.has(e.employee_id));
  const base = { type, title: REPORT_TYPES[type], from, to, generated_for_today: today };

  if (type === 'daily' || type === 'employee') {
    const off = type === 'daily' ? others.map((e) => ({ ...e, date: from, location_name: null, status: 'no_session', late_minutes: 0, early_minutes: 0, worked_minutes: 0 })) : [];
    const rows = [...days, ...off].sort((a, b) => a.date.localeCompare(b.date) || a.code.localeCompare(b.code));
    return { ...base,
      columns: [
        ...(type === 'employee' ? [C('date', 'Date', 'date')] : [C('code', 'Coach ID'), C('full_name', 'Name')]),
        C('location_name', 'Location'), C('external', 'External duty'), C('status', 'Status', 'status'), C('check_in_at', 'Check-in', 'time'), C('check_out_at', 'Check-out', 'time'),
        C('check_in_distance_m', 'Distance (m)', 'int'),
        C('late_minutes', 'Late (min)', 'int'), C('early_minutes', 'Early (min)', 'int'), C('worked_minutes', 'Worked', 'minutes'),
      ],
      rows, summary: summarise(days) };
  }

  if (type === 'department') {
    const groups = groupBy(days, (r) => r.department_name || '(No department)');
    const rows = [...groups.entries()].map(([dept, list]) => ({
      department_name: dept, employees: new Set(list.map((r) => r.employee_id)).size, ...summarise(list),
    })).sort((a, b) => a.department_name.localeCompare(b.department_name));
    return { ...base, columns: [C('department_name', 'Department'), C('employees', 'Employees', 'int'), ...SUMMARY_COLS], rows, summary: summarise(days) };
  }

  if (type === 'location') {
    const groups = groupBy(days, (r) => r.location_name || '(No location assigned)');
    const rows = [...groups.entries()].map(([loc, list]) => ({
      location_name: loc, employees: new Set(list.map((r) => r.employee_id)).size, ...summarise(list),
    })).sort((a, b) => a.location_name.localeCompare(b.location_name));
    return { ...base, columns: [C('location_name', 'Location'), C('employees', 'Employees', 'int'), ...SUMMARY_COLS], rows, summary: summarise(days) };
  }

  if (type === 'late') {
    const rows = days.filter((r) => r.late_minutes > 0).sort((a, b) => b.date.localeCompare(a.date) || b.late_minutes - a.late_minutes);
    return { ...base,
      columns: [C('date', 'Date', 'date'), C('code', 'Coach ID'), C('full_name', 'Name'), C('department_name', 'Department'),
        C('shift_name', 'Shift'), C('check_in_at', 'Check-in', 'time'), C('late_minutes', 'Late (min)', 'int')],
      rows, summary: { late_count: rows.length, late_minutes: rows.reduce((s, r) => s + r.late_minutes, 0) } };
  }

  // weekly, monthly, hours: one row per coach
  const groups = groupBy(days, (r) => r.employee_id);
  const rows = [...[...groups.values()].map((list) => {
    const e = list[0];
    return { employee_id: e.employee_id, code: e.code, full_name: e.full_name, department_name: e.department_name, location_name: e.location_name, ...summarise(list) };
  }), ...others.map((e) => ({ ...e, ...summarise([]) }))].sort((a, b) => a.code.localeCompare(b.code));
  const head = [C('code', 'Coach ID'), C('full_name', 'Name'), C('department_name', 'Department'), C('location_name', 'Location')];
  const columns = type === 'hours'
    ? [...head, C('present', 'Full days', 'int'), C('half_day', 'Half days', 'int'), C('worked_minutes', 'Total hours', 'minutes'), C('avg_worked_minutes', 'Average per day', 'minutes'), C('early_count', 'Left early', 'int')]
    : [...head, ...SUMMARY_COLS];
  return { ...base, columns, rows, summary: summarise(days) };
}

module.exports = { buildReport, summarise, pct, REPORT_TYPES };
