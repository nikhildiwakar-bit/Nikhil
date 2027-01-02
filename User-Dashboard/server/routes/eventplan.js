'use strict';
// Budget, expenses, money to take back, coaches' answers, players, checklists and closing of one event.
// events.money (Super Admin only) covers every rupee and the closing; events.manage covers the rest; a coach reaches only their own answer.
const { unlink } = require('../services/adminnotices');
const { assertOpen } = require('../services/locks');
const { tell } = require('../services/notices');
const { tx, nowIso } = require('../db');
const { validate, HttpError } = require('../validate');
const { addDays } = require('../time');
const plans = require('../services/eventplan');

const CATEGORIES = ['travel', 'stay', 'food', 'entry', 'kit', 'other'];
const AMOUNT = (label, required = true) => ({ type: 'string', required, max: 11, pattern: /^\d{1,8}(\.\d{1,2})?$/, patternMessage: `${label} must be an amount in rupees, e.g. 5000.`, label });
const NAME = { type: 'string', required: true, min: 2, max: 80, label: 'Name' };
const MAX_PLAYERS = 200; const MAX_ROWS = 300;
const { markRead } = require('../services/news');

module.exports = function eventPlanRoutes(api, ctx) {
  const { db, can } = ctx;
  const manage = can('events.manage'); const money = can('events.money'); const self = can('attendance.self');
  const fieldErr = (f) => new HttpError(400, 'Please fix the highlighted fields.', f);
  const today = () => plans.today(ctx); const at = () => new Date(ctx.now()).toISOString();
  const rupees = (body, ...keys) => ({ ...body, ...Object.fromEntries(keys.map((k) => [k, body?.[k] == null ? null : String(body[k])])) });
  const paise = (v, key) => { const p = Math.round(Number(v) * 100); if (p < 100) throw fieldErr({ [key]: 'Enter at least ₹1.' }); return p; };

  function event(req) {
    const ev = db.prepare('SELECT * FROM events WHERE id = ?').get(Number(req.params.id) || 0);
    if (!ev) throw new HttpError(404, 'Event not found.');
    return ev;
  }
  function openEvent(req) {
    const ev = event(req);
    if (plans.isClosed(plans.planOf(db, ev.id))) throw new HttpError(409, 'This event is closed. Reopen it to make changes.');
    return ev;
  }
  // Every change by an admin goes through here. An approval given before the change no longer counts.
  function change(req, ev, action, entity, before, after, fn) {
    return tx(db, () => {
      const out = fn();
      db.prepare('UPDATE event_plans SET close1_at = NULL, close1_by = NULL, close2_at = NULL, close2_by = NULL WHERE event_id = ?').run(ev.id);
      ctx.audit(req, action, entity, ev.id, before && { event: ev.name, ...before }, after && { event: ev.name, ...after });
      return out;
    });
  }
  const row = (table, req, ev, name) => {
    const r = db.prepare(`SELECT * FROM ${table} WHERE id = ? AND event_id = ?`).get(Number(req.params.row) || 0, ev.id);
    if (!r) throw new HttpError(404, `${name} not found.`);
    return r;
  };
  const room = (table, ev, more = 1) => { if (db.prepare(`SELECT COUNT(*) c FROM ${table} WHERE event_id = ?`).get(ev.id).c + more > MAX_ROWS) throw new HttpError(409, `An event can have at most ${MAX_ROWS} of these.`); };

  // What one player still has to return, over all entries.
  const owes = (id, player) => { const l = db.prepare('SELECT r.amount_paise - COALESCE((SELECT SUM(y.amount_paise) FROM event_return_payments y WHERE y.return_id = r.id), 0) AS n FROM event_returns r JOIN event_return_player x ON x.return_id = r.id WHERE r.event_id = ? AND x.player_id = ?').all(id, player); return { return_count: l.length, return_left_paise: l.reduce((n, r) => n + r.n, 0) }; };

  api.get('/events/:id(\\d+)/plan', manage, (req, res) => {
    const ev = event(req); const rich = req.perms.has('events.money'); const s = plans.summary(ctx, ev.id, rich); const p = s.plan;
    const names = new Map(db.prepare('SELECT id, full_name FROM employees').all().map((e) => [e.id, e.full_name]));
    res.json({
      today: today(), closed: s.closed, info: { hosted: !!s.info.hosted, lead_ids: s.info.lead_ids, lead_name: s.info.lead_name, outcome: s.info.outcome, started: today() >= ev.start_date }, duties: db.prepare('SELECT d.id, d.title, d.note, d.due_date, d.done_at, e.full_name FROM duties d JOIN employees e ON e.id = d.employee_id WHERE d.event_id = ? ORDER BY d.done_at IS NOT NULL, d.id').all(ev.id), steps: s.steps, pending: s.pending, manager_name: p.manager_name, players_final_at: p.players_final_at, players_going: s.players_going, coaches_going: s.going,
      coaches: s.coaches, players: db.prepare(`SELECT p.id, p.full_name, p.student_id, p.status, p.signed_on, EXISTS (SELECT 1 FROM event_played y WHERE y.player_id = p.id) AS played, e.full_name AS coach_name FROM event_players p LEFT JOIN students s ON s.id = p.student_id LEFT JOIN employees e ON e.id = s.employee_id WHERE p.event_id = ? ORDER BY p.full_name COLLATE NOCASE`).all(ev.id).map((x) => ({ ...x, played: !!x.played, ...(rich ? owes(ev.id, x.id) : {}) })),
      checklist: db.prepare('SELECT c.id, c.side, c.title, c.done_at, u.display_name AS done_by FROM event_checklist c LEFT JOIN users u ON u.id = c.done_by WHERE c.event_id = ? ORDER BY c.id').all(ev.id)
        .map((c) => ({ ...c, coaches: c.side === 'coach' ? db.prepare('SELECT employee_id FROM event_ticks WHERE item_id = ?').all(c.id).map((t) => names.get(t.employee_id)) : [] })),
      ...(rich ? {
        money: s.money, budget_due: s.budget_due, budget: { planned_paise: p.planned_paise, approved_paise: p.approved_paise, approved_by: p.approved_by, approved_on: p.approved_on, sheet_url: p.sheet_url }, manager_id: p.manager_id, remind_days: p.remind_days, next_reminder: addDays(p.reminded_on, p.remind_days),
        managers: db.prepare("SELECT id, display_name FROM users WHERE active = 1 AND role = 'super_admin' ORDER BY display_name COLLATE NOCASE").all(),
        expenses: db.prepare('SELECT id, title, category, amount_paise, spent_on FROM event_expenses WHERE event_id = ? ORDER BY spent_on, id').all(ev.id),
        returns: s.returns.map((r) => ({ ...r, payments: db.prepare('SELECT y.id, y.amount_paise, y.paid_on, u.display_name AS noted_by FROM event_return_payments y LEFT JOIN users u ON u.id = y.noted_by WHERE y.return_id = ? ORDER BY y.id').all(r.id) })),
        closing: { first: p.close1_at && { at: p.close1_at, name: p.close1_name }, second: p.close2_at && { at: p.close2_at, name: p.close2_name }, mine: p.manager_id === req.user.id ? 'first' : 'second', ended: today() >= ev.end_date || s.info.outcome === 'cancelled' },
      } : {}),
    });
  });

  // Did it take place? held = yes, cancelled = no, empty = not said yet.
  api.put('/events/:id(\\d+)/outcome', manage, (req, res) => {
    const ev = openEvent(req); const b = plans.infoOf(db, ev.id); const { outcome } = validate(req.body, { outcome: { type: 'enum', values: ['held', 'cancelled'], label: 'Result' } });
    if (outcome === 'held' && today() < ev.start_date) throw new HttpError(409, 'The event has not started yet.');
    if (outcome === 'cancelled' && db.prepare('SELECT 1 FROM event_trips WHERE event_id = ?').get(ev.id)) throw new HttpError(409, 'A coach has event duty recorded for this event, so it took place.');
    change(req, ev, 'outcome', 'event', { outcome: b.outcome }, { outcome }, () => db.prepare('UPDATE event_info SET outcome = ? WHERE event_id = ?').run(outcome, ev.id));
    res.json({ ok: true });
  });

  // ---------- Budget ----------
  api.put('/events/:id(\\d+)/budget', money, (req, res) => {
    const ev = openEvent(req); const before = plans.planOf(db, ev.id);
    const v = validate(rupees(req.body, 'planned', 'approved_amount'), { planned: AMOUNT('Pre-budget', false), sheet_url: { type: 'string', max: 500, default: '', pattern: /^https:\/\/[^\s"'<>]+$/i, patternMessage: 'Paste the full link, starting with https://', label: 'Budget sheet link' }, approved: { type: 'bool', default: false } });
    const a = v.approved ? validate(rupees(req.body, 'approved_amount'), { approved_amount: AMOUNT('Approved budget'), approved_by: { ...NAME, label: 'Approved by' }, approved_on: { type: 'date', required: true, label: 'Approved on' } }) : {};
    if (a.approved_on > today()) throw fieldErr({ approved_on: 'This date is in the future.' });
    const n = { planned_paise: v.planned == null ? null : paise(v.planned, 'planned'), approved_paise: v.approved ? paise(a.approved_amount, 'approved_amount') : null, approved_by: a.approved_by || null, approved_on: a.approved_on || null, sheet_url: v.sheet_url };
    change(req, ev, 'update', 'event_money', Object.fromEntries(Object.keys(n).map((k) => [k, before[k]])), n, () => db.prepare('UPDATE event_plans SET planned_paise = ?, approved_paise = ?, approved_by = ?, approved_on = ?, sheet_url = ? WHERE event_id = ?').run(...Object.values(n), ev.id));
    res.json({ ok: true });
  });
  // Who looks after the event, and how often they are reminded.
  api.put('/events/:id(\\d+)/manager', money, (req, res) => {
    const ev = openEvent(req); const b = plans.planOf(db, ev.id);
    const v = validate(req.body, { manager_id: { type: 'int', required: true, min: 1, label: 'Who follows up' }, remind_days: { type: 'int', required: true, min: 7, max: 15, label: 'Reminder' } });
    if (![7, 10, 15].includes(v.remind_days)) throw fieldErr({ remind_days: 'Choose 7, 10 or 15 days.' });
    if (!db.prepare("SELECT 1 FROM users WHERE id = ? AND active = 1 AND role = 'super_admin'").get(v.manager_id)) throw fieldErr({ manager_id: 'Choose a Super Admin.' });
    change(req, ev, 'update', 'event', { manager_id: b.manager_id, remind_days: b.remind_days }, v, () => db.prepare('UPDATE event_plans SET manager_id = ?, remind_days = ? WHERE event_id = ?').run(v.manager_id, v.remind_days, ev.id));
    res.json({ ok: true });
  });

  // ---------- Expenses ----------
  const expense = (req) => {
    const v = validate(rupees(req.body, 'amount'), { title: { ...NAME, label: 'What for' }, category: { type: 'enum', required: true, values: CATEGORIES, label: 'Type' }, amount: AMOUNT('Amount'), spent_on: { type: 'date', required: true, label: 'Date' } });
    if (v.spent_on > today()) throw fieldErr({ spent_on: 'This date is in the future. Add the expense once it is paid.' });
    return { title: v.title, category: v.category, amount_paise: paise(v.amount, 'amount'), spent_on: v.spent_on };
  };
  api.post('/events/:id(\\d+)/expenses', money, (req, res) => {
    const ev = openEvent(req); const v = expense(req); room('event_expenses', ev);
    change(req, ev, 'add_expense', 'event_money', null, v, () => db.prepare('INSERT INTO event_expenses (event_id, title, category, amount_paise, spent_on, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(ev.id, ...Object.values(v), nowIso()));
    res.status(201).json({ ok: true });
  });
  api.put('/events/:id(\\d+)/expenses/:row(\\d+)', money, (req, res) => {
    const ev = openEvent(req); const r = row('event_expenses', req, ev, 'Expense'); const v = expense(req);
    change(req, ev, 'update_expense', 'event_money', { title: r.title, category: r.category, amount_paise: r.amount_paise, spent_on: r.spent_on }, v, () => db.prepare('UPDATE event_expenses SET title = ?, category = ?, amount_paise = ?, spent_on = ? WHERE id = ?').run(...Object.values(v), r.id));
    res.json({ ok: true });
  });
  api.delete('/events/:id(\\d+)/expenses/:row(\\d+)', money, (req, res) => {
    const ev = openEvent(req); const r = row('event_expenses', req, ev, 'Expense');
    change(req, ev, 'delete_expense', 'event_money', { title: r.title, amount_paise: r.amount_paise, spent_on: r.spent_on }, null, () => db.prepare('DELETE FROM event_expenses WHERE id = ?').run(r.id));
    res.json({ ok: true });
  });

  // ---------- Money to take back ----------
  // people is a list of coach:<id> and player:<id>; each one gets an entry of the same amount.
  // person is coach:<id> or player:<id> of this event, or "other" with a typed name.
  function person(ev, body, one = body?.person) {
    const [kind, id] = String(one || '').split(':');
    if (kind === 'other') return { person_kind: 'other', person_name: validate(body, { other_name: NAME }).other_name };
    const r = kind === 'coach' ? db.prepare('SELECT e.full_name FROM event_members m JOIN employees e ON e.id = m.employee_id WHERE m.event_id = ? AND e.id = ?').get(ev.id, Number(id) || 0)
      : kind === 'player' ? db.prepare('SELECT full_name FROM event_players WHERE event_id = ? AND id = ?').get(ev.id, Number(id) || 0) : null;
    if (!r) throw fieldErr({ person: 'Choose who has to return the money.' });
    return { person_kind: kind, person_name: r.full_name, player_id: kind === 'player' ? Number(id) : null };
  }
  const RETURN = { amount: AMOUNT('Amount'), due_date: { type: 'date', required: true, label: 'Deadline' }, note: { type: 'string', max: 200, default: '', label: 'What it was for' } };
  const received = (id) => db.prepare('SELECT COALESCE(SUM(amount_paise), 0) s FROM event_return_payments WHERE return_id = ?').get(id).s;
  api.post('/events/:id(\\d+)/returns', money, (req, res) => {
    const ev = openEvent(req); const list = Array.isArray(req.body?.people) ? [...new Set(req.body.people.map(String))] : [req.body?.person];
    if (!list.length || list.length > 100) throw fieldErr({ person: list.length ? 'Choose at most 100 people at once.' : 'Choose who has to return the money.' });
    const who = list.map((x) => person(ev, req.body, x)); const v = validate(rupees(req.body, 'amount'), RETURN); room('event_returns', ev, who.length);
    const same = { amount_paise: paise(v.amount, 'amount'), due_date: v.due_date, note: v.note }; const n = { people: who.map((x) => x.person_name), ...same };
    change(req, ev, 'add_return', 'event_money', null, n, () => { for (const x of who) {
      const r = db.prepare('INSERT INTO event_returns (event_id, person_kind, person_name, amount_paise, due_date, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(ev.id, x.person_kind, x.person_name, ...Object.values(same), nowIso());
      if (x.player_id) db.prepare('INSERT INTO event_return_player (return_id, player_id) VALUES (?, ?)').run(r.lastInsertRowid, x.player_id);
    } });
    res.status(201).json({ ok: true, added: who.length });
  });
  api.put('/events/:id(\\d+)/returns/:row(\\d+)', money, (req, res) => {
    const ev = openEvent(req); const r = row('event_returns', req, ev, 'Entry'); const v = validate(rupees(req.body, 'amount'), RETURN); const p = paise(v.amount, 'amount');
    if (p < received(r.id)) throw fieldErr({ amount: 'More than this has already come back. Remove a payment first.' });
    change(req, ev, 'update_return', 'event_money', { person: r.person_name, amount_paise: r.amount_paise, due_date: r.due_date, note: r.note }, { person: r.person_name, amount_paise: p, due_date: v.due_date, note: v.note }, () => db.prepare('UPDATE event_returns SET amount_paise = ?, due_date = ?, note = ? WHERE id = ?').run(p, v.due_date, v.note, r.id));
    res.json({ ok: true });
  });
  api.delete('/events/:id(\\d+)/returns/:row(\\d+)', money, (req, res) => {
    const ev = openEvent(req); const r = row('event_returns', req, ev, 'Entry');
    if (received(r.id)) throw new HttpError(409, 'Money has already come back for this entry. Remove the payments first.');
    change(req, ev, 'delete_return', 'event_money', { person: r.person_name, amount_paise: r.amount_paise, due_date: r.due_date }, null, () => db.prepare('DELETE FROM event_returns WHERE id = ?').run(r.id));
    res.json({ ok: true });
  });
  // how: half = half of the amount has now come back, full = all of it, other = a typed amount.
  api.post('/events/:id(\\d+)/returns/:row(\\d+)/payments', money, (req, res) => {
    const ev = openEvent(req); const r = row('event_returns', req, ev, 'Entry'); const got = received(r.id);
    const v = validate(rupees(req.body, 'amount'), { how: { type: 'enum', required: true, values: ['half', 'full', 'other'], label: 'How much' }, paid_on: { type: 'date', required: true, label: 'Received on' } });
    if (v.paid_on > today()) throw fieldErr({ paid_on: 'This date is in the future.' });
    if (got >= r.amount_paise) throw new HttpError(409, 'All of this money is already back.');
    const p = v.how === 'full' ? r.amount_paise - got : v.how === 'half' ? Math.ceil(r.amount_paise / 2) - got : paise(validate(rupees(req.body, 'amount'), { amount: AMOUNT('Amount') }).amount, 'amount');
    if (p <= 0) throw new HttpError(409, 'Half of this money is already back.');
    if (p > r.amount_paise - got) throw fieldErr({ amount: `Only ₹${((r.amount_paise - got) / 100).toLocaleString('en-IN')} is left to come back.` });
    change(req, ev, 'money_received', 'event_money', null, { person: r.person_name, amount_paise: p, paid_on: v.paid_on }, () => db.prepare('INSERT INTO event_return_payments (return_id, amount_paise, paid_on, noted_by, noted_at) VALUES (?, ?, ?, ?, ?)').run(r.id, p, v.paid_on, req.user.id, at()));
    res.status(201).json({ ok: true, amount_paise: p });
  });
  api.delete('/events/:id(\\d+)/returns/:row(\\d+)/payments/:pay(\\d+)', money, (req, res) => {
    const ev = openEvent(req); const r = row('event_returns', req, ev, 'Entry'); const y = db.prepare('SELECT * FROM event_return_payments WHERE id = ? AND return_id = ?').get(Number(req.params.pay), r.id);
    if (!y) throw new HttpError(404, 'Payment not found.');
    change(req, ev, 'delete_payment', 'event_money', { person: r.person_name, amount_paise: y.amount_paise, paid_on: y.paid_on }, null, () => db.prepare('DELETE FROM event_return_payments WHERE id = ?').run(y.id));
    res.json({ ok: true });
  });

  // ---------- Players ----------
  const listOpen = (ev) => { if (plans.planOf(db, ev.id).players_final_at) throw new HttpError(409, 'The player list is final. Change it back to draft first.'); };
  api.post('/events/:id(\\d+)/players', manage, (req, res) => {
    const ev = openEvent(req); listOpen(ev); const b = req.body || {};
    const ids = Array.isArray(b.student_ids) ? [...new Set(b.student_ids.map(Number))] : []; const typed = String(b.names || '').split('\n').map((n) => n.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (ids.length && !req.perms.has('students.manage')) throw new HttpError(403, 'You cannot open the student lists.');
    if (!ids.length && !typed.length) throw fieldErr({ names: 'Choose a student or type a name.' });
    const bad = typed.find((n) => n.length < 2 || n.length > 80); if (bad) throw fieldErr({ names: `“${bad.slice(0, 30)}” is not a valid name (2 to 80 letters).` });
    const people = ids.map((id) => { const s = Number.isInteger(id) && db.prepare('SELECT id, full_name FROM students WHERE id = ? AND removed_at IS NULL').get(id); if (!s) throw fieldErr({ names: 'A selected student was not found.' }); return s; });
    const have = db.prepare('SELECT student_id, lower(full_name) n FROM event_players WHERE event_id = ?').all(ev.id); let total = have.length; let added = 0;
    const seen = new Set(have.filter((h) => !h.student_id).map((h) => h.n)); const linked = new Set(have.map((h) => h.student_id));
    const fresh = [...people.filter((s) => !linked.has(s.id)), ...typed.filter((n) => !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase())).map((full_name) => ({ id: null, full_name }))];
    if ((total += fresh.length) > MAX_PLAYERS) throw fieldErr({ names: `An event can have at most ${MAX_PLAYERS} players.` });
    if (fresh.length) change(req, ev, 'add_players', 'event', null, { players: fresh.map((f) => f.full_name) }, () => { for (const f of fresh) { db.prepare('INSERT INTO event_players (event_id, student_id, full_name) VALUES (?, ?, ?)').run(ev.id, f.id, f.full_name); added += 1; } });
    res.status(201).json({ added, skipped: ids.length + typed.length - added });
  });
  api.put('/events/:id(\\d+)/players/:row(\\d+)', manage, (req, res) => {
    const ev = openEvent(req); const p = row('event_players', req, ev, 'Player');
    const was = !!db.prepare('SELECT 1 FROM event_played WHERE player_id = ?').get(p.id);
    const v = validate({ status: p.status, signed: !!p.signed_on, played: was, ...req.body }, { played: { type: 'bool', required: true }, status: { type: 'enum', required: true, values: ['maybe', 'going', 'not_going'], label: 'Status' }, signed: { type: 'bool', required: true } });
    if (req.body?.played && today() < ev.start_date) throw new HttpError(409, 'The event has not started yet.');
    if (req.body?.played) v.status = 'going'; // whoever took part was going
    if (v.status !== p.status) listOpen(ev);
    if (v.status !== 'going') v.played = false;
    if (v.status !== 'going' && v.signed) { if (req.body?.signed && v.status === p.status) throw new HttpError(409, 'Mark the player as going before taking the signature.'); v.signed = false; }
    const signed = v.signed ? p.signed_on || today() : null;
    change(req, ev, 'update_player', 'event', { player: p.full_name, status: p.status, signed_on: p.signed_on, took_part: was }, { player: p.full_name, status: v.status, signed_on: signed, took_part: v.played }, () => {
      db.prepare('UPDATE event_players SET status = ?, signed_on = ? WHERE id = ?').run(v.status, signed, p.id);
      if (v.played) db.prepare('INSERT OR IGNORE INTO event_played (player_id, marked_at) VALUES (?, ?)').run(p.id, at()); else db.prepare('DELETE FROM event_played WHERE player_id = ?').run(p.id);
    });
    res.json({ ok: true });
  });
  // Everyone who was going took part; single players are then unticked.
  api.post('/events/:id(\\d+)/players-played', manage, (req, res) => {
    const ev = openEvent(req); if (today() < ev.start_date) throw new HttpError(409, 'The event has not started yet.');
    const n = db.prepare("SELECT COUNT(*) c FROM event_players WHERE event_id = ? AND status = 'going'").get(ev.id).c; if (!n) throw new HttpError(409, 'No player is marked as going.');
    change(req, ev, 'all_took_part', 'event', null, { players: n }, () => db.prepare("INSERT OR IGNORE INTO event_played (player_id, marked_at) SELECT id, ? FROM event_players WHERE event_id = ? AND status = 'going'").run(at(), ev.id));
    res.json({ ok: true, players: n });
  });
  api.delete('/events/:id(\\d+)/players/:row(\\d+)', manage, (req, res) => {
    const ev = openEvent(req); listOpen(ev); const p = row('event_players', req, ev, 'Player');
    change(req, ev, 'remove_player', 'event', { player: p.full_name }, null, () => db.prepare('DELETE FROM event_players WHERE id = ?').run(p.id));
    res.json({ ok: true });
  });
  api.put('/events/:id(\\d+)/players-final', manage, (req, res) => {
    const ev = openEvent(req); const { final } = validate(req.body, { final: { type: 'bool', required: true } });
    const c = db.prepare("SELECT COALESCE(SUM(status = 'going'), 0) going, COALESCE(SUM(status = 'maybe'), 0) maybe FROM event_players WHERE event_id = ?").get(ev.id);
    if (final && c.maybe) throw new HttpError(409, `${c.maybe} ${c.maybe === 1 ? 'player is' : 'players are'} not decided yet. Mark each one as going or not going first.`);
    if (final && !c.going) throw new HttpError(409, 'Add the players who are going first.');
    change(req, ev, final ? 'players_final' : 'players_draft', 'event', null, { players_going: c.going }, () => db.prepare('UPDATE event_plans SET players_final_at = ? WHERE event_id = ?').run(final ? at() : null, ev.id));
    res.json({ ok: true });
  });

  // ---------- Checklists ----------
  api.post('/events/:id(\\d+)/checklist', manage, (req, res) => {
    const ev = openEvent(req); room('event_checklist', ev);
    const v = validate(req.body, { side: { type: 'enum', required: true, values: ['admin', 'coach'], label: 'Whose list' }, title: { type: 'string', required: true, min: 2, max: 120, label: 'Item' } });
    if (db.prepare('SELECT 1 FROM event_checklist WHERE event_id = ? AND side = ? AND lower(title) = lower(?)').get(ev.id, v.side, v.title)) throw fieldErr({ title: 'This is already on the list.' });
    change(req, ev, 'add_item', 'event', null, v, () => db.prepare('INSERT INTO event_checklist (event_id, side, title) VALUES (?, ?, ?)').run(ev.id, v.side, v.title));
    res.status(201).json({ ok: true });
  });
  api.put('/events/:id(\\d+)/checklist/:row(\\d+)', manage, (req, res) => {
    const ev = openEvent(req); const i = row('event_checklist', req, ev, 'Item'); const { done } = validate(req.body, { done: { type: 'bool', required: true } });
    if (i.side !== 'admin') throw new HttpError(409, 'Coaches tick this one in their phone app.');
    change(req, ev, done ? 'item_done' : 'item_undone', 'event', null, { item: i.title }, () => db.prepare('UPDATE event_checklist SET done_at = ?, done_by = ? WHERE id = ?').run(done ? at() : null, done ? req.user.id : null, i.id));
    res.json({ ok: true });
  });
  api.delete('/events/:id(\\d+)/checklist/:row(\\d+)', manage, (req, res) => {
    const ev = openEvent(req); const i = row('event_checklist', req, ev, 'Item');
    change(req, ev, 'remove_item', 'event', { item: i.title }, null, () => db.prepare('DELETE FROM event_checklist WHERE id = ?').run(i.id));
    res.json({ ok: true });
  });

  // ---------- Coaches: going or not, travel details ----------
  const REPLY = { going: { type: 'bool', required: true, label: 'Going' }, note: { type: 'string', max: 300, default: '', label: 'Travel details' } };
  const saveReply = (ev, emp, v) => db.prepare(`INSERT INTO event_replies (event_id, employee_id, going, note, at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (event_id, employee_id) DO UPDATE SET going = excluded.going, note = excluded.note, at = excluded.at`).run(ev.id, emp, v.going ? 1 : 0, v.note, at());
  const member = (ev, emp, message) => { if (!emp || !db.prepare('SELECT 1 FROM event_members WHERE event_id = ? AND employee_id = ?').get(ev.id, emp)) throw new HttpError(404, message); };
  api.put('/events/:id(\\d+)/coaches/:emp(\\d+)', manage, (req, res) => {
    const ev = openEvent(req); const emp = Number(req.params.emp); member(ev, emp, 'This coach is not part of the event.');
    const v = validate(req.body, REPLY);
    change(req, ev, 'coach_reply', 'event', null, { employee_id: emp, ...v }, () => saveReply(ev, emp, v));
    res.json({ ok: true });
  });

  // A coach's own page of an event: no money, and only their own students by name.
  function mine(req) {
    const ev = db.prepare('SELECT * FROM events WHERE id = ?').get(Number(req.params.id) || 0); const emp = req.user.employee_id;
    if (!ev) throw new HttpError(404, 'This event is not assigned to you.');
    member(ev, emp, 'This event is not assigned to you.');
    return { ev, emp, plan: plans.planOf(db, ev.id) };
  }
  api.get('/events/:id(\\d+)/mine', self, (req, res) => {
    const { ev, emp, plan } = mine(req); const c = plans.coachesOf(db, ev.id).find((x) => x.employee_id === emp);
    const info = plans.infoOf(db, ev.id); markRead(ctx, emp, 'event', [ev.id]); if (info.lead_ids.includes(emp)) markRead(ctx, emp, 'lead', [ev.id]);
    res.json({ id: ev.id, name: ev.name, kind: ev.kind, venue: ev.venue, start_date: ev.start_date, end_date: ev.end_date, notes: ev.notes, lead_name: info.lead_name, in_charge: info.lead_ids.includes(emp), others_in_charge: info.leads.filter((l) => l.id !== emp).map((l) => l.full_name).join(', '), cancelled: info.outcome === 'cancelled', closed: plans.isClosed(plan), going: c.going, note: c.note, filled: c.filled,
      coaches: db.prepare('SELECT e.full_name FROM event_members m JOIN employees e ON e.id = m.employee_id WHERE m.event_id = ? ORDER BY e.full_name COLLATE NOCASE').all(ev.id).map((e) => e.full_name),
      players_going: db.prepare("SELECT COUNT(*) c FROM event_players WHERE event_id = ? AND status = 'going'").get(ev.id).c, players_final: !!plan.players_final_at,
      my_players: db.prepare("SELECT p.full_name FROM event_players p JOIN students s ON s.id = p.student_id WHERE p.event_id = ? AND p.status = 'going' AND s.employee_id = ? ORDER BY p.full_name COLLATE NOCASE").all(ev.id, emp).map((p) => p.full_name),
      items: db.prepare("SELECT c.id, c.title, EXISTS (SELECT 1 FROM event_ticks t WHERE t.item_id = c.id AND t.employee_id = ?) AS done FROM event_checklist c WHERE c.event_id = ? AND c.side = 'coach' ORDER BY c.id").all(emp, ev.id).map((i) => ({ ...i, done: !!i.done })) });
  });
  api.put('/events/:id(\\d+)/mine', self, (req, res) => {
    const { ev, emp, plan } = mine(req);
    if (plans.isClosed(plan)) throw new HttpError(409, 'This event is closed.');
    const v = validate(req.body, REPLY); const items = db.prepare("SELECT id FROM event_checklist WHERE event_id = ? AND side = 'coach'").all(ev.id).map((i) => i.id);
    const ticks = new Set((Array.isArray(req.body.done) ? req.body.done : []).map(Number));
    if ([...ticks].some((t) => !items.includes(t))) throw new HttpError(409, 'The checklist has changed. Open the event again.');
    tx(db, () => {
      saveReply(ev, emp, v);
      for (const i of items) if (ticks.has(i)) db.prepare('INSERT OR IGNORE INTO event_ticks (item_id, employee_id, at) VALUES (?, ?, ?)').run(i, emp, at()); else db.prepare('DELETE FROM event_ticks WHERE item_id = ? AND employee_id = ?').run(i, emp);
      ctx.audit(req, 'coach_reply', 'event', ev.id, null, { event: ev.name, employee_id: emp, ...v, ticked: `${ticks.size} of ${items.length}` });
    });
    res.json({ ok: true, filled: plans.coachesOf(db, ev.id).find((x) => x.employee_id === emp).filled });
  });

  // ---------- Closing: the person in charge and a second Super Admin ----------
  api.post('/events/:id(\\d+)/close', money, (req, res) => {
    const ev = openEvent(req); const p = plans.planOf(db, ev.id);
    if (!p.manager_id) throw new HttpError(409, 'Choose the person in charge first.');
    if (today() < ev.end_date && plans.infoOf(db, ev.id).outcome !== 'cancelled') throw new HttpError(409, 'The event stays open until its last day.');
    const s = plans.summary(ctx, ev.id);
    if (s.money.to_come_paise) throw new HttpError(409, `Money is still to come back, so the event cannot be closed yet.`);
    const side = p.manager_id === req.user.id ? 'close1' : 'close2';
    if (p[`${side}_at`]) throw new HttpError(409, side === 'close1' ? 'You have already approved. A second Super Admin must approve too.' : `${p.close2_name || 'A Super Admin'} has already approved. ${p.manager_name} must approve too.`);
    tx(db, () => {
      db.prepare(`UPDATE event_plans SET ${side}_at = ?, ${side}_by = ? WHERE event_id = ?`).run(at(), req.user.id, ev.id);
      ctx.audit(req, 'approve_close', 'event', ev.id, null, { event: ev.name, pending: s.pending });
    });
    res.json({ closed: plans.isClosed(plans.planOf(db, ev.id)) });
  });
  api.delete('/events/:id(\\d+)/close', money, (req, res) => {
    const ev = event(req); const p = plans.planOf(db, ev.id);
    if (!p.close1_at && !p.close2_at) throw new HttpError(409, 'This event is already open.');
    change(req, ev, 'reopen', 'event', { closed_by: [p.close1_name, p.close2_name].filter(Boolean).join(', ') }, null, () => db.prepare('UPDATE event_plans SET reminded_on = ? WHERE event_id = ?').run(today(), ev.id));
    res.json({ ok: true });
  });

  // An event with duty or money recorded can be deleted only by a Super Admin who confirmed it (force=1).
  api.delete('/events/:id(\\d+)', manage, (req, res) => {
    const ev = openEvent(req); const has = (sql) => db.prepare(sql).get(ev.id); const force = req.query.force === '1' && req.user.role === 'super_admin';
    if (!force && has('SELECT 1 FROM event_trips WHERE event_id = ?')) throw new HttpError(409, 'A coach has event duty in this event, so it cannot be deleted.');
    if (!force && (has('SELECT 1 FROM event_expenses WHERE event_id = ?') || has('SELECT 1 FROM event_returns WHERE event_id = ?'))) throw new HttpError(409, 'This event has money recorded, so it cannot be deleted.');
    const all = (sql) => db.prepare(sql).all(ev.id);
    const trips = all('SELECT * FROM event_trips WHERE event_id = ?');
    for (const t of trips) for (let d = t.start_date; d <= (t.end_date || today()); d = addDays(d, 1)) assertOpen(db, d);
    tx(db, () => {
      const team = all('SELECT employee_id FROM event_members WHERE event_id = ?1 UNION SELECT employee_id FROM event_leads WHERE event_id = ?1 UNION SELECT employee_id FROM event_trips WHERE event_id = ?1');
      const before = { ...ev, trips, expenses: all('SELECT * FROM event_expenses WHERE event_id = ?'), returns: all('SELECT * FROM event_returns WHERE event_id = ?'), payments: all('SELECT p.* FROM event_return_payments p JOIN event_returns r ON r.id = p.return_id WHERE r.event_id = ?') };
      unlink(db, `event-${ev.id}`, `budget-${ev.id}`); db.prepare('DELETE FROM events WHERE id = ?').run(ev.id); ctx.audit(req, 'delete', 'event', ev.id, before, null);
      for (const m of team) tell(ctx, req, m.employee_id, { title: 'An event was deleted', body: `${ev.name}, ${plans.showDate(ev.start_date)}.` });
    });
    res.json({ ok: true });
  });

  // For the coach's Today page: events that still need their answer or checklist.
  ctx.eventsToFill = (emp) => db.prepare(`SELECT ev.id, ev.name, ev.start_date, ev.end_date, ev.venue FROM events ev JOIN event_members m ON m.event_id = ev.id WHERE m.employee_id = ? AND ev.end_date >= ? ORDER BY ev.start_date`).all(emp, today())
    .filter((ev) => plans.infoOf(db, ev.id).outcome !== 'cancelled' && !plans.isClosed(plans.planOf(db, ev.id)) && !plans.coachesOf(db, ev.id).find((c) => c.employee_id === emp).filled);
  // For the dashboard: events with overdue money, and ended events that wait for this person's approval.
  ctx.eventTodo = (userId) => {
    const out = { overdue: [], approve: [], budget: [], confirm: [], checklist: [] };
    for (const p of db.prepare('SELECT p.*, ev.start_date, ev.end_date FROM event_plans p JOIN events ev ON ev.id = p.event_id').all()) {
      if (plans.isClosed(p)) continue; const r = plans.returnsOf(db, p.event_id, today());
      if (r.some((x) => x.state === 'overdue')) out.overdue.push(p.event_id);
      const info = plans.infoOf(db, p.event_id);
      if (!info.outcome && p.planned_paise == null && p.approved_paise == null && p.start_date >= today() && today() >= addDays(plans.budgetDue(p, info), -3)) out.budget.push(p.event_id);
      if (!info.outcome && p.end_date < today()) out.confirm.push(p.event_id);
      if (!info.outcome && p.start_date >= today() && p.start_date <= addDays(today(), 14) && db.prepare("SELECT 1 FROM event_checklist WHERE event_id = ? AND side = 'admin' AND done_at IS NULL").get(p.event_id)) out.checklist.push(p.event_id);
      if ((p.end_date <= today() || plans.infoOf(db, p.event_id).outcome === 'cancelled') && !r.some((x) => x.left_paise > 0) && (p.manager_id === userId ? !p.close1_at : p.close1_at && !p.close2_at)) out.approve.push(p.event_id);
    }
    return out;
  };
};
