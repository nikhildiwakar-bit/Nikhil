// Phone app: the coach's own month. Attendance colours the days; events, leave and students' birthdays are dots.
import { api, qs } from '/js/api.js';
import { html, $, badge, fmtDate, fmtMonth, fmtTime, todayOrg } from '/js/ui.js';
import { monthGrid, legend, shiftMonth, validMonth, on } from '/js/calendar.js';

export async function pageCalendar(el, q, me) {
  const today = todayOrg();
  const month = validMonth(q.month, today.slice(0, 7));
  const end = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const [{ items }, att] = await Promise.all([api.get(`/calendar${qs({ month })}`),
    month <= today.slice(0, 7) ? api.get(`/attendance${qs({ from: `${month}-01`, to: end, employee_id: me })}`).then((r) => r.rows) : []]);
  // Today counts as absent only once the day is over.
  const rows = att.filter((r) => !(r.date === today && r.status === 'absent'));
  const status = Object.fromEntries(rows.map((r) => [r.date, r.status]));
  let selected = today.startsWith(month) ? today : `${month}-01`;
  el.innerHTML = String(html`<header class="m-head"><h1>Calendar</h1><nav class="m-month" aria-label="Month"><a class="btn btn--sm" href="#calendar?month=${shiftMonth(month, -1)}" aria-label="Previous month">‹</a><strong>${fmtMonth(month)}</strong><a class="btn btn--sm" href="#calendar?month=${shiftMonth(month, 1)}" aria-label="Next month">›</a></nav></header>
    <section class="t-block cal-dots"><div data-grid></div>${legend(['event', 'leave', 'birthday'])}</section>
    <section class="t-block" aria-live="polite" data-side></section>
    <a class="btn btn--block" href="#history?month=${month <= today.slice(0, 7) ? month : today.slice(0, 7)}">Attendance history</a>`);
  const draw = () => {
    $('[data-grid]', el).innerHTML = String(monthGrid({ month, today, items, selected, status }));
    const list = on(items, selected); const r = rows.find((x) => x.date === selected);
    $('[data-side]', el).innerHTML = String(html`<h2>${selected === today ? 'Today' : fmtDate(selected)}</h2>
      ${r ? html`<p class="cal-att">${badge(r.status)}${r.check_in_at ? html` <span>${fmtTime(r.check_in_at)} to ${r.open ? 'now' : fmtTime(r.check_out_at)}</span>` : ''}</p>` : ''}
      ${list.length ? html`<ul class="cal-list">${list.map((i) => html`<li class="cal--${i.type}"><strong>${i.title}</strong><span class="muted small">${i.detail}${i.to !== i.from ? html`<br>${fmtDate(i.from)} to ${fmtDate(i.to)}` : ''}</span></li>`)}</ul>` : r ? '' : html`<p class="muted">Nothing on this day.</p>`}`);
  };
  draw();
  el.addEventListener('click', (e) => { const d = e.target.closest('[data-day]'); if (d) { selected = d.dataset.day; draw(); $(`[data-day="${selected}"]`, el).focus(); } });
}
