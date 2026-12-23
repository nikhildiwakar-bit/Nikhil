// Reads a coaches' timetable pasted from Google Sheets or Excel. No page access here, so it can be tested alone.
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const dayNo = (w) => { const i = DAYS.findIndex((d) => d.slice(0, 3).toLowerCase() === w.slice(0, 3).toLowerCase()); return i < 0 ? null : i + 1; };
export const keyOf = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

// Cells of a pasted sheet. A cell with a line break inside arrives in "quotes".
export function sheetRows(text) {
  const rows = [[]]; let cur = ''; let q = false; const s = text.replace(/\r/g, '');
  const cell = () => { rows[rows.length - 1].push(cur.trim()); cur = ''; };
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === '"' && (q || !cur.trim())) { if (q && s[i + 1] === '"') { cur += '"'; i += 1; } else q = !q; } else if (ch === '\t' && !q) cell(); else if (ch === '\n' && !q) { cell(); rows.push([]); } else cur += ch;
  }
  cell();
  return rows.filter((r) => r.some(Boolean));
}

function time(h, m, ap, other) {
  let n = Number(h); const suffix = (ap || other || '').toLowerCase();
  if (suffix.startsWith('p') && n < 12) n += 12;
  if (suffix.startsWith('a') && n === 12) n = 0;
  return n < 24 && Number(m || 0) < 60 ? `${String(n).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}` : null;
}
// "Monday - Friday", "Monday, Tuesday, Thursday", "Mon to Wed & Sat"
export function readDays(text) {
  const out = new Set(); const t = text.replace(/\b(daily|every ?day|all days)\b/i, 'Monday - Sunday');
  const re = /([a-z]{3,})(?:\s*(?:-|–|—|\bto\b)\s*([a-z]{3,}))?/gi; let m;
  while ((m = re.exec(t))) {
    if (/^(and|only)$/i.test(m[1])) continue;
    const a = dayNo(m[1]); const b = m[2] ? dayNo(m[2]) : a;
    if (!a || !b) return null;
    for (let d = a; ; d = (d % 7) + 1) { out.add(d); if (d === b) break; }
  }
  return out.size ? [...out].sort((x, y) => x - y) : null;
}
// "1:30pm to 4:30pm (Tuesday), 2:30pm to 4:30pm (Friday)" → one entry per day
export function readSessions(text) {
  const re = /(\d{1,2})(?:[:.](\d{2}))?\s*([ap]\.?m\.?)?\s*(?:-|–|—|\bto\b)\s*(\d{1,2})(?:[:.](\d{2}))?\s*([ap]\.?m\.?)?\s*\(([^)]*)\)/gi;
  const out = []; let m; let rest = text;
  while ((m = re.exec(text))) {
    const start = time(m[1], m[2], m[3], m[6]); const end = time(m[4], m[5], m[6]); const days = readDays(m[7]);
    if (!start || !end || end <= start || !days) return null;
    days.forEach((weekday) => out.push({ weekday, start_time: start, end_time: end }));
    rest = rest.replace(m[0], '');
  }
  return out.length && !/[\p{L}\p{N}]/u.test(rest) ? out : null;
}

const HEADS = [['email', /mail/], ['phone', /contact|mobile|phone|number/], ['time', /time|duration|timing|schedule/], ['ground', /school|ground|venue|place/], ['link', /location|map|link/], ['coach', /coach|name/]];
// → { coaches: [{ full_name, phone, email, slots: [{ weekday, start_time, end_time, location }] }], grounds: [{ key, name, link }], problems: [] }
export function parseTimetable(text) {
  let rows = sheetRows(text); const problems = [];
  if (!rows.length) return { coaches: [], grounds: [], problems };
  let cols = ['coach', 'ground', 'time', 'link', 'phone', 'email'];
  if (/coach|name/i.test(rows[0][0] || '') && !rows[0].some((c) => /https?:|@/.test(c))) {
    const used = new Set();
    cols = rows[0].map((c) => { const h = HEADS.find(([k, re]) => !used.has(k) && re.test(c.toLowerCase())); if (h) used.add(h[0]); return h?.[0]; });
    rows = rows.slice(1);
  }
  const coaches = new Map(); const grounds = new Map();
  rows.forEach((r, i) => {
    const g = Object.fromEntries(cols.map((c, j) => [c, r[j] || '']).filter(([c]) => c));
    const who = (g.coach || '').replace(/\s+/g, ' '); const where = (g.ground || '').replace(/\s+/g, ' '); const line = who || `Row ${i + 1}`;
    if (!who) return problems.push(`Row ${i + 1}: no coach name.`);
    if (!where) return problems.push(`${line}: no school or ground name.`);
    const s = readSessions(g.time || '');
    if (!s) return problems.push(`${line}, ${where}: the timing “${(g.time || '').replace(/\s+/g, ' ').slice(0, 60)}” could not be read.`);
    const gk = keyOf(where); const ck = keyOf(who);
    if (!grounds.has(gk)) grounds.set(gk, { key: gk, name: where, link: '' });
    const link = (g.link || '').match(/https:\/\/\S+/)?.[0]; if (link && !grounds.get(gk).link) grounds.get(gk).link = link;
    if (!coaches.has(ck)) coaches.set(ck, { full_name: who, phone: '', email: '', slots: [] });
    const c = coaches.get(ck);
    c.phone ||= (g.phone || '').replace(/[^\d+ -]/g, '').trim(); c.email ||= (g.email || '').toLowerCase();
    s.forEach((x) => { if (!c.slots.some((y) => y.location === gk && y.weekday === x.weekday && y.start_time === x.start_time && y.end_time === x.end_time)) c.slots.push({ ...x, location: gk }); });
    return null;
  });
  const list = [...coaches.values()]; list.forEach((c) => c.slots.sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time)));
  return { coaches: list, grounds: [...grounds.values()], problems };
}
// Sessions of one coach that cross another on the same day.
export const clashes = (slots) => new Set(slots.filter((a) => slots.some((b) => a !== b && a.weekday === b.weekday && a.start_time < b.end_time && b.start_time < a.end_time)));
