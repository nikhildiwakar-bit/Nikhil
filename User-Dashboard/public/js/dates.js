// Dates are shown and typed as 29-Dec-2026 everywhere. The browser's own date box follows the computer's language
// (12/29/2026 on many), so it is only used for its calendar; the text beside it is ours.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const DATE_TYPES = { date: '29-Dec-2026', month: 'Dec-2026', 'datetime-local': '29-Dec-2026 09:00' };

// Stored value -> text
export function dateText(type, v) {
  if (!v) return '';
  const month = `${MONTHS[Number(v.slice(5, 7)) - 1]}-${v.slice(0, 4)}`;
  return type === 'month' ? month : `${v.slice(8, 10)}-${month}${type === 'datetime-local' ? ` ${v.slice(11, 16)}` : ''}`;
}
// Typed text -> stored value, or null when it is not a real date. Day always comes first: 5/3/2026 is 05-Mar-2026.
export function parseDate(type, text) {
  let s = text.trim(); let time = '';
  if (type === 'datetime-local') {
    const t = s.match(/^(.*\S)[\sT]+(\d{1,2}):(\d{2})$/); if (!t || Number(t[2]) > 23 || Number(t[3]) > 59) return null;
    s = t[1]; time = `T${t[2].padStart(2, '0')}:${t[3]}`;
  }
  if (type === 'month') s = `01-${s}`;
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); const own = s.match(/^(\d{1,2})[\s./-]+(\d{1,2}|[a-z]{3,9})[\s./,-]+(\d{4})$/i);
  const [d, m, y] = iso ? [iso[3], iso[2], iso[1]] : own ? own.slice(1) : [];
  if (!y) return null;
  const mo = /^\d/.test(m) ? Number(m) : MONTHS.findIndex((x) => x.toLowerCase() === m.slice(0, 3).toLowerCase()) + 1;
  const date = new Date(Date.UTC(Number(y), mo - 1, Number(d)));
  if (!mo || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== Number(d)) return null;
  const out = date.toISOString().slice(0, 10);
  return type === 'month' ? out.slice(0, 7) : out + time;
}

const nativeOf = (text) => text.parentElement.querySelector('.dt__cal');
const textOf = (native) => native.parentElement.querySelector('.dt__text');
function complain(text, message) {
  const box = text.closest('.field'); box.classList.toggle('is-invalid', !!message);
  if (message) { text.dataset.bad = '1'; text.setAttribute('aria-invalid', 'true'); } else { delete text.dataset.bad; text.removeAttribute('aria-invalid'); }
  const err = box.querySelector('.error'); if (err) err.textContent = message;
}
// Set a date from code.
export function setDate(native, value) { native.value = value; const t = textOf(native); t.value = dateText(native.type, value); complain(t, ''); }
function read(text) {
  const native = nativeOf(text); const { type, min, max } = native; const v = text.value.trim() ? parseDate(type, text.value) : '';
  if (v === null) return complain(text, `Type it like ${DATE_TYPES[type]}.`);
  if (v && min && v < min) return complain(text, `Not before ${dateText(type, min)}.`);
  if (v && max && v > max) return complain(text, `Not after ${dateText(type, max)}.`);
  complain(text, ''); text.value = dateText(type, v);
  if (native.value !== v) { native.value = v; native.dispatchEvent(new Event('change', { bubbles: true })); }
}
const open = (native) => { if (!native.disabled) try { native.showPicker(); } catch { native.focus(); } };

if (typeof document !== 'undefined') {
  // Capture: the stored value is right before any page listener looks at the form.
  document.addEventListener('change', (e) => {
    if (e.target.matches?.('.dt__text')) { e.stopPropagation(); read(e.target); }
    else if (e.target.matches?.('.dt__cal') && e.isTrusted) setDate(e.target, e.target.value);
  }, true);
  document.addEventListener('click', (e) => { if (e.target.matches?.('.dt__cal')) { e.preventDefault(); open(e.target); } });
  document.addEventListener('keydown', (e) => { if (e.target.matches?.('.dt__text') && e.key === 'ArrowDown') { e.preventDefault(); open(nativeOf(e.target)); } });
  // A date that could not be read never goes out as an empty one.
  document.addEventListener('submit', (e) => {
    e.target.querySelectorAll('.dt__text:not(:disabled)').forEach(read);
    const bad = e.target.querySelector('.dt__text[data-bad]:not(:disabled)');
    if (bad) { e.preventDefault(); e.stopPropagation(); bad.focus(); }
  }, true);
}
