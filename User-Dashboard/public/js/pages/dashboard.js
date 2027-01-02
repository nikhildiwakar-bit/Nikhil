import { noticeRow, wireNotices } from './notifications.js';
import { api, qs } from '../api.js';
import { periodSelect } from '../coachreport.js';
import { rupees } from '../pay.js';
import { html, $, $$, avatar, stat, applyWidths, badge, fmtDate, fmtMinutes, fmtPct, emptyState, toast } from '../ui.js';

const PLATFORM = { instagram: 'Instagram', youtube: 'YouTube', facebook: 'Facebook', whatsapp: 'WhatsApp', x: 'X', linkedin: 'LinkedIn', other: 'Other' };
const MARK = { present: ['P', 'Present'], half_day: ['½', 'Half day'], absent: ['A', 'Absent'], on_event: ['E', 'At an event'], waiting: ['·', 'Not in yet'] };
const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const dayName = (iso, opts) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...opts }).format(new Date(`${iso}T00:00:00Z`));
const range = (a, b) => (a === b ? fmtDate(a) : `${fmtDate(a)} to ${fmtDate(b)}`);

const STATE = {
  in: (r) => html`<span class="badge badge--green">In since ${hhmm(r.in_min)}</span>`,
  done: (r) => html`<span class="badge badge--grey">${hhmm(r.in_min)} to ${hhmm(r.out_min)}</span>`,
  due: (r) => html`<span class="badge badge--grey">${(r.next_start ?? r.shift_start) == null ? 'Not in yet' : `Due ${hhmm(r.next_start ?? r.shift_start)}`}</span>`,
  missing: () => html`<span class="badge badge--red">Not in yet</span>`,
  cannot: (r) => html`<span class="badge badge--red">Cannot come</span><small class="muted">${r.absence}</small>`,
  absent: () => badge('absent'), on_event: () => badge('on_event', 'At event'),
  half_day: () => badge('half_day'), present: () => badge('present'),
  off: () => html`<span class="muted small">Day off</span>`,
};

// One sentence that answers "how are we doing right now?"
function summary(d) {
  if (!d.roster.length) return 'Add your coaches to start taking attendance.';
  if (!d.is_working_day) return 'No practice day today, so nobody is marked absent.';
  const n = (...s) => d.roster.filter((r) => s.includes(r.state));
  const names = (list) => (list.length <= 2 ? list.map((r) => r.full_name.split(' ')[0]).join(' and ') : `${list.length} coaches`);
  const parts = [`${d.kpis.present} of ${d.roster.length} coaches have checked in.`];
  const missing = n('missing'); const away = n('on_event'); const due = n('due');
  const cannot = n('cannot'); if (cannot.length) parts.push(`${names(cannot)} cannot come today.`);
  if (missing.length) parts.push(`${names(missing)} ${missing.length === 1 ? 'is' : 'are'} past start time and not in.`);
  if (away.length) parts.push(`${names(away)} ${away.length === 1 ? 'is' : 'are'} away at an event.`);
  if (due.length) parts.push(`${names(due)} still to start.`);
  return parts.join(' ');
}

