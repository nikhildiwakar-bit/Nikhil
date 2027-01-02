// Money, hours and the day-by-day lines, shared by the admin website and the phone app.
import { html, fmtDate, fmtTime, fmtMinutes } from '/js/ui.js';
import { copyRows } from '/js/students.js';

const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const rupees = (p) => (p == null ? '—' : `₹${inr.format(p / 100)}`);
export const KIND = { regular: 'Regular', external: 'External', extra: 'Extra session' };
export const lineTime = (l) => `${fmtTime(l.check_in_at)} ${l.no_checkout ? '· no check-out' : `to ${l.open ? 'now' : fmtTime(l.check_out_at)}`}`;
export const lineTags = (l) => html`${l.kind !== 'regular' ? html` <span class="tag">${KIND[l.kind]}</span>` : ''}${!l.open && l.status === 'half_day' ? html` <span class="tag tag--amber">Half day</span>` : ''}${l.corrected ? html` <span class="tag">corrected</span>` : ''}`;

const hours = (m) => (m / 60).toFixed(2); const money = (p) => (p == null ? '' : (p / 100).toFixed(2));
export const copyPay = (coaches) => copyRows([
  ['Coach', 'Rate per hour', 'Regular hours', 'External hours', 'Extra hours', 'Total hours', 'Pay'],
  ...coaches.map((c) => [c.full_name, money(c.rate_paise), hours(c.regular_minutes), hours(c.external_minutes), hours(c.extra_minutes), hours(c.minutes), money(c.amount_paise)]),
  ...(coaches.length > 1 ? [['Total', '', ...['regular_minutes', 'external_minutes', 'extra_minutes', 'minutes'].map((k) => hours(coaches.reduce((n, c) => n + c[k], 0))), money(coaches.reduce((n, c) => n + c.amount_paise, 0))]] : []),
  [], ['Coach', 'Date', 'Type', 'Place', 'Check-in', 'Check-out', 'Minutes', 'Rate per hour', 'Pay'],
  ...coaches.flatMap((c) => c.lines.map((l) => [c.full_name, fmtDate(l.date), KIND[l.kind], l.place, fmtTime(l.check_in_at), l.open ? 'Not checked out' : fmtTime(l.check_out_at), l.minutes, money(l.rate_paise), money(l.amount_paise)])),
]);
export { fmtMinutes };
