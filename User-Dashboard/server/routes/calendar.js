'use strict';
// One month of everything that has a date. scope=mine: a coach's own events, leave and students' birthdays.
// scope=all: what the signed-in admin may already see elsewhere, and nothing more.
const { LEAD_NAMES } = require('../services/eventplan');
const { HttpError } = require('../validate');
const { todayLocal } = require('../services/roster');

module.exports = function calendarRoutes(api, ctx) {
  const { db, can } = ctx;
  const ADMIN = ['events.manage', 'leave.approve', 'students.manage', 'social.manage'];

  api.get('/calendar', can('attendance.self', ...ADMIN), (req, res) => {
    const month = String(req.query.month || todayLocal(ctx).slice(0, 7));
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) throw new HttpError(400, 'Choose a valid month.');
    const [y, m] = month.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const from = `${month}-01`; const to = `${month}-${last}`;
    const all = req.query.scope === 'all';
    if (all && !ADMIN.some((p) => req.perms.has(p))) throw new HttpError(403, 'You do not have permission to do this.');
    const me = req.user.employee_id;
    if (!all && !me) throw new HttpError(409, 'Your account is not linked to a coach record.');
    const items = [];

    if (!all || req.perms.has('events.manage')) {
      for (const e of db.prepare(`SELECT ev.*, i.outcome, ${LEAD_NAMES('ev.id')} AS lead_name, (SELECT COUNT(*) FROM event_members x WHERE x.event_id = ev.id) AS going FROM events ev LEFT JOIN event_info i ON i.event_id = ev.id
        WHERE ev.start_date <= ? AND ev.end_date >= ? ${all ? '' : 'AND EXISTS (SELECT 1 FROM event_members m WHERE m.event_id = ev.id AND m.employee_id = ?)'}`).all(to, from, ...(all ? [] : [me]))) {
        items.push({ type: 'event', id: e.id, title: e.name, detail: [e.venue, e.outcome === 'cancelled' ? 'not taking place' : '', e.lead_name ? `in charge: ${e.lead_name}` : '', all ? `${e.going} coach${e.going === 1 ? '' : 'es'}` : ''].filter(Boolean).join(' · '), from: e.start_date, to: e.end_date });
      }
    }
    if (!all || req.perms.has('leave.approve')) {
      for (const l of db.prepare(`SELECT l.*, t.name AS type_name, e.full_name FROM leave_requests l JOIN leave_types t ON t.id = l.leave_type_id JOIN employees e ON e.id = l.employee_id
        WHERE l.status IN ('approved','pending') AND l.from_date <= ? AND l.to_date >= ? ${all ? '' : 'AND l.employee_id = ?'}`).all(to, from, ...(all ? [] : [me]))) {
        items.push({ type: 'leave', id: l.id, title: all ? `${l.full_name} on leave` : 'On leave', detail: l.type_name + (l.status === 'pending' ? ' · waiting for approval' : ''), from: l.from_date, to: l.to_date });
      }
    }
    if (all ? req.perms.has('students.manage') : req.perms.has('students.own')) {
      for (const s of db.prepare(`SELECT s.id, s.full_name, s.birth_date, s.employee_id, e.full_name AS coach_name FROM students s JOIN employees e ON e.id = s.employee_id
        WHERE s.removed_at IS NULL AND substr(s.birth_date, 6, 2) = ? ${all ? '' : 'AND s.employee_id = ?'}`).all(month.slice(5), ...(all ? [] : [me]))) {
        const age = y - Number(s.birth_date.slice(0, 4));
        if (age < 1) continue;
        const day = `${month}-${String(Math.min(Number(s.birth_date.slice(8)), last)).padStart(2, '0')}`; // 29 February falls on the 28th in other years
        items.push({ type: 'birthday', id: s.id, coach_id: s.employee_id, title: `${s.full_name}’s birthday`, detail: `Turns ${age}${all ? ` · ${s.coach_name}` : ''}`, from: day, to: day });
      }
    }
    if (all && req.perms.has('social.manage')) {
      for (const p of db.prepare("SELECT id, title, platform, status, post_date FROM social_posts WHERE post_date BETWEEN ? AND ?").all(from, to)) {
        items.push({ type: 'post', id: p.id, title: p.title, detail: `Social post · ${p.status}`, from: p.post_date, to: p.post_date });
      }
    }
    const order = { event: 0, leave: 1, birthday: 2, post: 3 };
    items.sort((a, b) => order[a.type] - order[b.type] || a.from.localeCompare(b.from) || a.title.localeCompare(b.title));
    res.json({ month, today: todayLocal(ctx), items });
  });
};
