// Reads a student list pasted from Google Sheets, Excel, WhatsApp or plain text. No page access here, so it can be tested alone.
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n) => String(n).padStart(2, '0');

export function readGender(v) {
  const s = v.trim().toLowerCase().replace(/\.$/, '');
  if (/^(m|male|boy|b|ladka)$/.test(s)) return 'male';
  if (/^(f|female|girl|g|ladki)$/.test(s)) return 'female';
  return null;
}
// The first Indian mobile in the cell, as 10 digits.
export function readPhone(v) {
  for (const part of v.split(/[/,;&]|\bor\b/)) {
    const d = part.replace(/\D/g, '');
    const ten = d.length === 12 && d.startsWith('91') ? d.slice(2) : d.length === 11 && d.startsWith('0') ? d.slice(1) : d;
    if (/^[6-9]\d{9}$/.test(ten)) return ten;
  }
  return null;
}
function dateParts(v) {
  const s = v.trim().replace(/(\d)(st|nd|rd|th)\b/i, '$1');
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return { y: +m[1], m: +m[2], d: +m[3] };
  m = s.match(/^(\d{1,2})[-/. ]+([a-z]{3,9})[-/., ]+(\d{4}|\d{2})$/i);
  if (m && MONTHS[m[2].slice(0, 3).toLowerCase()]) return { d: +m[1], m: MONTHS[m[2].slice(0, 3).toLowerCase()], y: +m[3] };
  m = s.match(/^([a-z]{3,9})[-/. ]+(\d{1,2})[-/., ]+(\d{4}|\d{2})$/i);
  if (m && MONTHS[m[1].slice(0, 3).toLowerCase()]) return { d: +m[2], m: MONTHS[m[1].slice(0, 3).toLowerCase()], y: +m[3] };
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/);
  return m ? { a: +m[1], b: +m[2], y: +m[3] } : null;
}
// Day first, as written in India, unless the list itself shows it is month first.
export function readDate(v, monthFirst, today) {
  const p = dateParts(v);
  if (!p) return null;
  const [d, m] = p.a === undefined ? [p.d, p.m] : monthFirst ? [p.b, p.a] : [p.a, p.b];
  const y = p.y > 99 ? p.y : p.y + (p.y <= Number(today.slice(2, 4)) ? 2000 : 1900);
  const t = new Date(Date.UTC(y, m - 1, d));
  const iso = `${y}-${pad(m)}-${pad(d)}`;
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d && iso <= today && iso >= '1940-01-01' ? iso : null;
}

