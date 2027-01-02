'use strict';
const { tx, nowIso } = require('../db');
const auth = require('../auth');
const { validate, HttpError, USERNAME } = require('../validate');
const tt = require('../services/timetable');

const EMP_SELECT = `
  SELECT e.*, d.name AS department_name, s.name AS shift_name, l.name AS location_name,
         (SELECT updated_at FROM employee_photos p WHERE p.employee_id = e.id) AS photo_at,
         EXISTS (SELECT 1 FROM timetable t WHERE t.employee_id = e.id AND t.valid_to IS NULL) AS has_timetable,
         u.id AS user_id, u.username, u.role AS user_role, u.active AS user_active
  FROM employees e
  LEFT JOIN departments d ON d.id = e.department_id
  LEFT JOIN shifts s ON s.id = e.shift_id
  LEFT JOIN locations l ON l.id = e.location_id
  LEFT JOIN users u ON u.employee_id = e.id`;

const SORTS = { location: 'l.name', code: 'e.code', full_name: 'e.full_name', department: 'd.name', designation: 'e.designation', joining_date: 'e.joining_date', status: 'e.status' };

module.exports = function employeeRoutes(api, ctx) {
  const { db, can } = ctx;
  // Coaches with a timetable work at every ground in it, not only at the main one.
  const withGrounds = (rows, one = null) => {
    const all = tt.load(db, one);
    return rows.map((e) => {
      const week = (all.get(e.id) || []).filter((s) => !s.valid_to).map((s) => ({ weekday: s.weekday, start_time: s.start_time, end_time: s.end_time, location_id: s.location_id, location_name: s.location_name, latitude: s.latitude, longitude: s.longitude }));
      const grounds = [...new Map(week.map((s) => [s.location_id, s.location_name]))];
      const ids = week.length ? grounds.map((g) => g[0]) : e.location_id ? [e.location_id] : [];
      return { ...e, week, location_ids: ids, location_names: week.length ? grounds.map((g) => g[1]) : e.location_name ? [e.location_name] : [] };
    });
  };
  const fieldErr = (fields) => new HttpError(400, 'Please fix the highlighted fields.', fields);

  const spec = {
    code: { type: 'string', required: true, max: 20, pattern: /^[A-Za-z0-9-_/]+$/, patternMessage: 'Coach ID may use letters, digits, - _ / only (e.g. UF-007).', label: 'Coach ID' },
    full_name: { type: 'string', required: true, max: 100, label: 'Full name' },
    department_id: { type: 'int', required: true, min: 1, label: 'Department' },
    designation: { type: 'string', required: true, max: 80, label: 'Designation' },
    email: { type: 'email', required: true, label: 'Email' },
    phone: { type: 'string', required: true, max: 20, pattern: /^\+?[0-9][0-9 -]{6,18}$/, patternMessage: 'Contact number must be 7–20 digits, e.g. +91 98765 43210.', label: 'Contact number' },
    joining_date: { type: 'date', required: true, label: 'Joining date' },
    status: { type: 'enum', required: true, values: ['active', 'on_notice', 'inactive'], label: 'Status' },
    shift_id: { type: 'int', min: 1, label: 'Shift' },
    location_id: { type: 'int', min: 1, label: 'Work location' },
  };

  function checkRefs(v) {
    if (!db.prepare('SELECT 1 FROM departments WHERE id = ?').get(v.department_id)) throw fieldErr({ department_id: 'Choose a department.' });
    if (v.shift_id && !db.prepare('SELECT 1 FROM shifts WHERE id = ? AND active = 1').get(v.shift_id)) throw fieldErr({ shift_id: 'Choose an active shift.' });
    if (v.location_id && !db.prepare('SELECT 1 FROM locations WHERE id = ? AND active = 1').get(v.location_id)) throw fieldErr({ location_id: 'Choose an active location.' });
    if (v.joining_date > new Date(ctx.now() + 366 * 86400000).toISOString().slice(0, 10)) throw fieldErr({ joining_date: 'Joining date is more than a year away.' });
  }
  function checkUnique(v, id = null) {
    const f = {};
    if (db.prepare('SELECT 1 FROM employees WHERE lower(code) = lower(?) AND id IS NOT ?').get(v.code, id)) f.code = 'This Coach ID is already used.';
    if (db.prepare('SELECT 1 FROM employees WHERE lower(email) = lower(?) AND id IS NOT ?').get(v.email, id)) f.email = 'This email is already used by another employee.';
    if (Object.keys(f).length) throw fieldErr(f);
  }

  api.get('/employees', can('employees.view'), (req, res) => {
    const where = []; const args = [];
    if (req.query.q) {
      where.push('(e.code LIKE ? OR e.full_name LIKE ? OR e.email LIKE ? OR e.designation LIKE ?)');
      const q = `%${String(req.query.q).slice(0, 100)}%`; args.push(q, q, q, q);
    }
    if (req.query.department_id) { where.push('e.department_id = ?'); args.push(Number(req.query.department_id)); }
    if (req.query.status) { where.push('e.status = ?'); args.push(String(req.query.status)); }
    if (req.query.shift_id) { where.push('e.shift_id = ?'); args.push(Number(req.query.shift_id)); }
    const sort = SORTS[req.query.sort] || 'e.code';
    const dir = req.query.dir === 'desc' ? 'DESC' : 'ASC';
    const rows = db.prepare(`${EMP_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${sort} COLLATE NOCASE ${dir}, e.id`).all(...args);
    const at = Number(req.query.location_id);
    res.json(withGrounds(rows).filter((e) => !at || e.location_ids.includes(at)));
  });

  // Own profile is always readable; others need employees.view.
  api.get('/employees/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!req.perms.has('employees.view') && req.user.employee_id !== id) throw new HttpError(403, 'You do not have permission to do this.');
    const e = db.prepare(`${EMP_SELECT} WHERE e.id = ?`).get(id);
    if (!e) throw new HttpError(404, 'Coach not found.');
    res.json(withGrounds([e], id)[0]);
  });

  api.post('/employees', can('employees.manage'), (req, res) => {
    // Validate the employee and the optional login together so every field error shows at once.
    const errors = {};
    const attempt = (fn) => { try { return fn(); } catch (e) { if (e.fields) { Object.assign(errors, e.fields); return null; } throw e; } };
    const v = attempt(() => validate(req.body, spec));
    if (v) { attempt(() => checkRefs(v)); attempt(() => checkUnique(v)); }
    let login = null;
    if (req.body.create_login) {
      login = attempt(() => validate(req.body, {
        username: { ...USERNAME, required: true },
        password: { type: 'password', required: true, label: 'Temporary password' },
      }));
      if (login) {
        const e = auth.passwordProblem(login.password); if (e) errors.password = e;
        if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(login.username)) errors.username = 'This username is already taken.';
      }
    }
    if (Object.keys(errors).length) throw fieldErr(errors);
    const id = tx(db, () => {
      const now = nowIso();
      const r = db.prepare(`INSERT INTO employees (code, full_name, department_id, designation, email, phone, joining_date, status, shift_id, location_id, created_at, updated_at)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(v.code, v.full_name, v.department_id, v.designation, v.email, v.phone, v.joining_date, v.status, v.shift_id, v.location_id, now, now);
      const id = Number(r.lastInsertRowid);
      ctx.audit(req, 'create', 'employee', id, null, v);
      if (login) {
        const u = db.prepare(`INSERT INTO users (username, password_hash, role, employee_id, display_name, must_change_password, created_at)
                              VALUES (?, ?, 'employee', ?, ?, 1, ?)`).run(login.username, auth.hashPassword(login.password), id, v.full_name, now);
        ctx.audit(req, 'create', 'user', Number(u.lastInsertRowid), null, { username: login.username, role: 'employee', employee_id: id });
      }
      return id;
    });
    res.status(201).json({ id });
  });

  api.put('/employees/:id', can('employees.manage'), (req, res) => {
    const before = db.prepare('SELECT * FROM employees WHERE id = ?').get(req.params.id);
    if (!before) throw new HttpError(404, 'Coach not found.');
    const v = validate(req.body, spec);
    checkRefs(v); checkUnique(v, before.id);
    tx(db, () => {
      db.prepare(`UPDATE employees SET code=?, full_name=?, department_id=?, designation=?, email=?, phone=?, joining_date=?, status=?, shift_id=?, location_id=?, updated_at=? WHERE id=?`)
        .run(v.code, v.full_name, v.department_id, v.designation, v.email, v.phone, v.joining_date, v.status, v.shift_id, v.location_id, nowIso(), before.id);
      // An inactive employee cannot sign in (admin accounts are managed under Users, so the last Super Admin is never locked out here).
      if (v.status === 'inactive') {
        const u = db.prepare("SELECT id FROM users WHERE employee_id = ? AND active = 1 AND role = 'employee'").get(before.id);
        if (u) { db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(u.id); db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id); }
      }
      // Setting a deleted coach back to work brings the login back too.
      else if (before.removed_at) {
        db.prepare('UPDATE employees SET removed_at = NULL WHERE id = ?').run(before.id);
        db.prepare("UPDATE users SET active = 1 WHERE employee_id = ? AND role = 'employee'").run(before.id);
      }
      ctx.audit(req, 'update', 'employee', before.id, before, v);
    });
    res.json({ ok: true });
  });
};
