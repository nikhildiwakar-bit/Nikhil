'use strict';
// Tells a coach that an admin deleted something of theirs: a line on the phone's Home until it is read, and a notification.
const { sendToUser } = require('./reminders');

// Call inside the transaction that deletes. Nobody is told about what they deleted themselves.
function tell(ctx, req, employeeId, { title, body }) {
  if (!employeeId || req.user.employee_id === employeeId) return;
  const { db } = ctx; const text = `${body} Deleted by ${req.user.display_name}.`;
  const id = Number(db.prepare('INSERT INTO coach_notices (employee_id, title, body, created_at) VALUES (?, ?, ?, ?)').run(employeeId, title, text, new Date(ctx.now()).toISOString()).lastInsertRowid);
  const users = db.prepare('SELECT id FROM users WHERE employee_id = ? AND active = 1').all(employeeId);
  setImmediate(() => { for (const u of users) sendToUser(ctx, u.id, { ttl: 3 * 86400, kind: `deleted-${id}`, url: '/m/#notices', title, body: text }).catch((e) => console.error('Notification failed:', e)); });
}
const unread = (db, employeeId) => db.prepare('SELECT id, title, body FROM coach_notices WHERE employee_id = ? AND seen_at IS NULL ORDER BY id DESC').all(employeeId);

module.exports = { tell, unread };
