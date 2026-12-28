import { api, downloadFile } from '../api.js';
import { html, raw, $, $$, field, formValues, clearErrors, showErrors, busy, toast, dataTable, modal, badge, fmtDate, fmtDateTime } from '../ui.js';

const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [7, 'Sun']];

async function orgTab(box, c) {
  const [s, shifts] = await Promise.all([api.get('/settings'), api.get('/shifts')]);
  // Browsers list some zones under old names (Chromium: Asia/Calcutta). Always offer the saved zone,
  // or the select would silently show, and save, the first zone in the list.
  const listed = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  const zones = [...new Set([s.timezone, ...listed])].sort();
  box.innerHTML = String(html`<form class="card form-card" novalidate>
    <h2 class="card__title">Organization</h2>
    <div class="grid-2">
      ${field({ name: 'name', label: 'Organization name', required: true, value: s.name, maxLength: 100 })}
      ${field({ name: 'timezone', label: 'Timezone', type: 'select', required: true, value: s.timezone, placeholder: false, options: zones.map((z) => ({ value: z, label: z })), hint: 'Shift times and all reports use this timezone.' })}
    </div>
    <h2 class="card__title">Working days</h2>
    <fieldset class="days" aria-describedby="f-working_days-err"><legend class="sr-only">Working days</legend>${DAYS.map(([n, l]) => html`<label class="daychip"><input type="checkbox" name="wd" value="${n}" ${s.working_days.includes(n) ? raw('checked') : ''}><span>${l}</span></label>`)}</fieldset>
    <small class="error" id="f-working_days-err"></small>
    <h2 class="card__title">Attendance rules</h2>
    ${field({ name: 'default_shift_id', label: 'Default shift', type: 'select', required: true, value: s.default_shift_id, placeholder: false, options: shifts.filter((x) => x.active).map((x) => ({ value: x.id, label: `${x.name} · ${x.start_time}–${x.end_time} · ${x.grace_minutes} min grace` })), hint: 'Used for coaches without their own shift. Edit timings, break, grace and full/half-day minimums under Shifts.' })}
    ${field({ name: 'allow_self_checkin', label: 'Coaches may check in and out themselves (phone app)', type: 'checkbox', value: !!s.allow_self_checkin, hint: 'If off, only an admin records attendance (through corrections).' })}
    <h2 class="card__title">Location check-in</h2>
    ${field({ name: 'require_location', label: 'Require coaches to be at their location', type: 'checkbox', value: !!s.require_location, hint: 'Check-in and check-out are refused outside the location radius. Set up locations under Locations.' })}
    ${field({ name: 'max_accuracy_m', label: 'Maximum GPS inaccuracy accepted (metres)', type: 'number', required: true, value: s.max_accuracy_m, min: 10, max: 1000, hint: 'A reading less precise than this is refused. 100 m suits most phones outdoors and near windows.' })}
    <div class="rules muted small"><strong>Rules in force</strong><ul>
      <li>Late: check-in after shift start + grace period. Late minutes count from the shift start.</li>
      <li>Early departure: check-out before the shift end.</li>
      <li>Worked time = check-out − check-in − break.</li>
      <li>Full day: worked ≥ the shift's full-day minimum; half day: ≥ the half-day minimum; otherwise absent.</li>
      <li>Working days without a record count as absent. Approved leave days count as on leave.</li>
      <li>One open check-in per coach. Check-out needs a check-in. Corrections need a reason and are logged.</li>
      <li>When location is required, the phone's GPS position must be within the radius of the coach's location (or any active location if none is assigned). The server makes this check; refused attempts are logged.</li></ul></div>
    <p class="form-error" role="alert" hidden></p>
    <div class="form-actions"><button class="btn btn--primary" type="submit" disabled>Save settings</button></div>
  </form>`);
  const form = $('form', box); const save = $('button[type=submit]', form);
  form.addEventListener('input', () => { save.disabled = false; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); clearErrors(form);
    const v = formValues(form);
    v.working_days = $$('input[name=wd]:checked', form).map((i) => Number(i.value));
    delete v.wd;
    try { await busy(save, 'Saving…', () => api.put('/settings', v)); toast('Settings saved. Reloading…'); setTimeout(() => location.reload(), 600); }
    catch (err) { showErrors(form, err); }
  });
  void c;
}

