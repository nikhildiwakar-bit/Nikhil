'use strict';
// Social media tracker: what is planned, what went out, and how it did.
// Numbers are typed in by a person. Nothing here talks to Instagram, YouTube or any other platform.
const { tx, nowIso } = require('../db');
const { validate, HttpError } = require('../validate');
const { todayLocal } = require('../services/roster');
const { permissionsFor } = require('../rbac');
const social = require('../services/social');

const PLATFORMS = ['instagram', 'youtube', 'facebook', 'whatsapp', 'x', 'linkedin', 'other'];
const FORMATS = ['photo', 'reel', 'video', 'story', 'live', 'text'];
const STATUSES = ['idea', 'planned', 'posted'];
const NUMBERS = ['views', 'likes', 'comments', 'shares'];

const count = (label) => ({ type: 'int', min: 0, max: 1000000000, label });
const SPEC = {
  title: { type: 'string', required: true, min: 2, max: 120, label: 'Post title' },
  platform: { type: 'enum', required: true, values: PLATFORMS, label: 'Platform' },
  format: { type: 'enum', required: true, values: FORMATS, label: 'Format' },
  status: { type: 'enum', required: true, values: STATUSES, label: 'Status' },
  post_date: { type: 'date', label: 'Date' },
  link: { type: 'string', max: 500, default: '', pattern: /^https?:\/\/[^\s]+$/i, patternMessage: 'Paste the full link, starting with https://', label: 'Link' },
  employee_id: { type: 'int', min: 1, label: 'Handled by' },
  event_id: { type: 'int', min: 1, label: 'Event' },
  notes: { type: 'string', max: 1000, default: '', label: 'Caption or notes' },
  views: count('Views'), likes: count('Likes'), comments: count('Comments'), shares: count('Shares'),
};
const COLS = Object.keys(SPEC);

const LIST = `SELECT p.*, (SELECT a.user_name FROM audit_log a WHERE a.entity = 'social_post' AND a.action = 'create' AND a.entity_id = p.id ORDER BY a.id DESC LIMIT 1) AS added_by, e.full_name AS employee_name, ev.name AS event_name FROM social_posts p
  LEFT JOIN employees e ON e.id = p.employee_id LEFT JOIN events ev ON ev.id = p.event_id`;

