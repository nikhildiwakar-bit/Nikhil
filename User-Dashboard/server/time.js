'use strict';
// Timezone helpers. Storage is always UTC ISO; these convert to and from the organization's timezone
// using Intl only (no local-time Date arithmetic, so the server's own TZ never matters).

const fmtCache = new Map();
function partsFormatter(tz) {
  if (!fmtCache.has(tz)) {
    fmtCache.set(tz, new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }));
  }
  return fmtCache.get(tz);
}

function isValidTimeZone(tz) {
  try { new Intl.DateTimeFormat('en-GB', { timeZone: tz }); return true; } catch { return false; }
}

// UTC instant -> { date: 'YYYY-MM-DD', minutes: minutes since local midnight }
function toLocal(instant, tz) {
  const p = Object.fromEntries(partsFormatter(tz).formatToParts(new Date(instant)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute), seconds: Number(p.second) };
}

// Offset (minutes) of tz from UTC at a given instant.
function offsetAt(instantMs, tz) {
  const l = toLocal(instantMs, tz);
  const [y, m, d] = l.date.split('-').map(Number);
  const asUtc = Date.UTC(y, m - 1, d, 0, l.minutes, l.seconds);
  return Math.round((asUtc - Math.floor(instantMs / 1000) * 1000) / 60000);
}

// Local date + minutes-from-midnight (may exceed 1440 for next day) -> UTC ms.
function localToUtcMs(date, minutes, tz) {
  const [y, m, d] = date.split('-').map(Number);
  const naive = Date.UTC(y, m - 1, d, 0, minutes);
  let ms = naive - offsetAt(naive, tz) * 60000;
  ms = naive - offsetAt(ms, tz) * 60000; // second pass settles DST edges
  return ms;
}

const hhmmToMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const minToHhmm = (n) => `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

// Pure date-string arithmetic (UTC-based, no local time involved).
function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
function isoWeekday(date) { // 1 = Monday ... 7 = Sunday
  const [y, m, d] = date.split('-').map(Number);
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return w === 0 ? 7 : w;
}
function dateRange(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
function startOfWeek(date) { return addDays(date, 1 - isoWeekday(date)); }
function monthBounds(ym) { // 'YYYY-MM'
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, '0')}` };
}

module.exports = {
  isValidTimeZone, toLocal, localToUtcMs, hhmmToMin, minToHhmm,
  addDays, isoWeekday, dateRange, isValidDate, startOfWeek, monthBounds,
};
