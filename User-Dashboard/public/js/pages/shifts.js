import { api } from '../api.js';
import { html, $, $$, dataTable, modal, confirmDialog, field, formValues, toast, badge, fmtMinutes } from '../ui.js';

function shiftForm(existing, onSaved) {
  const s = existing || { start_time: '09:00', end_time: '18:00', break_minutes: 60, grace_minutes: 10, full_day_minutes: 480, half_day_minutes: 240, active: 1 };
  const m = modal({
    title: existing ? `Edit shift · ${s.name}` : 'Create shift', submitLabel: existing ? 'Save changes' : 'Create shift', wide: true,
    body: html`<div class="grid-2">
      ${field({ name: 'name', label: 'Shift name', required: true, value: s.name, maxLength: 60, full: true })}
      ${field({ name: 'start_time', label: 'Start time', type: 'time', required: true, value: s.start_time })}
      ${field({ name: 'end_time', label: 'End time', type: 'time', required: true, value: s.end_time, hint: 'An end time earlier than the start means the shift ends the next day (night shift).' })}
      ${field({ name: 'break_minutes', label: 'Break duration (minutes)', type: 'number', required: true, value: s.break_minutes, min: 0, max: 240, hint: 'Deducted from worked time.' })}
      ${field({ name: 'grace_minutes', label: 'Grace period (minutes)', type: 'number', required: true, value: s.grace_minutes, min: 0, max: 120, hint: 'Check-in up to this late is on time.' })}
      ${field({ name: 'full_day_minutes', label: 'Full day needs at least (minutes worked)', type: 'number', required: true, value: s.full_day_minutes, min: 1, max: 1440 })}
      ${field({ name: 'half_day_minutes', label: 'Half day needs at least (minutes worked)', type: 'number', required: true, value: s.half_day_minutes, min: 1, max: 1440, hint: 'Below this the day counts as absent.' })}
      <p class="muted small field--full" data-net></p>
      ${existing ? field({ name: 'active', label: 'Active', type: 'checkbox', value: !!s.active, full: true, hint: 'Inactive shifts cannot be assigned. A shift in use or set as default cannot be deactivated.' }) : ''}
    </div><p class="muted small">Changing a shift affects calculations from now on. Past records keep their stored values.</p>`,
    onSubmit: async (form) => {
      const v = formValues(form);
      if (!existing) v.active = true;
      await (existing ? api.put(`/shifts/${s.id}`, v) : api.post('/shifts', v));
      toast(existing ? 'Shift saved.' : 'Shift created.');
      await onSaved();
    },
  });
  const net = () => {
    const f = m.form; const [sh, sm] = f.start_time.value.split(':').map(Number); const [eh, em] = f.end_time.value.split(':').map(Number);
    if ([sh, sm, eh, em].some(Number.isNaN)) return;
    let span = eh * 60 + em - (sh * 60 + sm); if (span <= 0) span += 1440;
    $('[data-net]', m.el).textContent = `Shift length ${fmtMinutes(span)}, working time after break ${fmtMinutes(Math.max(0, span - Number(f.break_minutes.value || 0)))}.`;
  };
  m.form.addEventListener('input', net); net();
}

function assignDialog(shift, employees, onSaved) {
  const m = modal({
    title: `Assign coaches to ${shift.name}`, submitLabel: 'Assign', busyLabel: 'Assigning…', wide: true,
    body: html`<label class="search"><span class="sr-only">Filter</span><input type="search" data-filter placeholder="Filter by name, ID or department…" maxlength="100"></label>
      <p class="muted small" data-count role="status"></p>
      <div class="checklist">${employees.filter((e) => e.status !== 'inactive').map((e) => html`<label class="check" data-row="${`${e.code} ${e.full_name} ${e.department_name || ''}`.toLowerCase()}">
        <input type="checkbox" name="emp" value="${e.id}" ${e.shift_id === shift.id ? 'checked' : ''}> <span>${e.code} · ${e.full_name}</span> <span class="muted small">${e.department_name || ''} · ${e.shift_name || 'Default'}</span></label>`)}</div>`,
    onSubmit: async (form) => {
      const ids = $$('input[name=emp]:checked', form).map((i) => Number(i.value));
      if (!ids.length) throw Object.assign(new Error('Tick at least one coach.'), { fields: {} });
      const r = await api.post(`/shifts/${shift.id}/assign`, { employee_ids: ids });
      toast(`${r.changed} coach(es) moved to ${shift.name}.`);
      await onSaved();
    },
  });
  const count = () => { $('[data-count]', m.el).textContent = `${$$('input[name=emp]:checked', m.el).length} selected`; };
  m.el.addEventListener('change', count); count();
  $('[data-filter]', m.el).addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    $$('[data-row]', m.el).forEach((r) => { r.hidden = q && !r.dataset.row.includes(q); });
  });
}

