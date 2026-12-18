'use strict';
const { buildDays, todayLocal, orgInfo } = require('../services/roster');
const { summarise } = require('../services/reports');
const { addDays, isoWeekday, monthBounds } = require('../time');

module.exports = function dashboardRoutes(api, ctx) {
  const { db, can } = ctx;

  api.get('/dashboard', can('dashboard.org'), (req, res) => {
    const today = todayLocal(ctx);
    const { workingDays } = orgInfo(ctx);
    const locationId = req.query.location_id ? Number(req.query.location_id) : null;
    const totalEmployees = locationId
      ? db.prepare("SELECT COUNT(*) c FROM employees WHERE status <> 'inactive' AND location_id = ?").get(locationId).c
      : db.prepare("SELECT COUNT(*) c FROM employees WHERE status <> 'inactive'").get().c;
    const todayRows = buildDays(ctx, { from: today, to: today, locationId });
    const t = summarise(todayRows);
    const checkedIn = todayRows.filter((r) => r.open).length;

    // Last 14 days, working days only.
    const from = addDays(today, -13);
    const range = buildDays(ctx, { from, to: today, locationId });
    const trend = [];
    for (let d = from; d <= today; d = addDays(d, 1)) {
      if (!workingDays.includes(isoWeekday(d))) continue;
      const s = summarise(range.filter((r) => r.date === d));
      trend.push({ date: d, present: s.present, half_day: s.half_day, absent: s.absent, on_leave: s.on_leave, late: s.late_count, attendance_pct: s.attendance_pct });
    }

    // Today by department.
    const byDept = new Map();
    for (const r of todayRows) {
      const k = r.department_name || '(No department)';
      if (!byDept.has(k)) byDept.set(k, []);
      byDept.get(k).push(r);
    }
    const departments = [...byDept.entries()].map(([name, list]) => {
      const s = summarise(list);
      return { name, present: s.present + s.half_day, absent: s.absent, on_leave: s.on_leave, attendance_pct: s.attendance_pct };
    }).sort((a, b) => a.name.localeCompare(b.name));

    const byLoc = new Map();
    for (const r of todayRows) {
      const k = r.location_name || '(No location)';
      if (!byLoc.has(k)) byLoc.set(k, []);
      byLoc.get(k).push(r);
    }
    const locations = [...byLoc.entries()].map(([name, list]) => {
      const s = summarise(list);
      return { name, present: s.present + s.half_day, absent: s.absent, on_leave: s.on_leave, total: new Set(list.map((x) => x.employee_id)).size, attendance_pct: s.attendance_pct };
    }).sort((a, b) => a.name.localeCompare(b.name));
    const refusedToday = db.prepare("SELECT COUNT(*) c FROM audit_log WHERE action IN ('check_in_refused','check_out_refused') AND at >= ?").get(new Date(ctx.now() - 86400000).toISOString()).c;

    const recent = db.prepare(`
      SELECT a.id, a.at, a.user_name, a.action, a.entity, a.entity_id, a.reason, e.full_name, e.code
      FROM audit_log a
      LEFT JOIN attendance t ON a.entity = 'attendance' AND t.id = a.entity_id
      LEFT JOIN leave_requests l ON a.entity = 'leave_request' AND l.id = a.entity_id
      LEFT JOIN employees e ON e.id = COALESCE(t.employee_id, l.employee_id, json_extract(a.after_json, '$.employee_id'))
      WHERE a.action IN ('check_in','check_out','correct','apply','approve','reject','cancel','check_in_refused','check_out_refused')
      ORDER BY a.id DESC LIMIT 12`).all();

    const month = summarise(buildDays(ctx, { ...monthBounds(today.slice(0, 7)), locationId }));
    res.json({
      today, is_working_day: workingDays.includes(isoWeekday(today)),
      kpis: {
        total_employees: totalEmployees,
        present: t.present + t.half_day, checked_in_now: checkedIn,
        absent: t.absent, late: t.late_count, on_leave: t.on_leave, on_event: t.on_event,
        attendance_pct: t.attendance_pct, month_attendance_pct: month.attendance_pct,
        pending_leave: db.prepare("SELECT COUNT(*) c FROM leave_requests WHERE status = 'pending'").get().c,
      },
      trend, departments, locations, refused_24h: refusedToday, recent,
    });
  });

  // Employee's own month summary (for the employee dashboard).
  api.get('/dashboard/me', can('attendance.self'), (req, res) => {
    if (!req.user.employee_id) return res.json({ linked: false });
    const today = todayLocal(ctx);
    const rows = buildDays(ctx, { ...monthBounds(today.slice(0, 7)), employeeId: req.user.employee_id });
    res.json({ linked: true, month: today.slice(0, 7), summary: summarise(rows),
      recent: rows.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 7) });
  });
};
