'use strict';
// The weekly social media habit: at least one post, story or status between Monday and Sunday, two is better.
// A week that is over is history: what went out in it can be read but not added, changed or removed.
const { toLocal, isoWeekday, startOfWeek, addDays, hhmmToMin } = require('../time');
const { permissionsFor } = require('../rbac');
const { sendToUser } = require('./reminders');

const GOAL = 2; const MAX_WEEKS = 53;
const today = (ctx) => toLocal(ctx.now(), ctx.tz()).date;
const weekOver = (ctx, date) => startOfWeek(date) < startOfWeek(today(ctx));
const plan = (db) => db.prepare(`SELECT p.user_id, p.weekday, p.time, p.created_at, u.display_name AS user_name, u.role, u.active FROM social_plan p LEFT JOIN users u ON u.id = p.user_id WHERE p.id = 1`).get();
const postsIn = (db, monday) => db.prepare("SELECT COUNT(*) c FROM social_posts WHERE status = 'posted' AND post_date BETWEEN ? AND ?").get(monday, addDays(monday, 6)).c;

// Newest first, from the week the tracker began (or the first post, if that is older).
function weeks(ctx) {
  const { db } = ctx; const now = startOfWeek(today(ctx));
  const posted = db.prepare("SELECT id, title, platform, format, post_date FROM social_posts WHERE status = 'posted' ORDER BY post_date, id").all();
  const began = startOfWeek(toLocal(Date.parse(plan(db).created_at), ctx.tz()).date);
  const first = posted.length && startOfWeek(posted[0].post_date) < began ? startOfWeek(posted[0].post_date) : began;
  const out = [];
  for (let from = now; (from >= first || !out.length) && out.length < MAX_WEEKS; from = addDays(from, -7)) {
    const to = addDays(from, 6); const posts = posted.filter((p) => p.post_date >= from && p.post_date <= to);
    out.push({ from, to, current: from === now, count: posts.length, state: posts.length ? 'done' : from === now ? 'due' : 'missed', posts });
  }
  return out;
}

// One notification a week, on the chosen day and time, to the person who looks after social media. Not sent once the goal is reached.
// If the server was off or the phone could not be reached, it goes out later in the same week, never at night.
async function runSocialReminder(ctx) {
  const { db } = ctx; const p = plan(db);
  if (!p.user_id || !p.active || !permissionsFor(db, p.role).includes('social.manage')) return 0;
  const { date, minutes } = toLocal(ctx.now(), ctx.tz()); const day = isoWeekday(date); const at = hhmmToMin(p.time);
  if (day < p.weekday || (day === p.weekday && minutes < at) || (minutes >= 21 * 60 && !(day === p.weekday && minutes < at + 60)) || (day > p.weekday && minutes < 8 * 60)) return 0;
  const monday = startOfWeek(date);
  if (db.prepare('SELECT 1 FROM social_reminders WHERE week = ?').get(monday)) return 0;
  const n = postsIn(db, monday);
  if (n >= GOAL) return 0;
  const reached = await sendToUser(ctx, p.user_id, { kind: `social-${monday}`, once: `social-${monday}`, url: '/#/social', ttl: 86400,
    title: n ? 'One more social media post this week?' : 'Post something on social media this week',
    body: n ? 'One update is recorded so far. A second one before Sunday completes the week.' : 'Nothing is recorded yet. Share a post, story or status by Sunday, then add it to the tracker.' });
  if (reached) db.prepare('INSERT OR IGNORE INTO social_reminders (week, user_id, sent_at) VALUES (?, ?, ?)').run(monday, p.user_id, new Date(ctx.now()).toISOString());
  return reached ? 1 : 0;
}

module.exports = { GOAL, plan, weeks, weekOver, postsIn, runSocialReminder };