async function leaveTypesTab(box) {
  const rows = await api.get('/leave-types');
  box.innerHTML = String(html`<div class="page-head"><p class="muted">Paid types have a yearly quota per coach (calendar year). Unpaid types have no limit.</p><div class="page-actions"><button class="btn btn--primary" data-add>+ New leave type</button></div></div><section class="card" data-table></section>`);
  const form = (t, done) => modal({
    title: t ? `Edit ${t.name}` : 'New leave type', submitLabel: t ? 'Save changes' : 'Create',
    body: html`${field({ name: 'name', label: 'Name', required: true, value: t?.name, maxLength: 60 })}
      ${field({ name: 'paid', label: 'Paid leave (counts against a yearly quota)', type: 'checkbox', value: t ? !!t.paid : true })}
      ${field({ name: 'annual_quota', label: 'Days per year', type: 'number', required: true, value: t?.annual_quota ?? 12, min: 0, max: 365, hint: 'Ignored for unpaid leave.' })}
      ${field({ name: 'active', label: 'Active (coaches can apply for it)', type: 'checkbox', value: t ? !!t.active : true })}`,
    onSubmit: async (f) => { const v = formValues(f); if (!v.paid) v.annual_quota = v.annual_quota || 0; await (t ? api.put(`/leave-types/${t.id}`, v) : api.post('/leave-types', v)); toast('Leave type saved.'); await done(); },
  });
  let current = rows;
  const table = dataTable($('[data-table]', box), {
    rows, noun: 'leave type', searchKeys: ['name'], initialSort: { key: 'name', dir: 'asc' },
    filters: [{ key: 'active', label: 'State', options: [{ value: '1', label: 'Active' }, { value: '0', label: 'Inactive' }] }],
    columns: [
      { key: 'name', label: 'Name' },
      { key: 'paid', label: 'Paid', render: (r) => (r.paid ? 'Paid' : 'Unpaid') },
      { key: 'annual_quota', label: 'Days per year', render: (r) => (r.paid ? r.annual_quota : '—'), className: 'num' },
      { key: 'active', label: 'State', render: (r) => badge(r.active ? 'active' : 'inactive') },
      { key: '_a', label: 'Actions', sortable: false, render: (r) => html`<button class="btn btn--sm" data-edit="${r.id}">Edit</button>` },
    ],
  });
  const reload = async () => { current = await api.get('/leave-types'); table.setRows(current); };
  box.addEventListener('click', (e) => {
    if (e.target.closest('[data-add]')) form(null, reload);
    const ed = e.target.closest('[data-edit]'); if (ed) form(current.find((x) => String(x.id) === ed.dataset.edit), reload);
  });
}

async function usersTab(box) {
  const [rows, employees] = await Promise.all([api.get('/users'), api.get('/employees')]);
  const ROLE = { super_admin: 'Super Admin', hr_admin: 'HR/Admin', employee: 'Employee' };
  box.innerHTML = String(html`<div class="page-head"><p class="muted">Everyone signs in with a username and password. New accounts and reset passwords are temporary: the person must choose their own at the next sign-in.</p>
    <div class="page-actions"><button class="btn btn--primary" data-add>+ New user</button></div></div><section class="card" data-table></section>`);
  const empOptions = (u) => employees.filter((e) => !e.user_id || e.user_id === u?.id).map((e) => ({ value: e.id, label: `${e.code} · ${e.full_name}` }));
  const form = (u, done) => {
    const m = modal({
      title: u ? `Edit ${u.username}` : 'New user', submitLabel: u ? 'Save changes' : 'Create user', wide: true,
      body: html`<div class="grid-2">
        ${u ? html`<div class="field"><label>Username</label><p class="mono">${u.username}</p><small class="hint">Usernames cannot be changed.</small></div>` : field({ name: 'username', label: 'Username', required: true, maxLength: 32, hint: 'Letters, digits, . _ - (3–32).' })}
        ${field({ name: 'display_name', label: 'Display name', required: true, value: u?.display_name, maxLength: 100 })}
        ${field({ name: 'role', label: 'Role', type: 'radio', required: true, value: u?.role || 'hr_admin', options: Object.entries(ROLE).map(([value, label]) => ({ value, label })), full: true })}
        ${field({ name: 'employee_id', label: 'Linked coach', type: 'select', value: u?.employee_id, placeholder: 'Not linked', options: empOptions(u), hint: 'Required for the Coach role. Linking lets an admin check in and apply for leave too.', full: true })}
        ${u ? field({ name: 'new_password', label: 'Reset password (optional)', type: 'password', maxLength: 128, hint: 'Leave empty to keep the current password.', autocomplete: 'new-password' })
          : field({ name: 'password', label: 'Temporary password', type: 'password', required: true, maxLength: 128, hint: 'At least 8 characters, letters and numbers.', autocomplete: 'new-password' })}
        ${u ? field({ name: 'active', label: 'Account active', type: 'checkbox', value: !!u.active, hint: 'Disabled accounts cannot sign in.' }) : ''}
      </div>`,
      onSubmit: async (f) => { const v = formValues(f); await (u ? api.put(`/users/${u.id}`, v) : api.post('/users', v)); toast('User saved.'); await done(); },
    });
    return m;
  };
  let current = rows;
  const table = dataTable($('[data-table]', box), {
    rows, noun: 'user', searchKeys: ['username', 'display_name', 'employee_name', 'employee_code'], initialSort: { key: 'username', dir: 'asc' },
    filters: [{ key: 'role', label: 'Role', options: Object.entries(ROLE).map(([value, label]) => ({ value, label })) }, { key: 'active', label: 'State', options: [{ value: '1', label: 'Active' }, { value: '0', label: 'Disabled' }] }],
    columns: [
      { key: 'username', label: 'Username', render: (r) => html`<span class="mono">${r.username}</span>` },
      { key: 'display_name', label: 'Name' },
      { key: 'role', label: 'Role', render: (r) => ROLE[r.role] },
      { key: 'employee_name', label: 'Coach', render: (r) => (r.employee_id ? html`<a href="#/employees/${r.employee_id}">${r.employee_code} · ${r.employee_name}</a>` : html`<span class="muted">Not linked</span>`) },
      { key: 'last_login_at', label: 'Last sign-in', render: (r) => fmtDateTime(r.last_login_at) },
      { key: 'active', label: 'State', render: (r) => html`${badge(r.active ? 'active' : 'inactive', r.active ? 'Active' : 'Disabled')}${r.must_change_password ? html` <span class="tag">temp password</span>` : ''}` },
      { key: '_a', label: 'Actions', sortable: false, render: (r) => html`<button class="btn btn--sm" data-edit="${r.id}">Edit</button>` },
    ],
  });
  const reload = async () => { current = await api.get('/users'); table.setRows(current); };
  box.addEventListener('click', (e) => {
    if (e.target.closest('[data-add]')) form(null, reload);
    const ed = e.target.closest('[data-edit]'); if (ed) form(current.find((x) => String(x.id) === ed.dataset.edit), reload);
  });
}