// Each coach has their own timings, so each gets their own line: pale band = shift, solid band = time at the ground.
function board(d) {
  if (!d.roster.length) return emptyState('No coaches yet', 'Add them under All coaches.');
  const points = d.roster.flatMap((r) => [r.shift_start, r.shift_end, r.in_min, r.out_min]).filter((x) => x != null);
  const from = Math.max(0, Math.floor((Math.min(...points, 540) - 30) / 60) * 60);
  const to = Math.ceil((Math.max(...points, 1080) + 30) / 60) * 60;
  const pos = (m) => (Math.max(0, Math.min(1, (m - from) / (to - from))) * 100).toFixed(2);
  const step = to - from > 900 ? 240 : 180;
  const ticks = []; for (let t = Math.ceil(from / step) * step; t < to; t += step) if (t > from) ticks.push(t);
  const band = (cls, a, b) => (a == null || b == null || b < a ? '' : html`<i class="${cls}" data-left="${pos(a)}" data-w="${pos(b) - pos(a)}"></i>`);
  const now = d.now_min >= from && d.now_min <= to ? html`<i class="track__now" data-left="${pos(d.now_min)}"></i>` : '';
  return html`<div class="board">
    <div class="board__row board__row--head" aria-hidden="true"><span></span><span class="track track--scale">${ticks.map((t) => html`<b data-left="${pos(t)}">${hhmm(t)}</b>`)}</span><span></span></div>
    ${d.roster.map((r) => html`<div class="board__row">
      <div class="board__who">${avatar(r)}<div><a href="#/employees/${r.id}">${r.full_name}</a><small>${r.event_name || ((r.sessions ? r.sessions.map((s) => `${hhmm(s.start)} to ${hhmm(s.end)}`).join(', ') || 'No session today' : r.shift_start == null ? 'No shift set' : `${hhmm(r.shift_start)} to ${hhmm(r.shift_end)}`))}</small></div></div>
      <div class="track" aria-hidden="true">${r.sessions ? html`${r.sessions.map((s) => band('track__shift', s.start, s.end))}${r.visits.map((v) => band(v.late ? 'track__in track__in--late' : 'track__in', v.in, v.out ?? Math.max(d.now_min, v.in)))}` : band('track__shift', r.shift_start, r.shift_end)}${r.sessions?.length || r.visits?.length ? '' : band(r.late_minutes ? 'track__in track__in--late' : 'track__in', r.in_min, r.state === 'in' ? Math.max(d.now_min, r.in_min) : r.out_min)}${now}</div>
      <div class="board__state">${STATE[r.state](r)}${r.late_minutes ? html`<small class="text-amber">${fmtMinutes(r.late_minutes)} late</small>` : ''}</div></div>`)}
  </div>`;
}

// How many of the expected coaches came, one bar for each day. Tap a bar to open that day.
function graph(list, locationId) {
  if (!list.some((x) => x.came)) return emptyState('Nothing to show yet', 'The graph starts the day after the first check-in.');
  const every = Math.ceil(list.length / 8);
  return html`<div class="dgraph"><div class="dgraph__axis" aria-hidden="true"><span>100%</span><span>50%</span><span>0%</span></div>
    <ol class="dgraph__bars">${list.map((x, i) => html`<li><a href="#/attendance${qs({ from: x.date, to: x.date, location_id: locationId })}" aria-label="${fmtDate(x.date)}: ${x.came} of ${x.expected} came, ${fmtPct(x.pct)}"><i data-h="${x.pct ?? 0}"></i>
      <span class="dgraph__tip ${i < 3 ? 'is-first' : i > list.length - 4 ? 'is-last' : ''}" aria-hidden="true"><b>${fmtPct(x.pct)}</b>${fmtDate(x.date)}<br>${x.came} of ${x.expected} came</span></a><small aria-hidden="true">${(list.length - 1 - i) % every ? '' : `${x.date.slice(8)} ${dayName(x.date, { month: 'short' })}`}</small></li>`)}</ol></div>`;
}

function register(g) {
  if (!g.rows.length || !g.dates.length) return emptyState('Nothing to show yet');
  return html`<div class="table-wrap"><table class="register"><thead><tr><th scope="col">Coach</th>${g.dates.map((x) => html`<th scope="col"><span>${dayName(x, { weekday: 'narrow' })}</span>${x.slice(8)}</th>`)}</tr></thead>
    <tbody>${g.rows.map((r) => html`<tr><th scope="row"><a href="#/employees/${r.id}">${r.full_name}</a></th>${r.days.map((x, i) => {
      if (!x) return html`<td></td>`;
      const [letter, label] = MARK[x.status] || ['', x.status];
      const text = `${fmtDate(g.dates[i])}: ${label}${x.late ? ', late' : ''}`;
      return html`<td><span class="mark mark--${x.status} ${x.late ? 'mark--late' : ''}" title="${text}"><span aria-hidden="true">${letter}</span><span class="sr-only">${text}</span></span></td>`;
    })}</tr>`)}</tbody></table></div>
    <p class="register__key">${['present', 'half_day', 'absent', 'on_event'].map((k) => html`<span><span class="mark mark--${k}" aria-hidden="true">${MARK[k][0]}</span>${MARK[k][1]}</span>`)}<span><span class="mark mark--present mark--late" aria-hidden="true">P</span>Late</span></p>`;
}

