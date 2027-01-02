'use strict';
const open = require('../services/open');
const { tx, nowIso } = require('../db');
const { validate, HttpError } = require('../validate');
const { todayLocal } = require('../services/roster');
const { openTrip } = require('../services/trips');
const { needSelfie, save: saveSelfie } = require('../services/selfies');
const { addDays } = require('../time');
const { assertOpen } = require('../services/locks');
const plans = require('../services/eventplan');
const dayNotes = require('../services/daynotes');

module.exports = function eventRoutes(api, ctx) {
  const { db, can } = ctx;
  const fieldErr = (f) => new HttpError(400, 'Please fix the highlighted fields.', f);

  const spec = {
    name: { type: 'string', required: true, max: 80, label: 'Event name' },
    kind: { type: 'enum', required: true, values: ['tournament', 'camp', 'other'], label: 'Type' },
    venue: { type: 'string', max: 120, default: '', label: 'City / venue' },
    start_date: { type: 'date', required: true, label: 'Start date' },
    end_date: { type: 'date', required: true, label: 'End date' },
    notes: { type: 'string', max: 500, default: '', label: 'Notes' },
  };
  const memberIds = (body) => {
    const ids = Array.isArray(body.member_ids) ? [...new Set(body.member_ids.map(Number))] : [];
    if (ids.some((n) => !Number.isInteger(n) || n < 1)) throw fieldErr({ member_ids: 'Members are not valid.' });
    for (const id of ids) if (!db.prepare('SELECT 1 FROM employees WHERE id = ?').get(id)) throw fieldErr({ member_ids: 'A selected coach was not found.' });
    return ids;
  };
  // Who hosts it, and the coaches in charge. A field left out keeps what is saved. A coach in charge is always one of the coaches going.
  const aboutHost = (body, ids, before = { hosted: 0, lead_ids: [] }) => {
    const v = validate(body, { hosted: { type: 'bool', default: !!before.hosted } }); if (body.lead_ids === undefined) return { hosted: v.hosted ? 1 : 0, lead_ids: before.lead_ids.filter((x) => ids.includes(x)) };
    const leads = Array.isArray(body.lead_ids) ? [...new Set(body.lead_ids.map(Number))] : null;
    if (!leads || leads.some((x) => !Number.isInteger(x) || !db.prepare('SELECT 1 FROM employees WHERE id = ?').get(x))) throw fieldErr({ lead_ids: 'Choose the coaches in charge from the list.' });
    for (const x of leads) if (!ids.includes(x)) ids.push(x);
    return { hosted: v.hosted ? 1 : 0, lead_ids: leads };
  };
  const saveLeads = (id, leads) => { db.prepare('DELETE FROM event_leads WHERE event_id = ?').run(id); for (const e of leads) db.prepare('INSERT INTO event_leads (event_id, employee_id) VALUES (?, ?)').run(id, e);
    db.prepare("DELETE FROM coach_reads WHERE kind = 'lead' AND ref = ? AND employee_id NOT IN (SELECT employee_id FROM event_leads WHERE event_id = ?)").run(String(id), id); }; // put in charge again later: it is news again
  // Every coach newly put in charge and every newly added coach hears about it on the phone.
  async function tellTeam(id, v, leads, added) {
    const when = `${plans.showDate(v.start_date)}${v.end_date !== v.start_date ? ` to ${plans.showDate(v.end_date)}` : ''}${v.venue ? `, ${v.venue}` : ''}`; if (v.end_date < todayLocal(ctx)) return { told: 0, people: 0 };
    const people = [...new Set([...leads, ...added])];
    const done = await Promise.all(people.map((e) => ctx.tellCoach(e, { kind: `event-${id}`, url: `/m/#event?id=${id}`, title: leads.includes(e) ? `You are in charge of ${v.name}` : `You are on the team for ${v.name}`, body: `${when}. Tap to say if you are going and fill your checklist.` })));
    return { told: done.filter(Boolean).length, people: people.length };
  }
  const checkDates = (v) => { if (v.end_date < v.start_date) throw fieldErr({ end_date: 'The end date cannot be before the start date.' }); };
  const phase = (ev, today) => (today < ev.start_date ? 'upcoming' : today > ev.end_date ? 'completed' : 'ongoing');

  // Admins see every event; everyone else only the events they are part of.
  api.get('/events', can('events.manage', 'attendance.self'), (req, res) => {
    const today = todayLocal(ctx);
    const manage = req.perms.has('events.manage');
    const rows = manage
      ? db.prepare('SELECT * FROM events ORDER BY start_date DESC, id DESC').all()
      : db.prepare(`SELECT ev.* FROM events ev JOIN event_members m ON m.event_id = ev.id AND m.employee_id = ?
                    ORDER BY ev.start_date DESC, ev.id DESC`).all(req.user.employee_id ?? -1);
    const about = (ev) => { // money only for Super Admins; a coach gets neither
      if (!manage) return {};
      const s = plans.summary(ctx, ev.id, req.perms.has('events.money'));
      return { hosted: !!s.info.hosted, lead_name: s.info.lead_name, outcome: s.info.outcome, closed: s.closed, pending: s.pending, players_going: s.players_going, ...(req.perms.has('events.money') ? { approved_paise: s.money.approved_paise, used_paise: s.money.used_paise, to_come_paise: s.money.to_come_paise, overdue: s.returns.some((r) => r.state === 'overdue'), mine: s.plan.manager_id === req.user.id, manager_name: s.plan.manager_name } : {}) };
    };
    res.json(rows.map((ev) => ({
      ...ev, phase: phase(ev, today), ...about(ev),
      members: db.prepare('SELECT COUNT(*) c FROM event_members WHERE event_id = ?').get(ev.id).c,
      away_now: db.prepare('SELECT COUNT(*) c FROM event_trips WHERE event_id = ? AND end_at IS NULL').get(ev.id).c,
      returned: db.prepare('SELECT COUNT(*) c FROM event_trips WHERE event_id = ? AND end_at IS NOT NULL').get(ev.id).c,
    })));
  });

  api.get('/events/:id', can('events.manage'), (req, res) => {
    const ev = db.prepare('SELECT * FROM events WHERE id = ?').get(req.params.id);
    if (!ev) throw new HttpError(404, 'Event not found.');
    const members = db.prepare(`
      SELECT e.id AS employee_id, e.code, e.full_name, t.id AS trip_id, t.start_date AS trip_start, t.end_date AS trip_end, t.source
      FROM event_members m JOIN employees e ON e.id = m.employee_id
      LEFT JOIN event_trips t ON t.event_id = m.event_id AND t.employee_id = m.employee_id
      WHERE m.event_id = ? ORDER BY e.full_name COLLATE NOCASE`).all(ev.id);
    const info = plans.infoOf(db, ev.id);
    res.json({ ...ev, hosted: !!info.hosted, lead_ids: info.lead_ids, lead_name: info.lead_name, outcome: info.outcome, phase: phase(ev, todayLocal(ctx)), members });
  });

  api.post('/events', can('events.manage'), async (req, res, next) => { try {
    const v = validate(req.body, spec); checkDates(v);
    const ids = memberIds(req.body); const host = aboutHost(req.body, ids);
    const id = tx(db, () => {
      const r = db.prepare('INSERT INTO events (name, kind, venue, start_date, end_date, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(v.name, v.kind, v.venue, v.start_date, v.end_date, v.notes, nowIso());
      const id = Number(r.lastInsertRowid);
      for (const e of ids) db.prepare('INSERT INTO event_members (event_id, employee_id) VALUES (?, ?)').run(id, e);
      db.prepare('INSERT INTO event_plans (event_id, manager_id, reminded_on) VALUES (?, ?, ?)').run(id, plans.defaultManager(db), todayLocal(ctx));
      plans.addStarter(db, id);
      db.prepare('INSERT INTO event_info (event_id, hosted) VALUES (?, ?)').run(id, host.hosted); saveLeads(id, host.lead_ids);
      ctx.audit(req, 'create', 'event', id, null, { ...v, ...host, member_ids: ids });
      return id;
    });
    res.status(201).json({ id, ...(await tellTeam(id, v, host.lead_ids, ids)) });
  } catch (e) { next(e); } });

  api.put('/events/:id', can('events.manage'), async (req, res, next) => { try {
    const before = db.prepare('SELECT * FROM events WHERE id = ?').get(req.params.id);
    if (!before) throw new HttpError(404, 'Event not found.');
    if (plans.isClosed(plans.planOf(db, before.id))) throw new HttpError(409, 'This event is closed. Reopen it to make changes.');
    const v = validate(req.body, spec); checkDates(v);
    const ids = memberIds(req.body); const was = plans.infoOf(db, before.id); const host = aboutHost(req.body, ids, was); let added = [];
    tx(db, () => {
      const current = db.prepare('SELECT employee_id FROM event_members WHERE event_id = ?').all(before.id).map((r) => r.employee_id);
      for (const e of current.filter((x) => !ids.includes(x))) {
        if (db.prepare('SELECT 1 FROM event_trips WHERE event_id = ? AND employee_id = ?').get(before.id, e)) {
          throw new HttpError(409, 'A coach who already has event duty recorded cannot be removed from this event.');
        }
        db.prepare('DELETE FROM event_members WHERE event_id = ? AND employee_id = ?').run(before.id, e);
        db.prepare('DELETE FROM event_replies WHERE event_id = ? AND employee_id = ?').run(before.id, e);
        db.prepare('DELETE FROM event_ticks WHERE employee_id = ? AND item_id IN (SELECT id FROM event_checklist WHERE event_id = ?)').run(e, before.id);
      }
      added = ids.filter((x) => !current.includes(x)); db.prepare('UPDATE event_info SET hosted = ? WHERE event_id = ?').run(host.hosted, before.id); saveLeads(before.id, host.lead_ids);
      for (const e of added) db.prepare('INSERT INTO event_members (event_id, employee_id) VALUES (?, ?)').run(before.id, e);
      db.prepare('UPDATE events SET name=?, kind=?, venue=?, start_date=?, end_date=?, notes=? WHERE id=?')
        .run(v.name, v.kind, v.venue, v.start_date, v.end_date, v.notes, before.id);
      db.prepare('UPDATE event_plans SET close1_at = NULL, close1_by = NULL, close2_at = NULL, close2_by = NULL WHERE event_id = ?').run(before.id);
      ctx.audit(req, 'update', 'event', before.id, { ...before, lead_ids: was.lead_ids }, { ...v, ...host, member_ids: ids });
    });
    res.json({ ok: true, ...(await tellTeam(before.id, v, host.lead_ids.filter((x) => !was.lead_ids.includes(x)), added)) });
  } catch (e) { next(e); } });

  // ---------- Self: press In when you leave, Out when you are back ----------
  api.post('/events/:id/start', can('attendance.self'), needSelfie, (req, res) => {
    if (!req.user.employee_id) throw new HttpError(409, 'Your account is not linked to a coach record.');
    const empId = req.user.employee_id;
    const ev = db.prepare('SELECT * FROM events WHERE id = ?').get(req.params.id);
    if (!ev || !db.prepare('SELECT 1 FROM event_members WHERE event_id = ? AND employee_id = ?').get(ev.id, empId)) throw new HttpError(404, 'This event is not assigned to you.');
    if (plans.infoOf(db, ev.id).outcome === 'cancelled') throw new HttpError(409, 'This event is not taking place.');
    const today = todayLocal(ctx);
    if (today < addDays(ev.start_date, -1)) throw new HttpError(409, `This event starts on ${ev.start_date}. You can start travel the day before.`);
    assertOpen(db, today);
    if (today > ev.end_date) throw new HttpError(409, 'This event has ended. Ask the admin to record your duty.');
    if (openTrip(db, empId)) throw new HttpError(409, 'You are already on event duty. Check out first.');
    const inside = open.openSession(db, empId);
    if (inside && !open.isOver(db, inside, ctx.now(), ctx.tz())) {
      throw new HttpError(409, 'You are checked in for a session. Check out first.');
    }
    const id = tx(db, () => {
      open.closeForgotten(ctx, req, empId);
      const r = db.prepare("INSERT INTO event_trips (event_id, employee_id, start_date, start_at, source, created_at) VALUES (?, ?, ?, ?, 'self', ?)")
        .run(ev.id, empId, today, new Date(ctx.now()).toISOString(), nowIso());
      db.prepare("INSERT INTO event_replies (event_id, employee_id, going, at) VALUES (?, ?, 1, ?) ON CONFLICT (event_id, employee_id) DO UPDATE SET going = 1").run(ev.id, empId, new Date(ctx.now()).toISOString());
      dayNotes.clearAbsence(db, empId, today); saveSelfie(ctx, req, 'event_start', today);
      ctx.audit(req, 'event_start', 'event_trip', Number(r.lastInsertRowid), null, { employee_id: empId, event_id: ev.id, start_date: today });
      return Number(r.lastInsertRowid);
    });
    res.status(201).json({ id, start_date: today });
  });

  api.post('/trips/end', can('attendance.self'), needSelfie, (req, res) => {
    if (!req.user.employee_id) throw new HttpError(409, 'Your account is not linked to a coach record.');
    const t = openTrip(db, req.user.employee_id);
    if (!t) throw new HttpError(409, 'You are not on event duty.');
    const today = todayLocal(ctx);
    tx(db, () => {
      db.prepare('UPDATE event_trips SET end_date = ?, end_at = ? WHERE id = ?').run(today < t.start_date ? t.start_date : today, new Date(ctx.now()).toISOString(), t.id);
      saveSelfie(ctx, req, 'event_end', today);
      ctx.audit(req, 'event_end', 'event_trip', t.id, { end_date: null }, { employee_id: t.employee_id, event_id: t.event_id, end_date: today });
    });
    res.json({ ok: true, end_date: today });
  });

  // ---------- Admin: record or correct a coach's event duty (reason required, audited) ----------
  const tripSpec = {
    start_date: { type: 'date', required: true, label: 'Left on' },
    end_date: { type: 'date', label: 'Returned on' },
    reason: { type: 'string', required: true, min: 5, max: 500, label: 'Reason' },
  };
  api.post('/trips', can('events.manage'), (req, res) => {
    const v = validate(req.body, { ...tripSpec, event_id: { type: 'int', required: true, min: 1 }, employee_id: { type: 'int', required: true, min: 1 } });
    if (v.end_date && v.end_date < v.start_date) throw fieldErr({ end_date: 'The return date cannot be before the leaving date.' });
    assertOpen(db, v.start_date, v.end_date || todayLocal(ctx));
    if (!db.prepare('SELECT 1 FROM event_members WHERE event_id = ? AND employee_id = ?').get(v.event_id, v.employee_id)) throw new HttpError(404, 'This coach is not part of the event.');
    const id = tx(db, () => {
      const at = new Date(ctx.now()).toISOString();
      const r = db.prepare("INSERT INTO event_trips (event_id, employee_id, start_date, start_at, end_date, end_at, source, created_at) VALUES (?, ?, ?, ?, ?, ?, 'admin', ?)")
        .run(v.event_id, v.employee_id, v.start_date, at, v.end_date || null, v.end_date ? at : null, nowIso());
      ctx.audit(req, 'event_trip_set', 'event_trip', Number(r.lastInsertRowid), null, { employee_id: v.employee_id, event_id: v.event_id, start_date: v.start_date, end_date: v.end_date || null }, v.reason);
      return Number(r.lastInsertRowid);
    });
    res.status(201).json({ id });
  });

  api.put('/trips/:id', can('events.manage'), (req, res) => {
    const before = db.prepare('SELECT * FROM event_trips WHERE id = ?').get(req.params.id);
    if (!before) throw new HttpError(404, 'Event duty record not found.');
    const v = validate(req.body, tripSpec);
    if (v.end_date && v.end_date < v.start_date) throw fieldErr({ end_date: 'The return date cannot be before the leaving date.' });
    // Days that stay event duty may lie in a locked month; days that would change may not.
    const today = todayLocal(ctx); const [oldEnd, newEnd] = [before.end_date || today, v.end_date || today];
    if (v.start_date !== before.start_date) { const d = [v.start_date, before.start_date].sort(); assertOpen(db, d[0], addDays(d[1], -1)); }
    if (newEnd !== oldEnd) { const d = [newEnd, oldEnd].sort(); assertOpen(db, addDays(d[0], 1), d[1]); }
    tx(db, () => {
      const at = new Date(ctx.now()).toISOString();
      db.prepare('UPDATE event_trips SET start_date = ?, end_date = ?, end_at = ? WHERE id = ?').run(v.start_date, v.end_date || null, v.end_date ? (before.end_at || at) : null, before.id);
      ctx.audit(req, 'event_trip_set', 'event_trip', before.id, { start_date: before.start_date, end_date: before.end_date },
        { employee_id: before.employee_id, event_id: before.event_id, start_date: v.start_date, end_date: v.end_date || null }, v.reason);
    });
    res.json({ ok: true });
  });
};