export async function render(el) {
  const [rows, employees] = await Promise.all([api.get('/shifts'), api.get('/employees')]);
  el.innerHTML = String(html`<div class="page-head"><p class="muted">Give each coach their own timings. Anyone without a shift follows the default one.</p>
    <div class="page-actions"><button class="btn btn--primary" data-add>Create shift</button></div></div><section class="card" data-table></section>`);
  const reload = async () => { const [r, e] = await Promise.all([api.get('/shifts'), api.get('/employees')]); employees.splice(0, employees.length, ...e); table.setRows(r); current = r; };
  let current = rows;
  const table = dataTable($('[data-table]', el), {
    rows, noun: 'shift', searchKeys: ['name'], initialSort: { key: 'name', dir: 'asc' },
    filters: [{ key: 'active', label: 'State', options: [{ value: '1', label: 'Active' }, { value: '0', label: 'Inactive' }] }],
    emptyTitle: 'No shifts yet',
    columns: [
      { key: 'name', label: 'Shift', render: (r) => html`<strong>${r.name}</strong>${r.is_default ? html` <span class="tag">default</span>` : ''}` },
      { key: 'start_time', label: 'Hours', render: (r) => `${r.start_time} – ${r.end_time}${r.end_time <= r.start_time ? ' (+1 day)' : ''}` },
      { key: 'break_minutes', label: 'Break', render: (r) => `${r.break_minutes} min`, className: 'num' },
      { key: 'grace_minutes', label: 'Grace', render: (r) => `${r.grace_minutes} min`, className: 'num' },
      { key: 'full_day_minutes', label: 'Full day ≥', render: (r) => fmtMinutes(r.full_day_minutes), className: 'num' },
      { key: 'half_day_minutes', label: 'Half day ≥', render: (r) => fmtMinutes(r.half_day_minutes), className: 'num' },
      { key: 'employee_count', label: 'Coaches', className: 'num' },
      { key: 'active', label: 'State', render: (r) => (r.active ? badge('active') : badge('inactive')) },
      { key: '_a', label: 'Actions', sortable: false, render: (r) => html`<div class="btn-row"><button class="btn btn--sm" data-edit="${r.id}">Edit</button>${r.active ? html`<button class="btn btn--sm" data-assign="${r.id}">Assign</button>` : ''} <button class="btn btn--sm btn--ghost" data-drop="${r.id}">Delete</button></div>` },
    ],
  });
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-add]')) shiftForm(null, reload);
    const dr = e.target.closest('[data-drop]'); if (dr) { const r = current.find((x) => String(x.id) === dr.dataset.drop); confirmDialog({ title: `Delete ${r.name}?`, message: 'Only possible when it was never used.', confirmLabel: 'Delete', busyLabel: 'Deleting…', danger: true, onConfirm: async () => { await api.del(`/shifts/${r.id}`); toast('Deleted.'); await reload(); } }); }
    const ed = e.target.closest('[data-edit]'); if (ed) shiftForm(current.find((s) => String(s.id) === ed.dataset.edit), reload);
    const as = e.target.closest('[data-assign]'); if (as) assignDialog(current.find((s) => String(s.id) === as.dataset.assign), employees, reload);
  });
}
