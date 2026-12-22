// Month grid shared by the admin website (names in the boxes) and the phone app (dots).
import { html, fmtDate } from './ui.js';

export const TYPES = { event: 'Events', leave: 'Leave', birthday: 'Birthdays', post: 'Social posts' };
export const shiftMonth = (ym, n) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);
export const validMonth = (v, fallback) => (/^20\d{2}-(0[1-9]|1[0-2])$/.test(v || '') ? v : fallback);
export const on = (items, day) => items.filter((i) => i.from <= day && i.to >= day);
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// status: { 'YYYY-MM-DD': 'present' … } colours the day (phone only).
export function monthGrid({ month, today, items, selected, status = {} }) {
  const y = Number(month.slice(0, 4)); const m = Number(month.slice(5, 7));
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7; // weeks start on Monday
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const days = Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  return html`<div class="cal"><div class="cal__head" aria-hidden="true">${DAYS.map((d) => html`<span>${d}</span>`)}</div>
    <div class="cal__grid">${Array.from({ length: lead }, () => html`<span class="cal__pad"></span>`)}${days.map((d) => { const l = on(items, d); const more = l.length - 3; return html`
      <button type="button" class="cal__day ${d === today ? 'is-today' : ''} ${status[d] ? `is-${status[d]}` : ''}" data-day="${d}" aria-pressed="${d === selected}" aria-label="${fmtDate(d)}${l.length ? `, ${l.length} item${l.length === 1 ? '' : 's'}` : ''}">
        <span class="cal__n">${Number(d.slice(8))}</span><span class="cal__items" aria-hidden="true">${l.slice(0, more === 1 ? 4 : 3).map((i) => html`<span class="cal__item cal--${i.type}">${i.title}</span>`)}${more > 1 ? html`<span class="cal__more">+${more} more</span>` : ''}</span></button>`; })}</div></div>`;
}
export const legend = (types) => html`<p class="cal-legend">${types.map((t) => html`<span><i class="cal--${t}"></i>${TYPES[t]}</span>`)}</p>`;
