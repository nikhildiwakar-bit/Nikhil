'use strict';
// An admin's own notifications on the website: what is new, and everything that came before.
const { HttpError } = require('../validate');

module.exports = function adminNoticeRoutes(api, ctx) {
  const { db } = ctx; const at = () => new Date(ctx.now()).toISOString();
  const admins = (req, res, next) => next(req.user.role !== 'employee' ? undefined : new HttpError(403, 'You do not have permission to do this.'));
  const unread = (u) => db.prepare('SELECT COUNT(*) c FROM admin_notices WHERE user_id = ? AND seen_at IS NULL').get(u).c;

  api.get('/notifications', admins, (req, res) => {
    const where = ['user_id = ?']; const args = [req.user.id];
    const q = String(req.query.q || '').trim().slice(0, 100);
    if (q) { where.push("(title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\')"); const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`; args.push(like, like); }
    if (req.query.state === 'new') where.push('seen_at IS NULL');
    if (['absence', 'observation', 'event', 'budget', 'social'].includes(req.query.type)) { where.push('kind LIKE ?'); args.push(`${req.query.type}-%`); }
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100); const offset = Math.max(Number(req.query.offset) || 0, 0);
    const w = where.join(' AND ');
    res.json({ unread: unread(req.user.id), total: db.prepare(`SELECT COUNT(*) c FROM admin_notices WHERE ${w}`).get(...args).c,
      rows: db.prepare(`SELECT id, kind, title, body, url, created_at, seen_at FROM admin_notices WHERE ${w} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`).all(...args, Math.floor(limit), Math.floor(offset)) });
  });
  api.put('/notifications/read', admins, (req, res) => {
    db.prepare('UPDATE admin_notices SET seen_at = ? WHERE user_id = ? AND seen_at IS NULL').run(at(), req.user.id); res.json({ unread: 0 });
  });
  api.put('/notifications/:id(\\d+)/read', admins, (req, res) => {
    db.prepare('UPDATE admin_notices SET seen_at = COALESCE(seen_at, ?) WHERE id = ? AND user_id = ?').run(at(), Number(req.params.id), req.user.id); res.json({ unread: unread(req.user.id) });
  });
};
