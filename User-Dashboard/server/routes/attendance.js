'use strict';
const adminNotices = require('../services/adminnotices');
const { tx, nowIso } = require('../db');
const { validate, HttpError } = require('../validate');
const rules = require('../rules');
const { localToUtcMs, hhmmToMin, isValidDate, isoWeekday, addDays } = require('../time');
const { buildDays, todayLocal, shiftFor, graceFor } = require('../services/roster');
const geo = require('../geo');
const trips = require('../services/trips');
const tt = require('../services/timetable');
const { assertOpen, isLocked } = require('../services/locks');

const MAX_OPEN_HOURS = 20; // an open session older than this can only be closed by a correction

const selfies = require('../services/selfies');
const news = require('../services/news');
const left = require('../services/open');
const dayNotes = require('../services/daynotes');
const { orgInfo } = require('../services/roster');
const { sendToUser } = require('../services/reminders');
module.exports = function attendanceRoutes(api, ctx) {
  const { db, can } = ctx;

  function myEmployee(req) {
    if (!req.user.employee_id) throw new HttpError(409, 'Your account is not linked to a coach record, so you cannot check in.');
    const e = db.prepare('SELECT * FROM employees WHERE id = ?').get(req.user.employee_id);
    if (!e) throw new HttpError(409, 'Your coach record was not found.');
    return e;
  }

  // Locations this employee may check in at: their own, or every active location when none is assigned.
  function allowedLocations(e) {
    if (e.location_id) return db.prepare('SELECT * FROM locations WHERE id = ? AND active = 1').all(e.location_id);
    return db.prepare('SELECT * FROM locations WHERE active = 1').all();
  }

  // Server-side geofence decision. Refused attempts are written to the audit log, then refused.
  function locate(req, e, org, action, grounds = allowedLocations(e)) {
    const sent = req.body && req.body.latitude != null;
    if (!org.require_location) {
      if (!sent) return {};
      const pos = geo.readPosition(req.body);
      if (pos.error) return {};
      const g = geo.checkGeofence(pos, grounds, 100000);
      return { location_id: g.ok ? g.location.id : null, lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, distance: g.distance_m ?? null };
    }
    const pos = geo.readPosition(req.body);
    if (pos.error) throw new HttpError(400, pos.error);
    const g = geo.checkGeofence(pos, grounds, org.max_accuracy_m);
    if (!g.ok) {
      ctx.audit(req, `${action}_refused`, 'attendance', null, null,
        { employee_id: e.id, latitude: pos.lat, longitude: pos.lng, accuracy_m: pos.accuracy, nearest: g.nearest ? g.nearest.name : null, distance_m: g.distance_m ?? null }, g.message);
      throw new HttpError(403, g.message);
    }
    return { location_id: g.location.id, location_name: g.location.name, lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, distance: g.distance_m };
  }

  const openSession = (employeeId) => left.openSession(db, employeeId);
  const stillIn = (employeeId) => { const o = openSession(employeeId); return o && !left.isOver(db, o, ctx.now(), ctx.tz()); };

  // ---------- Timetable days: one visit per session ----------
  const slotsFor = (e, date) => tt.slotsOn(tt.load(db, e.id).get(e.id), date);
  const grounds = (list) => [...new Map(list.map((s) => [s.location_id, s.location_id])).keys()].map((id) => db.prepare('SELECT * FROM locations WHERE id = ? AND active = 1').get(id)).filter(Boolean);
  const openVisit = (rec) => left.openVisit(db, rec);

  // Keeps the day's attendance row in step with its visits.
  function syncDay(rec, slots, nowMs, tz) {
    const v = tt.visitsOf(db, rec.id); const first = v[0]; const last = v[v.length - 1];
    const sum = (k) => v.reduce((n, x) => n + x[k], 0);
    db.prepare(`UPDATE attendance SET check_in_at=?, check_out_at=?, status=?, late_minutes=?, early_minutes=?, worked_minutes=?,
        check_in_location_id=?, check_in_lat=?, check_in_lng=?, check_in_accuracy_m=?, check_in_distance_m=?,
        check_out_location_id=?, check_out_lat=?, check_out_lng=?, check_out_accuracy_m=?, check_out_distance_m=?, updated_at=? WHERE id=?`)
      .run(first.check_in_at, last.check_out_at, tt.dayStatus(tt.sessionsFor(slots, v, rec.work_date, nowMs, tz)) || 'present', sum('late_minutes'), sum('early_minutes'), sum('worked_minutes'),
        first.location_id, first.check_in_lat, first.check_in_lng, first.check_in_accuracy_m, first.check_in_distance_m,
        last.check_out_at ? last.location_id : null, last.check_out_lat, last.check_out_lng, last.check_out_accuracy_m, last.check_out_distance_m, nowIso(), rec.id);
  }

  // A day an admin corrected, seen as the sessions its times cover, so a later session of that day can still start.
  function settled(e, org, rec, slots, tz) {
    const [i, o] = [Date.parse(rec.check_in_at), Date.parse(rec.check_out_at)]; const ms = (t) => localToUtcMs(rec.work_date, hhmmToMin(t), tz);
    const in_ = slots.filter((s) => ms(s.start_time) < o && ms(s.end_time) > i);
    const list = in_.map((s, n) => ({ location_id: s.location_id, start_time: s.start_time, end_time: s.end_time, inMs: n ? Math.max(i, ms(s.start_time)) : i, outMs: n < in_.length - 1 ? Math.min(o, ms(s.end_time)) : o }));
    if (!list.length) list.push({ location_id: null, start_time: null, end_time: null, inMs: i, outMs: o });
    return list.map(({ inMs, outMs, ...v }) => ({ ...v, external: null, no_checkout: 0, check_in_at: new Date(inMs).toISOString(), check_out_at: new Date(outMs).toISOString(), ...tt.evaluateVisit({ inMs, outMs, visit: v, grace: graceFor(db, e, org), workDate: rec.work_date, tz }) }));
  }
  const isSettled = (rec, visits) => !!rec && !!rec.corrected && !visits.length && !!rec.check_in_at && !!rec.check_out_at;

  // What this coach can do now. grounds: where; from: when check-in opens, if it is still too early.
  function sessionPlan(e, slots, today, rec, nowMs, tz) {
    const stored = rec ? tt.visitsOf(db, rec.id) : []; const again = isSettled(rec, stored);
    const visits = again ? settled(e, ctx.org(), rec, slots, tz) : stored;
    const sessions = tt.sessionsFor(slots, visits, today, nowMs, tz);
    const waiting = sessions.filter((s) => s.state === 'now' || s.state === 'next');
    const ready = waiting.filter((s) => s.open);
    const blocked = !!rec && !again && (!!rec.corrected || !visits.length);
    const extra = !slots.length && !visits.some((v) => !v.external);
    return { sessions, waiting, ready, blocked, extra, can: !blocked && (ready.length > 0 || extra), grounds: grounds(extra ? tt.validOn(tt.load(db, e.id).get(e.id), today) : ready.length ? ready : waiting) };
  }

  function sessionCheckIn(req, e, org, slots, today, nowMs) {
    const tz = org.timezone;
    const day = () => db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND work_date = ?').get(e.id, today);
    const p = sessionPlan(e, slots, today, day(), nowMs, tz);
    if (p.blocked) throw new HttpError(409, 'Your attendance for today is already recorded. Ask your admin if this needs correcting.');
    if (!p.can) {
      if (p.waiting.length) throw new HttpError(409, `Check-in for ${p.waiting[0].location_name} opens at ${p.waiting[0].opens_at}.`);
      throw new HttpError(409, 'Your sessions for today are over. Ask your admin if this needs correcting.');
    }
    const where = locate(req, e, org, 'check_in', p.grounds);
    const slot = p.extra ? null : p.ready.find((s) => s.location_id === where.location_id) || p.ready[0];
    return tx(db, () => {
      left.closeForgotten(ctx, req, e.id);
      if (openSession(e.id)) throw new HttpError(409, 'You are already checked in. Check out first.');
      const at = new Date(nowMs).toISOString();
      let rec = day();
      if (isSettled(rec, rec ? tt.visitsOf(db, rec.id) : [])) {
        for (const v of settled(e, org, rec, slots, tz)) db.prepare('INSERT INTO attendance_visits (attendance_id, location_id, start_time, end_time, check_in_at, check_out_at, status, late_minutes, early_minutes, worked_minutes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(rec.id, v.location_id, v.start_time, v.end_time, v.check_in_at, v.check_out_at, v.status, v.late_minutes, v.early_minutes, v.worked_minutes);
        db.prepare('UPDATE attendance SET corrected = 0 WHERE id = ?').run(rec.id);
      }
      if (!rec) {
        db.prepare(`INSERT INTO attendance (employee_id, work_date, check_in_at, status, source, created_at, updated_at) VALUES (?, ?, ?, 'present', 'self', ?, ?)`).run(e.id, today, at, nowIso(), nowIso());
        rec = day();
      }
      const visit = { start_time: slot?.start_time || null, end_time: slot?.end_time || null };
      const ev = tt.evaluateVisit({ inMs: nowMs, outMs: null, visit, grace: graceFor(db, e, org), workDate: today, tz });
      db.prepare(`INSERT INTO attendance_visits (attendance_id, location_id, start_time, end_time, check_in_at, status, late_minutes, check_in_lat, check_in_lng, check_in_accuracy_m, check_in_distance_m) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(rec.id, slot?.location_id ?? where.location_id ?? null, visit.start_time, visit.end_time, at, ev.status, ev.late_minutes, where.lat ?? null, where.lng ?? null, where.accuracy ?? null, where.distance ?? null);
      syncDay(rec, slots, nowMs, tz);
      selfies.save(ctx, req, 'check_in', today); dayNotes.clearAbsence(db, e.id, today);
      ctx.audit(req, 'check_in', 'attendance', rec.id, null, { employee_id: e.id, work_date: today, check_in_at: at, late_minutes: ev.late_minutes, session: slot ? `${slot.start_time} to ${slot.end_time}` : 'extra',
        location: where.location_name || slot?.location_name || null, distance_m: where.distance ?? null, accuracy_m: where.accuracy ?? null });
      return { ...day(), check_in_at: at, late_minutes: ev.late_minutes, check_in_distance_m: where.distance ?? null, check_in_location_id: slot?.location_id ?? where.location_id ?? null };
    });
  }

  // External duty: any place, any time. The position is still saved, with the name of the tournament or place.
  function anywhere(req, org) {
    const pos = geo.readPosition(req.body);
    if (pos.error) { if (org.require_location) throw new HttpError(400, pos.error); return {}; }
    return { lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy };
  }
  // Nothing an admin (or a plain shift check-in) has already settled for the day.
  const externalBlocked = (rec) => !!rec && (rec.corrected || !tt.visitsOf(db, rec.id).length ? 'Your attendance for today is already recorded. Ask your admin if this needs correcting.' : false);

  function externalCheckIn(req, e, org, today, nowMs) {
    const { place } = validate(req.body, { place: { type: 'string', required: true, min: 3, max: 80, label: 'Tournament or place' } });
    const day = () => db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND work_date = ?').get(e.id, today);
    const no = externalBlocked(day()); if (no) throw new HttpError(409, no);
    const where = anywhere(req, org);
    return tx(db, () => {
      left.closeForgotten(ctx, req, e.id);
      if (openSession(e.id)) throw new HttpError(409, 'You are already checked in. Check out first.');
      const at = new Date(nowMs).toISOString();
      if (!day()) db.prepare(`INSERT INTO attendance (employee_id, work_date, check_in_at, status, source, created_at, updated_at) VALUES (?, ?, ?, 'present', 'self', ?, ?)`).run(e.id, today, at, nowIso(), nowIso());
      const rec = day();
      db.prepare(`INSERT INTO attendance_visits (attendance_id, external, check_in_at, status, check_in_lat, check_in_lng, check_in_accuracy_m) VALUES (?, ?, ?, 'present', ?, ?, ?)`)
        .run(rec.id, place, at, where.lat ?? null, where.lng ?? null, where.accuracy ?? null);
      syncDay(rec, slotsFor(e, today) || [], nowMs, org.timezone);
      selfies.save(ctx, req, 'check_in', today); dayNotes.clearAbsence(db, e.id, today);
      ctx.audit(req, 'check_in', 'attendance', rec.id, null, { employee_id: e.id, work_date: today, check_in_at: at, external: place, latitude: where.lat ?? null, longitude: where.lng ?? null, accuracy_m: where.accuracy ?? null });
      return { ...day(), check_in_at: at, late_minutes: 0, check_in_distance_m: null, external: place };
    });
  }

  function sessionCheckOut(req, e, org, open, visit, nowMs) {
    const tz = org.timezone;
    const place = visit.location_id && db.prepare('SELECT * FROM locations WHERE id = ?').get(visit.location_id);
    const where = visit.external ? anywhere(req, org) : locate(req, e, org, 'check_out', place ? [place] : undefined);
    return tx(db, () => {
      const v = openVisit(open);
      if (!v) throw new HttpError(409, 'You are not checked in. Check-out must follow a check-in.');
      const inMs = Date.parse(v.check_in_at);
      if (nowMs <= inMs) throw new HttpError(409, 'Check-out time must be after check-in time.');
      if (nowMs - inMs > MAX_OPEN_HOURS * 3600000) throw new HttpError(409, `This check-in is more than ${MAX_OPEN_HOURS} hours old. Ask your admin to correct the record.`);
      const ev = tt.evaluateVisit({ inMs, outMs: nowMs, visit: v, grace: graceFor(db, e, org), workDate: open.work_date, tz });
      const at = new Date(nowMs).toISOString();
      db.prepare('UPDATE attendance_visits SET check_out_at=?, status=?, early_minutes=?, worked_minutes=?, check_out_lat=?, check_out_lng=?, check_out_accuracy_m=?, check_out_distance_m=? WHERE id=?')
        .run(at, ev.status, ev.early_minutes, ev.worked_minutes, where.lat ?? null, where.lng ?? null, where.accuracy ?? null, where.distance ?? null, v.id);
      syncDay(open, slotsFor(e, open.work_date) || [], nowMs, tz);
      selfies.save(ctx, req, 'check_out', open.work_date);
      ctx.audit(req, 'check_out', 'attendance', open.id, null, { employee_id: e.id, work_date: open.work_date, check_out_at: at, ...ev, late_minutes: v.late_minutes, ...(v.external ? { external: v.external } : {}), location: where.location_name || null, distance_m: where.distance ?? null, accuracy_m: where.accuracy ?? null });
      return { ...db.prepare('SELECT * FROM attendance WHERE id = ?').get(open.id), check_in_at: v.check_in_at, status: ev.status, worked_minutes: ev.worked_minutes };
    });
  }

  // The session or shift a coach can still say "I cannot come" to today; null when there is none.
  function stillToCome(e, today) {
    const org = ctx.org();
    if (stillIn(e.id) || trips.openTrip(db, e.id) || isLocked(db, today) || today < e.joining_date || e.status === 'inactive') return null;
    const rec = db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND work_date = ?').get(e.id, today); const slots = slotsFor(e, today);
    if (slots) { const p = sessionPlan(e, slots, today, rec, ctx.now(), org.timezone); return p.blocked ? null : p.waiting.find((s) => !s.optional) || null; }
    const shift = shiftFor(db, e, org);
    return !rec && shift && orgInfo(ctx).workingDays.includes(isoWeekday(today)) ? shift : null;
  }

  api.post('/attendance/absence', can('attendance.self'), async (req, res, next) => {
    try {
      const e = myEmployee(req); const today = todayLocal(ctx);
      const { reason } = validate(req.body, { reason: { type: 'string', required: true, min: 3, max: 200, label: 'Reason' } });
      const s = stillToCome(e, today);
      if (!s) throw new HttpError(409, 'You have no session left today.');
      if (dayNotes.absenceOn(db, e.id, today)) throw new HttpError(409, 'Your admins already know that you cannot come today.');
      tx(db, () => {
        db.prepare('INSERT INTO day_absences (employee_id, work_date, reason, created_at) VALUES (?, ?, ?, ?)').run(e.id, today, reason, new Date(ctx.now()).toISOString());
        ctx.audit(req, 'cannot_come', 'attendance', null, null, { employee_id: e.id, work_date: today });
      });
      // The reason can be private, so the notification does not show it.
      const admins = db.prepare(`SELECT u.id FROM users u WHERE u.active = 1 AND u.id <> ? AND (u.role = 'super_admin' OR EXISTS (SELECT 1 FROM role_permissions p WHERE p.role = u.role AND p.permission = 'attendance.view_all'))`).all(req.user.id);
      const session = `Session ${s.start_time} to ${s.end_time}${s.location_name ? `, ${s.location_name}` : ''}.`;
      const message = { ttl: 43200, kind: adminNotices.absenceKind(e.id, today), url: `/#/attendance?from=${today}&to=${today}&status=cannot`, title: `${e.full_name} cannot come today`, body: `${session} Tap to read the reason.`, saved: `Reason: ${reason.replace(/[.\s]+$/, '')}. ${session}` };
      if (req.user.role !== 'employee') adminNotices.save(ctx, req.user.id, message, { read: true }); // an admin who coaches: in their own history too
      const told = await Promise.all(admins.map((u) => sendToUser(ctx, u.id, message).catch((err) => { console.error('Notification failed:', err); return 0; })));
      res.status(201).json({ ok: true, told: told.filter(Boolean).length });
    } catch (err) { next(err); }
  });
  api.delete('/attendance/absence', can('attendance.self'), (req, res) => {
    const e = myEmployee(req); const today = todayLocal(ctx); assertOpen(db, today);
    if (dayNotes.clearAbsence(db, e.id, today)) ctx.audit(req, 'can_come', 'attendance', null, null, { employee_id: e.id, work_date: today });
    res.json({ ok: true });
  });

  // One line about the session just finished. Sent again it replaces the line; empty takes it away.
  api.put('/attendance/session-note', can('attendance.self'), (req, res) => {
    const e = myEmployee(req); const { note } = validate(req.body, { note: { type: 'string', min: 2, max: 200, label: 'What did you teach' } });
    const last = dayNotes.lastSession(db, e.id, new Date(ctx.now() - 12 * 3600000).toISOString());
    if (!last) throw new HttpError(409, 'Check out first, then write what you taught.');
    assertOpen(db, last.work_date);
    if (note) db.prepare('INSERT INTO session_notes (employee_id, work_date, out_at, body) VALUES (?, ?, ?, ?) ON CONFLICT(employee_id, out_at) DO UPDATE SET body = excluded.body').run(e.id, last.work_date, last.out_at, note);
    else db.prepare('DELETE FROM session_notes WHERE employee_id = ? AND out_at = ?').run(e.id, last.out_at);
    res.json({ ok: true });
  });

  // ---------- Self check-in / check-out (server clock only) ----------
  api.get('/attendance/me/today', can('attendance.self'), (req, res) => {
    if (!req.user.employee_id) return res.json({ linked: false });
    const e = myEmployee(req);
    const org = ctx.org();
    const shift = shiftFor(db, e, org);
    const today = todayLocal(ctx);
    // A check-in that was never closed. Once it is old, or when the coach asks for the next session, Home shows the next one.
    const last = openSession(e.id); const over = !!last && left.isOver(db, last, ctx.now(), org.timezone);
    const open = over && (req.query.next === '1' || left.isOld(db, last, ctx.now(), org.timezone)) ? undefined : last;
    const rec = open || db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND work_date = ?').get(e.id, today);
    const locs = allowedLocations(e).map((l) => ({ id: l.id, name: l.name, address: l.address, latitude: l.latitude, longitude: l.longitude, radius_m: l.radius_m }));
    const recLoc = rec && rec.check_in_location_id ? db.prepare('SELECT name FROM locations WHERE id = ?').get(rec.check_in_location_id) : null;
    const slots = slotsFor(e, today); const visit = openVisit(open);
    let session = {};
    const recent = db.prepare(`SELECT v.external FROM attendance_visits v JOIN attendance a ON a.id = v.attendance_id WHERE a.employee_id = ? AND v.external IS NOT NULL AND a.work_date >= date(?, '-7 day') ORDER BY v.check_in_at DESC LIMIT 1`).get(e.id, today);
    const external = { can: !open && !externalBlocked(rec) && !trips.openTrip(db, e.id), now: visit?.external || null, last: recent?.external || '' };
    if (slots || visit) {
      const nowMs = ctx.now();
      const p = sessionPlan(e, slots || [], today, open && open.work_date !== today ? null : rec, nowMs, org.timezone);
      const cur = visit || p.waiting[0];
      const mine = visit ? grounds([visit]) : p.grounds;
      session = { sessions: p.sessions, can_check_in: p.can, opens_at: !p.can && !p.blocked && p.waiting.length ? p.waiting[0].opens_at : null,
        shift: cur && cur.start_time ? { name: cur.location_name || mine[0]?.name || 'Session', start_time: cur.start_time, end_time: cur.end_time } : null,
        locations: mine.map((l) => ({ id: l.id, name: l.name, address: l.address, latitude: l.latitude, longitude: l.longitude, radius_m: l.radius_m })),
        week: tt.validOn(tt.load(db, e.id).get(e.id), today).map(({ weekday, location_name, start_time, end_time, latitude, longitude, radius_m }) => ({ weekday, location_name, start_time, end_time, latitude, longitude, radius_m })) };
      if (visit) session.record = { ...rec, check_in_at: visit.check_in_at, late_minutes: visit.late_minutes };
    }
    const nextReady = over && !!slotsFor(e, today) && sessionPlan(e, slotsFor(e, today), today, db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND work_date = ?').get(e.id, today), ctx.now(), org.timezone).ready.length > 0;
    res.json({ linked: true, today, forgot: over ? { date: last.work_date, next: !!open && nextReady } : null, shift, record: rec ? { ...rec, check_in_location_name: recLoc ? recLoc.name : null } : null, open: !!open,
      allow_self_checkin: !!org.allow_self_checkin, require_location: !!org.require_location, max_accuracy_m: org.max_accuracy_m,
      locations: locs, trip: trips.openTrip(db, e.id) || null, events_to_start: trips.startableEvents(db, e.id, today),
      events_upcoming: trips.upcomingEvents(db, e.id, today), employee: { code: e.code, full_name: e.full_name }, server_time: new Date(ctx.now()).toISOString(), month_locked: isLocked(db, today),
      new_lock: news.newLock(ctx, e.id), news: news.newsFor(ctx, e.id, req.perms, today), new_observations: req.perms.has('observations.own') ? ctx.newObservations(e.id) : [], absence: dayNotes.absenceOn(db, e.id, today)?.reason || null, can_say_absent: !!stillToCome(e, today), students: open && req.perms.has('students.own') ? { date: open.work_date, ...dayNotes.marking(db, e.id, open, ctx.now(), org.timezone) } : null,
      events_to_fill: ctx.eventsToFill(e.id), duties: ctx.dutiesOf(e.id).filter((d) => !d.done_at), external, ...session });
  });

  api.post('/attendance/check-in', can('attendance.self'), selfies.needSelfie, (req, res) => {
    const e = myEmployee(req);
    const org = ctx.org();
    if (!org.allow_self_checkin) throw new HttpError(403, 'Self check-in is turned off. Ask your admin to record your attendance.');
    if (e.status === 'inactive') throw new HttpError(403, 'Inactive coaches cannot check in.');
    const external = validate(req.body, { mode: { type: 'enum', values: ['regular', 'external'], label: 'Type' } }).mode === 'external';
    const nowMs = ctx.now();
    const tz = org.timezone;
    const shift = shiftFor(db, e, org);
    const workDate = rules.workDateFor(nowMs, shift, tz);
    if (workDate < e.joining_date) throw new HttpError(409, 'You cannot check in before your joining date.');
    if (stillIn(e.id)) throw new HttpError(409, 'You are already checked in. Check out first.');
    const away = trips.openTrip(db, e.id);
    if (away) throw new HttpError(409, `You are on event duty (${away.event_name}). Check out when you return.`);
    const slots = slotsFor(e, todayLocal(ctx));
    assertOpen(db, external || slots ? todayLocal(ctx) : workDate);
    if (external) return res.status(201).json(externalCheckIn(req, e, org, todayLocal(ctx), nowMs));
    if (slots) return res.status(201).json(sessionCheckIn(req, e, org, slots, todayLocal(ctx), nowMs));
    const where = locate(req, e, org, 'check_in');
    const rec = tx(db, () => {
      left.closeForgotten(ctx, req, e.id);
      if (openSession(e.id)) throw new HttpError(409, 'You are already checked in. Check out first.');
      const existing = db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND work_date = ?').get(e.id, workDate);
      if (existing) {
        throw new HttpError(409, 'You have already checked in and out today. Ask your admin if this needs correcting.');
      }
      const ev = rules.evaluate({ checkInMs: nowMs, checkOutMs: null, shift, workDate, tz });
      const at = new Date(nowMs).toISOString();
      const r = db.prepare(`INSERT INTO attendance (employee_id, work_date, shift_id, check_in_at, status, late_minutes, source,
                              check_in_location_id, check_in_lat, check_in_lng, check_in_accuracy_m, check_in_distance_m, created_at, updated_at)
                            VALUES (?, ?, ?, ?, ?, ?, 'self', ?, ?, ?, ?, ?, ?, ?)`)
        .run(e.id, workDate, shift ? shift.id : null, at, ev.status, ev.late_minutes,
          where.location_id ?? null, where.lat ?? null, where.lng ?? null, where.accuracy ?? null, where.distance ?? null, nowIso(), nowIso());
      const row = db.prepare('SELECT * FROM attendance WHERE id = ?').get(r.lastInsertRowid);
      selfies.save(ctx, req, 'check_in', workDate); dayNotes.clearAbsence(db, e.id, workDate);
      ctx.audit(req, 'check_in', 'attendance', row.id, null, { employee_id: e.id, work_date: workDate, check_in_at: at, late_minutes: ev.late_minutes,
        location: where.location_name || null, distance_m: where.distance ?? null, accuracy_m: where.accuracy ?? null });
      return row;
    });
    res.status(201).json(rec);
  });

  api.post('/attendance/check-out', can('attendance.self'), selfies.needSelfie, (req, res) => {
    const e = myEmployee(req);
    const nowMs = ctx.now();
    const org = ctx.org();
    const tz = org.timezone;
    const current = openSession(e.id);
    if (!current) throw new HttpError(409, 'You are not checked in. Check-out must follow a check-in.');
    assertOpen(db, current.work_date);
    const marks = req.perms.has('students.own') ? dayNotes.marking(db, e.id, current, nowMs, tz) : null;
    if (marks?.must) throw new HttpError(409, marks.more ? 'Mark P or A for the students of this session first. Then you can check out.' : `Mark P or A for ${marks.left} more student${marks.left === 1 ? '' : 's'} first. Then you can check out.`);
    const visit = openVisit(current);
    if (visit) return res.json(sessionCheckOut(req, e, org, current, visit, nowMs));
    const slotGrounds = grounds(slotsFor(e, current.work_date) || []);
    const where = locate(req, e, org, 'check_out', slotGrounds.length ? slotGrounds : undefined);
    const rec = tx(db, () => {
      const open = openSession(e.id);
      if (!open) throw new HttpError(409, 'You are not checked in. Check-out must follow a check-in.');
      const inMs = Date.parse(open.check_in_at);
      if (nowMs <= inMs) throw new HttpError(409, 'Check-out time must be after check-in time.');
      if (nowMs - inMs > MAX_OPEN_HOURS * 3600000) {
        throw new HttpError(409, `This check-in is more than ${MAX_OPEN_HOURS} hours old. Ask your admin to correct the record.`);
      }
      const shift = open.shift_id ? db.prepare('SELECT * FROM shifts WHERE id = ?').get(open.shift_id) : tt.dayShift(slotsFor(e, open.work_date), graceFor(db, e, org));
      const ev = rules.evaluate({ checkInMs: inMs, checkOutMs: nowMs, shift, workDate: open.work_date, tz });
      const at = new Date(nowMs).toISOString();
      db.prepare(`UPDATE attendance SET check_out_at = ?, status = ?, late_minutes = ?, early_minutes = ?, worked_minutes = ?,
                    check_out_location_id = ?, check_out_lat = ?, check_out_lng = ?, check_out_accuracy_m = ?, check_out_distance_m = ?, updated_at = ? WHERE id = ?`)
        .run(at, ev.status, ev.late_minutes, ev.early_minutes, ev.worked_minutes,
          where.location_id ?? null, where.lat ?? null, where.lng ?? null, where.accuracy ?? null, where.distance ?? null, nowIso(), open.id);
      selfies.save(ctx, req, 'check_out', open.work_date);
      ctx.audit(req, 'check_out', 'attendance', open.id, null, { employee_id: e.id, work_date: open.work_date, check_out_at: at, ...ev,
        location: where.location_name || null, distance_m: where.distance ?? null, accuracy_m: where.accuracy ?? null });
      return db.prepare('SELECT * FROM attendance WHERE id = ?').get(open.id);
    });
    res.json(rec);
  });

  // ---------- Records ----------
  function rangeFromQuery(q) {
    const today = todayLocal(ctx);
    const from = isValidDate(q.from) ? q.from : (isValidDate(q.date) ? q.date : today);
    const to = isValidDate(q.to) ? q.to : (isValidDate(q.date) ? q.date : from);
    if (to < from) throw new HttpError(400, '"To" date must be on or after "From" date.');
    if (addDays(from, 366) < to) throw new HttpError(400, 'Choose a range of at most one year.');
    return { from, to };
  }

  // Everyone's records (with computed absences). Employees without view_all only see themselves.
  api.get('/attendance', can('attendance.view_all', 'attendance.self'), (req, res) => {
    const { from, to } = rangeFromQuery(req.query);
    let employeeId = req.query.employee_id ? Number(req.query.employee_id) : null;
    if (!req.perms.has('attendance.view_all')) {
      if (!req.user.employee_id) return res.json({ from, to, rows: [] });
      employeeId = req.user.employee_id;
    }
    let rows = buildDays(ctx, { from, to, employeeId, departmentId: req.query.department_id ? Number(req.query.department_id) : null });
    if (req.query.status) rows = rows.filter((r) => r.status === req.query.status);
    if (req.query.late === '1') rows = rows.filter((r) => r.late_minutes > 0);
    if (req.query.q) {
      const q = String(req.query.q).toLowerCase();
      rows = rows.filter((r) => r.full_name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q));
    }
    rows.sort((a, b) => (b.date.localeCompare(a.date)) || a.code.localeCompare(b.code));
    res.json({ from, to, rows: dayNotes.attach(db, selfies.attach(db, rows, from, to), from, to) });
  });

  // One selfie: for admins who see attendance, and for the coach in it.
  api.get('/selfies/:id', can('attendance.view_all', 'attendance.self'), (req, res) => {
    const p = db.prepare('SELECT employee_id, data FROM selfies WHERE id = ?').get(Number(req.params.id) || 0);
    if (!p || (!req.perms.has('attendance.view_all') && p.employee_id !== req.user.employee_id)) throw new HttpError(404, 'Not found.');
    res.setHeader('Content-Type', 'image/jpeg'); res.setHeader('Cache-Control', 'private, max-age=86400');
    res.send(Buffer.from(p.data));
  });

  // ---------- Manual correction (audited) ----------
  // mode 'times': set check-in (and optional check-out); status is calculated from the shift rules.
  // mode 'absent': mark the day absent (clears times).
  api.put('/attendance/correct', can('attendance.correct'), (req, res) => {
    const v = validate(req.body, {
      employee_id: { type: 'int', required: true, min: 1, label: 'Coach' },
      work_date: { type: 'date', required: true, label: 'Date' },
      mode: { type: 'enum', required: true, values: ['times', 'absent'], label: 'Correction type' },
      check_in: { type: 'datetime', label: 'Check-in' },
      check_out: { type: 'datetime', label: 'Check-out' },
      reason: { type: 'string', required: true, min: 5, max: 500, label: 'Reason' },
      external: { type: 'string', min: 3, max: 80, label: 'External tournament or place' },
    });
    const fieldErr = (f) => new HttpError(400, 'Please fix the highlighted fields.', f);
    const e = db.prepare('SELECT * FROM employees WHERE id = ?').get(v.employee_id);
    if (!e) throw fieldErr({ employee_id: 'Coach not found.' });
    if (req.user.employee_id === e.id) throw new HttpError(403, 'You cannot correct your own attendance. Ask another administrator.');
    const today = todayLocal(ctx);
    if (v.work_date > today) throw fieldErr({ work_date: 'You cannot correct a future date.' });
    assertOpen(db, v.work_date);
    if (v.work_date < e.joining_date) throw fieldErr({ work_date: 'This date is before the coach joined.' });
    const org = ctx.org();
    const tz = org.timezone;
    const nowMs = ctx.now();

    const result = tx(db, () => {
      const before = db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND work_date = ?').get(e.id, v.work_date) || null;
      const slots = slotsFor(e, v.work_date);
      const away = v.mode === 'times' && v.external; // external duty has no planned hours: all of the time counts
      const shift = away ? null : before && before.shift_id ? db.prepare('SELECT * FROM shifts WHERE id = ?').get(before.shift_id) : slots ? tt.dayShift(slots, graceFor(db, e, org)) : shiftFor(db, e, org);
      // The admin's times replace the day's visits; the audit entry keeps what they were.
      if (before) { before.visits = tt.visitsOf(db, before.id); if (!before.visits.length) delete before.visits; }
      let fields;
      if (v.mode === 'absent') {
        fields = { check_in_at: null, check_out_at: null, status: 'absent', late_minutes: 0, early_minutes: 0, worked_minutes: 0 };
      } else {
        if (!v.check_in) throw fieldErr({ check_in: 'Check-in is required.' });
        const inMs = localToUtcMs(v.check_in.slice(0, 10), hhmmToMin(v.check_in.slice(11)), tz);
        const outMs = v.check_out ? localToUtcMs(v.check_out.slice(0, 10), hhmmToMin(v.check_out.slice(11)), tz) : null;
        if (inMs > nowMs) throw fieldErr({ check_in: 'Check-in cannot be in the future.' });
        if (outMs != null && outMs > nowMs) throw fieldErr({ check_out: 'Check-out cannot be in the future.' });
        if (outMs != null && outMs <= inMs) throw fieldErr({ check_out: 'Check-out must be after check-in.' });
        if (outMs != null && outMs - inMs > 24 * 3600000) throw fieldErr({ check_out: 'A session cannot be longer than 24 hours.' });
        if (rules.workDateFor(inMs, shift, tz) !== v.work_date) throw fieldErr({ check_in: `Check-in must fall on ${v.work_date} (or inside that date's overnight shift).` });
        const ev = rules.evaluate({ checkInMs: inMs, checkOutMs: outMs, shift, workDate: v.work_date, tz });
        fields = { check_in_at: new Date(inMs).toISOString(), check_out_at: outMs != null ? new Date(outMs).toISOString() : null, ...ev };
        if (outMs == null && v.work_date < today) throw fieldErr({ check_out: 'This day is over, so a check-out is needed.' });
        if (outMs == null) {
          const other = openSession(e.id);
          if (other && (!before || other.id !== before.id)) throw new HttpError(409, `This coach already has an open check-in on ${other.work_date}. Close it first.`);
        }
      }
      let id;
      if (before) {
        db.prepare(`UPDATE attendance SET no_checkout=0, check_in_at=?, check_out_at=?, status=?, late_minutes=?, early_minutes=?, worked_minutes=?, shift_id=?, source='correction', corrected=1, updated_at=? WHERE id=?`)
          .run(fields.check_in_at, fields.check_out_at, fields.status, fields.late_minutes, fields.early_minutes, fields.worked_minutes, away ? null : before.shift_id, nowIso(), before.id);
        db.prepare('DELETE FROM attendance_visits WHERE attendance_id = ?').run(before.id);
        id = before.id;
      } else {
        const r = db.prepare(`INSERT INTO attendance (employee_id, work_date, shift_id, check_in_at, check_out_at, status, late_minutes, early_minutes, worked_minutes, source, corrected, created_at, updated_at)
                              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'correction', 1, ?, ?)`)
          .run(e.id, v.work_date, shift?.id ?? null, fields.check_in_at, fields.check_out_at, fields.status, fields.late_minutes, fields.early_minutes, fields.worked_minutes, nowIso(), nowIso());
        id = Number(r.lastInsertRowid);
      }
      if (away) db.prepare('INSERT INTO attendance_visits (attendance_id, external, check_in_at, check_out_at, status, worked_minutes) VALUES (?, ?, ?, ?, ?, ?)').run(id, v.external, fields.check_in_at, fields.check_out_at, fields.status, fields.worked_minutes);
      const after = db.prepare('SELECT * FROM attendance WHERE id = ?').get(id); if (away) after.external = v.external;
      ctx.audit(req, 'correct', 'attendance', id, before, after, v.reason);
      return after;
    });
    res.json(result);
  });

  // Audit trail of one attendance record (for the correction dialog).
  api.get('/attendance/:id/history', can('attendance.view_all'), (req, res) => {
    res.json(db.prepare("SELECT * FROM audit_log WHERE entity = 'attendance' AND entity_id = ? ORDER BY id DESC").all(Number(req.params.id)));
  });

};