function waiting(d, c, news) {
  const overdue = (d.posts || []).filter((p) => p.overdue).length;
  // A comment that is already in the notifications above is not repeated here.
  const comments = (d.new_comments || []).filter((id) => !news.rows.some((x) => x.kind === `observation-${id}`));
  const items = [
    c.can('audit.view') && d.refused_24h && [d.refused_24h, `refused ${d.refused_24h === 1 ? 'check-in' : 'check-ins'} in the last 24 hours`, '#/audit?q=refused'],
    overdue && [overdue, `${overdue === 1 ? 'post is' : 'posts are'} past the planned date`, '#/social?status=overdue'],
    d.event_todo?.overdue.length && [d.event_todo.overdue.length, `event${d.event_todo.overdue.length === 1 ? ' has' : 's have'} money past its deadline`, d.event_todo.overdue.length === 1 ? `#/events/${d.event_todo.overdue[0]}?show=returns` : '#/events?money=overdue'],
    d.event_todo?.approve.length && [d.event_todo.approve.length, `event${d.event_todo.approve.length === 1 ? ' waits' : 's wait'} for you to approve closing`, d.event_todo.approve.length === 1 ? `#/events/${d.event_todo.approve[0]}?show=close` : '#/events?state=late'],
    ...[['budget', 'needs its budget now', 'need their budgets now', 'budget'], ['checklist', 'starts soon with open checklist items', 'start soon with open checklist items', 'checklist'], ['confirm', 'is over: say if it took place', 'are over: say if they took place', 'close']].map(([k, a, b, show]) => { const l = d.event_todo?.[k] || []; return l.length && [l.length, `event${l.length === 1 ? ` ${a}` : `s ${b}`}`, l.length === 1 ? `#/events/${l[0]}?show=${show}` : k === 'confirm' ? '#/events?result=unsaid' : '#/events?phase=upcoming']; }),
    comments.length && [comments.length, `${comments.length === 1 ? 'observation has' : 'observations have'} a new comment from the coach`, `#/observations?id=${comments[0]}`],
    d.social_due && [0, 'social media updates this week', '#/social'],
  ].filter(Boolean);
  if (!items.length) return html`<p class="muted flat">Nothing is waiting for you.</p>`;
  return html`<ul class="todo">${items.map(([n, text, href]) => html`<li><a href="${href}"><b>${n}</b>${text}</a></li>`)}</ul>`;
}

const section = (title, body, link) => html`<section class="card"><header class="card__head"><h2 class="card__title">${title}</h2>${link || ''}</header>${body}</section>`;

