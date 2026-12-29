import { api, qs } from '../api.js';
import { html, raw, $, dataTable, modal, field, formValues, toast, fmtDate, stat } from '../ui.js';
import { rupees } from '../pay.js';

const HOST = [{ value: 'true', label: 'We host it' }, { value: 'false', label: 'We go to it' }];

export const KINDS = { tournament: 'Tournament', camp: 'Camp', other: 'Other' };
const PHASE = { upcoming: ['Upcoming', 'blue'], ongoing: ['Ongoing', 'green'], completed: ['Completed', 'grey'] };
const late = (r) => r.phase === 'completed' && !r.closed;
export const phaseBadge = (p) => html`<span class="badge badge--${PHASE[p][1]}">${PHASE[p][0]}</span>`;

// date: the first day to suggest for a new event.
export function eventForm(existing, coaches, onSaved, date) {
  const ev = existing || { kind: 'tournament', members: [], start_date: date, end_date: date };
  const chosen = new Set((existing ? existing.members : []).map((m) => m.employee_id)); const leads = new Set(ev.lead_ids || []);
  const m = modal({
    title: existing ? `Edit ${ev.name}` : 'Add event', submitLabel: existing ? 'Save changes' : 'Add event', wide: true,
    body: html`<div class="grid-2">
      ${field({ name: 'name', label: 'Event name', required: true, value: ev.name, maxLength: 80, placeholder: 'e.g. National Ultimate Championship', full: true })}
      ${field({ name: 'kind', label: 'Type', type: 'select', required: true, value: ev.kind, placeholder: false, options: Object.entries(KINDS).map(([value, label]) => ({ value, label })) })}
      ${field({ name: 'venue', label: 'City / venue', value: ev.venue, maxLength: 120, placeholder: 'e.g. Pune' })}
      ${field({ name: 'start_date', label: 'Start date', type: 'date', required: true, value: ev.start_date })}
      ${field({ name: 'end_date', label: 'End date', type: 'date', required: true, value: ev.end_date })}
      ${field({ name: 'hosted', label: 'Who hosts it?', type: 'radio', required: true, value: existing ? String(ev.hosted) : '', options: HOST })}
      <div class="field field--full"><label>Coaches going <span class="req" aria-hidden="true">*</span></label>
        <div class="pick-list ev-team" role="group" aria-label="Coaches going">${coaches.map((c) => html`<div><label><input type="checkbox" data-member value="${c.id}" ${chosen.has(c.id) ? raw('checked') : ''}> ${c.full_name}</label><label class="ev-team__lead"><input type="checkbox" data-lead value="${c.id}" aria-label="${c.full_name} is in charge" ${leads.has(c.id) ? raw('checked') : ''}> In charge</label></div>`)}</div>
        <small class="hint">Tick “In charge” for one coach or more. Everyone chosen gets a notification.</small><small class="error" data-member-err></small></div>
      ${field({ name: 'notes', label: 'Notes', type: 'textarea', value: ev.notes, maxLength: 500, full: true })}
    </div>`,
    onSubmit: async (form) => {
      const v = formValues(form);
      v.member_ids = [...m.el.querySelectorAll('[data-member]:checked')].map((x) => Number(x.value));
      if (!v.hosted) throw Object.assign(new Error('Say who hosts it.'), { fields: { hosted: 'Choose one.' } });
      v.lead_ids = [...m.el.querySelectorAll('[data-lead]:checked')].map((x) => Number(x.value));
      if (!v.member_ids.length) { m.el.querySelector('[data-member-err]').textContent = 'Choose at least one coach.'; throw Object.assign(new Error('Choose at least one coach.'), { fields: {} }); }
      const saved = await (existing ? api.put(`/events/${ev.id}`, v) : api.post('/events', v));
      toast(`${existing ? 'Event saved.' : 'Event added.'}${saved.people ? ` ${saved.told} of ${saved.people} coach${saved.people === 1 ? '' : 'es'} got a notification.` : ''}`);
      await onSaved(saved.id);
    },
  });
  // A coach in charge is always one of the coaches going.
  m.el.querySelector('.ev-team').addEventListener('change', (e) => { const row = e.target.closest('div'); const [going, lead] = [row.querySelector('[data-member]'), row.querySelector('[data-lead]')]; if (e.target === lead && lead.checked) going.checked = true; if (e.target === going && !going.checked) lead.checked = false; });
}

