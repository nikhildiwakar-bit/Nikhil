'use strict';
const { tx, nowIso } = require('../db');
const auth = require('../auth');
const { validate, HttpError, USERNAME } = require('../validate');
const { isValidTimeZone } = require('../time');
const { ROLES } = require('../rbac');

module.exports = function authRoutes(api, ctx) {
  const { db } = ctx;
  const throttle = new auth.LoginThrottle();
  const hasUsers = () => db.prepare('SELECT COUNT(*) c FROM users').get().c > 0;

  api.get('/setup/status', (req, res) => res.json({ needsSetup: !hasUsers() }));

  // First-run setup: creates the organization, default shift, default leave types and the Super Admin.
  // Only works while no user exists.
  api.post('/setup', (req, res) => {
    const v = validate(req.body, {
      org_name: { type: 'string', required: true, max: 100, label: 'Organization name' },
      timezone: { type: 'string', required: true, max: 64, label: 'Timezone' },
      display_name: { type: 'string', required: true, max: 100, label: 'Your name' },
      username: { ...USERNAME, required: true },
      password: { type: 'password', required: true, label: 'Password' },
    });
    if (!isValidTimeZone(v.timezone)) throw new HttpError(400, 'Please fix the highlighted fields.', { timezone: 'Unknown timezone.' });
    const pwErr = auth.passwordProblem(v.password);
    if (pwErr) throw new HttpError(400, 'Please fix the highlighted fields.', { password: pwErr });
    const user = tx(db, () => {
      if (hasUsers()) throw new HttpError(409, 'Setup has already been completed.');
      const now = nowIso();
      const shift = db.prepare(`INSERT INTO shifts (name, start_time, end_time, break_minutes, grace_minutes, full_day_minutes, half_day_minutes, created_at)
        VALUES ('General', '09:00', '18:00', 60, 10, 480, 240, ?)`).run(now);
      db.prepare(`INSERT INTO organization (id, name, timezone, working_days, default_shift_id, updated_at) VALUES (1, ?, ?, '1,2,3,4,5', ?, ?)`)
        .run(v.org_name, v.timezone, shift.lastInsertRowid, now);
      const lt = db.prepare('INSERT INTO leave_types (name, annual_quota, paid) VALUES (?, ?, ?)');
      lt.run('Casual Leave', 12, 1); lt.run('Sick Leave', 10, 1); lt.run('Unpaid Leave', 0, 0);
      const r = db.prepare(`INSERT INTO users (username, password_hash, role, display_name, created_at) VALUES (?, ?, 'super_admin', ?, ?)`)
        .run(v.username, auth.hashPassword(v.password), v.display_name, now);
      return { id: Number(r.lastInsertRowid), display_name: v.display_name };
    });
    req.user = user;
    ctx.audit(req, 'setup', 'organization', 1, null, { org_name: v.org_name, timezone: v.timezone, admin: v.username });
    res.status(201).json({ ok: true });
  });

  api.post('/auth/login', (req, res) => {
    const v = validate(req.body, {
      username: { type: 'string', required: true, max: 254, lower: true, label: 'Username or email' },
      password: { type: 'password', required: true, max: 128, label: 'Password' },
    });
    const ip = req.ip;
    if (throttle.blocked(v.username, ip)) throw new HttpError(429, 'Too many failed attempts. Try again in 15 minutes.');
    const u = db.prepare('SELECT * FROM users WHERE username = ? OR lower(email) = ?').get(v.username, v.username);
    const ok = auth.verifyPassword(v.password, u ? u.password_hash : auth.DUMMY_HASH);
    if (!u || !ok || !u.active) {
      throttle.fail(v.username, ip);
      throw new HttpError(401, u && ok && !u.active ? 'This account is disabled. Contact your administrator.' : 'Incorrect username or password.');
    }
    throttle.clear(v.username, ip);
    const token = auth.createSession(db, u.id);
    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowIso(), u.id);
    auth.setSessionCookie(res, token, ctx.secureCookies);
    res.json({ ok: true });
  });

  api.post('/auth/logout', (req, res) => {
    if (req.user) auth.destroySession(db, req.user.token);
    auth.clearSessionCookie(res, ctx.secureCookies);
    res.json({ ok: true });
  });

  api.get('/auth/me', (req, res) => {
    if (!req.user) throw new HttpError(401, 'Please sign in.');
    const org = ctx.org();
    const emp = req.user.employee_id
      ? db.prepare('SELECT id, code, full_name, (SELECT updated_at FROM employee_photos p WHERE p.employee_id = employees.id) AS photo_at FROM employees WHERE id = ?').get(req.user.employee_id) : null;
    res.json({
      user: {
        id: req.user.id, username: req.user.username, email: req.user.email || null, display_name: req.user.display_name,
        role: req.user.role, role_label: ROLES[req.user.role], must_change_password: !!req.user.must_change_password,
        employee: emp || null,
      },
      permissions: [...req.perms],
      org: org ? { name: org.name, timezone: org.timezone, working_days: org.working_days.split(',').map(Number) } : null,
      server_time: new Date(ctx.now()).toISOString(),
    });
  });

  api.post('/auth/password', (req, res) => {
    if (!req.user) throw new HttpError(401, 'Please sign in.');
    const v = validate(req.body, {
      current_password: { type: 'password', required: true, max: 128, label: 'Current password' },
      new_password: { type: 'password', required: true, label: 'New password' },
    });
    const u = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
    if (!auth.verifyPassword(v.current_password, u.password_hash)) {
      throw new HttpError(400, 'Please fix the highlighted fields.', { current_password: 'Current password is incorrect.' });
    }
    const pwErr = auth.passwordProblem(v.new_password);
    if (pwErr) throw new HttpError(400, 'Please fix the highlighted fields.', { new_password: pwErr });
    if (v.new_password === auth.DEFAULT_PASSWORD) throw new HttpError(400, 'Please fix the highlighted fields.', { new_password: 'Everyone knows this password. Choose another one.' });
    if (v.new_password === v.current_password) {
      throw new HttpError(400, 'Please fix the highlighted fields.', { new_password: 'New password must differ from the current one.' });
    }
    tx(db, () => {
      db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(auth.hashPassword(v.new_password), req.user.id);
      // Sign out every other session of this user.
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(req.user.id);
    });
    ctx.audit(req, 'password_change', 'user', req.user.id, null, null);
    const token = auth.createSession(db, req.user.id);
    auth.setSessionCookie(res, token, ctx.secureCookies);
    res.json({ ok: true });
  });
};
