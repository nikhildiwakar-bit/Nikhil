import { api } from '../api.js';
import { avatar, html, raw, $, $$, dataTable, modal, field, formValues, badge, fmtDate, toast, STATUS_LABEL, confirmDialog, todayOrg } from '../ui.js';

const STATUS_OPTIONS = ['active', 'on_notice', 'inactive'].map((v) => ({ value: v, label: STATUS_LABEL[v] }));

export async function employeeForm(c, existing, onSaved) {
  const [departments, shifts, locations] = await Promise.all([api.get('/departments'), api.get('/shifts'), api.get('/locations')]);
  const e = existing || { status: 'active', joining_date: todayOrg() };
  const isNew = !existing;
  const m = modal({
    title: isNew ? 'Add coach' : `Edit ${e.full_name}`, wide: true,
    submitLabel: isNew ? 'Add coach' : 'Save changes', busyLabel: 'Saving…',
    body: html`<div class="grid-2">
      ${field({ name: 'code', label: 'Coach ID', required: true, value: e.code, maxLength: 20, hint: 'Unique, e.g. UF-007.' })}
      ${field({ name: 'full_name', label: 'Full name', required: true, value: e.full_name, maxLength: 100 })}
      ${field({ name: 'department_id', label: 'Department', type: 'select', required: true, value: e.department_id, options: departments.map((d) => ({ value: d.id, label: d.name })),
        hint: departments.length ? '' : 'Add a department first (Departments button on the Coaches page).' })}
      ${field({ name: 'designation', label: 'Designation', required: true, value: e.designation, maxLength: 80 })}
      ${field({ name: 'email', label: 'Email', type: 'email', required: true, value: e.email, maxLength: 254, placeholder: 'name@example.org' })}
      ${field({ name: 'phone', label: 'Contact number', type: 'tel', required: true, value: e.phone, maxLength: 20, placeholder: '+91 98765 43210' })}
      ${field({ name: 'joining_date', label: 'Joining date', type: 'date', required: true, value: e.joining_date, min: '1950-01-01', max: '2100-12-31' })}
      ${field({ name: 'shift_id', label: 'Shift', type: 'select', value: e.shift_id, placeholder: 'Organization default shift', options: shifts.filter((s) => s.active || s.id === e.shift_id).map((s) => ({ value: s.id, label: `${s.name} (${s.start_time}–${s.end_time})` })), hint: e.has_timetable ? 'Not used: this coach follows the timetable.' : '' })}
      ${field({ name: 'location_id', label: 'Work location', type: 'select', value: e.location_id, placeholder: 'Any location', options: locations.filter((l) => l.active || l.id === e.location_id).map((l) => ({ value: l.id, label: `${l.name} (${l.radius_m} m)` })), hint: e.has_timetable ? 'Main ground. Check-in follows the timetable.' : 'Check-in from the phone is allowed only here.', full: true })}
      ${field({ name: 'status', label: 'Status', type: 'radio', required: true, value: e.status, options: STATUS_OPTIONS, full: true })}
      ${isNew ? html`
        ${field({ name: 'create_login', label: 'Create a phone app login for this coach', type: 'checkbox', value: true, full: true, hint: 'They will be asked to choose their own password at first sign-in.' })}
        <div data-login class="grid-2 field--full">
          ${field({ name: 'username', label: 'Username', required: true, maxLength: 32, hint: 'Letters, digits, . _ - (3–32).' })}
          ${field({ name: 'password', label: 'Temporary password', type: 'password', required: true, maxLength: 128, hint: 'At least 8 characters, letters and numbers.', autocomplete: 'new-password' })}
        </div>` : ''}
      </div>`,
    onSubmit: async (form) => {
      const v = formValues(form);
      const r = isNew ? await api.post('/employees', v) : await api.put(`/employees/${e.id}`, v);
      toast(isNew ? 'Coach added.' : 'Changes saved.');
      await onSaved?.(r);
    },
  });
  const cb = $('[name=create_login]', m.form);
  if (cb) {
    const sync = () => {
      $$('[data-login] input', m.form).forEach((i) => { i.disabled = !cb.checked; if (!cb.checked) i.value = ''; });
      $('[data-login]', m.form).classList.toggle('is-disabled', !cb.checked);
    };
    cb.addEventListener('change', sync); sync();
    // Suggest a username from the full name (a hint only; it can be edited).
    $('[name=full_name]', m.form).addEventListener('input', (ev) => {
      const u = $('[name=username]', m.form);
      if (!u.dataset.touched) u.value = ev.target.value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '').slice(0, 32);
    });
    $('[name=username]', m.form).addEventListener('input', (ev) => { ev.target.dataset.touched = '1'; });
  }
}

