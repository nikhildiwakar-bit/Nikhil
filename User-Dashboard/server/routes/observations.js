'use strict';
// Session observations: a Super Admin watches a coach's session and writes what they saw; the coach reads it and comments.
// observations.manage can never be granted to another role. A coach reaches only observations about themselves.
const { unlink } = require('../services/adminnotices');
const { showDate } = require('../services/eventplan');
const notices = require('../services/notices');
const { tx } = require('../db');
const { validate, HttpError } = require('../validate');
const { toLocal } = require('../time');
const tt = require('../services/timetable');
const { STAGES } = require('../services/skills');
const { sendToUser } = require('../services/reminders');

const SPEC = {
  employee_id: { type: 'int', required: true, min: 1, label: 'Coach' },
  obs_date: { type: 'date', required: true, label: 'Date' },
  place: { type: 'string', required: true, min: 2, max: 80, label: 'Ground' },
  topic: { type: 'string', max: 120, default: '', label: 'What was being coached' },
  player_level: { type: 'enum', values: [...Object.keys(STAGES), 'mixed'], label: 'Level of the players' },
  went_well: { type: 'string', required: true, min: 5, max: 2000, label: 'What went well' },
  to_improve: { type: 'string', max: 2000, default: '', label: 'What to improve' },
};
const COLS = Object.keys(SPEC);
const MAX_COMMENTS = 200;

const LIST = `SELECT o.*, e.full_name AS coach_name, u.display_name AS observer_name,
    (SELECT COUNT(*) FROM observation_comments c WHERE c.observation_id = o.id) AS comments
  FROM observations o JOIN employees e ON e.id = o.employee_id LEFT JOIN users u ON u.id = o.observer_id`;

