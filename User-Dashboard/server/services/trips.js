'use strict';
// Event duty ("tournament travel"): the employee presses In on the day they leave and Out on the day they return.
// Every calendar day in between counts as "On event duty" (see roster.js); no daily check-in is needed.
const { addDays } = require('../time');

const openTrip = (db, employeeId) => db.prepare(`
  SELECT t.*, ev.name AS event_name, ev.kind, ev.venue, ev.start_date AS event_start, ev.end_date AS event_end
  FROM event_trips t JOIN events ev ON ev.id = t.event_id WHERE t.employee_id = ? AND t.end_at IS NULL`).get(employeeId);

// Events this person belongs to that they may start now (from the day before the event until it ends) and have not done yet.
const startableEvents = (db, employeeId, today) => db.prepare(`
  SELECT ev.id, ev.name, ev.kind, ev.venue, ev.start_date, ev.end_date
  FROM events ev JOIN event_members m ON m.event_id = ev.id AND m.employee_id = ?
  WHERE ev.end_date >= ? AND ev.start_date <= ? AND NOT EXISTS (SELECT 1 FROM event_info i WHERE i.event_id = ev.id AND i.outcome = 'cancelled')
    AND NOT EXISTS (SELECT 1 FROM event_trips t WHERE t.event_id = ev.id AND t.employee_id = m.employee_id)
  ORDER BY ev.start_date`).all(employeeId, today, addDays(today, 1));

// Upcoming events (for the phone's "coming up" list).
const upcomingEvents = (db, employeeId, today) => db.prepare(`
  SELECT ev.id, ev.name, ev.kind, ev.venue, ev.start_date, ev.end_date
  FROM events ev JOIN event_members m ON m.event_id = ev.id AND m.employee_id = ?
  WHERE ev.start_date > ? AND NOT EXISTS (SELECT 1 FROM event_info i WHERE i.event_id = ev.id AND i.outcome = 'cancelled') ORDER BY ev.start_date LIMIT 5`).all(employeeId, addDays(today, 1));

module.exports = { openTrip, startableEvents, upcomingEvents };