function cells(line, sep) {
  if (!sep) return [line.trim()];
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"' && (q || !cur.trim())) { if (q && line[i + 1] === '"') { cur += '"'; i += 1; } else q = !q; } else if (ch === sep && !q) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

function headerOf(cell) {
  const s = cell.toLowerCase().replace(/[^a-z]+/g, ' ').trim();
  const phone = /\b(mobile|mob|phone|contact|number|no|cell|whatsapp)\b/.test(s);
  if (/\b(father|fathers|papa|dad|pita)\b/.test(s)) return /\bname\b/.test(s) && !phone ? 'skip' : 'father';
  if (/\b(mother|mothers|mummy|mom|mata)\b/.test(s)) return /\bname\b/.test(s) && !phone ? 'skip' : 'mother';
  if (/\b(school|institute|college)\b/.test(s)) return 'school';
  if (/\b(gender|sex)\b/.test(s)) return 'gender';
  if (/\b(birth|birthdate|birthday|dob|b day|bday|d o b)\b/.test(s)) return 'birth';
  if (/^(first|middle|last) name$|^surname$|^(student|students|child|player|full|kid)?s? ?names?$|^name of( the)? (student|child|player)$|^(student|player)$/.test(s)) return 'name';
  if (/^(sr|s|sl|serial|roll)( no| number)?$|^no$/.test(s)) return 'skip';
  if (phone) return 'phone';
  return null;
}

// today: YYYY-MM-DD. existing: names already in the coach's list.
// Returns [{ full_name, gender, birth_date, school, father_phone, mother_phone, notes: [], skip: '' }]
export function parseStudents(text, { today, existing = [] }) {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim());
  if (!lines.length) return [];
  const sep = lines.some((l) => l.includes('\t')) ? '\t' : [',', ';', '|'].find((c) => lines.filter((l) => l.includes(c)).length > lines.length / 2) || null;
  let grid = lines.map((l) => cells(l, sep)).filter((r) => r.some(Boolean));
  const heads = grid[0].map(headerOf);
  const named = heads.includes('name') && !grid[0].some((c) => readPhone(c));
  if (named) grid = grid.slice(1);
  const dates = grid.flat().map(dateParts).filter((p) => p && p.a !== undefined);
  const monthFirst = dates.some((p) => p.b > 12) && !dates.some((p) => p.a > 12);
  const key = (n) => n.normalize('NFC').toLowerCase().replace(/\s+/g, ' ');
  const have = new Set(existing.map(key)); const seen = new Set();

  return grid.map((row) => {
    const r = { full_name: '', gender: null, birth_date: null, school: null, father_phone: null, mother_phone: null, notes: [], skip: '' };
    const names = [];
    const setPhone = (k, v) => { const p = readPhone(v); if (p) r[k] = p; else r.notes.push(`Mobile “${v.slice(0, 20)}” could not be read`); };
    const setDate = (v) => { r.birth_date = readDate(v, monthFirst, today); if (!r.birth_date) r.notes.push(`Birth date “${v.slice(0, 20)}” could not be read`); };
    row.forEach((v, i) => {
      if (!v || /^(-|—|na|n\/a|nil)$/i.test(v)) return;
      if (named) {
        const h = heads[i];
        if (h === 'name') names.push(v);
        else if (h === 'gender') { r.gender = readGender(v); if (!r.gender) r.notes.push(`Gender “${v.slice(0, 20)}” could not be read`); } else if (h === 'birth') setDate(v);
        else if (h === 'school') r.school = v;
        else if (h === 'father' || h === 'phone') { if (h === 'father' || !r.father_phone) setPhone('father_phone', v); } else if (h === 'mother') setPhone('mother_phone', v);
        return;
      }
      // No heading row: tell each cell by what it looks like.
      if (!r.gender && names.length && readGender(v)) r.gender = readGender(v);
      else if (dateParts(v)) setDate(v);
      else if (/^[+\d][\d\s()/,-]{6,}$/.test(v)) setPhone(r.father_phone ? 'mother_phone' : 'father_phone', v);
      else if (/^\d{1,4}[.)]?$/.test(v)) { /* serial number */ } else if (!names.length) names.push(v);
      else if (!r.school) r.school = v;
      else r.notes.push(`“${v.slice(0, 20)}” was not used`);
    });
    // "1. Name", "2) Name", "- Name", "• Name"
    r.full_name = names.join(' ').replace(/^\s*(?:\(?\d{1,4}\s*[.):-]\s*|\d{1,4}\s+|[-–—•*✓]\s*)/, '').replace(/[*_]+/g, '').replace(/\s+/g, ' ').trim();
    if (!sep) { // "Name (M)", "Name - girl"
      const m = r.full_name.match(/^(.*?)\s*(?:\(\s*([A-Za-z]+)\s*\)|[-–:]\s*([A-Za-z]+))$/);
      if (m && readGender(m[2] || m[3])) { r.gender = readGender(m[2] || m[3]); r.full_name = m[1].trim(); }
    }
    const k = key(r.full_name);
    if (r.full_name.length < 2 || !/\p{L}/u.test(r.full_name)) r.skip = 'No name found';
    else if (r.full_name.length > 80 || !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .'’()/-]*$/u.test(r.full_name)) r.skip = 'This does not look like a name';
    else if (have.has(k)) r.skip = 'Already in the list';
    else if (seen.has(k)) r.skip = 'Written twice';
    if (r.school) {
      r.school = r.school.replace(/\s+/g, ' ');
      if (r.school.length < 2 || r.school.length > 120 || !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,&'’()/-]*$/u.test(r.school)) { r.notes.push(`School “${r.school.slice(0, 20)}” could not be used`); r.school = null; }
    }
    seen.add(k);
    return r;
  });
}
