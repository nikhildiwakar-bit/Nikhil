// Responsibilities given to coaches. Saving one sends a notification to the coach's phone.
import { api, qs } from '../api.js';
import { html, $, stat, dataTable, modal, confirmDialog, field, formValues, toast, todayOrg, fmtDate } from '../ui.js';

const STATE = { open: ['Open', 'amber'], overdue: ['Past due date', 'red'], done: ['Done', 'green'] };
export const toldText = (name, told) => (told ? `${name} got a notification.` : `Saved. ${name} has not turned on notifications, so it shows only inside the phone app.`);
export function dutyForm({ coaches, events = [], eventId = null, onSaved }) {
  modal({ title: 'Give a responsibility', submitLabel: 'Give and notify', body: html`<div class="stack">${field({ name: 'employee_id', label: 'Coach', type: 'select', required: true, options: coaches.map((x) => ({ value: x.id, label: x.full_name })) })}
      ${field({ name: 'title', label: 'Responsibility', required: true, maxLength: 120, placeholder: 'e.g. Bring the discs and cones' })}${eventId ? '' : field({ name: 'event_id', label: 'For an event', type: 'select', placeholder: 'No event', options: events.map((e) => ({ value: e.id, label: e.name })) })}
      ${field({ name: 'due_date', label: 'Do it by', type: 'date', min: todayOrg() })}${field({ name: 'note', label: 'Details', type: 'textarea', maxLength: 500 })}</div>`,
  onSubmit: async (f) => { const v = formValues(f); const r = await api.post('/duties', { ...v, event_id: eventId || v.event_id || null }); toast(toldText(coaches.find((x) => String(x.id) === String(v.employee_id)).full_name, r.told)); await onSaved(); } });
}

export async function render(el, c) {
  const [rows, coaches, events] = await Promise.all([api.get('/duties'), api.get('/employees'), api.get('/events')]); const n = (s) => rows.filter((r) => r.state === s).length;
  el.innerHTML = String(html`<div class="page-head"><p class="muted">Give a coach a job, with or without an event. The coach gets a notification and ticks it in the phone app when it is done.</p><div class="page-actions"><button class="btn btn--primary" type="button" data-add>Give a responsibility</button></div></div>
    <div class="stats">${Object.entries(STATE).map(([k, [label]]) => stat({ label, value: n(k), tone: k === 'overdue' && n(k) ? 'red' : '', href: `#/duties${qs({ state: k })}` }))}</div><section class="card" data-table></section>`);
  dataTable($('[data-table]', el), { rows, noun: 'responsibility', nounPlural: 'responsibilities', initialSort: { key: 'created_at', dir: 'desc' }, searchKeys: ['title', 'full_name', 'event_name'], searchPlaceholder: 'Search coach, job or event', emptyTitle: 'No responsibilities yet', emptyText: 'Give the first one with the button above.',
    filters: [{ key: 'state', label: 'Status', value: c.query.state || '', options: Object.entries(STATE).map(([value, [label]]) => ({ value, label })) }, { key: 'employee_id', label: 'Coach', options: [...new Map(rows.map((r) => [r.employee_id, r.full_name]))].map(([value, label]) => ({ value, label })) }],
    columns: [{ key: 'title', label: 'Responsibility', render: (r) => html`<strong>${r.title}</strong>${r.note ? html`<br><span class="muted small">${r.note}</span>` : ''}` }, { key: 'full_name', label: 'Coach' }, { key: 'event_name', label: 'Event', render: (r) => (r.event_id ? html`<a href="#/events/${r.event_id}">${r.event_name}</a>` : '—') }, { key: 'created_at', label: 'Given', render: (r) => html`${fmtDate(r.created_at.slice(0, 10))}<br><span class="muted small">${r.given_by || 'Removed user'}</span>` }, { key: 'due_date', label: 'Due', render: (r) => fmtDate(r.due_date) },
      { key: 'state', label: 'Status', render: (r) => html`<span class="badge badge--${STATE[r.state][1]}">${STATE[r.state][0]}</span>${r.done_at ? html`<br><span class="muted small">${fmtDate(r.done_at.slice(0, 10))}</span>` : ''}` },
      { key: '_a', label: 'Actions', sortable: false, render: (r) => html`<span class="btn-row"><button type="button" class="btn btn--sm" data-done="${r.id}">${r.done_at ? 'Reopen' : 'Mark done'}</button><button type="button" class="btn btn--sm btn--ghost" data-drop="${r.id}">Delete</button></span>` }] });
  el.addEventListener('click', async (e) => {
    const done = e.target.closest('[data-done]'); const drop = e.target.closest('[data-drop]');
    if (e.target.closest('[data-add]')) dutyForm({ coaches: coaches.filter((x) => x.status !== 'inactive'), events: events.filter((x) => !x.closed), onSaved: async () => c.reload() });
    if (done) { const r = rows.find((x) => x.id === Number(done.dataset.done)); done.disabled = true; try { await api.put(`/duties/${r.id}`, { done: !r.done_at }); c.reload(); } catch (err) { toast(err.message, 'error'); done.disabled = false; } }
    if (drop) { const r = rows.find((x) => x.id === Number(drop.dataset.drop)); confirmDialog({ title: 'Delete this responsibility?', message: `${r.title}, given to ${r.full_name}. It goes from their phone, and they get a notification.`, confirmLabel: 'Delete', busyLabel: 'Deleting…', danger: true, onConfirm: async () => { await api.del(`/duties/${r.id}`); toast('Responsibility deleted.'); c.reload(); } }); }
  });
}
