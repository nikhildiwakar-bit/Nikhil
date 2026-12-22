'use strict';
// Social media tracker: what is planned, what went out, and how it did.
// Numbers are typed in by a person. Nothing here talks to Instagram, YouTube or any other platform.
const { tx, nowIso } = require('../db');
const { validate, HttpError } = require('../validate');
const { todayLocal } = require('../services/roster');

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

const LIST = `SELECT p.*, e.full_name AS employee_name, ev.name AS event_name FROM social_posts p
  LEFT JOIN employees e ON e.id = p.employee_id LEFT JOIN events ev ON ev.id = p.event_id`;

module.exports = function socialRoutes(api, ctx) {
  const { db, can } = ctx;
  const fieldErr = (f) => new HttpError(400, 'Please fix the highlighted fields.', f);

  function clean(body) {
    const v = validate(body, SPEC);
    const f = {};
    if (v.status !== 'idea' && !v.post_date) f.post_date = v.status === 'planned' ? 'Choose the day it should go out.' : 'Choose the day it went out.';
    if (v.status === 'posted' && v.post_date > todayLocal(ctx)) f.post_date = 'A posted item cannot have a future date.';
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

  api.get('/social', can('social.manage'), (req, res) => {
    const today = todayLocal(ctx);
    res.json(db.prepare(`${LIST} ORDER BY p.post_date IS NULL, p.post_date DESC, p.id DESC`).all()
      .map((p) => ({ ...p, overdue: p.status === 'planned' && p.post_date < today })));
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
    const before = find(req.params.id);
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
    const before = find(req.params.id);
    tx(db, () => {
      db.prepare('DELETE FROM social_posts WHERE id = ?').run(before.id);
      ctx.audit(req, 'delete', 'social_post', before.id, before, null);
    });
    res.json({ ok: true });
  });
};
