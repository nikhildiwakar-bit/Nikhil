import { api } from '../api.js';
import { html, $, badge, fmtDate, fmtDateTime, dataTable, modal, field, formValues, toast, confirmDialog, STATUS_LABEL } from '../ui.js';

export async function render(el, c) {
  const [rows, departments, types] = await Promise.all([api.get('/leave/requests'), api.get('/departments'), api.get('/leave-types')]);
  const myEmp = c.me.user.employee?.id;
  el.innerHTML = String(html`<p class="muted">Approving a request marks each working day in it as <strong>On leave</strong> in attendance. Requests that overlap days the employee already checked in are refused until those days are corrected.</p>
    <section class="card" data-table></section>`);
  const table = dataTable($('[data-table]', el), {
    rows, noun: 'request', searchKeys: ['code', 'full_name', 'reason'], searchPlaceholder: 'Search by employee or reason…',
    initialSort: { key: 'created_at', dir: 'desc' },
    filters: [
      { key: 'status', label: 'Status', options: ['pending', 'approved', 'rejected', 'cancelled'].map((v) => ({ value: v, label: STATUS_LABEL[v] })), value: c.query.status ?? 'pending' },
      { key: 'department_id', label: 'Department', options: departments.map((d) => ({ value: d.id, label: d.name })) },
      { key: 'leave_type_id', label: 'Type', options: types.map((t) => ({ value: t.id, label: t.name })) },
    ],
    emptyTitle: 'No leave requests yet',
    columns: [
      { key: 'full_name', label: 'Employee', render: (r) => html`<a href="#/employees/${r.employee_id}">${r.full_name}</a><br><span class="muted small">${r.code} · ${r.department_name || ''}</span>` },
      { key: 'leave_type', label: 'Type' },
      { key: 'from_date', label: 'From', render: (r) => fmtDate(r.from_date) },
      { key: 'to_date', label: 'To', render: (r) => fmtDate(r.to_date) },
      { key: 'days', label: 'Days' },
      { key: 'reason', label: 'Reason', sortable: false },
      { key: 'created_at', label: 'Applied', render: (r) => fmtDateTime(r.created_at) },
      { key: 'status', label: 'Status', render: (r) => html`${badge(r.status)}${r.decided_by_name ? html`<br><span class="muted small">by ${r.decided_by_name}</span>` : ''}${r.decision_note ? html`<br><em class="small">${r.decision_note}</em>` : ''}` },
      { key: '_a', label: 'Actions', sortable: false, render: (r) => {
        if (r.employee_id === myEmp) return html`<span class="muted small">Your own request</span>`;
        if (r.status === 'pending') return html`<div class="btn-row"><button class="btn btn--sm btn--primary" data-approve="${r.id}">Approve</button><button class="btn btn--sm" data-reject="${r.id}">Reject</button></div>`;
        if (r.status === 'approved') return html`<button class="btn btn--sm btn--ghost" data-cancel="${r.id}">Cancel leave</button>`;
        return '';
      } },
    ],
  });
  let current = rows;
  const refresh = async () => { current = await api.get('/leave/requests'); table.setRows(current); c.refreshPendingCount(); };
  const find = (id) => current.find((r) => String(r.id) === id) || {};
  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-approve]');
    if (a) {
      const r = find(a.dataset.approve);
      confirmDialog({ title: 'Approve leave', message: `Approve ${r.days} day(s) of ${r.leave_type} for ${r.full_name} (${fmtDate(r.from_date)} – ${fmtDate(r.to_date)})? Those working days will show as On leave.`,
        confirmLabel: 'Approve', busyLabel: 'Approving…', onConfirm: async () => { const out = await api.post(`/leave/${a.dataset.approve}/decide`, { decision: 'approve' }); toast(`Approved. ${out.attendance_days.length} day(s) marked On leave.`); await refresh(); } });
    }
    const rj = e.target.closest('[data-reject]');
    if (rj) {
      modal({ title: 'Reject leave', submitLabel: 'Reject', busyLabel: 'Rejecting…', danger: true,
        body: field({ name: 'note', label: 'Reason for rejecting', type: 'textarea', required: true, maxLength: 500, hint: 'The employee sees this.' }),
        onSubmit: async (form) => { await api.post(`/leave/${rj.dataset.reject}/decide`, { decision: 'reject', note: formValues(form).note }); toast('Request rejected.'); await refresh(); } });
    }
    const cn = e.target.closest('[data-cancel]');
    if (cn) {
      const r = find(cn.dataset.cancel);
      confirmDialog({ title: 'Cancel approved leave', message: `Cancel ${r.full_name}'s approved leave? The ${r.days} On-leave day(s) are removed from attendance and the balance is returned.`, confirmLabel: 'Cancel leave', busyLabel: 'Cancelling…', danger: true,
        onConfirm: async () => { const out = await api.post(`/leave/${cn.dataset.cancel}/cancel`); toast(`Leave cancelled. ${out.removed} day(s) removed from attendance.`); await refresh(); } });
    }
  });
}
