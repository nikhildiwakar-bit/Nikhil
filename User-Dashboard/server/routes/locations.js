'use strict';
const { tx, nowIso } = require('../db');
const { validate, HttpError } = require('../validate');

module.exports = function locationRoutes(api, ctx) {
  const { db, can } = ctx;
  const fieldErr = (f) => new HttpError(400, 'Please fix the highlighted fields.', f);

  const spec = {
    name: { type: 'string', required: true, max: 80, label: 'Location name' },
    address: { type: 'string', max: 200, default: '', label: 'Address' },
    radius_m: { type: 'int', required: true, min: 5, max: 15, label: 'Allowed radius (metres)' },
    active: { type: 'bool', default: true },
  };
  function coords(body) {
    const f = {};
    const lat = Number(body.latitude); const lng = Number(body.longitude);
    if (body.latitude === '' || body.latitude == null || !Number.isFinite(lat) || lat < -90 || lat > 90) f.latitude = 'Latitude must be a number between -90 and 90, e.g. 21.170240.';
    if (body.longitude === '' || body.longitude == null || !Number.isFinite(lng) || lng < -180 || lng > 180) f.longitude = 'Longitude must be a number between -180 and 180, e.g. 72.831062.';
    return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, f };
  }
  function both(body) {
    let v = null; const f = {};
    try { v = validate(body, spec); } catch (e) { if (!e.fields) throw e; Object.assign(f, e.fields); }
    const c = coords(body); Object.assign(f, c.f);
    if (Object.keys(f).length) throw fieldErr(f);
    return { ...v, latitude: c.lat, longitude: c.lng };
  }

  // Any signed-in user may read locations (the phone app shows the distance to the office).
  api.get('/locations', (req, res) => {
    res.json(db.prepare(`SELECT l.*, (SELECT COUNT(*) FROM employees e WHERE e.status <> 'inactive' AND (e.location_id = l.id OR EXISTS (SELECT 1 FROM timetable t WHERE t.employee_id = e.id AND t.location_id = l.id AND t.valid_to IS NULL))) AS employee_count
                         FROM locations l ORDER BY l.active DESC, l.name COLLATE NOCASE`).all());
  });

  api.post('/locations', can('locations.manage'), (req, res) => {
    const v = both(req.body);
    const id = tx(db, () => {
      const r = db.prepare('INSERT INTO locations (name, address, latitude, longitude, radius_m, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(v.name, v.address || '', v.latitude, v.longitude, v.radius_m, v.active ? 1 : 0, nowIso());
      const id = Number(r.lastInsertRowid);
      ctx.audit(req, 'create', 'location', id, null, v);
      return id;
    });
    res.status(201).json({ id });
  });

  api.put('/locations/:id', can('locations.manage'), (req, res) => {
    const before = db.prepare('SELECT * FROM locations WHERE id = ?').get(req.params.id);
    if (!before) throw new HttpError(404, 'Location not found.');
    const v = both(req.body);
    if (!v.active && before.active) {
      const n = db.prepare("SELECT COUNT(*) c FROM employees e WHERE e.status <> 'inactive' AND (e.location_id = ? OR EXISTS (SELECT 1 FROM timetable t WHERE t.employee_id = e.id AND t.location_id = ? AND t.valid_to IS NULL))").get(before.id, before.id).c;
      if (n) throw new HttpError(409, `${n} coach(es) are assigned to this location. Move them first.`);
    }
    tx(db, () => {
      db.prepare('UPDATE locations SET name=?, address=?, latitude=?, longitude=?, radius_m=?, active=? WHERE id=?')
        .run(v.name, v.address || '', v.latitude, v.longitude, v.radius_m, v.active ? 1 : 0, before.id);
      ctx.audit(req, 'update', 'location', before.id, before, v);
    });
    res.json({ ok: true });
  });

  // Only one that was never used; otherwise past attendance would lose its name.
  api.delete('/locations/:id(\\d+)', can('locations.manage'), (req, res) => {
    const l = db.prepare('SELECT * FROM locations WHERE id = ?').get(Number(req.params.id));
    if (!l) throw new HttpError(404, 'Location not found.');
    const inUse = db.prepare('SELECT 1 FROM employees WHERE location_id = ?').get(l.id) || db.prepare('SELECT 1 FROM timetable WHERE location_id = ?').get(l.id)
      || db.prepare('SELECT 1 FROM attendance_visits WHERE location_id = ?').get(l.id) || db.prepare('SELECT 1 FROM attendance WHERE check_in_location_id = ? OR check_out_location_id = ?').get(l.id, l.id);
    if (inUse) throw new HttpError(409, 'This location is in a timetable or in past attendance, so it cannot be deleted. Edit it and untick Active to stop using it.');
    tx(db, () => { db.prepare('DELETE FROM locations WHERE id = ?').run(l.id); ctx.audit(req, 'delete', 'location', l.id, l, null); });
    res.json({ ok: true });
  });
};