export function dutyForm(ev, member, onSaved) {
  const m = modal({
    title: `Event duty · ${member.full_name}`, submitLabel: 'Save duty dates',
    body: html`<p class="muted">${ev.name}. Use this when a coach forgot to tap on their phone, or the dates are wrong.</p>
      <div class="grid-2">
        ${field({ name: 'start_date', label: 'Checked in on (left)', type: 'date', required: true, value: member.trip_start || ev.start_date })}
        ${field({ name: 'end_date', label: 'Checked out on (returned)', type: 'date', value: member.trip_end || '', hint: 'Leave empty while still away.' })}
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
  const SHOW = { upcoming: ['Upcoming', (r) => r.phase === 'upcoming'], ongoing: ['Ongoing', (r) => r.phase === 'ongoing'], late: ['Over, not closed', late], unsaid: ['Say if it took place', (r) => r.phase === 'completed' && !r.outcome && !r.closed], ...(rich ? { overdue: ['Money past deadline', (r) => r.overdue && !r.closed] } : {}), closed: ['Closed', (r) => r.closed] };
  const asked = c.query.show || c.query.phase || c.query.state || c.query.result || c.query.money || ''; const n = (k) => rows.filter(SHOW[k][1]).length;
  el.innerHTML = String(html`<div class="page-head"><p class="muted">Open an event to see what to do next.</p><div class="page-actions"><button class="btn btn--primary" data-add>Add event</button></div></div>
    ${rows.length ? html`<div class="stats">${stat({ label: 'Upcoming', value: n('upcoming'), href: show({ show: 'upcoming' }) })}${stat({ label: 'Ongoing', value: n('ongoing'), tone: 'green', href: show({ show: 'ongoing' }) })}${stat({ label: 'Over, not closed', value: n('late'), tone: n('late') ? 'amber' : '', href: show({ show: 'late' }) })}${rich ? stat({ label: 'Money past deadline', value: n('overdue'), tone: n('overdue') ? 'red' : '', href: show({ show: 'overdue' }) }) : ''}</div>` : ''}<section class="card" data-table></section>`);
  dataTable($('[data-table]', el), {
    rows, noun: 'event', searchKeys: ['name', 'venue', 'lead_name'], searchPlaceholder: 'Search event, city or coach', initialSort: { key: 'start_date', dir: 'desc' },
    filters: [{ key: 'show', label: 'Show', value: SHOW[asked] ? asked : '', options: Object.entries(SHOW).map(([value, [label]]) => ({ value, label })), match: (r, v) => SHOW[v][1](r) }, { key: 'host', label: 'Host', value: c.query.host || '', options: [{ value: 'us', label: 'We host' }, { value: 'away', label: 'We go' }], match: (r, v) => r.hosted === (v === 'us') }],
    emptyTitle: 'No events yet', emptyText: 'Add a tournament or camp and choose the coaches who are going.',
    columns: [
      { key: 'name', label: 'Event', render: (r) => html`<a class="strong" href="#/events/${r.id}">${r.name}</a><br><span class="muted small">${r.hosted ? 'We host' : 'We go'}${r.venue ? `, ${r.venue}` : ''}</span>` },
      { key: 'start_date', label: 'Date', render: (r) => html`<span class="nowrap">${fmtDate(r.start_date)}</span>${r.end_date === r.start_date ? '' : html`<br><span class="muted small nowrap">to ${fmtDate(r.end_date)}</span>`}` },
      { key: 'lead_name', label: 'In charge', render: (r) => r.lead_name || html`<span class="muted">Not chosen</span>` },
      { key: 'players_going', label: 'Going', render: (r) => html`${r.members} coach${r.members === 1 ? '' : 'es'}<br><span class="muted small">${r.players_going} player${r.players_going === 1 ? '' : 's'}</span>` },
      ...(rich ? [{ key: 'used_paise', label: 'Budget', render: (r) => html`${r.approved_paise ? html`<span class="${r.used_paise > r.approved_paise ? 'text-red' : ''}">${rupees(r.used_paise)} of ${rupees(r.approved_paise)}</span>` : html`<span class="muted">Not approved</span>`}${r.to_come_paise ? html`<br><span class="small ${r.overdue ? 'text-red' : 'muted'}">${rupees(r.to_come_paise)} to take back</span>` : ''}` }] : []),
      { key: 'phase', label: 'Status', render: (r) => (r.closed ? html`<span class="badge badge--grey">Closed</span>` : r.outcome === 'cancelled' ? html`<span class="badge badge--red">Did not take place</span>` : phaseBadge(r.phase)) },
    ],
  });
  el.addEventListener('click', (e) => { if (e.target.closest('[data-add]')) eventForm(null, coaches, async (id) => c.navigate(`/events/${id}`)); });
}