module.exports = function socialRoutes(api, ctx) {
  const { db, can } = ctx;
  const fieldErr = (f) => new HttpError(400, 'Please fix the highlighted fields.', f);

  function clean(body) {
    const v = validate(body, SPEC);
    const f = {};
    if (v.status !== 'idea' && !v.post_date) f.post_date = v.status === 'planned' ? 'Choose the day it should go out.' : 'Choose the day it went out.';
    if (v.status === 'posted' && v.post_date > todayLocal(ctx)) f.post_date = 'A posted item cannot have a future date.';
    else if (v.status === 'posted' && v.post_date && social.weekOver(ctx, v.post_date)) f.post_date = 'That week is over and can no longer be filled in. Choose a day in this week.';
    if (v.status !== 'posted') for (const n of NUMBERS) if (v[n] !== null) f[n] = 'Add numbers once the post is out.';
    if (v.employee_id && !db.prepare('SELECT 1 FROM employees WHERE id = ?').get(v.employee_id)) f.employee_id = 'This coach was not found.';
    if (v.event_id && !db.prepare('SELECT 1 FROM events WHERE id = ?').get(v.event_id)) f.event_id = 'This event was not found.';
    if (Object.keys(f).length) throw fieldErr(f);
    return v;
  }
  const find = (id) => {
    const p = db.prepare('SELECT * FROM social_posts WHERE id = ?').get(id);
    if (!p) throw new HttpError(404, 'Post not found.');
    return p;
  };
  // What went out in a week that is over stays as it is, for everyone.
  const editable = (p) => { if (p.status === 'posted' && social.weekOver(ctx, p.post_date)) throw new HttpError(409, 'That week is over. You can look at this post but not change it.'); return p; };

  api.get('/social', can('social.manage'), (req, res) => {
    const today = todayLocal(ctx);
    res.json(db.prepare(`${LIST} ORDER BY p.post_date IS NULL, p.post_date DESC, p.id DESC`).all()
      .map((p) => ({ ...p, overdue: p.status === 'planned' && p.post_date < today, locked: p.status === 'posted' && social.weekOver(ctx, p.post_date) })));
  });

  // ---------- Week by week ----------
  const remindable = () => db.prepare('SELECT id, display_name, role FROM users WHERE active = 1 ORDER BY display_name COLLATE NOCASE').all().filter((u) => permissionsFor(db, u.role).includes('social.manage'));
  api.get('/social/weeks', can('social.manage'), (req, res) => {
    const p = social.plan(db);
    res.json({ goal: social.GOAL, weeks: social.weeks(ctx), plan: { user_id: p.user_id, user_name: p.user_name, weekday: p.weekday, time: p.time, mine: p.user_id === req.user.id,
      phone: !!p.user_id && !!db.prepare('SELECT 1 FROM push_subscriptions WHERE user_id = ?').get(p.user_id) }, people: req.perms.has('users.manage') ? remindable().map((u) => ({ id: u.id, name: u.display_name })) : null });
  });
  api.put('/social/plan', can('users.manage'), (req, res) => {
    const v = validate(req.body, {
      user_id: { type: 'int', required: true, min: 1, label: 'Who gets it' }, weekday: { type: 'int', required: true, min: 1, max: 7, label: 'Day' },
      time: { type: 'string', required: true, pattern: /^(0[8-9]|1\d|20):[0-5]\d$/, patternMessage: 'Choose a time from 08:00 to 20:59.', label: 'Time' },
    });
    if (!remindable().some((u) => u.id === v.user_id)) throw fieldErr({ user_id: 'Choose an admin who can open Social media.' });
    const { user_id, weekday, time } = social.plan(db);
    tx(db, () => {
      db.prepare('UPDATE social_plan SET user_id = ?, weekday = ?, time = ? WHERE id = 1').run(v.user_id, v.weekday, v.time);
      ctx.audit(req, 'update', 'social_plan', null, { user_id, weekday, time }, v);
    });
    res.json({ ok: true });
  });

  api.post('/social', can('social.manage'), (req, res) => {
    const v = clean(req.body);
    const at = NUMBERS.some((n) => v[n] !== null) ? nowIso() : null;
    const id = tx(db, () => {
      const r = db.prepare(`INSERT INTO social_posts (${COLS.join(', ')}, numbers_at, created_at) VALUES (${COLS.map(() => '?').join(', ')}, ?, ?)`)
        .run(...COLS.map((c) => v[c]), at, nowIso());
      const id = Number(r.lastInsertRowid);
      ctx.audit(req, 'create', 'social_post', id, null, v);
      return id;
    });
    res.status(201).json({ id });
  });

  api.put('/social/:id', can('social.manage'), (req, res) => {
    const before = editable(find(req.params.id));
    const v = clean(req.body);
    const changed = NUMBERS.some((n) => v[n] !== before[n]);
    const at = NUMBERS.every((n) => v[n] === null) ? null : changed ? nowIso() : before.numbers_at;
    tx(db, () => {
      db.prepare(`UPDATE social_posts SET ${COLS.map((c) => `${c} = ?`).join(', ')}, numbers_at = ? WHERE id = ?`).run(...COLS.map((c) => v[c]), at, before.id);
      ctx.audit(req, 'update', 'social_post', before.id, before, v);
    });
    res.json({ ok: true });
  });

  api.delete('/social/:id', can('social.manage'), (req, res) => {
    const before = editable(find(req.params.id));
    tx(db, () => {
      db.prepare('DELETE FROM social_posts WHERE id = ?').run(before.id);
      ctx.audit(req, 'delete', 'social_post', before.id, before, null);
    });
    res.json({ ok: true });
  });
};
