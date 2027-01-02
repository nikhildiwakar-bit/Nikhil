'use strict';
// Responsibilities given to coaches, with or without an event. The coach is told on the phone and ticks it when it is done.
const { tell } = require('../services/notices');
const { tx } = require('../db');
const { validate, HttpError } = require('../validate');
const { todayLocal } = require('../services/roster');
const { sendToUser } = require('../services/reminders');
const plans = require('../services/eventplan');
const { markRead } = require('../services/news');

const SQL = `SELECT d.id, d.employee_id, d.event_id, d.title, d.note, d.due_date, d.created_at, d.done_at, e.full_name, ev.name AS event_name, u.display_name AS given_by
  FROM duties d JOIN employees e ON e.id = d.employee_id LEFT JOIN events ev ON ev.id = d.event_id LEFT JOIN users u ON u.id = d.created_by`;

module.exports = function dutyRoutes(api, ctx) {
  const { db, can } = ctx; const manage = can('events.manage'); const self = can('attendance.self');
  const at = () => new Date(ctx.now()).toISOString(); const fieldErr = (f) => new HttpError(400, 'Please fix the highlighted fields.', f);
  const state = (d) => ({ ...d, state: d.done_at ? 'done' : d.due_date && d.due_date < todayLocal(ctx) ? 'overdue' : 'open' });
  const find = (id, emp = null) => { const d = db.prepare(`${SQL} WHERE d.id = ?`).get(Number(id) || 0); if (!d || (emp && d.employee_id !== emp)) throw new HttpError(404, 'Responsibility not found.'); return d; };

  // Tells a coach on every phone they signed in on. What was saved stays saved whatever happens here.
  ctx.tellCoach = async (employeeId, message) => {
    const n = await Promise.all(db.prepare('SELECT id FROM users WHERE employee_id = ? AND active = 1').all(employeeId).map((u) => sendToUser(ctx, u.id, { ttl: 3 * 86400, ...message }).catch((e) => { console.error('Notification failed:', e); return 0; })));
    return n.some(Boolean);
  };

  api.get('/duties', manage, (req, res) => res.json(db.prepare(`${SQL} ORDER BY d.id DESC`).all().map(state)));
  api.post('/duties', manage, async (req, res, next) => {
    try {
      const v = validate(req.body, { employee_id: { type: 'int', required: true, min: 1, label: 'Coach' }, title: { type: 'string', required: true, min: 2, max: 120, label: 'Responsibility' }, event_id: { type: 'int', min: 1, label: 'Event' }, due_date: { type: 'date', label: 'Due date' }, note: { type: 'string', max: 500, default: '', label: 'Details' } });
      const e = db.prepare("SELECT id, full_name FROM employees WHERE id = ? AND status <> 'inactive'").get(v.employee_id); if (!e) throw fieldErr({ employee_id: 'Choose a coach.' });
      if (v.due_date && v.due_date < todayLocal(ctx)) throw fieldErr({ due_date: 'This date has passed.' });
      const ev = v.event_id && db.prepare('SELECT id, name FROM events WHERE id = ?').get(v.event_id); if (v.event_id && !ev) throw fieldErr({ event_id: 'This event was not found.' });
      if (ev && plans.isClosed(plans.planOf(db, ev.id))) throw fieldErr({ event_id: 'This event is closed.' });
      const id = tx(db, () => {
        const r = db.prepare('INSERT INTO duties (employee_id, event_id, title, note, due_date, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(e.id, v.event_id, v.title, v.note, v.due_date, req.user.id, at());
        ctx.audit(req, 'create', 'duty', Number(r.lastInsertRowid), null, { ...v, coach: e.full_name }); return Number(r.lastInsertRowid);
      });
      const told = await ctx.tellCoach(e.id, { kind: `duty-${id}`, url: `/m/#duties?id=${id}`, title: 'You have a new responsibility', body: `${v.title}${ev ? ` for ${ev.name}` : ''}${v.due_date ? `, by ${plans.showDate(v.due_date)}` : ''}.` });
      res.status(201).json({ id, told });
    } catch (err) { next(err); }
  });
  const setDone = (req, d) => {
    const { done } = validate(req.body, { done: { type: 'bool', required: true, label: 'Done' } });
    tx(db, () => { db.prepare('UPDATE duties SET done_at = ? WHERE id = ?').run(done ? d.done_at || at() : null, d.id); ctx.audit(req, done ? 'done' : 'reopen', 'duty', d.id, null, { title: d.title, employee_id: d.employee_id }); });
  };
  api.put('/duties/:id(\\d+)', manage, (req, res) => { setDone(req, find(req.params.id)); res.json({ ok: true }); });
  api.delete('/duties/:id(\\d+)', manage, (req, res) => {
    const d = find(req.params.id);
    tx(db, () => { db.prepare('DELETE FROM duties WHERE id = ?').run(d.id); ctx.audit(req, 'delete', 'duty', d.id, { title: d.title, coach: d.full_name }, null); tell(ctx, req, d.employee_id, { title: 'A responsibility was deleted', body: `${d.title}.` }); });
    res.json({ ok: true });
  });

  // ---------- A coach's own ----------
  const me = (req) => { if (!req.user.employee_id) throw new HttpError(409, 'Your account is not linked to a coach record.'); return req.user.employee_id; };
  ctx.dutiesOf = (emp) => db.prepare(`${SQL} WHERE d.employee_id = ? ORDER BY d.done_at IS NOT NULL, d.due_date IS NULL, d.due_date, d.id DESC`).all(emp).map(({ employee_id, full_name, ...d }) => state(d));
  api.get('/duties/mine', self, (req, res) => {
    const rows = ctx.dutiesOf(me(req)); markRead(ctx, me(req), 'duty', rows.map((d) => d.id)); res.json(rows);
  });
  api.put('/duties/mine/:id(\\d+)', self, (req, res) => { setDone(req, find(req.params.id, me(req))); res.json({ ok: true }); });
};