function departmentsDialog(c, onChange) {
  const m = modal({ title: 'Departments', body: html`<div data-depts>Loading…</div>
    ${c.can('employees.manage') ? html`<div class="inline-form">${field({ name: 'name', label: 'New department', maxLength: 80 })}<button type="button" class="btn btn--primary" data-add>Add</button></div>` : ''}` });
  const list = $('[data-depts]', m.el);
  const load = async () => {
    const d = await api.get('/departments');
    list.innerHTML = String(d.length ? html`<ul class="simple-list">${d.map((x) => html`<li><span>${x.name}</span><span class="muted small">${x.employee_count} employee${x.employee_count === 1 ? '' : 's'}</span>
      ${c.can('employees.manage') ? html`<button type="button" class="btn btn--sm" data-rename="${x.id}" data-name="${x.name}">Rename</button>
      <button type="button" class="btn btn--sm btn--ghost" data-del="${x.id}" data-name="${x.name}" ${x.employee_count ? raw('disabled title="Has coaches"') : ''}>Delete</button>` : ''}</li>`)}</ul>` : html`<p class="muted">No departments yet.</p>`);
  };
  m.el.addEventListener('click', async (e) => {
    try {
      if (e.target.closest('[data-add]')) {
        const inp = $('[name=name]', m.el); const name = inp.value.trim();
        if (!name) { toast('Enter a department name.', 'error'); return; }
        e.target.disabled = true; e.target.textContent = 'Adding…';
        try { await api.post('/departments', { name }); inp.value = ''; toast('Department added.'); await load(); await onChange(); } finally { e.target.disabled = false; e.target.textContent = 'Add'; }
      }
      const rn = e.target.closest('[data-rename]');
      if (rn) {
        const name = prompt('New name', rn.dataset.name);
        if (name && name.trim() && name.trim() !== rn.dataset.name) { await api.put(`/departments/${rn.dataset.rename}`, { name: name.trim() }); toast('Department renamed.'); await load(); await onChange(); }
      }
      const del = e.target.closest('[data-del]');
      if (del) {
        confirmDialog({ title: 'Delete department', message: `Delete "${del.dataset.name}"? It has no coaches.`, confirmLabel: 'Delete', busyLabel: 'Deleting…', danger: true,
          onConfirm: async () => { await api.del(`/departments/${del.dataset.del}`); toast('Department deleted.'); await load(); await onChange(); } });
      }
    } catch (err) { toast(err.message, 'error'); }
  });
  load();
}

