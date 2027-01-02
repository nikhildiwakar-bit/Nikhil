'use strict';
const { buildDays, todayLocal, orgInfo, shiftFor, graceFor } = require('../services/roster');
const tt = require('../services/timetable');
const { absenceOn } = require('../services/daynotes');
const { summarise } = require('../services/reports');
const { addDays, isoWeekday, monthBounds, toLocal, hhmmToMin } = require('../time');

const { plan: socialPlan, postsIn } = require('../services/social');
const { startOfWeek } = require('../time');

module.exports = function dashboardRoutes(api, ctx) {
  const { db, can } = ctx;
  const AT = '(location_id = ? OR EXISTS (SELECT 1 FROM timetable t WHERE t.employee_id = employees.id AND t.location_id = ? AND t.valid_to IS NULL))';

  api.get('/dashboard', can('dashboard.org'), (req, res) => {
    const today = todayLocal(ctx);
    const { workingDays } = orgInfo(ctx);
    const locationId = req.query.location_id ? Number(req.query.location_id) : null;
    const totalEmployees = locationId
      ? db.prepare(`SELECT COUNT(*) c FROM employees WHERE status <> 'inactive' AND ${AT}`).get(locationId, locationId).c
      : db.prepare("SELECT COUNT(*) c FROM employees WHERE status <> 'inactive'").get().c;
    const todayRows = buildDays(ctx, { from: today, to: today, locationId, rawToday: true });
    const t = summarise(todayRows);
    const checkedIn = todayRows.filter((r) => r.open).length;

    // Last 14 days, working days only.
    const from = addDays(today, -13);
    const month30 = buildDays(ctx, { from: addDays(today, -30), to: today, locationId, rawToday: true });
    const range = month30.filter((r) => r.date >= from);
    // The graph: the last 30 finished days that had practice. Today is left out, it is not over yet.
    const graph = [];
    for (let d = addDays(today, -30); d < today; d = addDays(d, 1)) {
      const s = summarise(month30.filter((r) => r.date === d)); const came = s.present + s.half_day; const expected = came + s.on_event + s.absent;
      if (expected) graph.push({ date: d, came: came + s.on_event, expected, pct: s.attendance_pct });
    }
    const trend = [];
    for (let d = from; d <= today; d = addDays(d, 1)) {
      if (!workingDays.includes(isoWeekday(d)) && !range.some((r) => r.date === d && r.working_day)) continue;
      const s = summarise(range.filter((r) => r.date === d));
      trend.push({ date: d, present: s.present, half_day: s.half_day, absent: s.absent, late: s.late_count, attendance_pct: s.attendance_pct });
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
      return { name, present: s.present + s.half_day, absent: s.absent, attendance_pct: s.attendance_pct };
    }).sort((a, b) => a.name.localeCompare(b.name));

    const byLoc = new Map();
    for (const r of todayRows) {
      const k = r.location_name || '(No location)';
      if (!byLoc.has(k)) byLoc.set(k, []);
      byLoc.get(k).push(r);
    }
    const locations = [...byLoc.entries()].map(([name, list]) => {
      const s = summarise(list);
      return { name, present: s.present + s.half_day, absent: s.absent, total: new Set(list.map((x) => x.employee_id)).size, attendance_pct: s.attendance_pct };
    }).sort((a, b) => a.name.localeCompare(b.name));
    const refusedToday = db.prepare("SELECT COUNT(*) c FROM audit_log WHERE action IN ('check_in_refused','check_out_refused') AND at >= ?").get(new Date(ctx.now() - 86400000).toISOString()).c;

    // One line per coach for today: their own timings, and where they stand right now.
    const org = ctx.org(); const tz = ctx.tz();
    const nowMin = toLocal(ctx.now(), tz).minutes;
    const minutesOf = (iso) => { if (!iso) return null; const l = toLocal(iso, tz); return l.date > today ? 1440 + l.minutes : l.minutes; };
    const people = db.prepare(`SELECT *, (SELECT updated_at FROM employee_photos p WHERE p.employee_id = employees.id) AS photo_at FROM employees WHERE status <> 'inactive' ${locationId ? `AND ${AT}` : ''} ORDER BY full_name COLLATE NOCASE`).all(...(locationId ? [locationId, locationId] : []));
    const plans = tt.load(db);
    const rowOf = new Map(todayRows.map((r) => [r.employee_id, r]));
    const roster = people.map((e) => {
      const r = rowOf.get(e.id); const slots = tt.slotsOn(plans.get(e.id), today);
      const s = slots ? tt.dayShift(slots, graceFor(db, e, org)) : shiftFor(db, e, org);
      const sessions = r?.sessions || (slots ? [] : null);
      const start = s ? hhmmToMin(s.start_time) : null;
      const end = s ? hhmmToMin(s.end_time) + (s.end_time <= s.start_time ? 1440 : 0) : null;
      let state = 'off';
      if (r && r.open) state = 'in';
      else if (r && r.check_out_at) state = 'done';
      else if (r && r.status !== 'absent') state = r.status;
      else if (r && r.record_id) state = 'absent';
      else if (r) state = start === null || nowMin <= start + s.grace_minutes ? 'due' : nowMin < end ? 'missing' : 'absent';
      let next = null;
      // Several sessions a day: judge by the one that matters now, not by the whole day.
      if (sessions && r?.record_id && !r.corrected && ['done', 'absent', 'half_day'].includes(state)) {
        const n = sessions.find((x) => !x.optional && (x.state === 'now' || x.state === 'next'));
        if (n) next = hhmmToMin(n.start_time);
      }
      if (next !== null) state = nowMin <= next + s.grace_minutes ? 'due' : 'missing';
      else if (sessions && r && !r.record_id && state !== 'off' && r.status === 'absent') {
        const n = sessions.find((x) => !x.optional && (x.state === 'now' || x.state === 'next'));
        if (!n) state = 'absent'; else { next = hhmmToMin(n.start_time); state = nowMin <= next + s.grace_minutes ? 'due' : 'missing'; }
      }
      // Said so themselves, and has not checked in since.
      const absence = ['due', 'missing', 'absent'].includes(state) ? absenceOn(db, e.id, today)?.reason || null : null;
      if (absence) state = 'cannot';
      return { id: e.id, absence, full_name: e.full_name, photo_at: e.photo_at, next_start: next, sessions: sessions && sessions.filter((x) => x.start_time).map((x) => ({ start: hhmmToMin(x.start_time), end: hhmmToMin(x.end_time), location_name: x.location_name, state: x.state })),
        visits: sessions && sessions.filter((x) => x.check_in_at).map((x) => ({ in: minutesOf(x.check_in_at), out: minutesOf(x.check_out_at), late: x.late_minutes > 0 })), state, shift_start: start, shift_end: end, event_name: r?.event_name || (r?.external ? `External: ${r.external}` : null),
        in_min: r ? minutesOf(r.check_in_at) : null, out_min: r ? minutesOf(r.check_out_at) : null,
        late_minutes: r?.late_minutes || 0, worked_minutes: r?.worked_minutes || 0, location_name: r?.check_in_location_name || null };
    });

    // Attendance register: the same working days as the trend, one row per coach.
    const byDay = new Map(range.map((r) => [`${r.employee_id}|${r.date}`, r]));
    const register = { dates: trend.map((t) => t.date), rows: people.map((e) => ({ id: e.id, full_name: e.full_name,
      days: trend.map(({ date }) => {
        const r = byDay.get(`${e.id}|${date}`);
        if (!r) return null;
        return { status: date === today && !r.record_id && r.status === 'absent' ? 'waiting' : r.status, late: r.late_minutes > 0 };
      }) })) };

    const events = req.perms.has('events.manage')
      ? db.prepare(`SELECT ev.id, ev.name, ev.venue, ev.start_date, ev.end_date, (SELECT COUNT(*) FROM event_members m WHERE m.event_id = ev.id) AS members
          FROM events ev WHERE ev.end_date >= ? ORDER BY ev.start_date, ev.id LIMIT 4`).all(today) : null;
    const posts = req.perms.has('social.manage')
      ? db.prepare(`SELECT id, title, platform, post_date FROM social_posts WHERE status = 'planned' AND post_date <= ? ORDER BY post_date, id LIMIT 5`).all(addDays(today, 7))
        .map((p) => ({ ...p, overdue: p.post_date < today })) : null;

    const month = summarise(buildDays(ctx, { ...monthBounds(today.slice(0, 7)), locationId }));
    res.json({
      today, is_working_day: todayRows.some((r) => r.working_day) || (!todayRows.length && workingDays.includes(isoWeekday(today))),
      kpis: {
        total_employees: totalEmployees,
        present: t.present + t.half_day, checked_in_now: checkedIn,
        absent: t.absent, late: t.late_count, on_event: t.on_event,
        attendance_pct: t.attendance_pct, month_attendance_pct: month.attendance_pct,
      },
      now_min: nowMin, roster, register, events, posts, event_todo: req.perms.has('events.money') ? ctx.eventTodo(req.user.id) : null, new_comments: ctx.newObservationComments(req.user.id), social_due: req.perms.has('social.manage') && isoWeekday(today) >= socialPlan(db).weekday && !postsIn(db, startOfWeek(today)),
      trend, graph, departments, locations, refused_24h: refusedToday,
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
