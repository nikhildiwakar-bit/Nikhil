'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const backup = require('../backup');
const { todayLocal } = require('../services/roster');
const { tx, nowIso } = require('../db');
const auth = require('../auth');
const { validate, HttpError, USERNAME } = require('../validate');
const { isValidTimeZone } = require('../time');
const { PERMISSIONS, SUPER_ONLY, COACH_ONLY, ROLES } = require('../rbac');

module.exports = function settingsRoutes(api, ctx) {
  const { db, can } = ctx;
  const fieldErr = (fields) => new HttpError(400, 'Please fix the highlighted fields.', fields);

  // ---------- Organization ----------
  api.get('/settings', (req, res) => {
    const org = ctx.org();
    res.json({ ...org, working_days: org.working_days.split(',').map(Number) });
  });

  api.put('/settings', can('settings.manage'), (req, res) => {
    const v = validate(req.body, {
      name: { type: 'string', required: true, max: 100, label: 'Organization name' },
      timezone: { type: 'string', required: true, max: 64, label: 'Timezone' },
      default_shift_id: { type: 'int', required: true, min: 1, label: 'Default shift' },
      allow_self_checkin: { type: 'bool', default: true },
      require_location: { type: 'bool', default: true },
      max_accuracy_m: { type: 'int', required: true, min: 10, max: 1000, label: 'Maximum GPS inaccuracy (metres)' },
    });
    const days = Array.isArray(req.body.working_days) ? [...new Set(req.body.working_days.map(Number))].sort() : [];
    if (!days.length || days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) throw fieldErr({ working_days: 'Choose at least one working day.' });
    if (!isValidTimeZone(v.timezone)) throw fieldErr({ timezone: 'Unknown timezone.' });
    if (!db.prepare('SELECT 1 FROM shifts WHERE id = ? AND active = 1').get(v.default_shift_id)) throw fieldErr({ default_shift_id: 'Choose an active shift.' });
    if (v.require_location && !db.prepare('SELECT 1 FROM locations WHERE active = 1').get()) throw fieldErr({ require_location: 'Add at least one active location before requiring location check-in.' });
    const before = ctx.org();
    tx(db, () => {
      db.prepare('UPDATE organization SET name = ?, timezone = ?, working_days = ?, default_shift_id = ?, allow_self_checkin = ?, require_location = ?, max_accuracy_m = ?, updated_at = ? WHERE id = 1')
        .run(v.name, v.timezone, days.join(','), v.default_shift_id, v.allow_self_checkin ? 1 : 0, v.require_location ? 1 : 0, v.max_accuracy_m, nowIso());
      ctx.audit(req, 'update', 'organization', 1, before, ctx.org());
    });
    res.json({ ok: true });
  });

  // ---------- Departments ----------
  api.get('/departments', (req, res) => {
    res.json(db.prepare(`SELECT d.id, d.name, (SELECT COUNT(*) FROM employees e WHERE e.department_id = d.id) AS employee_count
                         FROM departments d ORDER BY d.name COLLATE NOCASE`).all());
  });
  api.post('/departments', can('employees.manage'), (req, res) => {
    const v = validate(req.body, { name: { type: 'string', required: true, max: 80, label: 'Department name' } });
    const r = tx(db, () => {
      const r = db.prepare('INSERT INTO departments (name, created_at) VALUES (?, ?)').run(v.name, nowIso());
      ctx.audit(req, 'create', 'department', Number(r.lastInsertRowid), null, v);
      return r;
    });
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  });
  api.put('/departments/:id', can('employees.manage'), (req, res) => {
    const v = validate(req.body, { name: { type: 'string', required: true, max: 80, label: 'Department name' } });
    const before = db.prepare('SELECT * FROM departments WHERE id = ?').get(req.params.id);
    if (!before) throw new HttpError(404, 'Department not found.');
    tx(db, () => {
      db.prepare('UPDATE departments SET name = ? WHERE id = ?').run(v.name, before.id);
      ctx.audit(req, 'update', 'department', before.id, before, v);
    });
    res.json({ ok: true });
  });
  api.delete('/departments/:id', can('employees.manage'), (req, res) => {
    const before = db.prepare('SELECT * FROM departments WHERE id = ?').get(req.params.id);
    if (!before) throw new HttpError(404, 'Department not found.');
    const used = db.prepare('SELECT COUNT(*) c FROM employees WHERE department_id = ?').get(before.id).c;
    if (used) throw new HttpError(409, `This department has ${used} employee(s). Move them first.`);
    tx(db, () => {
      db.prepare('DELETE FROM departments WHERE id = ?').run(before.id);
      ctx.audit(req, 'delete', 'department', before.id, before, null);
    });
    res.json({ ok: true });
  });

  // ---------- Leave types ----------
  api.get('/leave-types', (req, res) => {
    res.json(db.prepare('SELECT * FROM leave_types ORDER BY active DESC, name COLLATE NOCASE').all());
  });
  const leaveTypeSpec = {
    name: { type: 'string', required: true, max: 60, label: 'Name' },
    annual_quota: { type: 'int', required: true, min: 0, max: 365, label: 'Days per year' },
    paid: { type: 'bool', default: true },
    active: { type: 'bool', default: true },
  };
  api.post('/leave-types', can('leave_types.manage'), (req, res) => {
    const v = validate(req.body, leaveTypeSpec);
    const r = tx(db, () => {
      const r = db.prepare('INSERT INTO leave_types (name, annual_quota, paid, active) VALUES (?, ?, ?, ?)').run(v.name, v.annual_quota, v.paid ? 1 : 0, v.active ? 1 : 0);
      ctx.audit(req, 'create', 'leave_type', Number(r.lastInsertRowid), null, v);
      return r;
    });
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  });
  api.put('/leave-types/:id', can('leave_types.manage'), (req, res) => {
    const v = validate(req.body, leaveTypeSpec);
    const before = db.prepare('SELECT * FROM leave_types WHERE id = ?').get(req.params.id);
    if (!before) throw new HttpError(404, 'Leave type not found.');
    tx(db, () => {
      db.prepare('UPDATE leave_types SET name = ?, annual_quota = ?, paid = ?, active = ? WHERE id = ?').run(v.name, v.annual_quota, v.paid ? 1 : 0, v.active ? 1 : 0, before.id);
      ctx.audit(req, 'update', 'leave_type', before.id, before, v);
    });
    res.json({ ok: true });
  });

  // ---------- Users ----------
  api.get('/users', can('users.manage'), (req, res) => {
    res.json(db.prepare(`SELECT u.id, u.username, u.email, u.display_name, u.role, u.active, u.must_change_password, u.last_login_at, u.created_at,
                                u.employee_id, e.code AS employee_code, e.full_name AS employee_name
                         FROM users u LEFT JOIN employees e ON e.id = u.employee_id ORDER BY u.username`).all());
  });

  const linkableEmployee = (employeeId, userId) => {
    if (employeeId == null) return;
    if (!db.prepare('SELECT 1 FROM employees WHERE id = ?').get(employeeId)) throw fieldErr({ employee_id: 'Coach not found.' });
    const taken = db.prepare('SELECT id FROM users WHERE employee_id = ? AND id IS NOT ?').get(employeeId, userId ?? null);
    if (taken) throw fieldErr({ employee_id: 'This coach already has a login.' });
  };

  api.post('/users', can('users.manage'), (req, res) => {
    const v = validate(req.body, {
      username: { ...USERNAME, required: true },
      display_name: { type: 'string', required: true, max: 100, label: 'Display name' },
      email: { type: 'email', label: 'Email' },
      role: { type: 'enum', required: true, values: Object.keys(ROLES), label: 'Role' },
      employee_id: { type: 'int', min: 1, label: 'Coach' },
      password: { type: 'password', required: true, label: 'Temporary password' },
    });
    const pwErr = auth.passwordProblem(v.password);
    if (pwErr) throw fieldErr({ password: pwErr });
    if (v.role === 'employee' && !v.employee_id) throw fieldErr({ employee_id: 'A Coach login must be linked to a coach.' });
    linkableEmployee(v.employee_id);
    const id = tx(db, () => {
      const r = db.prepare(`INSERT INTO users (username, password_hash, role, employee_id, display_name, email, must_change_password, created_at)
                            VALUES (?, ?, ?, ?, ?, ?, 1, ?)`).run(v.username, auth.hashPassword(v.password), v.role, v.employee_id, v.display_name, v.email || null, nowIso());
      const id = Number(r.lastInsertRowid);
      ctx.audit(req, 'create', 'user', id, null, { username: v.username, role: v.role, employee_id: v.employee_id });
      return id;
    });
    res.status(201).json({ id });
  });

  api.put('/users/:id', can('users.manage'), (req, res) => {
    const before = db.prepare('SELECT id, username, display_name, role, active, employee_id FROM users WHERE id = ?').get(req.params.id);
    if (!before) throw new HttpError(404, 'User not found.');
    const v = validate(req.body, {
      display_name: { type: 'string', required: true, max: 100, label: 'Display name' },
      role: { type: 'enum', required: true, values: Object.keys(ROLES), label: 'Role' },
      employee_id: { type: 'int', min: 1, label: 'Coach' },
      active: { type: 'bool', default: true },
      new_password: { type: 'password', label: 'New temporary password' },
    });
    if (v.role === 'employee' && !v.employee_id) throw fieldErr({ employee_id: 'A Coach login must be linked to a coach.' });
    linkableEmployee(v.employee_id, before.id);
    if (v.new_password) { const e = auth.passwordProblem(v.new_password); if (e) throw fieldErr({ new_password: e }); }
    tx(db, () => {
      // Never leave the system without an active Super Admin.
      if (before.role === 'super_admin' && (v.role !== 'super_admin' || !v.active)) {
        const others = db.prepare("SELECT COUNT(*) c FROM users WHERE role = 'super_admin' AND active = 1 AND id <> ?").get(before.id).c;
        if (!others) throw new HttpError(409, 'There must always be at least one active Super Admin.');
      }
      db.prepare('UPDATE users SET display_name = ?, role = ?, employee_id = ?, active = ? WHERE id = ?')
        .run(v.display_name, v.role, v.employee_id, v.active ? 1 : 0, before.id);
      if (v.new_password) {
        db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?').run(auth.hashPassword(v.new_password), before.id);
      }
      if (v.new_password || !v.active || v.role !== before.role) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(before.id);
      ctx.audit(req, 'update', 'user', before.id, before,
        { display_name: v.display_name, role: v.role, employee_id: v.employee_id, active: v.active ? 1 : 0, password_reset: !!v.new_password });
    });
    res.json({ ok: true });
  });

  // ---------- Permission matrix ----------
  api.get('/permissions', can('users.manage'), (req, res) => {
    const rows = db.prepare('SELECT role, permission FROM role_permissions').all();
    const matrix = { hr_admin: [], employee: [] };
    for (const r of rows) if (matrix[r.role]) matrix[r.role].push(r.permission);
    res.json({ permissions: PERMISSIONS, super_only: [...SUPER_ONLY], coach_only: [...COACH_ONLY], roles: ROLES, matrix });
  });

  api.put('/permissions', can('users.manage'), (req, res) => {
    const m = req.body && req.body.matrix;
    if (!m || typeof m !== 'object') throw new HttpError(400, 'Missing permission matrix.');
    const clean = {};
    for (const role of ['hr_admin', 'employee']) {
      const list = Array.isArray(m[role]) ? m[role] : [];
      for (const p of list) {
        if (!PERMISSIONS[p]) throw new HttpError(400, `Unknown permission: ${p}`);
        if (role === 'employee' && !COACH_ONLY.has(p)) throw new HttpError(400, `"${PERMISSIONS[p]}" cannot be given to coaches.`);
        if (SUPER_ONLY.has(p)) throw new HttpError(400, `"${PERMISSIONS[p]}" is reserved for Super Admin.`);
      }
      clean[role] = [...new Set(list)];
    }
    tx(db, () => {
      const before = db.prepare('SELECT role, permission FROM role_permissions').all();
      db.prepare('DELETE FROM role_permissions').run();
      const ins = db.prepare('INSERT INTO role_permissions (role, permission) VALUES (?, ?)');
      for (const [role, list] of Object.entries(clean)) for (const p of list) ins.run(role, p);
      ctx.audit(req, 'update', 'permissions', null, before, clean);
    });
    res.json({ ok: true });
  });

  // ---------- Audit log ----------
  api.get('/audit', can('audit.view'), (req, res) => {
    const where = []; const args = [];
    if (!req.perms.has('pay.manage')) where.push("entity NOT IN ('pay', 'observation', 'event_money')"); // for Super Admins only
    if (req.query.entity) { where.push('entity = ?'); args.push(String(req.query.entity)); }
    if (req.query.action) { where.push('action = ?'); args.push(String(req.query.action)); }
    if (req.query.q) { where.push('(user_name LIKE ? OR reason LIKE ? OR action LIKE ?)'); const q = `%${String(req.query.q).slice(0, 100)}%`; args.push(q, q, q); }
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = db.prepare(`SELECT COUNT(*) c FROM audit_log ${w}`).get(...args).c;
    const rows = db.prepare(`SELECT * FROM audit_log ${w} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset);
    res.json({ total, rows });
  });

  // ---------- Backup: a copy of everything, for a Super Admin ----------
  api.get('/backup/status', can('settings.manage'), (req, res) => res.json({ automatic: !!ctx.backupDir, last: ctx.backupDir ? (backup.list(ctx.backupDir)[0] || '').slice(11, 21) || null : null }));
  api.get('/backup', can('settings.manage'), (req, res, next) => {
    const file = path.join(os.tmpdir(), `backup-${crypto.randomUUID()}.db`); const gone = () => fs.rmSync(file, { force: true });
    try {
      ctx.audit(req, 'export', 'backup', null, null, null); backup.copyTo(db, file); fs.chmodSync(file, 0o600);
      res.download(file, `attendance-${todayLocal(ctx)}.db`, (e) => { gone(); if (e && !res.headersSent) next(e); });
    } catch (e) { gone(); next(e); }
  });
};