module.exports = function observationRoutes(api, ctx) {
  const { db, can } = ctx;
  const manage = can('observations.manage'); const either = can('observations.manage', 'observations.own');
  const today = () => toLocal(ctx.now(), ctx.tz()).date; const nowAt = () => new Date(ctx.now()).toISOString();
  const fieldErr = (f) => new HttpError(400, 'Please fix the highlighted fields.', f);

  // Someone else's observation reads as "not found", so its number tells nothing.
  function find(req) {
    const o = db.prepare(`${LIST} WHERE o.id = ?`).get(Number(req.params.id));
    if (!o || !(req.perms.has('observations.manage') || (req.user.employee_id && o.employee_id === req.user.employee_id))) throw new HttpError(404, 'Observation not found.');
    return o;
  }
  // Where a coach teaches now: every ground in the timetable, else the one ground they belong to.
  const groundsOf = (plan, date, ground) => { const own = [...new Set(tt.validOn(plan, date).map((s) => s.location_name))].sort((a, b) => a.localeCompare(b)); return own.length || !ground ? own : [ground]; };
  const isCoach = (req, o) => o.employee_id === req.user.employee_id;
  const coachCommented = (o) => !!db.prepare('SELECT 1 FROM observation_comments c JOIN users u ON u.id = c.user_id WHERE c.observation_id = ? AND u.employee_id = ?').get(o.id, o.employee_id);
  // Only the writer changes it, and only until the coach has answered: a comment must keep the text it answers.
  function editable(req) {
    const o = find(req);
    if (o.observer_id !== req.user.id) throw new HttpError(403, 'Only the person who wrote this observation can change it.');
    if (coachCommented(o)) throw new HttpError(409, 'The coach has already commented, so this observation can no longer be changed. Add a comment instead.');
    return o;
  }
  function clean(req) {
    const v = validate(req.body, SPEC);
    const e = db.prepare('SELECT * FROM employees WHERE id = ?').get(v.employee_id);
    if (!e || e.status === 'inactive') throw fieldErr({ employee_id: 'Choose a coach.' });
    if (e.id === req.user.employee_id) throw fieldErr({ employee_id: 'You cannot observe your own session.' });
    if (v.obs_date > today()) throw fieldErr({ obs_date: 'Choose the day of the session, not a future date.' });
    if (v.obs_date < e.joining_date) throw fieldErr({ obs_date: 'This date is before the coach joined.' });
    return v;
  }
  // How many of these people's phones were reached. The entry is saved whatever happens here.
  async function tell(userIds, message) {
    const n = await Promise.all(userIds.map((id) => sendToUser(ctx, id, { ttl: 3 * 86400, ...message }).catch((e) => { console.error('Observation notification failed:', e); return 0; })));
    return n.filter(Boolean).length;
  }
  const coachUsers = (employeeId) => db.prepare('SELECT id FROM users WHERE employee_id = ? AND active = 1').all(employeeId).map((u) => u.id);

  api.get('/observations', manage, (req, res) => {
    const plans = tt.load(db); const now = today();
    const coaches = db.prepare('SELECT e.id, e.full_name, e.status, l.name AS ground FROM employees e LEFT JOIN locations l ON l.id = e.location_id ORDER BY e.full_name COLLATE NOCASE').all()
      .map(({ ground, ...e }) => ({ ...e, places: groundsOf(plans.get(e.id), now, ground), me: e.id === req.user.employee_id, slots: tt.validOn(plans.get(e.id), now).map(({ weekday, location_name }) => ({ weekday, location_name })) }));
    const observations = db.prepare(`${LIST} ORDER BY o.obs_date DESC, o.id DESC`).all().map(({ went_well, to_improve, observer_seen_at, ...o }) => ({ ...o, mine: o.observer_id === req.user.id }));
    res.json({ today: now, coaches, places: db.prepare('SELECT name FROM locations WHERE active = 1 ORDER BY name COLLATE NOCASE').all().map((l) => l.name), observations });
  });

  api.get('/observations/mine', either, (req, res) => {
    if (!req.user.employee_id) throw new HttpError(409, 'Your account is not linked to a coach record.');
    res.json(db.prepare(`${LIST} WHERE o.employee_id = ? ORDER BY o.obs_date DESC, o.id DESC`).all(req.user.employee_id)
      .map((o) => ({ id: o.id, obs_date: o.obs_date, place: o.place, topic: o.topic, observer_name: o.observer_name, comments: o.comments, is_new: isNew(o) })));
  });
  const isNew = (o) => !o.seen_at || !!db.prepare('SELECT 1 FROM observation_comments c LEFT JOIN users u ON u.id = c.user_id WHERE c.observation_id = ? AND c.at > ? AND u.employee_id IS NOT ?').get(o.id, o.seen_at, o.employee_id);

  api.get('/observations/:id(\\d+)', either, (req, res) => {
    const o = find(req); const coach = isCoach(req, o);
    if (coach) db.prepare('UPDATE observations SET seen_at = ? WHERE id = ?').run(nowAt(), o.id);
    if (o.observer_id === req.user.id) db.prepare('UPDATE observations SET observer_seen_at = ? WHERE id = ?').run(nowAt(), o.id);
    db.prepare('UPDATE admin_notices SET seen_at = ? WHERE user_id = ? AND kind = ? AND seen_at IS NULL').run(nowAt(), req.user.id, `observation-${o.id}`);
    const { observer_seen_at, ...rest } = o;
    res.json({ ...rest, can_delete: req.perms.has('observations.manage') && !isCoach(req, o), can_edit: o.observer_id === req.user.id && !coachCommented(o),
      thread: db.prepare(`SELECT c.id, c.body, c.at, c.user_id, u.display_name AS name, u.employee_id FROM observation_comments c LEFT JOIN users u ON u.id = c.user_id WHERE c.observation_id = ? ORDER BY c.id`).all(o.id)
        .map((c) => ({ id: c.id, body: c.body, at: c.at, name: c.name || 'Removed user', coach: c.employee_id === o.employee_id, mine: c.user_id === req.user.id })) });
  });

  const record = (v) => ({ employee_id: v.employee_id, obs_date: v.obs_date, place: v.place }); // the audit log holds no observation text
  api.post('/observations', manage, async (req, res, next) => {
    try {
      const v = clean(req);
      const id = tx(db, () => {
        const r = db.prepare(`INSERT INTO observations (${COLS.join(', ')}, observer_id, observer_seen_at, created_at) VALUES (${COLS.map(() => '?').join(', ')}, ?, ?, ?)`).run(...COLS.map((c) => v[c] ?? null), req.user.id, nowAt(), nowAt());
        ctx.audit(req, 'create', 'observation', Number(r.lastInsertRowid), null, record(v));
        return Number(r.lastInsertRowid);
      });
      const told = await tell(coachUsers(v.employee_id), { kind: `observation-${id}`, url: `/m/#observations?id=${id}`, title: 'New observation of your session', body: `${req.user.display_name} wrote about your session at ${v.place}. Tap to read and comment.` });
      res.status(201).json({ id, told });
    } catch (e) { next(e); }
  });

  api.put('/observations/:id(\\d+)', manage, (req, res) => {
    const o = editable(req); const v = clean(req);
    if (v.employee_id !== o.employee_id) throw fieldErr({ employee_id: 'The coach cannot be changed. Delete this observation and write a new one.' });
    tx(db, () => {
      db.prepare(`UPDATE observations SET ${COLS.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...COLS.map((c) => v[c] ?? null), o.id);
      ctx.audit(req, 'update', 'observation', o.id, record(o), record(v));
    });
    res.json({ ok: true });
  });

  api.delete('/observations/:id(\\d+)', manage, (req, res) => {
    const o = find(req); // any Super Admin, also after the coach has commented
    if (isCoach(req, o)) throw new HttpError(403, 'You cannot delete an observation about yourself.');
    tx(db, () => { unlink(db, `observation-${o.id}`); db.prepare('DELETE FROM observations WHERE id = ?').run(o.id); ctx.audit(req, 'delete', 'observation', o.id, record(o), null); notices.tell(ctx, req, o.employee_id, { title: 'An observation was deleted', body: `${showDate(o.obs_date)}, ${o.place}.` }); });
    res.json({ ok: true });
  });

  // The coach's comment goes to the observer; anyone else's goes to the coach.
  api.post('/observations/:id(\\d+)/comments', either, async (req, res, next) => {
    try {
      const o = find(req); const coach = isCoach(req, o);
      const { body } = validate(req.body, { body: { type: 'string', required: true, min: 1, max: 1000, label: 'Comment' } });
      if (o.comments >= MAX_COMMENTS) throw new HttpError(409, 'This observation has reached its limit of comments.');
      tx(db, () => {
        db.prepare('INSERT INTO observation_comments (observation_id, user_id, body, at) VALUES (?, ?, ?, ?)').run(o.id, req.user.id, body, nowAt());
        if (coach) db.prepare('UPDATE observations SET seen_at = ? WHERE id = ?').run(nowAt(), o.id);
        if (o.observer_id === req.user.id) db.prepare('UPDATE observations SET observer_seen_at = ? WHERE id = ?').run(nowAt(), o.id);
      });
      const told = await tell(coach ? (o.observer_id ? [o.observer_id] : []) : coachUsers(o.employee_id), { kind: `observation-${o.id}`, url: coach ? `/#/observations?id=${o.id}` : `/m/#observations?id=${o.id}`, title: `${req.user.display_name} commented`, body: `On the observation of ${o.obs_date.split('-').reverse().join('-')}, ${o.place}. Tap to read.` });
      res.status(201).json({ ok: true, told });
    } catch (e) { next(e); }
  });

  ctx.newObservations = (employeeId) => db.prepare(`${LIST} WHERE o.employee_id = ? ORDER BY o.id DESC`).all(employeeId).filter(isNew).map((o) => ({ id: o.id, observer_name: o.observer_name, place: o.place, obs_date: o.obs_date, seen: !!o.seen_at }));
  // Observations I wrote where the coach has said something I have not opened yet.
  ctx.newObservationComments = (userId) => db.prepare(`SELECT o.id FROM observations o WHERE o.observer_id = ? AND EXISTS (SELECT 1 FROM observation_comments c JOIN users u ON u.id = c.user_id WHERE c.observation_id = o.id AND u.employee_id = o.employee_id AND c.at > COALESCE(o.observer_seen_at, ''))`).all(userId).map((r) => r.id);
};