export async function render(el, c) {
  const locationId = c.query.location_id || '';
  const report = c.can('pay.manage'); const getTeam = (period) => api.get(`/coach-reports${qs({ period })}`);
  const [news, d, locations, team] = await Promise.all([api.get('/notifications?state=new&limit=100'), api.get(`/dashboard${qs({ location_id: locationId })}`), api.get('/locations'), report ? getTeam(c.query.period) : null]);
  const k = d.kpis;
  const day = (extra) => `#/attendance${qs({ from: d.today, to: d.today, location_id: locationId, ...extra })}`;
  el.innerHTML = String(html`
    <header class="lead">
      <div><p class="lead__date">${dayName(d.today, { weekday: 'long' })}, ${fmtDate(d.today)}</p><h2>${summary(d)}</h2></div>
      ${locations.length > 1 ? html`<label class="filter"><span class="sr-only">Location</span><select data-loc aria-label="Location">
        <option value="">All locations</option>${locations.filter((l) => l.active).map((l) => html`<option value="${l.id}" ${String(l.id) === locationId ? 'selected' : ''}>${l.name}</option>`)}</select></label>` : ''}
    </header>
    ${locations.length ? '' : html`<p class="notice">No check-in location yet. ${c.can('locations.manage') ? html`<a href="#/locations">Add your ground</a> so coaches can check in from their phones.` : 'Ask a Super Admin to add one.'}</p>`}
    ${news.rows.length ? html`<section class="card card--news"><header class="card__head"><h2 class="card__title">New notifications</h2><a class="link" href="#/notifications">${news.unread > 3 ? `See all ${news.unread}` : 'All notifications'}</a></header><ul class="notice-list">${news.rows.slice(0, 3).map(noticeRow)}</ul></section>` : ''}
    <div class="stats">
      ${stat({ label: 'Checked in', value: k.present, hint: `${k.checked_in_now} at the ground now`, href: day({ status: 'came_in' }) })}
      ${stat({ label: 'Not in', value: k.absent, tone: k.absent ? 'red' : '', href: day({ status: 'not_in' }) })}
      ${stat({ label: 'Late', value: k.late, tone: k.late ? 'amber' : '', href: day({ late: 1 }) })}
      ${stat({ label: 'At events', value: k.on_event, href: day({ status: 'on_event' }) })}
      ${stat({ label: 'Attendance this month', value: fmtPct(k.month_attendance_pct), href: `#/reports${qs({ type: 'monthly', location_id: locationId })}` })}
    </div>
    ${report ? html`<section class="card" data-team></section>` : ''}
    <div class="dash">
      <div class="dash__main">
        ${section('Today', board(d), html`<a class="link" href="${day({})}">Open attendance</a>`)}
        ${section('Attendance, last 30 days', graph(d.graph, locationId))}
        ${section('Last two weeks', register(d.register), html`<a class="link" href="#/reports">Reports</a>`)}
      </div>
      <div class="dash__side">
        ${section('Waiting for you', waiting(d, c, news))}
        ${d.events ? section('Events', d.events.length ? html`<ul class="agenda">${d.events.map((e) => html`<li><time datetime="${e.start_date}"><b>${e.start_date.slice(8)}</b>${dayName(e.start_date, { month: 'short' })}</time>
          <div><a class="strong" href="#/events/${e.id}">${e.name}</a><small>${range(e.start_date, e.end_date)}${e.venue ? ` · ${e.venue}` : ''} · ${e.members} ${e.members === 1 ? 'coach' : 'coaches'}</small></div></li>`)}</ul>`
          : html`<p class="muted flat">No events coming up.</p>`, html`<a class="link" href="#/events">All events</a>`) : ''}
        ${d.posts ? section('Posts this week', d.posts.length ? html`<ul class="agenda">${d.posts.map((p) => html`<li><time datetime="${p.post_date}" class="${p.overdue ? 'is-late' : ''}"><b>${p.post_date.slice(8)}</b>${dayName(p.post_date, { month: 'short' })}</time>
          <div><strong>${p.title}</strong><small>${PLATFORM[p.platform]}${p.overdue ? ' · overdue' : ''}</small></div></li>`)}</ul>`
          : html`<p class="muted flat">Nothing planned for the next seven days.</p>`, html`<a class="link" href="#/social">Social media</a>`) : ''}
      </div>
    </div>`);
  wireNotices(el, () => c.reload(null, true));
  // Every coach for the chosen month or year: salary, days, children, tournaments, observations.
  const drawTeam = (t) => { const box = $('[data-team]', el); const n = (s) => t.coaches.reduce((k, x) => k + x.months.filter((m) => m.state === s).length, 0); const to = (o) => `#/coach-reports${qs({ period: t.period, ...o })}`;
    box.innerHTML = String(html`<header class="card__head team-head"><h2 class="card__title">Coaches, ${t.label}</h2><span class="ev-btns">${periodSelect(t)}<a class="link" href="${to({})}">Every coach</a></span></header>
      <ul class="team-sum"><li><a href="${to({ salary: 'processed', show: 'months' })}"><b>${n('processed')}</b> ${n('processed') === 1 ? 'salary' : 'salaries'} processed</a></li><li><a href="${to({ salary: 'pending', show: 'months' })}"><b class="${n('pending') ? 'text-amber' : ''}">${n('pending')}</b> pending${n('pending') ? `, ${rupees(t.coaches.reduce((k, x) => k + x.pending_paise, 0))}` : ''}</a></li>
        <li><a href="#/events?host=us"><b>${t.events.hosted}</b> tournament${t.events.hosted === 1 ? '' : 's'} hosted</a></li>${t.observers.map((o) => html`<li><a href="${to({ show: 'observers' })}"><b>${o.count}</b> observation${o.count === 1 ? '' : 's'} by ${o.name}</a></li>`)}</ul>`);
    $('[data-period]', box).addEventListener('change', async (e) => { e.target.disabled = true; try { drawTeam(await getTeam(e.target.value)); } catch (err) { toast(err.message, 'error'); e.target.disabled = false; } }); };
  if (team) drawTeam(team);
  applyWidths(el); $$('[data-h]', el).forEach((i) => { i.style.height = `${i.dataset.h}%`; });
  $('[data-loc]', el)?.addEventListener('change', (e) => c.navigate(`/dashboard${qs({ location_id: e.target.value })}`));
}
