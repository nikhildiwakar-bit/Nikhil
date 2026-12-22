import { api, qs } from '../api.js';
import { html, $, $$, fmtDate, fmtMonth, toast, todayOrg } from '../ui.js';
import { monthGrid, shiftMonth, validMonth, on, TYPES } from '../calendar.js';
import { eventForm } from './events.js';

const LINK = { event: () => '#/events', leave: () => '#/leave/requests', birthday: (i) => `#/students?coach=${i.coach_id}`, post: () => '#/social' };

export async function render(el, c) {
  const month = validMonth(c.query.month, todayOrg().slice(0, 7));
  const load = () => api.get(`/calendar${qs({ scope: 'all', month })}`);
  let data = await load();
  const { today } = data;
  let selected = today.startsWith(month) ? today : `${month}-01`; let type = '';
  const canAdd = c.can('events.manage');
  const types = [['event', 'events.manage'], ['leave', 'leave.approve'], ['birthday', 'students.manage'], ['post', 'social.manage']].filter(([, p]) => c.can(p)).map(([t]) => t);
  el.innerHTML = String(html`<div class="page-head"><nav class="cal-nav" aria-label="Month"><a class="btn" href="#/calendar?month=${shiftMonth(month, -1)}" aria-label="Previous month">‹</a><h2>${fmtMonth(month)}</h2><a class="btn" href="#/calendar?month=${shiftMonth(month, 1)}" aria-label="Next month">›</a>${today.startsWith(month) ? '' : html`<a class="btn btn--ghost" href="#/calendar">Today</a>`}</nav>
    ${canAdd ? html`<div class="page-actions"><button class="btn btn--primary" type="button" data-add>Add event</button></div>` : ''}</div>
    <div class="cal-filter" role="group" aria-label="Show" data-types></div>
    <div class="cal-page"><section class="card" data-grid></section><section class="card cal-side" aria-live="polite" data-side></section></div>`);
  const draw = () => {
    const items = data.items.filter((i) => !type || i.type === type);
    $('[data-types]', el).innerHTML = String(html`${['', ...types].map((t) => html`<button type="button" class="btn btn--sm" data-type="${t}" aria-pressed="${t === type}">${t ? html`<i class="cal--${t}"></i>${TYPES[t]}` : 'All'} ${data.items.filter((i) => !t || i.type === t).length}</button>`)}`);
    $('[data-grid]', el).innerHTML = String(monthGrid({ month, today, items, selected }));
    const list = on(items, selected);
    $('[data-side]', el).innerHTML = String(html`<h2>${fmtDate(selected)}</h2>${list.length ? html`<ul class="cal-list">${list.map((i) => html`<li class="cal--${i.type}"><a href="${LINK[i.type](i)}"><strong>${i.title}</strong></a><span class="muted small">${i.detail}${i.to !== i.from ? html`<br>${fmtDate(i.from)} to ${fmtDate(i.to)}` : ''}</span></li>`)}</ul>` : html`<p class="muted">Nothing on this day.</p>`}
      ${canAdd ? html`<button class="btn btn--sm" type="button" data-add>Add event on this day</button>` : ''}`);
  };
  draw();
  el.addEventListener('click', async (e) => {
    const d = e.target.closest('[data-day]'); const t = e.target.closest('[data-type]');
    if (d) { selected = d.dataset.day; draw(); $(`[data-day="${selected}"]`, el).focus(); if (window.innerWidth < 860) $('[data-side]', el).scrollIntoView({ block: 'nearest' }); }
    if (t) { type = t.dataset.type; draw(); $$('[data-type]', el).find((b) => b.dataset.type === type).focus(); }
    if (e.target.closest('[data-add]')) {
      try { const coaches = (await api.get('/employees')).filter((x) => x.status !== 'inactive'); eventForm(null, coaches, async () => { data = await load(); draw(); }, selected); } catch (err) { toast(err.message, 'error'); }
    }
  });
}
