import { api } from '../api.js';
import { html, raw, $, dataTable, modal, field, formValues, toast, fmtDate, badge, stat } from '../ui.js';

const KINDS = { tournament: 'Tournament', camp: 'Camp', other: 'Other' };
const PHASE = { upcoming: ['Upcoming', 'blue'], ongoing: ['Ongoing', 'green'], completed: ['Completed', 'grey'] };
const phaseBadge = (p) => html`<span class="badge badge--${PHASE[p][1]}">${PHASE[p][0]}</span>`;

function eventForm(existing, coaches, onSaved) {
  const ev = existing || { kind: 'tournament', members: [] };
  const chosen = new Set((existing ? existing.members : []).map((m) => m.employee_id));
  const m = modal({
    title: existing ? `Edit ${ev.name}` : 'Add event', submitLabel: existing ? 'Save changes' : 'Add event', wide: true,
    body: html`<div class="grid-2">
      ${field({ name: 'name', label: 'Event name', required: true, value: ev.name, maxLength: 80, placeholder: 'e.g. National Ultimate Championship', full: true })}
      ${field({ name: 'kind', label: 'Type', type: 'select', required: true, value: ev.kind, placeholder: false, options: Object.entries(KINDS).map(([value, label]) => ({ value, label })) })}
      ${field({ name: 'venue', label: 'City / venue', value: ev.venue, maxLength: 120, placeholder: 'e.g. Pune' })}
      ${field({ name: 'start_date', label: 'Start date', type: 'date', required: true, value: ev.start_date, hint: 'Coaches can press In from the day before.' })}
      ${field({ name: 'end_date', label: 'End date', type: 'date', required: true, value: ev.end_date })}
      ${field({ name: 'notes', label: 'Notes', type: 'textarea', value: ev.notes, maxLength: 500, full: true })}
      <div class="field field--full"><label>Coaches going <span class="req" aria-hidden="true">*</span></label>
        <div class="pick-list" role="group" aria-label="Coaches going">${coaches.map((c) => html`<label><input type="checkbox" data-member value="${c.id}" ${chosen.has(c.id) ? raw('checked') : ''}> ${c.full_name} <span class="muted small">${c.code}</span></label>`)}</div>
        <small class="error" data-member-err></small></div>
    </div>`,
    onSubmit: async (form) => {
      const v = formValues(form);
      v.member_ids = [...m.el.querySelectorAll('[data-member]:checked')].map((x) => Number(x.value));
      if (!v.member_ids.length) { m.el.querySelector('[data-member-err]').textContent = 'Choose at least one coach.'; throw Object.assign(new Error('Choose at least one coach.'), { fields: {} }); }
      await (existing ? api.put(`/events/${ev.id}`, v) : api.post('/events', v));
      toast(existing ? 'Event saved.' : 'Event added.');
      await onSaved();
    },
  });
}

function dutyForm(ev, member, onSaved) {
  const m = modal({
    title: `Event duty · ${member.full_name}`, submitLabel: 'Save duty dates',
    body: html`<p class="muted">${ev.name}. Coaches normally press In when they leave and Out when they are back; use this to record or correct it. Every day from the leaving date to the return date counts as On event duty.</p>
      <div class="grid-2">
        ${field({ name: 'start_date', label: 'Left on', type: 'date', required: true, value: member.trip_start || ev.start_date })}
        ${field({ name: 'end_date', label: 'Returned on', type: 'date', value: member.trip_end || '', hint: 'Leave empty while still away.' })}
        ${field({ name: 'reason', label: 'Reason', type: 'textarea', required: true, maxLength: 500, placeholder: 'Why are you recording or changing this?', full: true })}
      </div>`,
    onSubmit: async (form) => {
      const v = formValues(form);
      await (member.trip_id ? api.put(`/trips/${member.trip_id}`, v) : api.post('/trips', { ...v, event_id: ev.id, employee_id: member.employee_id }));
      toast('Event duty saved.');
      await onSaved();
    },
  });
  void m;
}

