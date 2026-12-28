// Every coach in one table, salaries month by month, and who wrote how many observations.
import { api, qs, downloadFile } from '../api.js';
import { html, $, stat, busy, toast, dataTable } from '../ui.js';
import { rupees } from '../pay.js';
import { copyRows } from '../students.js';
import { coachTable, monthColumns, monthFilter, wireSalary, periodSelect } from '../coachreport.js';

export const exportButtons = html`<button class="btn" type="button" data-export="pdf">Download PDF</button><button class="btn" type="button" data-export="xlsx">Download Excel</button><button class="btn" type="button" data-export="rows">Copy for Google Sheets</button>`;
export function wireExport(el, url, period) {
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-export]'); if (!b) return; const format = b.dataset.export; const at = `${url}/export${qs({ format, period })}`;
    try { await busy(b, 'Preparing…', async () => { if (format !== 'rows') return downloadFile(at, `coach-report.${format}`); const r = await api.get(at); return copyRows([[r.title], ...r.tables.flatMap((t) => [[], [t.title], t.cols, ...t.rows])]); }); } catch (err) { toast(err.message, 'error'); }
  });
}
export const scrollTo = (el, show) => { if (/^[a-z]+$/.test(show || '')) setTimeout(() => $(`#cr-${show}`, el)?.scrollIntoView({ block: 'start' }), 60); };

export async function render(el, c) {
  const d = await api.get(`/coach-reports${qs({ period: c.query.period })}`); const list = d.coaches; const sum = (k) => list.reduce((n, x) => n + x[k], 0);
  const here = (o) => `#/coach-reports${qs({ period: d.period, ...o })}`; const months = list.flatMap((x) => x.months.map((m) => ({ ...m, employee_id: x.employee_id, full_name: x.full_name })));
  const count = (s) => months.filter((m) => m.state === s).length;
  el.innerHTML = String(html`<div class="page-head"><p class="muted">Click a coach, or any number, to see the details. Only Super Admins see this page.</p><div class="page-actions">${periodSelect(d)}${exportButtons}</div></div>
    <div class="stats">${stat({ label: 'Salaries processed', value: count('processed'), tone: 'green', href: here({ salary: 'processed', show: 'months' }) })}${stat({ label: 'Salaries pending', value: count('pending'), hint: rupees(sum('pending_paise')), tone: count('pending') ? 'amber' : '', href: here({ salary: 'pending', show: 'months' }) })}
      ${stat({ label: 'Pay', value: rupees(sum('amount_paise')), href: here({ show: 'months' }) })}${stat({ label: 'Sessions', value: sum('sessions'), href: here({ show: 'coaches' }) })}
      ${stat({ label: 'Tournaments hosted', value: d.events.hosted, hint: d.events.unsaid ? `${d.events.unsaid} not confirmed` : '', href: '#/events?host=us' })}${stat({ label: 'Observations', value: d.observers.reduce((n, o) => n + o.count, 0), href: here({ show: 'observers' }) })}</div>
    <section class="card" id="cr-coaches"><header class="card__head"><h2 class="card__title">Coaches, ${d.label}</h2></header><div data-coaches></div></section>
    <section class="card" id="cr-months"><header class="card__head"><h2 class="card__title">Salary, processed or pending</h2></header><div data-months></div></section>
    <section class="card" id="cr-observers"><header class="card__head"><h2 class="card__title">Observations written</h2><a class="link" href="#/observations">All observations</a></header><div data-observers></div></section>
    <p class="muted small">Attendance counts from the first check-in in the app. Averages use finished months.</p>`);
  coachTable($('[data-coaches]', el), d);
  dataTable($('[data-months]', el), { rows: months, noun: 'salary', nounPlural: 'salaries', searchKeys: ['full_name'], searchPlaceholder: 'Search a coach', initialSort: { key: 'month', dir: 'desc' }, filters: [monthFilter(c.query.salary)], emptyTitle: 'Nothing in this period', columns: monthColumns(true, d.period) });
  dataTable($('[data-observers]', el), { rows: d.observers, noun: 'person', nounPlural: 'people', initialSort: { key: 'count', dir: 'desc' }, emptyTitle: 'No observations yet', columns: [{ key: 'name', label: 'Name', render: (o) => html`<strong>${o.name}</strong>` }, { key: 'count', label: 'Observations', className: 'num' }] });
  $('[data-period]', el).addEventListener('change', (e) => c.navigate(`/coach-reports${qs({ period: e.target.value })}`));
  wireSalary(el, (id, m) => months.find((x) => x.employee_id === id && x.month === m), async () => c.reload()); wireExport(el, '/coach-reports', d.period); scrollTo(el, c.query.show);
}
