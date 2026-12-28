import { api, qs } from '../api.js';
import { html, raw, $, dataTable, modal, field, formValues, toast, fmtDate, stat } from '../ui.js';
import { rupees } from '../pay.js';

const HOST = [{ value: 'true', label: 'We host it (internal)' }, { value: 'false', label: 'We go to it (outside)' }];
const RESULT = { held: ['Took place', 'green'], cancelled: ['Did not take place', 'red'] };

export const KINDS = { tournament: 'Tournament', camp: 'Camp', other: 'Other' };
const PHASE = { upcoming: ['Upcoming', 'blue'], ongoing: ['Ongoing', 'green'], completed: ['Completed', 'grey'] };
const late = (r) => r.phase === 'completed' && !r.closed;
export const phaseBadge = (p) => html`<span class="badge badge--${PHASE[p][1]}">${PHASE[p][0]}</span>`;

// date: the first day to suggest for a new event.
export function eventForm(existing, coaches, onSaved, date) {
  const ev = existing || { kind: 'tournament', members: [], start_date: date, end_date: date };
  const chosen = new Set((existing ? existing.members : []).map((m) => m.employee_id));
  const m = modal({
    title: existing ? `Edit ${ev.name}` : 'Add event', submitLabel: existing ? 'Save changes' : 'Add event', wide: true,
    body: html`<div class="grid-2">
      ${field({ name: 'name', label: 'Event name', required: true, value: ev.name, maxLength: 80, placeholder: 'e.g. National Ultimate Championship', full: true })}
      ${field({ name: 'kind', label: 'Type', type: 'select', required: true, value: ev.kind, placeholder: false, options: Object.entries(KINDS).map(([value, label]) => ({ value, label })) })}
      ${field({ name: 'venue', label: 'City / venue', value: ev.venue, maxLength: 120, placeholder: 'e.g. Pune' })}
      ${field({ name: 'start_date', label: 'Start date', type: 'date', required: true, value: ev.start_date, hint: 'Coaches can leave from the day before.' })}
      ${field({ name: 'end_date', label: 'End date', type: 'date', required: true, value: ev.end_date })}
      ${field({ name: 'hosted', label: 'Who hosts it?', type: 'radio', required: true, value: existing ? String(ev.hosted) : '', options: HOST, hint: 'Budget is due a week before an internal event, a month before an outside one.' })}
      ${field({ name: 'lead_id', label: 'Main in charge', type: 'select', value: ev.lead_id, placeholder: 'Not chosen yet', options: coaches.map((x) => ({ value: x.id, label: x.full_name })), hint: 'This coach gets a notification on the phone.' })}
      ${field({ name: 'notes', label: 'Notes', type: 'textarea', value: ev.notes, maxLength: 500, full: true })}
      <div class="field field--full"><label>Coaches going <span class="req" aria-hidden="true">*</span></label>
        <div class="pick-list" role="group" aria-label="Coaches going">${coaches.map((c) => html`<label><input type="checkbox" data-member value="${c.id}" ${chosen.has(c.id) ? raw('checked') : ''}> ${c.full_name} <span class="muted small">${c.code}</span></label>`)}</div>
        <small class="error" data-member-err></small></div>
    </div>`,
    onSubmit: async (form) => {
      const v = formValues(form);
      v.member_ids = [...m.el.querySelectorAll('[data-member]:checked')].map((x) => Number(x.value));
      if (!v.hosted) throw Object.assign(new Error('Say who hosts it.'), { fields: { hosted: 'Choose one.' } });
      v.lead_id = v.lead_id || null;
      if (!v.member_ids.length) { m.el.querySelector('[data-member-err]').textContent = 'Choose at least one coach.'; throw Object.assign(new Error('Choose at least one coach.'), { fields: {} }); }
      const saved = await (existing ? api.put(`/events/${ev.id}`, v) : api.post('/events', v));
      toast(`${existing ? 'Event saved.' : 'Event added.'}${saved.people ? ` ${saved.told} of ${saved.people} coach${saved.people === 1 ? '' : 'es'} got a notification.` : ''}`);
      await onSaved(saved.id);
    },
  });
  // The main in charge is always one of the coaches going.
  m.form.elements.lead_id.addEventListener('change', (e) => { const b = m.el.querySelector(`[data-member][value="${e.target.value}"]`); if (b) b.checked = true; });
}

