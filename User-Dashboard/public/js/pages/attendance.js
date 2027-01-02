import { api, qs } from '../api.js';
import { setDate } from '../dates.js';
import { html, $, $$, avatar, badge, fmtDate, fmtTime, fmtDateTime, fmtMinutes, dataTable, modal, field, formValues, toast, toLocalInput, STATUS_LABEL, todayOrg, busy } from '../ui.js';

// Where the phone was, under the time it belongs to, with a map link to the exact point.
function where(r, k) {
  const [lat, lng, name, dist, acc] = ['lat', 'lng', 'location_name', 'distance_m', 'accuracy_m'].map((x) => r[`check_${k}_${x}`]);
  if (lat == null) return k === 'in' && r.check_in_at ? html`<div class="where muted small">${r.source === 'correction' ? 'Set by admin' : 'Place not recorded'}</div>` : '';
  return html`<div class="where small"><a href="https://www.google.com/maps?q=${lat},${lng}" target="_blank" rel="noopener" title="${acc != null ? `GPS accuracy ±${acc} m` : ''}">${name || 'Outside locations'}</a>${dist != null ? html` <span class="muted nowrap">${dist} m</span>` : ''}</div>`;
}

// Super Admin only. The day goes from the coach's phone too, and the coach is told.
function deleteDay(row, onSaved) {
  modal({ title: 'Delete this attendance?', submitLabel: 'Delete', busyLabel: 'Deleting…', danger: true,
    body: html`<p><strong>${row.full_name}, ${fmtDate(row.date)}.</strong> The times, selfies and session note are deleted, and the pay for this day goes. The coach gets a notification with your reason.</p>
      ${field({ name: 'reason', label: 'Reason', required: true, maxLength: 200, placeholder: 'Checked in by mistake' })}`,
    onSubmit: async (form) => { await api.del(`/attendance/day/${row.employee_id}/${row.date}`, formValues(form)); toast('Attendance deleted.'); await onSaved(); } });
}

function correctionDialog(row, onSaved) {
  const m = modal({
    title: `Correct attendance · ${row.full_name}`, submitLabel: 'Save correction', busyLabel: 'Saving…', wide: true,
    body: html`
      <p class="muted">${row.code} · ${fmtDate(row.date)} · currently ${badge(row.status)} ${row.check_in_at ? `${fmtTime(row.check_in_at)} – ${fmtTime(row.check_out_at)}` : ''}</p>
      ${field({ name: 'mode', label: 'Correction', type: 'radio', required: true, value: row.check_in_at ? 'times' : 'times', options: [{ value: 'times', label: 'Set check-in / check-out times' }, { value: 'absent', label: 'Mark absent' }] })}
      <div class="grid-2" data-times>
        ${field({ name: 'check_in', label: 'Check-in', type: 'datetime-local', required: true, value: toLocalInput(row.check_in_at) || `${row.date}T09:00` })}
        ${field({ name: 'check_out', label: 'Check-out', type: 'datetime-local', value: toLocalInput(row.check_out_at), hint: row.date < todayOrg() ? '' : 'Leave empty to keep the session open.', required: row.date < todayOrg() })}
      </div>
      <div data-ext>${field({ name: 'external', label: 'External tournament or place', value: row.external || '', maxLength: 80, hint: 'Leave empty for a regular day.' })}</div>
      <p class="muted small">Times are in the organization's timezone. Status, late and early minutes are recalculated from the shift rules.</p>
      ${field({ name: 'reason', label: 'Reason', type: 'textarea', required: true, maxLength: 500, placeholder: 'e.g. Phone battery died; confirmed with the ground staff.', hint: 'Required. Saved in the audit log with the before and after values.' })}
      ${row.record_id ? html`<details class="history"><summary>Change history</summary><div data-history>Loading…</div></details>` : ''}`,
    onSubmit: async (form) => {
      const v = formValues(form);
      await api.put('/attendance/correct', { employee_id: row.employee_id, work_date: row.date, ...v });
      toast('Attendance corrected and logged.');
      await onSaved();
    },
  });
  const sync = () => {
    const absent = $('[name=mode]:checked', m.form)?.value === 'absent';
    $$('[data-times] input', m.form).forEach((i) => { i.disabled = absent; });
    $('[name=external]', m.form).disabled = absent;
    $('[data-times]', m.form).classList.toggle('is-disabled', absent);
  };
  m.form.addEventListener('change', (e) => { if (e.target.name === 'mode') sync(); });
  sync();
  const hist = $('[data-history]', m.el);
  if (hist) {
    api.get(`/attendance/${row.record_id}/history`).then((h) => {
      hist.innerHTML = String(h.length ? html`<ul class="simple-list">${h.map((a) => html`<li><span>${fmtDateTime(a.at)} · <strong>${a.user_name}</strong> · ${a.action.replace('_', ' ')}</span>${a.reason ? html`<em class="muted">${a.reason}</em>` : ''}</li>`)}</ul>` : 'No changes.');
    }).catch((e) => { hist.textContent = e.message; });
  }
}

