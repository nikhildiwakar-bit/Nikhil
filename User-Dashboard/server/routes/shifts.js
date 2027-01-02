'use strict';
const { tx, nowIso } = require('../db');
const { validate, HttpError } = require('../validate');
const { hhmmToMin } = require('../time');

module.exports = function shiftRoutes(api, ctx) {
  const { db, can } = ctx;
  const fieldErr = (fields) => new HttpError(400, 'Please fix the highlighted fields.', fields);

  const spec = {
    name: { type: 'string', required: true, max: 60, label: 'Shift name' },
    start_time: { type: 'time', required: true, label: 'Start time' },
    end_time: { type: 'time', required: true, label: 'End time' },
    break_minutes: { type: 'int', required: true, min: 0, max: 240, label: 'Break (minutes)' },
    grace_minutes: { type: 'int', required: true, min: 0, max: 120, label: 'Grace period (minutes)' },
    full_day_minutes: { type: 'int', required: true, min: 1, max: 1440, label: 'Minimum minutes for a full day' },
    half_day_minutes: { type: 'int', required: true, min: 1, max: 1440, label: 'Minimum minutes for a half day' },
    active: { type: 'bool', default: true },
  };

  function checkLogic(v) {
    let span = hhmmToMin(v.end_time) - hhmmToMin(v.start_time);
    if (span === 0) throw fieldErr({ end_time: 'End time must differ from start time.' });
    if (span < 0) span += 1440; // overnight
    const net = span - v.break_minutes;
    const f = {};
    if (v.break_minutes >= span) f.break_minutes = 'Break must be shorter than the shift.';
    if (v.full_day_minutes > net) f.full_day_minutes = `Cannot exceed the shift's working time (${net} minutes).`;
    if (v.half_day_minutes > v.full_day_minutes) f.half_day_minutes = 'Must not exceed the full-day minimum.';
    if (Object.keys(f).length) throw fieldErr(f);
  }

  api.get('/shifts', (req, res) => {
    res.json(db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM employees e WHERE e.shift_id = s.id AND e.status <> 'inactive') AS employee_count,
                                (SELECT default_shift_id FROM organization WHERE id = 1) = s.id AS is_default
                         FROM shifts s ORDER BY s.active DESC, s.name COLLATE NOCASE`).all());
  });

  api.post('/shifts', can('shifts.manage'), (req, res) => {
    const v = validate(req.body, spec); checkLogic(v);
    const id = tx(db, () => {
      const r = db.prepare(`INSERT INTO shifts (name, start_time, end_time, break_minutes, grace_minutes, full_day_minutes, half_day_minutes, active, created_at)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(v.name, v.start_time, v.end_time, v.break_minutes, v.grace_minutes, v.full_day_minutes, v.half_day_minutes, v.active ? 1 : 0, nowIso());
      const id = Number(r.lastInsertRowid);
      ctx.audit(req, 'create', 'shift', id, null, v);
      return id;
    });
    res.status(201).json({ id });
  });

  // Editing a shift affects future calculations only; stored attendance rows keep their computed values.
  api.put('/shifts/:id', can('shifts.manage'), (req, res) => {
    const before = db.prepare('SELECT * FROM shifts WHERE id = ?').get(req.params.id);
    if (!before) throw new HttpError(404, 'Shift not found.');
    const v = validate(req.body, spec); checkLogic(v);
    if (!v.active) {
      if (ctx.org().default_shift_id === before.id) throw new HttpError(409, 'This is the default shift. Choose another default in Settings first.');
      const n = db.prepare("SELECT COUNT(*) c FROM employees WHERE shift_id = ? AND status <> 'inactive'").get(before.id).c;
      if (n) throw new HttpError(409, `${n} employee(s) are on this shift. Assign them another shift first.`);
    }
    tx(db, () => {
      db.prepare(`UPDATE shifts SET name=?, start_time=?, end_time=?, break_minutes=?, grace_minutes=?, full_day_minutes=?, half_day_minutes=?, active=? WHERE id=?`)
        .run(v.name, v.start_time, v.end_time, v.break_minutes, v.grace_minutes, v.full_day_minutes, v.half_day_minutes, v.active ? 1 : 0, before.id);
      ctx.audit(req, 'update', 'shift', before.id, before, v);
    });
    res.json({ ok: true });
  });

  // Assign a shift to many employees at once.
  api.post('/shifts/:id/assign', can('shifts.manage'), (req, res) => {
    const shift = db.prepare('SELECT * FROM shifts WHERE id = ? AND active = 1').get(req.params.id);
    if (!shift) throw new HttpError(404, 'Active shift not found.');
    const ids = Array.isArray(req.body.employee_ids) ? [...new Set(req.body.employee_ids.map(Number))] : [];
    if (!ids.length || ids.some((x) => !Number.isInteger(x) || x < 1)) throw new HttpError(400, 'Choose at least one coach.');
    if (ids.length > 1000) throw new HttpError(400, 'At most 1,000 coaches at a time.');
    const n = tx(db, () => {
      let n = 0;
      for (const id of ids) {
        const e = db.prepare('SELECT id, shift_id FROM employees WHERE id = ?').get(id);
        if (!e) throw new HttpError(400, `Coach ${id} not found. Nothing was changed.`);
        if (e.shift_id === shift.id) continue;
        db.prepare('UPDATE employees SET shift_id = ?, updated_at = ? WHERE id = ?').run(shift.id, nowIso(), id);
        ctx.audit(req, 'assign_shift', 'employee', id, { shift_id: e.shift_id }, { shift_id: shift.id });
        n += 1;
      }
      return n;
    });
    res.json({ ok: true, changed: n });
  });

  // Only one that was never used; otherwise past attendance would lose its name.
  api.delete('/shifts/:id(\\d+)', can('shifts.manage'), (req, res) => {
    const l = db.prepare('SELECT * FROM shifts WHERE id = ?').get(Number(req.params.id));
    if (!l) throw new HttpError(404, 'Shift not found.');
    if (ctx.org().default_shift_id === l.id || db.prepare('SELECT 1 FROM employees WHERE shift_id = ?').get(l.id) || db.prepare('SELECT 1 FROM attendance WHERE shift_id = ?').get(l.id)) throw new HttpError(409, 'This shift is in use or in past attendance, so it cannot be deleted. Edit it and untick Active to stop using it.');
    tx(db, () => { db.prepare('DELETE FROM shifts WHERE id = ?').run(l.id); ctx.audit(req, 'delete', 'shift', l.id, l, null); });
    res.json({ ok: true });
  });
};