export async function render(el, c) {
  const [rows, departments, shifts, locations] = await Promise.all([api.get('/employees'), api.get('/departments'), api.get('/shifts'), api.get('/locations')]);
  el.innerHTML = String(html`<div class="page-head"><p class="muted">Open a name for that coach’s profile and attendance.</p>
    <div class="page-actions"><button class="btn" data-gone hidden></button><button class="btn" data-depts>Departments</button>${c.can('employees.manage') ? html`<button class="btn btn--primary" data-add>Add coach</button>` : ''}</div></div>
    <section class="card" data-table></section>`);
  // Deleted coaches with past records are kept apart, and can be brought back.
  let current = rows; let showGone = false; const shown = () => current.filter((x) => !!x.removed_at === showGone);
  const gone = () => { const n = current.filter((x) => x.removed_at).length; if (!n) showGone = false; const b = $('[data-gone]', el); b.hidden = !n; b.textContent = showGone ? 'Back to all coaches' : `Deleted coaches (${n})`; };
  const reload = async () => { current = await api.get('/employees'); gone(); table.setRows(shown()); };
  const table = dataTable($('[data-table]', el), {
    rows: shown(), noun: 'coach', nounPlural: 'coaches', searchKeys: ['code', 'full_name', 'email', 'designation', 'phone'], searchPlaceholder: 'Search by ID, name, email, designation…',
    initialSort: { key: 'code', dir: 'asc' },
    filters: [
      { key: 'location_id', label: 'Location', options: locations.map((l) => ({ value: l.id, label: l.name })), value: c.query.location_id || '', match: (r, v) => r.location_ids.includes(Number(v)) },
      { key: 'department_id', label: 'Department', options: departments.map((d) => ({ value: d.id, label: d.name })), value: c.query.department_id || '' },
      { key: 'status', label: 'Status', options: STATUS_OPTIONS, value: c.query.status || '' },
      { key: 'shift_id', label: 'Shift', options: shifts.map((s) => ({ value: s.id, label: s.name })) },
    ],
    emptyTitle: 'No coaches yet', emptyText: c.can('employees.manage') ? 'Use "Add coach" to add the first one.' : '',
    columns: [
      { key: 'code', label: 'Coach ID', render: (r) => html`<a href="#/employees/${r.id}">${r.code}</a>` },
      { key: 'full_name', label: 'Name', render: (r) => html`<span class="who">${avatar(r)}<span><a href="#/employees/${r.id}" class="strong">${r.full_name}</a><br><span class="muted small">${r.designation}${r.department_name ? ` · ${r.department_name}` : ''}</span></span></span>` },
      { key: 'location_name', label: 'Location', render: (r) => (r.location_names.length ? r.location_names.map((n) => html`<span class="ground">${n}</span>`) : html`<span class="muted">Any</span>`) },
      { key: 'phone', label: 'Contact', sortable: false, render: (r) => html`<span class="nowrap">${r.phone}</span><br><span class="muted small">${r.email}</span>` },
      { key: 'joining_date', label: 'Joined', render: (r) => html`<span class="nowrap">${fmtDate(r.joining_date)}</span>` },
      { key: 'shift_name', label: 'Shift', render: (r) => (r.has_timetable ? html`<a href="#/timetable">Timetable</a>` : r.shift_name || html`<span class="muted">Default</span>`) },
      { key: 'status', label: 'Status', render: (r) => badge(r.status) },
      { key: 'username', label: 'Login', render: (r) => (r.username ? html`<span class="mono">${r.username}</span>` : html`<span class="muted">None</span>`) },
      ...(c.can('employees.manage') ? [{ key: '_a', label: 'Actions', sortable: false, render: (r) => html`<div class="btn-row"><button class="btn btn--sm" data-edit="${r.id}">${r.removed_at ? 'Bring back' : 'Edit'}</button>${c.me.user.role === 'super_admin' && !r.removed_at && (!r.user_role || r.user_role === 'employee') ? html` <button class="btn btn--sm btn--ghost" data-drop="${r.id}">Delete</button>` : ''}</div>` }] : []),
    ],
  });
  el.addEventListener('click', async (e) => {
    if (e.target.closest('[data-add]')) employeeForm(c, null, reload);
    if (e.target.closest('[data-depts]')) departmentsDialog(c, reload);
    if (e.target.closest('[data-gone]')) { showGone = !showGone; gone(); table.setRows(shown()); }
    const dr = e.target.closest('[data-drop]');
    if (dr) { const r = current.find((x) => String(x.id) === dr.dataset.drop);
      confirmDialog({ title: `Delete ${r.full_name}?`, message: 'The coach is signed out at once and cannot sign in again. Past attendance, pay and student reports are kept. You can bring the coach back from "Deleted coaches".', confirmLabel: 'Delete coach', busyLabel: 'Deleting…', danger: true,
        onConfirm: async () => { const x = await api.del(`/employees/${r.id}`); toast(x.kept ? 'Coach deleted. Past records are kept.' : 'Coach deleted.'); await reload(); } }); }
    const ed = e.target.closest('[data-edit]');
    if (ed) { const emp = await api.get(`/employees/${ed.dataset.edit}`); if (emp.removed_at) emp.status = 'active'; employeeForm(c, emp, reload); }
  });
  gone();
}
