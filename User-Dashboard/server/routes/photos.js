'use strict';
// One photo per coach, set by the coach on their own phone. The phone shrinks it to a small square
// JPEG first; the server accepts nothing else.
const express = require('express');
const { nowIso } = require('../db');
const { HttpError } = require('../validate');

module.exports = function photoRoutes(api, ctx) {
  const { db, can } = ctx;
  const mine = (req) => { if (!req.user.employee_id) throw new HttpError(409, 'Your account is not linked to a coach record.'); return req.user.employee_id; };

  api.put('/me/photo', can('attendance.self'), express.raw({ type: 'image/jpeg', limit: '300kb' }), (req, res) => {
    const id = mine(req);
    const b = req.body;
    if (!Buffer.isBuffer(b) || b.length < 100 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) throw new HttpError(400, 'This file is not a photo we can use.');
    const at = nowIso();
    db.prepare(`INSERT INTO employee_photos (employee_id, data, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(employee_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`).run(id, b, at);
    ctx.audit(req, 'update', 'employee_photo', id, null, null);
    res.json({ photo_at: at });
  });

  api.delete('/me/photo', can('attendance.self'), (req, res) => {
    const id = mine(req);
    db.prepare('DELETE FROM employee_photos WHERE employee_id = ?').run(id);
    ctx.audit(req, 'delete', 'employee_photo', id, null, null);
    res.json({ ok: true });
  });

  api.get('/employees/:id/photo', (req, res) => {
    const id = Number(req.params.id);
    if (!req.perms.has('employees.view') && !req.perms.has('students.manage') && req.user.employee_id !== id) throw new HttpError(403, 'You do not have permission to do this.');
    const p = db.prepare('SELECT data FROM employee_photos WHERE employee_id = ?').get(id);
    if (!p) throw new HttpError(404, 'No photo.');
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=86400'); // the address changes with every new photo
    res.send(Buffer.from(p.data));
  });
};
