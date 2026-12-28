import { api, qs } from '../api.js';
import { html, $, avatar, badge, fmtDate, fmtTime, fmtMinutes, fmtPct, stat, dataTable, STATUS_LABEL, todayOrg } from '../ui.js';
import { employeeForm } from './employees.js';
import { DAYS } from '../parse-timetable.js';

// (present + 0.5 × half day) / (present + half day + absent), the same formula as the server.
function summaryOf(rows) {
  const s = { present: 0, half_day: 0, absent: 0, on_leave: 0, on_event: 0, late: 0, worked: 0 };
  for (const r of rows) { if (s[r.status] !== undefined) s[r.status] += 1; if (r.late_minutes > 0) s.late += 1; s.worked += r.worked_minutes; }
  const base = s.present + s.half_day + s.absent;
  s.pct = (base + s.on_event) ? Math.round(((s.present + s.on_event + s.half_day * 0.5) / (base + s.on_event)) * 1000) / 10 : null; // event duty counts as present
  return s;
}

export async function render(el, c) {
  const id = Number(c.params.id);
  const e = await api.get(`/employees/${id}`);
  const today = todayOrg();
  const from = `${today.slice(0, 7)}-01`;
  const canAtt = c.can('attendance.view_all') || c.me.user.employee?.id === id;
  const att = canAtt ? await api.get(`/attendance${qs({ from: e.joining_date > from ? e.joining_date : from, to: today, employee_id: id })}`) : null;
  const balances = c.can('leave.approve', 'employees.view') ? await api.get(`/leave/balance/${id}`) : null;
  const s = att ? summaryOf(att.rows) : null;
  el.innerHTML = String(html`
    <p><a href="#/employees" class="link">← All coaches</a></p>
    <section class="card profile">
      ${avatar(e, 'profile__avatar')}
      <div class="profile__main"><h2>${e.full_name} ${badge(e.status)}</h2><p class="muted">${e.designation} · ${e.department_name || 'No department'}</p></div>
      ${c.can('pay.manage') ? html`<a class="btn btn--primary" href="#/coach-reports/${id}">Full report</a>` : ''}
      ${c.can('students.manage') ? html`<a class="btn" href="#/students?coach=${id}">Students</a>` : ''}
      ${c.can('employees.manage') ? html`<button class="btn" data-edit>Edit</button>` : ''}
      <dl class="deflist">
        <div><dt>Coach ID</dt><dd class="mono">${e.code}</dd></div>
        <div><dt>Email</dt><dd>${e.email}</dd></div>
        <div><dt>Contact number</dt><dd>${e.phone}</dd></div>
        <div><dt>Joining date</dt><dd>${fmtDate(e.joining_date)}</dd></div>
        <div><dt>Shift</dt><dd>${e.has_timetable ? html`<a href="#/timetable">Follows the timetable</a>` : e.shift_name || 'Organization default'}</dd></div>
        <div><dt>Work location${e.location_names.length > 1 ? 's' : ''}</dt><dd>${e.location_names.length ? e.location_names.map((n) => html`<span class="ground">${n}</span>`) : 'Any location'}</dd></div>
        <div><dt>Login</dt><dd>${e.username ? html`<span class="mono">${e.username}</span> ${e.user_active ? '' : badge('inactive', 'Disabled')}` : 'None'}</dd></div>
      </dl>
    </section>
    ${e.week.length ? html`<h2 class="section-title">Timetable</h2><section class="card"><ul class="tt-slots">${e.week.map((x) => html`<li><b>${DAYS[x.weekday - 1]}</b><span>${x.start_time} to ${x.end_time}</span><a href="https://www.google.com/maps?q=${x.latitude},${x.longitude}" target="_blank" rel="noopener">${x.location_name}</a></li>`)}</ul></section>` : ''}
    ${s ? html`<h2 class="section-title">This month</h2><div class="stats">
      ${stat({ label: 'Present', value: s.present, tone: 'green' })}${stat({ label: 'Half days', value: s.half_day, tone: 'amber' })}
      ${stat({ label: 'Absent', value: s.absent, tone: 'red' })}${stat({ label: 'Late', value: s.late, tone: 'amber' })}
      ${stat({ label: 'On leave', value: s.on_leave, tone: 'blue' })}${stat({ label: 'On event', value: s.on_event, tone: 'indigo' })}${stat({ label: 'Attendance', value: fmtPct(s.pct), hint: `${fmtMinutes(s.worked)} worked`, tone: 'indigo' })}</div>` : ''}
    ${balances ? html`<h2 class="section-title">Leave balance ${today.slice(0, 4)}</h2><div class="stats">${balances.map((b) => stat({ label: b.name, value: b.paid ? b.available : '—', hint: b.paid ? `${b.used} used · ${b.pending} pending of ${b.quota}` : `${b.used} day(s) taken · no limit` }))}</div>` : ''}
    ${att ? html`<h2 class="section-title">Attendance this month</h2><section class="card" data-table></section>` : ''}`);
  if (att) {
    dataTable($('[data-table]', el), {
      rows: att.rows, noun: 'day', initialSort: { key: 'date', dir: 'desc' },
      filters: [{ key: 'status', label: 'Status', options: ['present', 'half_day', 'absent', 'on_leave', 'on_event'].map((v) => ({ value: v, label: STATUS_LABEL[v] })) }],
      emptyTitle: 'No attendance yet this month',
      columns: [
        { key: 'date', label: 'Date', render: (r) => fmtDate(r.date) },
        { key: 'status', label: 'Status', render: (r) => html`${badge(r.status)}${r.corrected ? html` <span class="tag" title="Corrected by an admin">corrected</span>` : ''}` },
        { key: 'check_in_at', label: 'Check-in', render: (r) => fmtTime(r.check_in_at) },
        { key: 'check_out_at', label: 'Check-out', render: (r) => (r.open ? html`<span class="text-green">Checked in</span>` : fmtTime(r.check_out_at)) },
        { key: 'check_in_location_name', label: 'Checked in at', render: (r) => (r.check_in_location_name ? html`${r.check_in_location_name}${r.check_in_distance_m != null ? html`<br><span class="muted small">${r.check_in_distance_m} m away</span>` : ''}` : '—') },
        { key: 'late_minutes', label: 'Late', render: (r) => (r.late_minutes ? `${r.late_minutes} min` : '—') },
        { key: 'worked_minutes', label: 'Worked', render: (r) => fmtMinutes(r.worked_minutes) },
      ],
    });
  }
  $('[data-edit]', el)?.addEventListener('click', () => employeeForm(c, e, () => c.reload()));
}
