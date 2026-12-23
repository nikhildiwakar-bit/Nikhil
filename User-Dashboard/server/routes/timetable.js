'use strict';
const { tx, nowIso } = require('../db');
const auth = require('../auth');
const { validate, HttpError } = require('../validate');
const { todayLocal } = require('../services/roster');
const { readLink } = require('../maps');
const tt = require('../services/timetable');

const DAY = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

module.exports = function timetableRoutes(api, ctx) {
  const { db, can } = ctx;
  const fieldErr = (f) => new HttpError(400, 'Please fix the highlighted fields.', f);
  const bad = (msg) => fieldErr({ list: msg });

  function readSlots(raw, who) {
    if (!Array.isArray(raw)) throw bad(`${who}: sessions are missing.`);
    if (raw.length > 60) throw bad(`${who}: at most 60 sessions a week.`);
    const slots = raw.map((r) => {
      let v;
      try {
        v = validate(r, { weekday: { type: 'int', required: true, min: 1, max: 7, label: 'Day' }, location_id: { type: 'int', required: true, min: 1, label: 'Ground' },
          start_time: { type: 'time', required: true, label: 'Start time' }, end_time: { type: 'time', required: true, label: 'End time' } });
      } catch (e) { throw e.fields ? bad(`${who}: ${Object.values(e.fields)[0]}`) : e; }
      if (v.end_time <= v.start_time) throw bad(`${who}, ${DAY[v.weekday]}: the end time must be after ${v.start_time}.`);
      if (!db.prepare('SELECT 1 FROM locations WHERE id = ? AND active = 1').get(v.location_id)) throw bad(`${who}, ${DAY[v.weekday]}: choose an active ground.`);
      return v;
    }).sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time));
    const c = tt.clash(slots);
    if (c) throw bad(`${who} has two sessions at the same time on ${DAY[c[0].weekday]}: ${c.map((s) => `${s.start_time} to ${s.end_time}`).join(' and ')}.`);
    return slots;
  }

  api.get('/timetable', can('shifts.manage', 'employees.view'), (req, res) => {
    const today = todayLocal(ctx); const all = tt.load(db);
    res.json(db.prepare("SELECT id, code, full_name FROM employees WHERE status <> 'inactive' ORDER BY full_name COLLATE NOCASE").all()
      .map((e) => ({ ...e, slots: tt.validOn(all.get(e.id), today).filter((s) => !s.valid_to).map(({ id, weekday, location_id, location_name, start_time, end_time }) => ({ id, weekday, location_id, location_name, start_time, end_time })) })));
  });

  api.put('/timetable/:id(\\d+)', can('shifts.manage'), (req, res) => {
    const e = db.prepare('SELECT id, full_name FROM employees WHERE id = ?').get(req.params.id);
    if (!e) throw new HttpError(404, 'Coach not found.');
    const slots = readSlots(req.body?.slots, e.full_name);
    tx(db, () => {
      tt.save(db, e.id, slots, todayLocal(ctx), nowIso());
      ctx.audit(req, 'set_timetable', 'employee', e.id, null, { slots });
    });
    res.json({ ok: true });
  });

  api.post('/locations/read-link', can('locations.manage'), async (req, res, next) => {
    try { res.json(await readLink(String(req.body?.link || '').slice(0, 2000), ctx.fetch)); } catch (e) { next(e); }
  });

  // A pasted sheet: grounds, coaches (existing ones are updated, new ones added with a login) and sessions. All or nothing.
  api.post('/timetable/import', can('shifts.manage'), (req, res) => {
    for (const p of ['employees.manage', 'locations.manage']) if (!req.perms.has(p)) throw new HttpError(403, 'You do not have permission to do this.');
    const { locations, coaches, password } = req.body || {};
    if (!Array.isArray(coaches) || !coaches.length || !Array.isArray(locations)) throw bad('Paste the list first.');
    if (coaches.length > 100 || locations.length > 100) throw bad('At most 100 coaches and 100 grounds at a time.');
    const today = todayLocal(ctx); const now = nowIso(); let added = 0;
    if (coaches.some((c) => !c?.employee_id)) { const p = auth.passwordProblem(String(password || '')); if (p) throw fieldErr({ password: p }); }
    const hash = coaches.some((c) => !c?.employee_id) ? auth.hashPassword(password) : null;

    tx(db, () => {
      const ground = new Map();
      for (const l of locations) {
        const v = validate(l, { key: { type: 'string', required: true, max: 200 }, id: { type: 'int', min: 1 }, name: { type: 'string', required: true, max: 80, label: 'Ground name' } });
        if (v.id) { ground.set(v.key, v.id); continue; }
        const lat = Number(l.latitude); const lng = Number(l.longitude);
        if (l.latitude == null || l.longitude == null || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) throw bad(`${v.name}: the position is missing.`);
        if (db.prepare('SELECT 1 FROM locations WHERE lower(name) = lower(?)').get(v.name)) throw bad(`${v.name} already exists. Paste the list again.`);
        const row = { name: v.name, address: '', latitude: Math.round(lat * 1e6) / 1e6, longitude: Math.round(lng * 1e6) / 1e6, radius_m: 15 };
        const id = Number(db.prepare('INSERT INTO locations (name, address, latitude, longitude, radius_m, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)').run(row.name, '', row.latitude, row.longitude, row.radius_m, now).lastInsertRowid);
        ctx.audit(req, 'create', 'location', id, null, row); ground.set(v.key, id);
      }
      const dept = db.prepare('SELECT d.id FROM departments d ORDER BY (SELECT COUNT(*) FROM employees e WHERE e.department_id = d.id) DESC, d.id LIMIT 1').get();
      for (const c of coaches) {
        const who = String(c?.full_name || 'A coach').slice(0, 60); let v;
        try {
          v = validate(c, { employee_id: { type: 'int', min: 1 }, full_name: { type: 'string', required: true, max: 100, label: 'Name' }, email: { type: 'email', label: 'Email' },
            phone: { type: 'string', max: 20, pattern: /^\+?[0-9][0-9 -]{6,18}$/, patternMessage: 'the contact number is not valid.', label: 'Contact number' } });
        } catch (e) { throw e.fields ? bad(`${who}: ${Object.values(e.fields)[0]}`) : e; }
        let e = v.employee_id ? db.prepare('SELECT * FROM employees WHERE id = ?').get(v.employee_id) : null;
        if (v.employee_id && !e) throw bad(`${who} was not found.`);
        if (v.email && db.prepare('SELECT 1 FROM employees WHERE lower(email) = ? AND id IS NOT ?').get(v.email, e?.id ?? null)) throw bad(`${who}: this email belongs to another coach.`);
        if (!e) {
          if (!dept) throw bad('Add a department first (All coaches, Departments).');
          if (!v.email || !v.phone) throw bad(`${who} is new, so an email and a contact number are needed.`);
          let n = 1; const code = () => `UF-${String(n).padStart(3, '0')}`;
          while (db.prepare('SELECT 1 FROM employees WHERE lower(code) = lower(?)').get(code())) n += 1;
          const base = v.full_name.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '').slice(0, 28).padEnd(3, '0'); let username = base; let k = 2;
          while (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) { username = `${base}${k}`; k += 1; }
          const id = Number(db.prepare(`INSERT INTO employees (code, full_name, department_id, designation, email, phone, joining_date, status, created_at, updated_at) VALUES (?, ?, ?, 'Coach', ?, ?, ?, 'active', ?, ?)`)
            .run(code(), v.full_name, dept.id, v.email, v.phone, today, now, now).lastInsertRowid);
          const uid = Number(db.prepare(`INSERT INTO users (username, password_hash, role, employee_id, display_name, must_change_password, created_at) VALUES (?, ?, 'employee', ?, ?, 1, ?)`).run(username, hash, id, v.full_name, now).lastInsertRowid);
          e = db.prepare('SELECT * FROM employees WHERE id = ?').get(id); added += 1;
          ctx.audit(req, 'create', 'employee', id, null, { code: e.code, full_name: e.full_name }); ctx.audit(req, 'create', 'user', uid, null, { username, role: 'employee', employee_id: id });
        } else if ((v.email && v.email !== e.email) || (v.phone && v.phone !== e.phone)) {
          db.prepare('UPDATE employees SET email = ?, phone = ?, updated_at = ? WHERE id = ?').run(v.email || e.email, v.phone || e.phone, now, e.id);
          ctx.audit(req, 'update', 'employee', e.id, { email: e.email, phone: e.phone }, { email: v.email || e.email, phone: v.phone || e.phone });
        }
        // Coaches may sign in with their email too. Admin accounts are left alone.
        if (v.email) db.prepare("UPDATE users SET email = ? WHERE employee_id = ? AND role = 'employee' AND NOT EXISTS (SELECT 1 FROM users x WHERE lower(x.email) = ? AND x.employee_id IS NOT ?)").run(v.email, e.id, v.email, e.id);
        const slots = readSlots((Array.isArray(c.slots) ? c.slots : []).map((s) => ({ ...s, location_id: ground.get(s?.location) })), who);
        if (!slots.length) throw bad(`${who} has no sessions.`);
        tt.save(db, e.id, slots, today, now);
        ctx.audit(req, 'set_timetable', 'employee', e.id, null, { slots });
      }
    });
    res.status(201).json({ coaches: coaches.length, added });
  });
};
