'use strict';
// Express app factory. createApp({ db, now }) — `now` is injectable so tests can control the clock.
const path = require('node:path');
const express = require('express');
const { sessionUser } = require('./auth');
const { permissionsFor, seedPermissions } = require('./rbac');
const { HttpError } = require('./validate');
const { createPush } = require('./push');

function createApp({ db, now = () => Date.now(), secureCookies = false, trustProxy = false, forcePasswordChange = true, backupDir = null, push = createPush(db), fetchFn = fetch } = {}) {
  seedPermissions(db);
  const app = express();
  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', 1);

  // Security headers.
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    if (secureCookies) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    next();
  });

  app.use(express.json({ limit: '100kb' }));

  // CSRF defence: every state-changing API call must carry a custom header (browsers can't add it
  // cross-site without CORS, which this server never enables), on top of the SameSite=Lax cookie.
  app.use('/api', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.get('X-Requested-With') !== 'ams') {
      return next(new HttpError(403, 'Missing request header.'));
    }
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Load the signed-in user (if any) and their permissions.
  app.use('/api', (req, res, next) => {
    const u = sessionUser(db, req);
    if (u && !forcePasswordChange) u.must_change_password = 0; // local use: the prompt waits until the app is live
    if (u) { req.user = u; req.perms = new Set(permissionsFor(db, u.role)); }
    next();
  });

  const ctx = {
    db, now, push, fetch: fetchFn,
    secureCookies, backupDir,
    org: () => db.prepare('SELECT * FROM organization WHERE id = 1').get(),
    tz: () => (db.prepare('SELECT timezone FROM organization WHERE id = 1').get() || {}).timezone || 'UTC',
    // Middleware: must be signed in. Accounts that must change password may only reach auth routes.
    auth(req, res, next) {
      if (!req.user) return next(new HttpError(401, 'Please sign in.'));
      if (req.user.must_change_password && !req.path.startsWith('/auth/')) {
        return next(new HttpError(403, 'You must change your password before continuing.'));
      }
      next();
    },
    // Middleware: must hold at least one of the permissions.
    can(...perms) {
      return (req, res, next) => {
        if (!req.user) return next(new HttpError(401, 'Please sign in.'));
        if (!perms.some((p) => req.perms.has(p))) return next(new HttpError(403, 'You do not have permission to do this.'));
        next();
      };
    },
    audit(req, action, entity, entityId, before, after, reason) {
      db.prepare(`INSERT INTO audit_log (at, user_id, user_name, action, entity, entity_id, before_json, after_json, reason)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(new Date(now()).toISOString(), req.user ? req.user.id : null, req.user ? req.user.display_name : 'system', action, entity,
          entityId ?? null, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, reason || null);
    },
  };

  const api = express.Router();
  require('./routes/auth')(api, ctx);
  api.use(ctx.auth);
  require('./routes/settings')(api, ctx);
  require('./routes/photos')(api, ctx);
  require('./routes/employees')(api, ctx);
  require('./routes/students')(api, ctx);
  require('./routes/shifts')(api, ctx);
  require('./routes/timetable')(api, ctx);
  require('./routes/locations')(api, ctx);
  require('./routes/events')(api, ctx);
  require('./routes/eventplan')(api, ctx);
  require('./routes/duties')(api, ctx);
  require('./routes/coachreports')(api, ctx);
  require('./routes/social')(api, ctx);
  require('./routes/calendar')(api, ctx);
  require('./routes/push')(api, ctx);
  require('./routes/attendance')(api, ctx);
  require('./routes/dashboard')(api, ctx);
  require('./routes/reports')(api, ctx);
  require('./routes/pay')(api, ctx);
  require('./routes/locks')(api, ctx);
  require('./routes/observations')(api, ctx);
  require('./routes/deletes')(api, ctx);
  require('./routes/adminnotices')(api, ctx);
  app.use('/api', api);
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  app.use(express.static(path.join(__dirname, '..', 'public'), { index: 'index.html', maxAge: 0 }));

  // Error handler: known errors keep their message; constraint errors become 409; the rest are logged.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, fields: err.fields });
    if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON.' });
    if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
    if (err && /constraint failed/i.test(err.message || '')) {
      return res.status(409).json({ error: constraintMessage(err.message) });
    }
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server. Nothing was saved.' });
  });

  app.ctx = ctx; // the reminder timer in index.js uses the same database, clock and push keys
  return app;
}

function constraintMessage(msg) {
  if (/attendance_one_open_session|attendance\.employee_id/.test(msg)) return 'This coach already has an attendance record or an open check-in.';
  if (/employees\.|employees_code|employees_email/.test(msg)) return 'A coach with this ID or email already exists.';
  if (/users_username|users\.username/.test(msg)) return 'This username is already taken.';
  if (/FOREIGN KEY/.test(msg)) return 'This item is in use and cannot be removed.';
  if (/UNIQUE/.test(msg)) return 'An item with this name already exists.';
  return 'The change breaks a data rule and was not saved.';
}

module.exports = { createApp };