// Each session of a timetable day; only when there is more to say than the in and out columns.
const sessionLines = (r) => { const l = (r.sessions || []).filter((s) => s.state === 'in' || s.state === 'done' || s.state === 'missed');
  return l.length > 1 || l.some((s) => s.state === 'missed') ? html`<div class="sess">${l.map((s) => html`<span class="${s.state === 'missed' ? 'text-red' : 'muted'}">${s.location_name || 'Extra session'}: ${s.state === 'missed' ? `missed ${s.start_time} to ${s.end_time}` : `${fmtTime(s.check_in_at)}${s.no_checkout ? ', no check-out' : ` to ${s.state === 'in' ? 'now' : fmtTime(s.check_out_at)}`}`}</span>`)}</div>` : ''; };

const KIND = { check_in: 'Check-in', check_out: 'Check-out', event_start: 'Check-in for the event', event_end: 'Check-out from the event' };
// Under the time they belong to, so the table needs no extra column.
const selfieCell = (r, kinds) => { const list = (r.selfies || []).filter((s) => kinds.includes(s.kind)); return list.length ? html`<span class="selfies">${list.map((s) => html`<button type="button" data-selfie="${s.id}" title="${KIND[s.kind]} ${fmtTime(s.at)}" aria-label="Selfie of ${r.full_name}, ${KIND[s.kind]} ${fmtTime(s.at)}"><img src="/api/selfies/${s.id}" alt="" loading="lazy" width="40" height="40"></button>`)}</span>` : ''; };
const showSelfies = (r) => modal({ title: `${r.full_name} · ${fmtDate(r.date)}`, wide: true, body: html`<div class="selfie-grid">${r.selfies.map((s) => html`<figure><img src="/api/selfies/${s.id}" alt="${KIND[s.kind]} selfie of ${r.full_name}"><figcaption><strong>${KIND[s.kind]}</strong> ${fmtTime(s.at)}</figcaption></figure>`)}</div>` });

