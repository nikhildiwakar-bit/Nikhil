import { api, qs } from '../api.js';
import { html, $, stat, barChart, pctBars, applyWidths, fmtDate, fmtDateTime, fmtPct, emptyState } from '../ui.js';

const ACTION_LABEL = {
  check_in: 'checked in', check_out: 'checked out', correct: 'corrected attendance', apply: 'applied for leave',
  approve: 'approved leave', reject: 'rejected leave', cancel: 'cancelled leave',
  check_in_refused: 'check-in refused', check_out_refused: 'check-out refused',
};

export async function render(el, c) {
  const locationId = c.query.location_id || '';
  const [d, locations] = await Promise.all([api.get(`/dashboard${qs({ location_id: locationId })}`), api.get('/locations')]);
  const k = d.kpis;
  const day = (extra) => `#/attendance${qs({ date: d.today, location_id: locationId, ...extra })}`;
  el.innerHTML = String(html`
    <div class="page-head">
      <label class="filter"><span class="sr-only">Location</span><select data-loc aria-label="Location">
        <option value="">All locations</option>${locations.filter((l) => l.active).map((l) => html`<option value="${l.id}" ${String(l.id) === locationId ? 'selected' : ''}>${l.name}</option>`)}</select></label>
      ${locations.length ? '' : html`<p class="notice">No office locations yet. ${c.can('locations.manage') ? html`<a href="#/locations">Add your first location</a> so employees can check in from their phones.` : 'Ask a Super Admin to add one.'}</p>`}
    </div>
    ${d.is_working_day ? '' : html`<p class="notice">Today (${fmtDate(d.today)}) is not a working day, so absences are not counted.</p>`}
    <div class="stats">
      ${stat({ label: 'Total employees', value: k.total_employees, hint: 'Active and on notice', href: `#/employees${qs({ location_id: locationId })}` })}
      ${stat({ label: 'Present today', value: k.present, hint: `${k.checked_in_now} checked in now`, tone: 'green', href: day({ status: 'present' }) })}
      ${stat({ label: 'Absent today', value: k.absent, hint: 'Includes not yet checked in', tone: 'red', href: day({ status: 'absent' }) })}
      ${stat({ label: 'Late arrivals', value: k.late, hint: 'After grace period', tone: 'amber', href: day({ late: 1 }) })}
      ${stat({ label: 'On leave', value: k.on_leave, tone: 'blue', href: day({ status: 'on_leave' }) })}
      ${stat({ label: 'On event duty', value: k.on_event, tone: 'indigo', hint: 'Away at a tournament or camp', href: day({ status: 'on_event' }) })}
      ${stat({ label: 'Attendance today', value: fmtPct(k.attendance_pct), hint: `This month: ${fmtPct(k.month_attendance_pct)}`, tone: 'indigo', href: `#/reports${qs({ type: 'monthly', location_id: locationId })}` })}
      ${stat({ label: 'Refused check-ins', value: d.refused_24h, hint: 'Outside location or poor GPS, last 24 h', tone: d.refused_24h ? 'red' : '', href: '#/audit?q=refused' })}
    </div>
    <div class="grid-dash">
      <section class="card card--span2"><header class="card__head"><h2 class="card__title">Daily attendance · last 14 days</h2><a class="link" href="#/reports?type=daily">Daily report</a></header>
        ${barChart({ ariaLabel: 'Daily attendance over the last 14 days', data: d.trend.map((t) => ({ ...t, label: fmtDate(t.date), short: t.date.slice(8, 10) })),
          series: [{ key: 'present', label: 'Present', color: 'green' }, { key: 'half_day', label: 'Half day', color: 'amber' }, { key: 'on_leave', label: 'On leave', color: 'blue' }, { key: 'absent', label: 'Absent', color: 'red' }] })}
      </section>
      <section class="card"><header class="card__head"><h2 class="card__title">Today by location</h2><a class="link" href="#/reports?type=location">Report</a></header>
        ${d.locations.length ? html`<ul class="loc-list">${d.locations.map((l) => html`<li><span><strong>${l.name}</strong><br><span class="muted small">${l.present} of ${l.total} in · ${l.absent} absent · ${l.on_leave} on leave</span></span><span class="loc-list__pct">${fmtPct(l.attendance_pct)}</span></li>`)}</ul>` : emptyState('No employees yet')}
      </section>
      <section class="card card--span2"><header class="card__head"><h2 class="card__title">Recent activity</h2>${c.can('audit.view') ? html`<a class="link" href="#/audit">Audit log</a>` : ''}</header>
        ${d.recent.length ? html`<ul class="activity">${d.recent.map((a) => html`<li><span class="activity__dot activity__dot--${a.action}" aria-hidden="true"></span>
          <span><strong>${a.full_name || a.user_name}</strong> ${a.full_name && a.user_name !== a.full_name ? html`<span class="muted">(by ${a.user_name})</span> ` : ''}${ACTION_LABEL[a.action] || a.action}${a.reason ? html` — <em>${a.reason}</em>` : ''}</span>
          <time class="muted small">${fmtDateTime(a.at)}</time></li>`)}</ul>` : emptyState('No activity yet', 'Check-ins, corrections and leave decisions appear here.')}
      </section>
      <section class="card"><header class="card__head"><h2 class="card__title">Today by department</h2></header>
        ${pctBars(d.departments.map((x) => ({ label: `${x.name} (${x.present} in)`, value: x.attendance_pct })))}
        <hr class="sep"><a class="bigcount" href="#/leave/requests?status=pending"><span>${k.pending_leave}</span> pending leave ${k.pending_leave === 1 ? 'request' : 'requests'}</a>
      </section>
    </div>`);
  applyWidths(el);
  $('[data-loc]', el).addEventListener('change', (e) => c.navigate(`/dashboard${qs({ location_id: e.target.value })}`));
}
