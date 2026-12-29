// The coach table shared by the dashboard and the Coach reports page, and the "salary processed" dialogs.
import { api, qs } from './api.js';
import { html, dataTable, modal, confirmDialog, toast, fmtMonth, fmtDate, fmtMinutes } from './ui.js';
import { rupees } from './pay.js';

export const SALARY = { processed: ['Processed', 'green'], pending: ['Pending', 'amber'], norate: ['No rate set', 'red'], running: ['Month running', 'blue'], none: ['No pay', 'grey'] };
export const salaryBadge = (s, extra = '') => html`<span class="badge badge--${SALARY[s][1]}">${SALARY[s][0]}${extra}</span>`;
export const num = (v) => (v == null ? '—' : String(v));
const one = (d) => /^\d{4}-\d\d$/.test(d.period);

export const periodSelect = (d) => html`<label class="filter"><span class="sr-only">Period</span><select data-period aria-label="Period">${d.options.map((o) => html`<option value="${o.value}" ${o.value === d.period ? 'selected' : ''}>${o.label}</option>`)}</select></label>`;

export function coachTable(box, d, { salary = '' } = {}) {
  const link = (r, show) => `#/coach-reports/${r.employee_id}${qs({ period: d.period, show })}`;
  const go = (r, show, v) => html`<a href="${link(r, show)}">${v}</a>`;
  dataTable(box, { rows: d.coaches, noun: 'coach', nounPlural: 'coaches', initialSort: { key: 'full_name', dir: 'asc' }, searchKeys: ['full_name', 'code'], searchPlaceholder: 'Search a coach',
    filters: [{ key: 'salary', label: 'Salary', value: salary, options: Object.entries(SALARY).map(([value, [label]]) => ({ value, label })) }],
    emptyTitle: 'No coaches yet', emptyText: 'Add them under All coaches.',
    columns: [{ key: 'full_name', label: 'Coach', render: (r) => html`<a class="strong" href="${link(r)}">${r.full_name}</a>` },
      { key: 'sessions', label: 'Sessions', className: 'num', render: (r) => go(r, 'sessions', r.sessions) }, { key: 'came', label: 'Present', className: 'num', render: (r) => go(r, 'days', r.came) }, { key: 'absent', label: 'Absent', className: 'num', render: (r) => go(r, 'days', html`<span class="${r.absent ? 'text-red' : ''}">${r.absent}</span>`) },
      { key: 'children', label: 'Children', className: 'num', render: (r) => go(r, 'places', r.children) }, { key: 'hosted', label: 'Hosted', className: 'num', render: (r) => go(r, 'events', r.hosted) }, { key: 'in_charge', label: 'In charge', className: 'num', render: (r) => go(r, 'events', r.in_charge) }, { key: 'observed', label: 'Observed', className: 'num', render: (r) => go(r, 'observations', r.observed) },
      { key: 'amount_paise', label: 'Pay', className: 'num', render: (r) => go(r, 'months', rupees(r.amount_paise)) }, ...(one(d) ? [] : [{ key: '_avg', label: 'Average a month', className: 'num', sortValue: (r) => r.average.amount_paise, render: (r) => rupees(r.average.amount_paise) }]), { key: 'session_paise', label: 'A session', className: 'num', render: (r) => rupees(r.session_paise) },
      { key: 'salary', label: 'Salary', render: (r) => html`<a href="${link(r, 'months')}">${salaryBadge(r.salary, r.pending > 1 ? ` (${r.pending})` : '')}</a>` }] });
}

// months: rows of { employee_id, full_name, month, state, ... }
export const monthColumns = (withCoach, period) => [
  ...(withCoach ? [{ key: 'full_name', label: 'Coach', render: (r) => html`<a class="strong" href="#/coach-reports/${r.employee_id}${qs({ period })}">${r.full_name}</a>` }] : []),
  { key: 'month', label: 'Month', render: (r) => html`<a class="nowrap ${withCoach ? '' : 'strong'}" href="#/pay${qs({ month: r.month, coach: r.employee_id })}">${fmtMonth(r.month)}</a>` }, { key: 'sessions', label: 'Sessions', className: 'num' }, { key: 'minutes', label: 'Time', className: 'num', render: (r) => fmtMinutes(r.minutes) },
  ...(withCoach ? [] : [{ key: 'came', label: 'Days present', className: 'num' }, { key: 'absent', label: 'Days absent', className: 'num' }]),
  { key: 'amount_paise', label: 'Pay', className: 'num', render: (r) => html`<strong>${rupees(r.amount_paise)}</strong>${r.processed_paise != null && r.processed_paise !== r.amount_paise ? html`<br><span class="small text-amber">${rupees(r.processed_paise)} when processed</span>` : ''}` },
  { key: 'state', label: 'Salary', render: (r) => html`${salaryBadge(r.state)}${r.processed_at ? html`<br><span class="muted small">${fmtDate(r.processed_at.slice(0, 10))}, ${r.processed_by}</span>` : ''}` },
  { key: '_a', label: 'Actions', sortable: false, render: (r) => (r.state === 'pending' ? html`<button type="button" class="btn btn--sm" data-process="${r.employee_id}|${r.month}">Mark processed</button>` : r.state === 'processed' ? html`<button type="button" class="btn btn--sm btn--ghost" data-unprocess="${r.employee_id}|${r.month}">Undo</button>` : html`<span class="muted">—</span>`) }];
export const monthFilter = (value = '') => ({ key: 'state', label: 'Salary', value, options: Object.entries(SALARY).map(([v, [label]]) => ({ value: v, label })) });

export function wireSalary(el, find, done) {
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-process],[data-unprocess]'); if (!b) return; const [id, month] = (b.dataset.process || b.dataset.unprocess).split('|'); const r = find(Number(id), month);
    if (b.dataset.process) modal({ title: 'Mark salary as processed?', submitLabel: 'Mark processed', onSubmit: async () => { await api.post(`/pay/${id}/processed`, { month }); toast(`${r.full_name}, ${fmtMonth(month)}: processed.`); await done(); },
      body: html`<p><strong>${r.full_name}</strong>, ${fmtMonth(month)}: <strong>${rupees(r.amount_paise)}</strong> for ${r.sessions} session${r.sessions === 1 ? '' : 's'}.</p><p class="muted">This only records that the salary is done. No money is sent from here.</p>${r.unpriced_minutes ? html`<p class="notice">${fmtMinutes(r.unpriced_minutes)} has no rate, so it is not in this amount.</p>` : ''}` });
    else confirmDialog({ title: 'Back to pending?', message: `${r.full_name}, ${fmtMonth(month)}. The salary shows as pending again.`, confirmLabel: 'Back to pending', onConfirm: async () => { await api.del(`/pay/${id}/processed/${month}`); toast('Salary is pending again.'); await done(); } });
  });
}