async function detail(id, coaches, onChanged) {
  const ev = await api.get(`/events/${id}`);
  const status = (mm) => (!mm.trip_id ? html`<span class="badge badge--grey">Not left yet</span>` : mm.trip_end
    ? html`<span class="badge badge--green">Returned ${fmtDate(mm.trip_end)}</span>` : html`<span class="badge badge--lime">Away since ${fmtDate(mm.trip_start)}</span>`);
  const m = modal({
    title: ev.name, wide: true, submitLabel: 'Close',
    body: html`<div class="ev-meta">${phaseBadge(ev.phase)} <span>${KINDS[ev.kind]}</span> <span>${fmtDate(ev.start_date)} → ${fmtDate(ev.end_date)}</span>${ev.venue ? html`<span>${ev.venue}</span>` : ''}</div>
      ${ev.notes ? html`<p>${ev.notes}</p>` : ''}
      <div class="ev-people">${ev.members.map((mm) => html`<div class="ev-person"><span><strong>${mm.full_name}</strong> <span class="muted small">${mm.code}</span></span>
        <span>${status(mm)} <button type="button" class="btn btn--sm" data-duty="${mm.employee_id}">Set dates</button></span></div>`)}</div>`,
    onSubmit: async () => {},
  });
  m.el.addEventListener('click', (e) => {
    const d = e.target.closest('[data-duty]'); if (!d) return;
    const mem = ev.members.find((x) => String(x.employee_id) === d.dataset.duty);
    dutyForm(ev, mem, async () => { m.el.remove(); await onChanged(); await detail(id, coaches, onChanged); });
  });
  const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'btn'; edit.textContent = 'Edit event';
  m.el.querySelector('.modal__foot').prepend(edit);
  edit.addEventListener('click', () => { m.el.remove(); eventForm(ev, coaches, onChanged); });
}

export async function render(el) {
  const [rows, coaches] = await Promise.all([api.get('/events'), api.get('/employees').then((l) => l.filter((x) => x.status !== 'inactive'))]);
  el.innerHTML = String(html`<div class="page-head"><p class="muted">Tournaments and camps. Add the coaches going; each presses <strong>In</strong> on their phone the day they leave and <strong>Out</strong> the day they return. Every day in between counts as On event duty.</p>
    <div class="page-actions"><button class="btn btn--primary" data-add>+ Add event</button></div></div>
    <div class="stats" data-stats></div><section class="card" data-table></section>`);
  const draw = (list) => {
    $('[data-stats]', el).innerHTML = String(html`${stat({ label: 'Ongoing now', value: list.filter((r) => r.phase === 'ongoing').length, tone: 'green' })}
      ${stat({ label: 'Upcoming', value: list.filter((r) => r.phase === 'upcoming').length, tone: 'blue' })}
      ${stat({ label: 'Coaches away right now', value: list.reduce((n, r) => n + r.away_now, 0), tone: 'amber' })}`);
  };
  draw(rows); let current = rows;
  const table = dataTable($('[data-table]', el), {
    rows, noun: 'event', searchKeys: ['name', 'venue'], searchPlaceholder: 'Search by event or city…', initialSort: { key: 'start_date', dir: 'desc' },
    filters: [{ key: 'phase', label: 'Status', options: Object.entries(PHASE).map(([value, [label]]) => ({ value, label })) }, { key: 'kind', label: 'Type', options: Object.entries(KINDS).map(([value, label]) => ({ value, label })) }],
    emptyTitle: 'No events yet', emptyText: 'Add a tournament or camp and choose the coaches who are going.',
    columns: [
      { key: 'name', label: 'Event', render: (r) => html`<strong>${r.name}</strong><br><span class="muted small">${KINDS[r.kind]}${r.venue ? ` · ${r.venue}` : ''}</span>` },
      { key: 'start_date', label: 'Dates', render: (r) => html`${fmtDate(r.start_date)} → ${fmtDate(r.end_date)}` },
      { key: 'phase', label: 'Status', render: (r) => phaseBadge(r.phase) },
      { key: 'members', label: 'Coaches', className: 'num' },
      { key: 'away_now', label: 'Away now', className: 'num' },
      { key: 'returned', label: 'Returned', className: 'num' },
      { key: '_a', label: 'Actions', sortable: false, render: (r) => html`<button class="btn btn--sm" data-open="${r.id}">Open</button>` },
    ],
  });
  const reload = async () => { current = await api.get('/events'); table.setRows(current); draw(current); };
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-add]')) eventForm(null, coaches, reload);
    const o = e.target.closest('[data-open]'); if (o) detail(o.dataset.open, coaches, reload);
  });
  void badge;
}
