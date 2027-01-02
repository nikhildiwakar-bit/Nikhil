'use strict';
// Everything around one event besides the travel days: budget, money to take back, players, checklists, and closing it.
// An event stays open until the person in charge and a second Super Admin have both approved closing it.
const { toLocal, addDays } = require('../time');
const { permissionsFor } = require('../rbac');
const { sendToUser } = require('./reminders');

const STARTER = {
  admin: ['Entry form and fee sent', 'Travel tickets booked', 'Transport informed', 'Stay booked', 'Food vendor informed', 'Jerseys and discs ready', 'Parents informed'],
  coach: ['I have the final player list', 'I have parents’ phone numbers', 'First-aid kit packed', 'Discs and kit packed', 'Players know the reporting time'],
};
const today = (ctx) => toLocal(ctx.now(), ctx.tz()).date;
const inr = (p) => `₹${(p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const showDate = (d) => `${d.slice(8)}-${MONTHS[Number(d.slice(5, 7)) - 1]}-${d.slice(0, 4)}`;

const planOf = (db, id) => db.prepare(`SELECT p.*, m.display_name AS manager_name, a.display_name AS close1_name, b.display_name AS close2_name
  FROM event_plans p LEFT JOIN users m ON m.id = p.manager_id LEFT JOIN users a ON a.id = p.close1_by LEFT JOIN users b ON b.id = p.close2_by WHERE p.event_id = ?`).get(id);
// The coaches in charge, as SQL (every name in one text) and as a list.
const LEAD_NAMES = (event) => `(SELECT group_concat(full_name, ', ') FROM (SELECT x.full_name FROM event_leads l JOIN employees x ON x.id = l.employee_id WHERE l.event_id = ${event} ORDER BY x.full_name COLLATE NOCASE))`;
const infoOf = (db, id) => {
  const leads = db.prepare('SELECT e.id, e.full_name FROM event_leads l JOIN employees e ON e.id = l.employee_id WHERE l.event_id = ? ORDER BY e.full_name COLLATE NOCASE').all(id);
  return { ...db.prepare('SELECT hosted, outcome FROM event_info WHERE event_id = ?').get(id), leads, lead_ids: leads.map((l) => l.id), lead_name: leads.map((l) => l.full_name).join(', ') || null };
};
// The budget is made a week before an event we host, and a month before one we travel to.
const budgetDue = (ev, info) => addDays(ev.start_date, info.hosted ? -7 : -30);
const isClosed = (p) => !!(p && p.close1_at && p.close2_at);

// The last event's person in charge, else whoever looks after social media.
const defaultManager = (db) => db.prepare(`SELECT id FROM (SELECT p.manager_id AS id, p.event_id AS n FROM event_plans p UNION ALL SELECT user_id, 0 FROM social_plan)
  WHERE id IN (SELECT id FROM users WHERE active = 1 AND role = 'super_admin') ORDER BY n DESC LIMIT 1`).get()?.id ?? null;

// A new event starts with the checklist of the last one, so an item added once stays; the first event gets the usual list.
function addStarter(db, eventId) {
  const last = db.prepare('SELECT MAX(event_id) id FROM event_checklist WHERE event_id <> ?').get(eventId).id;
  if (last) { db.prepare('INSERT OR IGNORE INTO event_checklist (event_id, side, title) SELECT ?, side, title FROM event_checklist WHERE event_id = ? ORDER BY id').run(eventId, last); return; }
  for (const [side, titles] of Object.entries(STARTER)) for (const t of titles) db.prepare('INSERT OR IGNORE INTO event_checklist (event_id, side, title) VALUES (?, ?, ?)').run(eventId, side, t);
}

const returnsOf = (db, id, now) => db.prepare(`SELECT r.*, COALESCE((SELECT SUM(amount_paise) FROM event_return_payments y WHERE y.return_id = r.id), 0) AS received_paise
  FROM event_returns r WHERE r.event_id = ? ORDER BY r.due_date, r.id`).all(id).map((r) => ({ ...r, left_paise: r.amount_paise - r.received_paise,
  state: r.received_paise >= r.amount_paise ? 'done' : r.due_date < now ? 'overdue' : r.received_paise ? 'part' : 'due' }));

// Budget used = money spent, less what has actually come back.
function moneyOf(db, plan, returns) {
  const spent = db.prepare('SELECT COALESCE(SUM(amount_paise), 0) s FROM event_expenses WHERE event_id = ?').get(plan.event_id).s;
  const back = returns.reduce((n, r) => n + r.received_paise, 0); const toCome = returns.reduce((n, r) => n + r.left_paise, 0);
  const used = spent - back; const approved = plan.approved_paise;
  return { planned_paise: plan.planned_paise, approved_paise: approved, spent_paise: spent, received_paise: back, to_come_paise: toCome, used_paise: used, left_paise: approved == null ? null : approved - used };
}

function coachesOf(db, id) {
  const items = db.prepare("SELECT id FROM event_checklist WHERE event_id = ? AND side = 'coach'").all(id).map((r) => r.id);
  return db.prepare(`SELECT m.employee_id, r.going, r.note, r.at, (SELECT COUNT(*) FROM event_ticks t JOIN event_checklist c ON c.id = t.item_id WHERE c.event_id = m.event_id AND t.employee_id = m.employee_id) AS ticked
    FROM event_members m LEFT JOIN event_replies r ON r.event_id = m.event_id AND r.employee_id = m.employee_id WHERE m.event_id = ?`).all(id)
    .map((c) => ({ ...c, going: c.going == null ? null : !!c.going, note: c.note || '', total: items.length, filled: c.going === 0 || (c.going === 1 && c.ticked >= items.length) }));
}

// What still has to happen before the event can be closed. money = false leaves the money lines out.
function summary(ctx, id, money = true) {
  const { db } = ctx; const plan = planOf(db, id); const now = today(ctx);
  const coaches = coachesOf(db, id); const going = coaches.filter((c) => c.going);
  const players = db.prepare('SELECT status FROM event_players WHERE event_id = ?').all(id); const pg = players.filter((p) => p.status === 'going');
  const list = db.prepare("SELECT done_at FROM event_checklist WHERE event_id = ? AND side = 'admin'").all(id);
  const returns = returnsOf(db, id, now); const m = moneyOf(db, plan, returns);
  const of = (a, b) => `${a} of ${b}`; const done = list.filter((i) => i.done_at).length;
  const answered = coaches.filter((c) => c.going != null).length; const filled = coaches.filter((c) => c.filled).length;
  const info = infoOf(db, id); const ev = db.prepare('SELECT start_date FROM events WHERE id = ?').get(id); const due = budgetDue(ev, info); const made = plan.planned_paise != null || m.approved_paise != null;
  const steps = [
    ['coaches', 'Main in charge chosen', info.leads.length > 0, info.lead_name || 'Not chosen'],
    money && ['budget', 'Budget made in time', made, made ? inr(plan.planned_paise ?? m.approved_paise) : due < now ? `Was due ${showDate(due)}` : `Make by ${showDate(due)}`],
    money && ['budget', 'Pre-budget approved', m.approved_paise != null, m.approved_paise != null ? inr(m.approved_paise) : 'Not approved yet'],
    money && ['budget', 'Budget sheet link added', !!plan.sheet_url, plan.sheet_url ? 'Added' : 'Not added'],
    ['coaches', 'Every coach has said if they are going', coaches.length > 0 && answered === coaches.length, of(answered, coaches.length)],
    ['coaches', 'Coaches have filled their checklist', coaches.length > 0 && filled === coaches.length, of(filled, coaches.length)],
    ['players', 'Player list is final', !!plan.players_final_at, plan.players_final_at ? `${pg.length} going` : `${players.length} on the list`],
    ['checklist', 'Organiser’s checklist done', list.length > 0 && done === list.length, of(done, list.length)],
    money && ['returns', 'All money is back', m.to_come_paise === 0, returns.length ? (m.to_come_paise ? `${inr(m.to_come_paise)} to come` : `${inr(m.received_paise)} received`) : 'Nothing to take back'],
    ['close', 'Confirmed if it took place', !!info.outcome, info.outcome === 'held' ? 'Took place' : info.outcome ? 'Did not take place' : 'Not confirmed'],
  ].filter(Boolean).map(([section, label, ok, detail]) => ({ section, label, done: ok, detail }));
  return { plan, info, budget_due: due, closed: isClosed(plan), coaches, going: going.length, players_going: pg.length, returns, money: m, steps, pending: steps.filter((s) => !s.done).length };
}

// While an event is open the person in charge hears about it every 7 days (or 10 or 15), between 10:00 and 21:00.
// If the phone could not be reached it is tried again until it is.
async function runEventReminders(ctx) {
  const { db } = ctx; const { date, minutes } = toLocal(ctx.now(), ctx.tz());
  if (minutes < 600 || minutes >= 1260) return 0;
  let sent = 0;
  for (const p of db.prepare(`SELECT p.*, ev.name, ev.end_date, u.role FROM event_plans p JOIN events ev ON ev.id = p.event_id JOIN users u ON u.id = p.manager_id AND u.active = 1
      WHERE NOT (p.close1_at IS NOT NULL AND p.close2_at IS NOT NULL)`).all()) {
    if (date < addDays(p.reminded_on, p.remind_days) || !permissionsFor(db, p.role).includes('events.money')) continue;
    const s = summary(ctx, p.event_id); const open = s.returns.filter((r) => r.left_paise > 0); const late = open.filter((r) => r.state === 'overdue').length;
    const parts = [];
    if (open.length) parts.push(`${inr(s.money.to_come_paise)} to take back from ${open.length} ${open.length === 1 ? 'person' : 'people'}${late ? `, ${late} past the deadline` : `, next by ${showDate(open[0].due_date)}`}.`);
    if (s.pending) parts.push(`${s.pending} ${s.pending === 1 ? 'thing is' : 'things are'} pending.`);
    if (!parts.length) parts.push(p.end_date <= date ? 'Everything is done. Both approvals are needed to close it.' : 'Everything is ready so far.');
    const reached = await sendToUser(ctx, p.manager_id, { kind: `event-${p.event_id}`, once: `event-${p.event_id}-${p.reminded_on}-${Math.floor((Date.parse(date) - Date.parse(p.reminded_on)) / 86400000 / p.remind_days)}`, url: `/#/events/${p.event_id}`, ttl: 86400, title: `${p.name} is still open`, body: parts.join(' ') });
    if (reached) { db.prepare('UPDATE event_plans SET reminded_on = ? WHERE event_id = ?').run(date, p.event_id); sent += 1; }
  }
  return sent;
}