export function dutyForm(ev, member, onSaved) {
  const m = modal({
    title: `Event duty · ${member.full_name}`, submitLabel: 'Save duty dates',
    body: html`<p class="muted">${ev.name}. Use this when a coach forgot to tap on their phone, or the dates are wrong.</p>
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

export async function render(el, c) {
  const [rows, coaches] = await Promise.all([api.get('/events'), api.get('/employees').then((l) => l.filter((x) => x.status !== 'inactive'))]);
  const rich = c.can('events.money'); const show = (x) => `#/events${qs(x)}`;
  el.innerHTML = String(html`<div class="page-head"><p class="muted">Open an event for its budget, money to take back, coaches, players and checklist. It stays open until two people approve closing it.</p>
    <div class="page-actions"><button class="btn btn--primary" data-add>Add event</button></div></div>
    <div class="stats">${stat({ label: 'Ongoing now', value: rows.filter((r) => r.phase === 'ongoing').length, tone: 'green', href: show({ phase: 'ongoing' }) })}
      ${stat({ label: 'Upcoming', value: rows.filter((r) => r.phase === 'upcoming').length, tone: 'blue', href: show({ phase: 'upcoming' }) })}
      ${stat({ label: 'Over but still open', value: rows.filter(late).length, tone: rows.some(late) ? 'amber' : '', href: show({ state: 'late' }) })}
      ${rich ? stat({ label: 'Money past deadline', value: rows.filter((r) => r.overdue && !r.closed).length, tone: rows.some((r) => r.overdue && !r.closed) ? 'red' : '', hint: 'events', href: show({ money: 'overdue' }) }) : ''}</div><section class="card" data-table></section>`);
  dataTable($('[data-table]', el), {
    rows, noun: 'event', searchKeys: ['name', 'venue', 'lead_name'], searchPlaceholder: 'Search event, city or coach', initialSort: { key: 'start_date', dir: 'desc' },
    filters: [{ key: 'phase', label: 'Dates', value: c.query.phase || '', options: Object.entries(PHASE).map(([value, [label]]) => ({ value, label })) }, { key: 'state', label: 'Status', value: c.query.state || '', options: [{ value: 'open', label: 'Open' }, { value: 'late', label: 'Over but still open' }, { value: 'closed', label: 'Closed' }], match: (r, v) => (v === 'late' ? late(r) : v === 'closed' ? r.closed : !r.closed) },
      { key: 'host', label: 'Host', value: c.query.host || '', options: [{ value: 'us', label: 'We host' }, { value: 'away', label: 'We go' }], match: (r, v) => r.hosted === (v === 'us') }, { key: 'result', label: 'Took place', value: c.query.result || '', options: [{ value: 'held', label: 'Took place' }, { value: 'cancelled', label: 'Did not take place' }, { value: 'unsaid', label: 'Not confirmed' }], match: (r, v) => (r.outcome || (r.phase === 'completed' ? 'unsaid' : '')) === v },
      { key: 'kind', label: 'Type', options: Object.entries(KINDS).map(([value, label]) => ({ value, label })) }, ...(rich ? [{ key: 'money', label: 'Money', value: c.query.money || '', options: [{ value: 'due', label: 'To take back' }, { value: 'overdue', label: 'Past deadline' }], match: (r, v) => (v === 'due' ? r.to_come_paise > 0 : r.overdue && !r.closed) }] : [])],
    emptyTitle: 'No events yet', emptyText: 'Add a tournament or camp and choose the coaches who are going.',
    columns: [
      { key: 'name', label: 'Event', render: (r) => html`<a class="strong" href="#/events/${r.id}">${r.name}</a><br><span class="muted small">${KINDS[r.kind]} · ${r.hosted ? 'we host' : 'we go'}${r.venue ? ` · ${r.venue}` : ''}</span>` },
      { key: 'start_date', label: 'Dates', render: (r) => html`<span class="nowrap">${fmtDate(r.start_date)}</span> to <span class="nowrap">${fmtDate(r.end_date)}</span><br>${r.outcome ? html`<span class="badge badge--${RESULT[r.outcome][1]}">${RESULT[r.outcome][0]}</span>` : phaseBadge(r.phase)}` },
      { key: 'lead_name', label: 'Main in charge', render: (r) => r.lead_name || html`<span class="muted">Not chosen</span>` },
      { key: 'members', label: 'Coaches', className: 'num' }, { key: 'players_going', label: 'Players going', className: 'num' },
      ...(rich ? [{ key: 'approved_paise', label: 'Budget', className: 'num', render: (r) => (r.approved_paise ? rupees(r.approved_paise) : html`<span class="muted">Not approved</span>`) }, { key: 'used_paise', label: 'Used', className: 'num', render: (r) => html`<span class="${r.approved_paise && r.used_paise > r.approved_paise ? 'text-red' : ''}">${rupees(r.used_paise)}</span>` },
        { key: 'to_come_paise', label: 'To take back', className: 'num', render: (r) => html`<span class="${r.overdue ? 'text-red' : ''}">${rupees(r.to_come_paise)}</span>` }] : []),
      { key: 'pending', label: 'Status', render: (r) => (r.closed ? html`<span class="badge badge--grey">Closed</span>` : r.pending ? html`<span class="badge badge--amber">${r.pending} pending</span>` : html`<span class="badge badge--green">All done</span>`) },
    ],
  });
  el.addEventListener('click', (e) => { if (e.target.closest('[data-add]')) eventForm(null, coaches, async (id) => c.navigate(`/events/${id}`)); });
}
