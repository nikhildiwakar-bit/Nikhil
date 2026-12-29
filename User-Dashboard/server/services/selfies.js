'use strict';
// The selfie a coach takes at every check-in, check-out, and at the start and end of event duty. It arrives in the same
// request as the attendance itself, and is saved in the same transaction: there is never one without the other.
const { HttpError } = require('../validate');

const MAX_BYTES = 70 * 1024;

// Middleware: refuses the request unless it carries a small JPEG.
function needSelfie(req, res, next) {
  const s = req.body?.selfie;
  if (typeof s !== 'string' || !s) return next(new HttpError(400, 'A selfie is needed. Take one and try again. If no camera opens, close the app and open it again.'));
  const b = /^[A-Za-z0-9+/]+={0,2}$/.test(s) ? Buffer.from(s, 'base64') : Buffer.alloc(0);
  if (b.length < 100 || b.length > MAX_BYTES || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return next(new HttpError(400, 'This selfie could not be used. Take it again.'));
  req.selfie = b; next();
}

const save = (ctx, req, kind, date) => ctx.db.prepare('INSERT INTO selfies (employee_id, work_date, kind, at, data) VALUES (?, ?, ?, ?, ?)')
  .run(req.user.employee_id, date, kind, new Date(ctx.now()).toISOString(), req.selfie);

// Adds each day's selfies (without the pictures) to rows from buildDays.
function attach(db, rows, from, to) {
  const by = new Map();
  for (const s of db.prepare('SELECT id, employee_id, work_date, kind, at FROM selfies WHERE work_date BETWEEN ? AND ? ORDER BY at, id').all(from, to)) {
    const k = `${s.employee_id}|${s.work_date}`; if (!by.has(k)) by.set(k, []); by.get(k).push({ id: s.id, kind: s.kind, at: s.at });
  }
  return rows.map((r) => ({ ...r, selfies: by.get(`${r.employee_id}|${r.date}`) || [] }));
}

module.exports = { needSelfie, save, attach };