async function permissionsTab(box) {
  const p = await api.get('/permissions');
  const superOnly = new Set(p.super_only); const coachOnly = new Set(p.coach_only);
  box.innerHTML = String(html`<form class="card form-card" novalidate>
    <p class="muted">Super Admin always has every permission. Tick what Admin and Coach may do. Coaches can never be given admin access. Changes apply at once to everyone with that role.</p>
    <div class="table-wrap"><table class="table table--matrix"><thead><tr><th scope="col">Permission</th><th scope="col">Super Admin</th><th scope="col">Admin</th><th scope="col">Coach</th></tr></thead>
    <tbody>${Object.entries(p.permissions).map(([k, label]) => html`<tr><th scope="row">${label}<br><span class="mono muted small">${k}</span></th><td>✔</td>
      ${['hr_admin', 'employee'].map((role) => html`<td>${superOnly.has(k) ? html`<span class="muted small" title="Reserved for Super Admin">—</span>`
        : role === 'employee' && !coachOnly.has(k) ? html`<span class="muted small" title="Coaches never get admin access">—</span>`
        : html`<label class="check"><input type="checkbox" data-role="${role}" value="${k}" aria-label="${p.roles[role]}: ${label}" ${p.matrix[role].includes(k) ? raw('checked') : ''}></label>`}</td>`)}</tr>`)}</tbody></table></div>
    <p class="form-error" role="alert" hidden></p>
    <div class="form-actions"><button class="btn btn--primary" type="submit" disabled>Save permissions</button></div></form>`);
  const form = $('form', box); const save = $('button[type=submit]', form);
  form.addEventListener('change', () => { save.disabled = false; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); clearErrors(form);
    const matrix = { hr_admin: [], employee: [] };
    $$('input[data-role]:checked', form).forEach((i) => matrix[i.dataset.role].push(i.value));
    try { await busy(save, 'Saving…', () => api.put('/permissions', { matrix })); toast('Permissions saved.'); save.disabled = true; } catch (err) { showErrors(form, err); }
  });
}

async function backupTab(box) {
  const s = await api.get('/backup/status');
  box.innerHTML = String(html`<section class="card form-card"><h2 class="card__title">Backup</h2>
    <p>${s.automatic ? html`The server makes a copy every day and keeps the last 7. Last copy: <strong>${s.last ? fmtDate(s.last) : 'not made yet'}</strong>.` : 'On your own computer there is no automatic copy. It starts when the app is live.'}</p>
    <p class="muted">Download a copy once a week and keep it somewhere else. It holds everything, also pay and children’s details, so keep it private.</p>
    <div class="form-actions"><button type="button" class="btn btn--primary" data-get>Download backup</button></div></section>`);
  $('[data-get]', box).addEventListener('click', (e) => busy(e.target, 'Preparing…', () => downloadFile('/backup', 'attendance.db')).then(() => toast('Backup downloaded.'), (err) => toast(err.message, 'error')));
}

export async function render(el, c) {
  const tabs = [
    c.can('settings.manage') && ['org', 'Organization & rules', orgTab],
    c.can('leave_types.manage') && ['leave', 'Leave types', leaveTypesTab],
    c.can('users.manage') && ['users', 'Users', usersTab],
    c.can('users.manage') && ['roles', 'Roles & permissions', permissionsTab],
    c.can('settings.manage') && ['backup', 'Backup', backupTab],
  ].filter(Boolean);
  const active = tabs.find((t) => t[0] === c.query.tab) || tabs[0];
  el.innerHTML = String(html`<nav class="tabs" aria-label="Settings sections">${tabs.map(([k, l]) => html`<a class="tab ${k === active[0] ? 'is-active' : ''}" href="#/settings?tab=${k}" ${k === active[0] ? raw('aria-current="page"') : ''}>${l}</a>`)}</nav><div data-tab></div>`);
  await active[2]($('[data-tab]', el), c);
}
