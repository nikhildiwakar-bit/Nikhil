'use strict';
// What a coach has been given and has not opened yet. Shown on the phone's Home; opening it once takes it away.
// Observations keep their own "seen" time; everything else is remembered in coach_reads.
const { unread } = require('./notices');
const monthName = (m) => `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m.slice(5)) - 1]}-${m.slice(0, 4)}`;
const UNREAD = (kind, ref) => `NOT EXISTS (SELECT 1 FROM coach_reads r WHERE r.employee_id = @emp AND r.kind = '${kind}' AND r.ref = CAST(${ref} AS TEXT))`;

function markRead(ctx, employeeId, kind, refs) {
  const ins = ctx.db.prepare('INSERT OR IGNORE INTO coach_reads (employee_id, kind, ref, at) VALUES (?, ?, ?, ?)');
  for (const ref of refs) ins.run(employeeId, kind, String(ref), new Date(ctx.now()).toISOString());
}

// The newest month locked in the last seven days, until the coach opens its pay.
const newLock = (ctx, emp) => ctx.db.prepare(`SELECT month FROM month_locks l WHERE locked_at >= @since AND ${UNREAD('lock', 'l.month')} ORDER BY locked_at DESC LIMIT 1`)
  .get({ emp, since: new Date(ctx.now() - 7 * 86400000).toISOString() })?.month || null;

function newsFor(ctx, emp, perms, today) {
  const { db } = ctx; const out = []; const gone = unread(db, emp);
  if (gone.length) out.push({ kind: 'notice', title: gone.length === 1 ? gone[0].title : `${gone.length} things were deleted`, text: gone.length === 1 ? gone[0].body : 'Tap to see what an admin deleted', url: 'notices' });
  if (perms.has('observations.own')) for (const o of ctx.newObservations(emp)) out.push({ kind: 'observation', title: o.seen ? 'New comment on your observation' : 'New observation of your session', text: `${o.observer_name || 'An admin'} · ${o.place}`, url: `observations?id=${o.id}` });
  for (const d of db.prepare(`SELECT d.id, d.title, u.display_name AS by_name FROM duties d LEFT JOIN users u ON u.id = d.created_by WHERE d.employee_id = @emp AND d.done_at IS NULL AND ${UNREAD('duty', 'd.id')} ORDER BY d.id DESC`).all({ emp })) {
    out.push({ kind: 'duty', title: 'New responsibility', text: `${d.title}${d.by_name ? ` · from ${d.by_name}` : ''}`, url: `duties?id=${d.id}` });
  }
  for (const e of db.prepare(`SELECT ev.id, ev.name, EXISTS (SELECT 1 FROM event_leads l WHERE l.event_id = ev.id AND l.employee_id = @emp) AS lead, ${UNREAD('lead', 'ev.id')} AS lead_new, ${UNREAD('event', 'ev.id')} AS event_new
      FROM events ev JOIN event_members m ON m.event_id = ev.id AND m.employee_id = @emp LEFT JOIN event_info i ON i.event_id = ev.id WHERE ev.end_date >= @today AND i.outcome IS NOT 'cancelled' ORDER BY ev.start_date`).all({ emp, today })) {
    if (e.lead ? e.lead_new : e.event_new) out.push({ kind: 'event', title: e.lead ? 'You are in charge of an event' : 'You are on an event team', text: e.name, url: `event?id=${e.id}` });
  }
  const month = perms.has('pay.own') ? newLock(ctx, emp) : null;
  if (month) out.push({ kind: 'lock', title: `${monthName(month)} is final`, text: 'Your attendance for the month is locked', url: `pay?month=${month}` });
  return out;
}

module.exports = { markRead, newLock, newsFor };