// Tells the person in charge that the budget has to be made: 3 days before its date, and once more when the date has passed.
async function runBudgetNotices(ctx) {
  const { db } = ctx; const { date, minutes } = toLocal(ctx.now(), ctx.tz()); let sent = 0;
  if (minutes < 600 || minutes >= 1260) return 0;
  for (const p of db.prepare(`SELECT p.*, ev.name, ev.start_date, u.role FROM event_plans p JOIN events ev ON ev.id = p.event_id JOIN users u ON u.id = p.manager_id AND u.active = 1
      WHERE p.planned_paise IS NULL AND p.approved_paise IS NULL AND ev.start_date >= ?`).all(date)) {
    const info = infoOf(db, p.event_id); const due = budgetDue(p, info);
    if (info.outcome || isClosed(p) || date < addDays(due, -3) || !permissionsFor(db, p.role).includes('events.money')) continue;
    const kind = date > due ? 'budget-late' : 'budget-soon';
    if (db.prepare('SELECT 1 FROM event_notices WHERE event_id = ? AND kind = ?').get(p.event_id, kind)) continue;
    const reached = await sendToUser(ctx, p.manager_id, { kind: `budget-${p.event_id}`, once: `${kind}-${p.event_id}`, url: `/#/events/${p.event_id}?show=budget`, ttl: 86400, title: `Make the budget for ${p.name}`, body: date > due ? `It was due on ${showDate(due)}. The event starts on ${showDate(p.start_date)}.` : `It is due by ${showDate(due)}.` });
    if (reached) { db.prepare('INSERT OR IGNORE INTO event_notices (event_id, kind, sent_at) VALUES (?, ?, ?)').run(p.event_id, kind, new Date(ctx.now()).toISOString()); sent += 1; }
  }
  return sent;
}

module.exports = { LEAD_NAMES, infoOf, budgetDue, showDate, runBudgetNotices, STARTER, planOf, isClosed, defaultManager, addStarter, returnsOf, moneyOf, coachesOf, summary, runEventReminders, today };