export async function render(el, c) {
  const today = todayOrg();
  const q = c.query;
  let from = q.from || q.date || today; let to = q.to || q.date || today;
  const [departments, locations] = await Promise.all([api.get('/departments'), api.get('/locations')]);
  el.innerHTML = String(html`
    <form class="range-bar card" data-range novalidate>
      ${field({ name: 'from', label: 'From', type: 'date', value: from, max: today, min: '2000-01-01' })}
      ${field({ name: 'to', label: 'To', type: 'date', value: to, max: today, min: '2000-01-01' })}
      <div class="range-bar__quick"><button type="button" class="btn btn--sm" data-quick="today">Today</button><button type="button" class="btn btn--sm" data-quick="yesterday">Yesterday</button><button type="button" class="btn btn--sm" data-quick="week">Last 7 days</button></div>
      <button class="btn btn--primary" type="submit">Show</button>
    </form>
    <p class="muted small">A session nobody came to is shown as <strong>Absent</strong> once it is over. Coaches without a session on a day are not listed. ${c.can('attendance.correct') ? 'Use Correct to fix a record; every correction needs a reason and is logged.' : ''}</p>
    <section class="card" data-table></section>`);
  const tableEl = $('[data-table]', el);
  const load = () => api.get(`/attendance${qs({ from, to })}`);
  let data = await load();
  const table = dataTable(tableEl, {
    rows: data.rows, noun: 'record', searchKeys: ['code', 'full_name'], searchPlaceholder: 'Search by ID or name…',
    initialSort: { key: 'date', dir: 'desc' },
    filters: [
      { key: 'status', label: 'Status', options: [{ value: 'came_in', label: 'Checked in (full or half day)' }, { value: 'not_in', label: 'Not in (absent or not yet)' }, { value: 'cannot', label: 'Said they cannot come' }, { value: 'no_checkout', label: 'No check-out' }, ...['present', 'half_day', 'absent', 'waiting', 'on_event'].map((v) => ({ value: v, label: STATUS_LABEL[v] }))], value: q.status || '',
        match: (r, v) => (v === 'came_in' ? r.status === 'present' || r.status === 'half_day' : v === 'cannot' ? !!r.absence : v === 'no_checkout' ? !!r.no_checkout : v === 'not_in' ? r.status === 'absent' || r.status === 'waiting' : r.status === v) },
      { key: 'location_id', label: 'Location', options: locations.map((l) => ({ value: l.id, label: l.name })), value: q.location_id || '', match: (r, v) => (r.location_ids || [r.location_id]).some((x) => String(x) === v) },
      { key: 'department_id', label: 'Department', options: departments.map((d) => ({ value: d.id, label: d.name })), value: q.department_id || '' },
      { key: 'external', label: 'Type', options: [{ value: 'external', label: 'External' }, { value: 'regular', label: 'Regular' }], value: q.type || '', match: (r, v) => (v === 'external' ? !!r.external : !r.external && !!r.check_in_at) },
      { key: 'late', label: 'Late', options: [{ value: '1', label: 'Late arrivals' }], value: q.late || '', match: (r) => r.late_minutes > 0 },
      { key: 'early', label: 'Early', options: [{ value: '1', label: 'Left early' }], match: (r) => r.early_minutes > 0 },
    ],
    emptyTitle: 'No attendance in this range', emptyText: 'Add coaches first, or pick another date range.',
    columns: [
      { key: 'date', label: 'Date', render: (r) => fmtDate(r.date) },
      { key: 'full_name', label: 'Name', render: (r) => html`<span class="who">${avatar({ ...r, id: r.employee_id })}<span><a class="strong" href="#/employees/${r.employee_id}">${r.full_name}</a><br><span class="muted small">${r.code}</span></span></span>` },
      { key: 'status', label: 'Status', className: 'att-status', render: (r) => html`${badge(r.status)}${r.corrected ? html` <span class="tag" title="Corrected by an admin">corrected</span>` : ''}${r.external ? html` <span class="tag">External</span>` : ''}${sessionLines(r)}${r.absence ? html`<div class="day-note"><b>Cannot come:</b> ${r.absence}</div>` : ''}${r.notes.map((n) => html`<div class="day-note"><b>Taught:</b> ${n}</div>`)}` },
      { key: 'check_in_at', label: 'Check-in', render: (r) => html`<strong>${fmtTime(r.check_in_at)}</strong>${where(r, 'in')}${selfieCell(r, ['check_in', 'event_start'])}` },
      { key: 'check_out_at', label: 'Check-out', render: (r) => html`<strong class="${r.open ? 'text-green' : r.no_checkout && !r.check_out_at ? 'text-amber' : ''}">${r.open ? 'Still in' : r.no_checkout && !r.check_out_at ? 'No check-out' : fmtTime(r.check_out_at)}</strong>${where(r, 'out')}${selfieCell(r, ['check_out', 'event_end'])}` },
      { key: 'late_minutes', label: 'Late or early', render: (r) => (r.late_minutes || r.early_minutes ? html`${r.late_minutes ? html`<span class="text-amber nowrap">${r.late_minutes} min late</span>` : ''}${r.late_minutes && r.early_minutes ? html`<br>` : ''}${r.early_minutes ? html`<span class="nowrap">left ${r.early_minutes} min early</span>` : ''}` : '—') },
      { key: 'worked_minutes', label: 'Worked', render: (r) => fmtMinutes(r.worked_minutes) },
      ...(c.can('attendance.correct') ? [{ key: '_a', label: 'Actions', sortable: false, render: (r) => html`<div class="btn-row"><button class="btn btn--sm" data-correct="${r.employee_id}|${r.date}">Correct</button>${c.me.user.role === 'super_admin' && r.record_id && r.employee_id !== c.me.user.employee_id ? html` <button class="btn btn--sm btn--ghost" data-drop="${r.employee_id}|${r.date}">Delete</button>` : ''}</div>` }] : []),
    ],
  });
  const refresh = async () => { data = await load(); table.setRows(data.rows); };
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-correct]');
    if (b) { const [eid, d] = b.dataset.correct.split('|'); correctionDialog(data.rows.find((r) => String(r.employee_id) === eid && r.date === d), refresh); }
    const dd = e.target.closest('[data-drop]');
    if (dd) { const [eid, d] = dd.dataset.drop.split('|'); deleteDay(data.rows.find((r) => String(r.employee_id) === eid && r.date === d), refresh); }
    const sf = e.target.closest('[data-selfie]');
    if (sf) showSelfies(data.rows.find((r) => r.selfies.some((s) => String(s.id) === sf.dataset.selfie)));
    const qb = e.target.closest('[data-quick]');
    if (qb) {
      const f = $('[data-range]', el);
      const shift = (n) => { const [y, m, d] = today.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
      const map = { today: [today, today], yesterday: [shift(-1), shift(-1)], week: [shift(-6), today] };
      setDate(f.from, map[qb.dataset.quick][0]); setDate(f.to, map[qb.dataset.quick][1]);
      f.requestSubmit();
    }
  });
  $('[data-range]', el).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    if (!f.from.value || !f.to.value) return toast('Choose both dates.', 'error');
    if (f.to.value < f.from.value) return toast('"To" must be on or after "From".', 'error');
    from = f.from.value; to = f.to.value;
    try { await busy($('button[type=submit]', f), 'Loading…', refresh); history.replaceState(null, '', `#/attendance${qs({ from, to })}`); } catch (err) { toast(err.message, 'error'); }
  });
}
