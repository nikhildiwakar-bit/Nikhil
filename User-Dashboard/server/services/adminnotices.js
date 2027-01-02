'use strict';
// Every notification for an admin is also saved here, so it shows on the website and can be looked up later,
// whether or not it reached a phone or computer.
function save(ctx, userId, m, { read = false } = {}) {
  const at = new Date(ctx.now()).toISOString();
  // A weekly or repeated reminder (m.once) is kept one time only, however often sending it is tried.
  ctx.db.prepare('INSERT OR IGNORE INTO admin_notices (user_id, kind, once, title, body, url, created_at, seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(userId, m.kind, m.once || null, m.title, m.saved || m.body, m.url.replace('/#', ''), at, read ? at : null);
}
// What it was about is gone: the line stays as history, without a link.
const unlink = (db, ...kinds) => { for (const k of kinds) db.prepare('UPDATE admin_notices SET url = NULL WHERE kind = ?').run(k); };
const absenceKind = (employeeId, date) => `absence-${employeeId}-${date}`;
// The coach can come after all. Everyone who was told sees it again as new, except the coach.
const takeBack = (db, employeeId, date) => db.prepare(`UPDATE admin_notices SET title = (SELECT full_name FROM employees WHERE id = ?) || ' can come after all', body = body || ' Taken back.', url = NULL,
  seen_at = CASE WHEN user_id IN (SELECT id FROM users WHERE employee_id = ?) THEN seen_at END WHERE kind = ? AND url IS NOT NULL`).run(employeeId, employeeId, absenceKind(employeeId, date));

module.exports = { save, unlink, takeBack, absenceKind };
