// Phone app: the coach's own month. Attendance colours the days; events and students' birthdays are dots.
import { api, qs } from '/js/api.js';
import { html, $, badge, fmtDate, fmtMinutes, fmtMonth, fmtPct, fmtTime, todayOrg } from '/js/ui.js';
import { monthGrid, legend, shiftMonth, validMonth, on } from '/js/calendar.js';

export async function pageCalendar(el, q, me) {
  const today = todayOrg();
  const month = validMonth(q.month, today.slice(0, 7));
  const end = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const [{ items }, att] = await Promise.all([api.get(`/calendar${qs({ month })}`),
    month <= today.slice(0, 7) ? api.get(`/attendance${qs({ from: `${month}-01`, to: end, employee_id: me })}`).then((r) => r.rows) : []]);
  // Today counts as absent only once the day is over.
  const rows = att.filter((r) => r.status !== 'waiting');
  const status = Object.fromEntries(rows.map((r) => [r.date, r.status]));
  const count = (s) => rows.filter((r) => r.status === s).length; const came = count('present') + count('on_event'); const base = came + count('half_day') + count('absent'); // event duty counts as present
  const pct = base ? Math.round(((came + count('half_day') / 2) / base) * 1000) / 10 : null;
  let selected = today.startsWith(month) ? today : `${month}-01`;
  el.innerHTML = String(html`<header class="m-head"><h1>Calendar</h1><nav class="m-month" aria-label="Month"><a class="btn btn--sm" href="#calendar?month=${shiftMonth(month, -1)}" aria-label="Previous month">‹</a><strong>${fmtMonth(month)}</strong><a class="btn btn--sm" href="#calendar?month=${shiftMonth(month, 1)}" aria-label="Next month">›</a></nav></header>
    <section class="t-block cal-dots"><div data-grid></div>${legend(['event', 'birthday'])}</section>
    <section class="t-block" aria-live="polite" data-side></section>
    ${rows.length ? html`<section class="m-card m-summary"><div><span class="m-big">${fmtPct(pct)}</span><span class="muted small">attendance</span></div><div><span class="m-big">${fmtMinutes(rows.reduce((n, r) => n + r.worked_minutes, 0))}</span><span class="muted small">worked</span></div></section>
      <p class="muted small">${[[came, 'present'], [count('half_day'), 'half'], [count('absent'), 'absent'], [rows.filter((r) => r.late_minutes > 0).length, 'late']].map(([n, l]) => `${n} ${l}`).join(' · ')}</p>` : ''}`);
  const draw = () => {
    $('[data-grid]', el).innerHTML = String(monthGrid({ month, today, items, selected, status }));
    const list = on(items, selected); const r = rows.find((x) => x.date === selected);
    $('[data-side]', el).innerHTML = String(html`<h2>${selected === today ? 'Today' : fmtDate(selected)}</h2>
      ${r ? html`<p class="cal-att">${badge(r.status)}${r.check_in_at ? html` <span>${fmtTime(r.check_in_at)} ${r.no_checkout && !r.check_out_at ? '· no check-out' : `to ${r.open ? 'now' : fmtTime(r.check_out_at)}`} · ${fmtMinutes(r.worked_minutes)}</span>` : ''}${r.late_minutes ? html` <span class="tag tag--amber">${fmtMinutes(r.late_minutes)} late</span>` : ''}${r.corrected ? html` <span class="tag">corrected by admin</span>` : ''}</p>
        ${(r.sessions || []).length > 1 ? r.sessions.filter((x) => x.state !== 'next' && x.state !== 'now').map((x) => html`<p class="small ${x.state === 'missed' ? 'text-red' : 'muted'}">${x.location_name || 'Extra session'}: ${x.state === 'missed' ? `missed ${x.start_time} to ${x.end_time}` : `${fmtTime(x.check_in_at)}${x.no_checkout ? ', no check-out' : ` to ${x.check_out_at ? fmtTime(x.check_out_at) : 'now'}`}`}</p>`) : r.check_in_location_name ? html`<p class="muted small">${r.check_in_location_name}</p>` : ''}` : ''}
      ${list.length ? html`<ul class="cal-list">${list.map((i) => html`<li class="cal--${i.type}"><strong>${i.title}</strong><span class="muted small">${i.detail}${i.to !== i.from ? html`<br>${fmtDate(i.from)} to ${fmtDate(i.to)}` : ''}</span></li>`)}</ul>` : r ? '' : html`<p class="muted">Nothing on this day.</p>`}`);
  };
  draw();
  el.addEventListener('click', (e) => { const d = e.target.closest('[data-day]'); if (d) { selected = d.dataset.day; draw(); $(`[data-day="${selected}"]`, el).focus(); } });
}
