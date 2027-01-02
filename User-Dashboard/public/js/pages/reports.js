import { api, qs, downloadFile } from '../api.js';
import { html, raw, $, badge, fmtDate, fmtTime, fmtMinutes, fmtPct, stat, dataTable, field, formValues, busy, toast, todayOrg } from '../ui.js';

const RANGE_TYPES = new Set(['employee', 'department', 'location', 'late', 'hours']);

function cell(col, row) {
  const v = row[col.key];
  switch (col.type) {
    case 'date': return fmtDate(v);
    case 'time': return col.key === 'check_out_at' && row.open ? html`<span class="text-green">Checked in</span>` : col.key === 'check_out_at' && row.no_checkout && !v ? html`<span class="text-amber">No check-out</span>` : fmtTime(v);
    case 'minutes': return fmtMinutes(v);
    case 'pct': return fmtPct(v);
    case 'status': return badge(v);
    default: return v ?? '—';
  }
}

export async function render(el, c) {
  const today = todayOrg();
  const [types, departments, employees, locations] = await Promise.all([api.get('/reports'), api.get('/departments'), c.can('employees.view') ? api.get('/employees') : [], api.get('/locations')]);
  const q = { type: c.query.type && types[c.query.type] ? c.query.type : 'daily', date: c.query.date || today, month: c.query.month || today.slice(0, 7),
    from: c.query.from || `${today.slice(0, 7)}-01`, to: c.query.to || today, department_id: c.query.department_id || '', employee_id: c.query.employee_id || '', location_id: c.query.location_id || '' };

  el.innerHTML = String(html`
    <nav class="tabs" aria-label="Report type">${Object.entries(types).map(([k, label]) => html`<a href="#/reports${qs({ type: k })}" class="tab ${k === q.type ? 'is-active' : ''}" ${k === q.type ? raw('aria-current="page"') : ''}>${label}</a>`)}</nav>
    <form class="range-bar card" data-form novalidate>
      ${q.type === 'daily' || q.type === 'weekly' ? field({ name: 'date', label: q.type === 'weekly' ? 'Any day in the week' : 'Date', type: 'date', value: q.date, max: today, min: '2000-01-01' }) : ''}
      ${q.type === 'monthly' ? field({ name: 'month', label: 'Month', type: 'month', value: q.month, max: today.slice(0, 7), min: '2000-01' }) : ''}
      ${RANGE_TYPES.has(q.type) ? html`${field({ name: 'from', label: 'From', type: 'date', value: q.from, max: today, min: '2000-01-01' })}${field({ name: 'to', label: 'To', type: 'date', value: q.to, max: today, min: '2000-01-01' })}` : ''}
      ${q.type === 'employee' ? field({ name: 'employee_id', label: 'Coach', type: 'select', required: true, value: q.employee_id, options: employees.map((e) => ({ value: e.id, label: `${e.code} · ${e.full_name}` })) })
        : field({ name: 'department_id', label: 'Department', type: 'select', value: q.department_id, placeholder: 'All departments', options: departments.map((d) => ({ value: d.id, label: d.name })) })}
      ${q.type === 'employee' ? '' : field({ name: 'location_id', label: 'Location', type: 'select', value: q.location_id, placeholder: 'All locations', options: locations.map((l) => ({ value: l.id, label: l.name })) })}
      <button class="btn btn--primary" type="submit">Run report</button>
      ${c.can('reports.export') ? html`<span class="toolbar-spacer"></span><span class="exports"><button type="button" class="btn" data-export="xlsx">Export Excel</button> <button type="button" class="btn" data-export="pdf">Export PDF</button></span>` : ''}
    </form>
    <div data-result class="stack"></div>`);

  const form = $('[data-form]', el);
  const params = () => formValues(form);
  const result = $('[data-result]', el);

  async function run() {
    const p = params();
    if (q.type === 'employee' && !p.employee_id) { result.innerHTML = String(html`<div class="state state--empty"><strong>Choose a coach</strong><p>Then press Run report.</p></div>`); return; }
    const r = await api.get(`/reports/${q.type}${qs(p)}`);
    history.replaceState(null, '', `#/reports${qs({ type: q.type, ...p })}`);
    const s = r.summary || {};
    result.innerHTML = String(html`
      <p class="muted">${r.title} · ${r.from === r.to ? fmtDate(r.from) : `${fmtDate(r.from)} to ${fmtDate(r.to)}`}${r.to > today ? html` · days after today are not counted` : ''}</p>
      ${q.type === 'late' ? html`<div class="stats">${stat({ label: 'Late arrivals', value: s.late_count, tone: 'amber' })}${stat({ label: 'Total late time', value: fmtMinutes(s.late_minutes), tone: 'amber' })}</div>`
        : html`<div class="stats">
          ${stat({ label: 'Present', value: s.present, tone: 'green' })}${stat({ label: 'Half days', value: s.half_day, tone: 'amber' })}
          ${stat({ label: 'Absent', value: s.absent, tone: 'red' })}${stat({ label: 'On event', value: s.on_event, tone: 'indigo' })}
          ${stat({ label: 'Late', value: s.late_count, tone: 'amber' })}${stat({ label: 'Hours worked', value: fmtMinutes(s.worked_minutes), hint: `Average ${fmtMinutes(s.avg_worked_minutes)} per day worked` })}
          ${stat({ label: 'Attendance', value: fmtPct(s.attendance_pct), hint: '(present + ½ half day) ÷ (present + half day + absent)', tone: 'indigo' })}</div>`}
      <section class="card" data-table></section>`);
    const searchKeys = ['code', 'full_name', 'department_name'].filter((k) => r.columns.some((col) => col.key === k));
    dataTable($('[data-table]', result), {
      rows: r.rows, noun: 'row', searchKeys, searchPlaceholder: 'Search in this report…',
      filters: r.columns.some((col) => col.key === 'status') ? [{ key: 'status', label: 'Status', options: [['present', 'Present'], ['half_day', 'Half day'], ['absent', 'Absent'], ['on_event', 'On event duty'], ['waiting', 'Not in yet'], ['no_session', 'No session']].map(([value, label]) => ({ value, label })) }] : [],
      emptyTitle: 'No data for this period', emptyText: 'Try another date range or department.',
      // External duty and distance take room only when a row has one.
      columns: r.columns.filter((col) => !['external', 'check_in_distance_m'].includes(col.key) || r.rows.some((x) => x[col.key] != null)).map((col) => ({ key: col.key, label: col.label, render: (row) => cell(col, row), className: ['int', 'pct', 'minutes'].includes(col.type) ? 'num' : '' })),
    });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const p = params();
    if (p.from && p.to && p.to < p.from) return toast('"To" must be on or after "From".', 'error');
    try { await busy($('button[type=submit]', form), 'Running…', run); } catch (err) { toast(err.message, 'error'); }
  });
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-export]');
    if (!b) return;
    const fmt = b.dataset.export;
    try {
      await busy(b, fmt === 'pdf' ? 'Preparing PDF…' : 'Preparing Excel…', () => downloadFile(`/reports/${q.type}/export${qs({ ...params(), format: fmt })}`, `${q.type}-report.${fmt}`));
    } catch (err) { toast(err.message, 'error'); }
  });
  try { await run(); } catch (err) { result.innerHTML = ''; toast(err.message, 'error'); }
}
