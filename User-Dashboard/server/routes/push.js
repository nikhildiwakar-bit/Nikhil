'use strict';
const { nowIso } = require('../db');
const { HttpError } = require('../validate');
const { validEndpoint } = require('../push');
const { sendToUser } = require('../services/reminders');

module.exports = function pushRoutes(api, ctx) {
  const { db, can } = ctx;
  const mine = can('attendance.self');

  api.get('/push/key', mine, (req, res) => res.json({ key: ctx.push.publicKey }));

  // One row per phone. If another coach used this phone before, it now belongs to whoever is signed in.
  api.post('/push/subscribe', mine, (req, res) => {
    const { endpoint, keys } = req.body || {};
    const b64 = (v, max) => typeof v === 'string' && v.length <= max && /^[A-Za-z0-9_-]+=*$/.test(v);
    if (typeof endpoint !== 'string' || endpoint.length > 1000 || !validEndpoint(endpoint) || !keys || !b64(keys.p256dh, 200) || !b64(keys.auth, 100)) {
      throw new HttpError(400, 'This browser sent a notification address we cannot use.');
    }
    db.prepare(`INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`)
      .run(req.user.id, endpoint, keys.p256dh, keys.auth, nowIso());
    res.status(201).json({ ok: true });
  });

  api.post('/push/unsubscribe', mine, (req, res) => {
    db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').run(req.user.id, String((req.body || {}).endpoint || ''));
    res.json({ ok: true });
  });

  const lastTest = new Map();
  api.post('/push/test', mine, async (req, res, next) => {
    try {
      if (ctx.now() - (lastTest.get(req.user.id) || 0) < 10000) throw new HttpError(429, 'Wait a few seconds before the next test.');
      lastTest.set(req.user.id, ctx.now());
      const n = await sendToUser(ctx, req.user.id, { title: 'Reminders are on', body: 'You will be told 5 minutes before check-in and check-out.', kind: 'test', ttl: 60 });
      if (!n) throw new HttpError(502, 'The test could not be delivered. Turn reminders off and on, then try again.');
      res.json({ ok: true });
    } catch (e) { next(e); }
  });
};
