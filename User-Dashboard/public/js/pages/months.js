import { api } from '../api.js';
import { html, $, dataTable, toast, fmtDate, fmtDateTime, fmtMonth, modal, field, formValues } from '../ui.js';
import { rupees } from '../pay.js';

const people = (n) => `${n} coach${n === 1 ? '' : 'es'}`;

export async function render(el, c) {
  const data = await api.get('/months');
  el.innerHTML = String(html`<p class="muted">Lock a month when its attendance is complete. After that nothing in it can be changed, its pay is final, and every coach gets a notification.</p>
    <p class="muted small">${data.phones} of ${people(data.coaches)} ${data.phones === 1 ? 'has' : 'have'} notifications turned on. The others see the message when they open the app.</p>
    <section class="card" data-table></section>`);
  dataTable($('[data-table]', el), { rows: data.months.map((m) => ({ ...m, state: m.locked ? 'locked' : 'open' })), noun: 'month', initialSort: { key: 'month', dir: 'desc' },
    filters: [{ key: 'state', label: 'Status', value: c.query.state || '', options: [{ value: 'open', label: 'Open' }, { value: 'locked', label: 'Locked' }] }],
    columns: [{ key: 'month', label: 'Month', render: (r) => html`<a class="strong nowrap" href="#/pay?month=${r.month}">${fmtMonth(r.month)}</a><br><span class="muted small">${r.days} days${r.current ? ' · this month' : ''}</span>` },
      { key: 'state', label: 'Status', render: (r) => (r.locked ? html`<span class="badge badge--green">Locked</span>` : html`<span class="badge badge--grey">Open</span>`) },
      { key: 'sessions', label: 'Sessions', className: 'num' }, { key: 'open_count', label: 'Not checked out', className: 'num' }, { key: 'amount_paise', label: 'Pay', className: 'num', render: (r) => rupees(r.amount_paise) },
      { key: 'locked_at', label: 'Locked by', render: (r) => (r.locked ? html`${r.locked_by || 'Removed user'}<br><span class="muted small">${fmtDateTime(r.locked_at)} · ${r.told} told by notification</span>` : '—') },
      { key: '_a', label: 'Actions', sortable: false, render: (r) => (r.locked ? html`<button class="btn btn--sm btn--ghost" type="button" data-unlock="${r.month}">Unlock</button>` : html`<button class="btn btn--sm" type="button" data-lock="${r.month}">Lock month</button>`) }] });

  const lock = (m) => {
    const notes = [
      m.current && html`<strong>This month is not over.</strong> No coach can check in until ${fmtMonth(m.month)} ends (${fmtDate(`${m.month}-${m.days}`)}).`,
      m.still_in.length && `Still checked in now: ${m.still_in.join(', ')}. Lock after they check out.`,
      m.open_count > m.still_in.length && `${m.open_count - m.still_in.length} session${m.open_count - m.still_in.length === 1 ? ' has' : 's have'} no check-out and will be paid ₹0. Correct them first under Attendance.`,
      m.no_rate.length && `No hourly rate for: ${m.no_rate.join(', ')}. Their hours will be paid ₹0. Set the rate first under Pay.`,
      m.pending_leave && `${m.pending_leave} leave request${m.pending_leave === 1 ? ' is' : 's are'} waiting and cannot be approved after locking.`,
    ].filter(Boolean);
    modal({ title: `Lock ${fmtMonth(m.month)}?`, submitLabel: 'Lock and notify coaches', busyLabel: 'Locking…', onSubmit: async () => {
      const r = await api.post(`/months/${m.month}/lock`); toast(`${fmtMonth(m.month)} is locked. ${people(r.told)} notified.`); c.reload();
    }, body: html`<p>Pay for the month: <strong>${rupees(m.amount_paise)}</strong> for ${m.sessions} session${m.sessions === 1 ? '' : 's'}. Attendance, leave, student marks and rates of this month cannot be changed after locking.</p>
      ${notes.length ? html`<ul class="notice lock-notes">${notes.map((n) => html`<li>${n}</li>`)}</ul>` : ''}` });
  };
  const unlock = (m) => modal({ title: `Unlock ${fmtMonth(m.month)}?`, submitLabel: 'Unlock', busyLabel: 'Unlocking…', danger: true,
    body: html`<p>Pay is worked out again from the attendance, and admins can correct the month. Coaches are notified again when you lock it.</p>${field({ name: 'reason', label: 'Reason', type: 'textarea', required: true, maxLength: 500 })}`,
    onSubmit: async (form) => { await api.post(`/months/${m.month}/unlock`, formValues(form)); toast(`${fmtMonth(m.month)} is open again.`); c.reload(); } });
  el.addEventListener('click', (e) => {
    const l = e.target.closest('[data-lock]'); const u = e.target.closest('[data-unlock]');
    if (l) lock(data.months.find((m) => m.month === l.dataset.lock));
    if (u) unlock(data.months.find((m) => m.month === u.dataset.unlock));
  });
}
