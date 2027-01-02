// One event, one thing at a time: the overview says what to do next, and each tab holds one subject.
import { api } from '../api.js';
import { html, raw, $, applyWidths, busy, modal, confirmDialog, field, formValues, toast, dataTable, fmtDate, fmtDateTime } from '../ui.js';
import { rupees } from '../pay.js';
import { copyRows } from '../students.js';
import { reminderState, turnOn } from '/m/push.js';
import { dutyForm as giveForm } from './duties.js';
import { KINDS, phaseBadge, eventForm, dutyForm } from './events.js';

const CATEGORY = { travel: 'Travel', stay: 'Stay', food: 'Food', entry: 'Entry fee', kit: 'Kit', other: 'Other' };
const STATUS = { maybe: 'Not decided', going: 'Going', not_going: 'Not going' };
const RETURN = { done: ['All back', 'green'], part: ['Part back', 'amber'], due: ['To come', 'blue'], overdue: ['Past deadline', 'red'] };
const opts = (map) => Object.entries(map).map(([value, label]) => ({ value, label: Array.isArray(label) ? label[0] : label }));
const amount = (p) => (p == null ? '' : String(p / 100));
const pill = (text, tone) => html`<span class="badge badge--${tone}">${text}</span>`;

export async function render(el, c) {
  const id = c.params.id; const at = `/events/${id}`; let ev; let p; let push = null; let coachList = null;
  const load = async () => { [ev, p] = await Promise.all([api.get(at), api.get(`${at}/plan`)]); };
  await load();
  const rich = !!p.money;
  if (rich && p.manager_id === c.me.user.id) push = await reminderState().catch(() => null);
  const show = (s) => `#/events/${id}?show=${s}`;

  // Old links and notifications name a section; each one now lives in a tab.
  const TABS = [['overview', 'Overview'], ...(rich ? [['budget', 'Budget']] : []), ['coaches', 'Coaches'], ['players', 'Players'], ['checklist', 'Checklist'], ['finish', 'Finish']];
  const ALIAS = { steps: 'overview', host: 'coaches', returns: 'budget', close: 'finish' };
  const tabOf = (k) => { const t = ALIAS[k] || k; return TABS.some(([x]) => x === t) ? t : 'overview'; };
  let tab = tabOf(c.query.show);
  // What to say for the first open step, and the button that does it. A value starting with # opens a tab.
  const NEXT = {
    'Main in charge chosen': ['Choose who is in charge', 'Choose coaches', 'edit'], 'Budget made in time': ['Make the budget', 'Set budget', 'budget'], 'Pre-budget approved': ['Get the budget approved', 'Add the approval', 'budget'], 'Budget sheet link added': ['Add the budget sheet link', 'Add link', 'budget'],
    'Every coach has said if they are going': ['Find out which coaches are going', 'Open coaches', '#coaches'], 'Coaches have filled their checklist': ['Ask the coaches to fill their checklist', 'Open coaches', '#coaches'], 'Player list is final': ['Make the player list final', 'Open players', '#players'],
    'Organiser’s checklist done': ['Finish the organiser’s checklist', 'Open checklist', '#checklist'], 'All money is back': ['Take back the money', 'Open budget', '#budget'], 'Confirmed if it took place': ['Say if the event took place', 'Answer', '#finish'],
  };
  const button = ([, label, to]) => (to[0] === '#' ? html`<a class="btn btn--primary" href="${show(to.slice(1))}" data-tab="${to.slice(1)}">${label}</a>` : html`<button type="button" class="btn btn--primary" data-act="${to}">${label}</button>`);
  const open = (k) => (k === 'checklist' ? p.checklist.filter((i) => i.side === 'admin' && !i.done_at).length : p.steps.filter((x) => !x.done && tabOf(x.section) === k && (x.label !== 'Confirmed if it took place' || p.info.started)).length);

  const overview = (lock) => {
    const gone = p.info.outcome === 'cancelled'; const over = p.today > ev.end_date; const left = p.steps.filter((x) => !x.done && (x.label !== 'Confirmed if it took place' || p.info.started));
    const first = gone ? null : (over && left.find((x) => x.label === 'Confirmed if it took place')) || left[0];
    const next = first && NEXT[first.label] ? { step: NEXT[first.label], detail: /^\d+ of \d+$/.test(first.detail) ? `${first.detail} done` : first.detail } : rich && (gone || p.closing.ended) ? { step: ['Close the event', 'Open closing', '#finish'], detail: gone ? 'It did not take place.' : 'Everything else is done.' } : null;
    const m = p.money; const items = p.checklist.filter((i) => i.side === 'admin');
    const say = {
      budget: () => (m.to_come_paise ? `${rupees(m.to_come_paise)} still to come back` : m.approved_paise != null ? `${rupees(m.used_paise)} used of ${rupees(m.approved_paise)}` : p.budget.planned_paise != null ? `${rupees(p.budget.planned_paise)} planned, not approved` : `Make it by ${fmtDate(p.budget_due)}`),
      coaches: () => `${p.coaches_going} of ${ev.members.length} going${p.info.lead_name ? `, ${p.info.lead_name} in charge` : ''}`,
      players: () => (p.players.length ? (p.info.started ? `${p.players.filter((x) => x.played).length} took part of ${p.players_going} going` : `${p.players_going} going`) : 'No players yet'),
      checklist: () => `${items.filter((i) => i.done_at).length} of ${items.length} done`,
      finish: () => (lock ? 'Closed' : p.info.outcome === 'held' ? 'Took place, not closed yet' : gone ? 'Did not take place' : p.info.started ? 'Did it take place?' : `After ${fmtDate(ev.end_date)}`),
    };
    const state = (k) => (k === 'finish' ? (lock ? pill('Closed', 'green') : p.info.started || gone ? pill('To do', 'amber') : pill('Later', 'grey')) : open(k) ? pill(`${open(k)} to do`, 'amber') : pill('Done', 'green'));
    return html`${lock || !next ? '' : html`<section class="ev-next"><div><p>Do this next</p><h3>${next.step[0]}</h3><span class="muted">${next.detail}</span></div>${button(next.step)}</section>`}
      ${!lock && !next ? html`<section class="ev-next is-ready"><div><p>All set</p><h3>Nothing is left to do now</h3><span class="muted">You can close the event from ${fmtDate(ev.end_date)}.</span></div></section>` : ''}
      <nav class="card ev-rows" aria-label="Parts of the event">${TABS.slice(1).map(([k, label]) => html`<a href="${show(k)}" data-tab="${k}"><strong>${label}</strong><span>${say[k]()}</span>${state(k)}</a>`)}</nav>
      ${ev.notes ? html`<section class="card"><h2 class="card__title">Notes</h2><p class="ev-notes">${ev.notes}</p></section>` : ''}`; };

  const duties = (lock) => html`<section class="card"><header class="card__head"><h2 class="card__title">Responsibilities</h2>${lock ? '' : html`<button type="button" class="btn btn--sm" data-act="give">Give a responsibility</button>`}</header>
      ${p.duties.length ? html`<ul class="ev-steps">${p.duties.map((d) => html`<li class="${d.done_at ? 'is-done' : ''}"><span class="ev-dot" aria-hidden="true">${d.done_at ? '✓' : ''}</span><span><strong>${d.title}</strong><br><span class="muted small">${d.full_name}${d.note ? ` · ${d.note}` : ''}</span></span><span class="muted">${d.done_at ? `Done ${fmtDate(d.done_at.slice(0, 10))}` : d.due_date ? `By ${fmtDate(d.due_date)}` : 'Open'}</span></li>`)}</ul>` : html`<p class="muted flat">None yet.</p>`}</section>`;

  const outcome = (lock) => { const i = p.info;
    return html`<section class="card"><h2 class="card__title">Did the event take place?</h2>${i.outcome ? html`<p class="flat ev-btns">${i.outcome === 'held' ? pill('Yes, it took place', 'green') : pill('No, it did not take place', 'red')}${lock ? '' : html`<button type="button" class="linkish" data-act="unsay">Change</button>`}</p>`
      : lock ? html`<p class="muted flat">Not answered.</p>` : html`${i.started ? '' : html`<p class="muted flat">The event has not started. If it is called off, say so here.</p>`}<div class="ev-btns ev-result">${i.started ? html`<button type="button" class="btn btn--primary" data-act="held">Yes, it took place</button>` : ''}<button type="button" class="btn" data-act="cancelled">${i.started ? 'No, it did not' : 'Event is called off'}</button></div>`}</section>`; };

  const budget = (lock) => { const m = p.money; const b = p.budget; const pct = m.approved_paise ? Math.round((Math.max(0, m.used_paise) / m.approved_paise) * 100) : 0; const over = m.left_paise != null && m.left_paise < 0;
    return html`<section class="card" id="ev-budget"><header class="card__head"><h2 class="card__title">Budget</h2>${lock ? '' : html`<button type="button" class="btn btn--sm" data-act="budget">${b.planned_paise || b.approved_paise ? 'Change budget' : 'Set budget'}</button>`}</header>
      ${b.planned_paise == null && !b.approved_paise ? html`<p class="flat ${!lock && p.budget_due < p.today ? 'text-red' : 'muted'}">${lock ? 'No budget was made.' : p.budget_due < p.today ? `No budget yet. It was due on ${fmtDate(p.budget_due)}.` : `No budget yet. Make it by ${fmtDate(p.budget_due)}.`}</p>` : html`<div class="ev-money"><div><span>Approved</span><strong>${b.approved_paise ? rupees(b.approved_paise) : '—'}</strong><small>${b.approved_paise ? `by ${b.approved_by}, ${fmtDate(b.approved_on)}` : `${rupees(b.planned_paise)} planned`}</small></div>
        <div><span>Used</span><strong>${rupees(m.used_paise)}</strong><small>${m.received_paise ? `${rupees(m.spent_paise)} spent, ${rupees(m.received_paise)} came back` : 'spent so far'}</small></div>
        <div><span>${over ? 'Over by' : 'Left'}</span><strong class="${over ? 'text-red' : 'text-green'}">${m.left_paise == null ? '—' : rupees(Math.abs(m.left_paise))}</strong><small>${m.left_paise == null ? 'after approval' : m.to_come_paise ? `${rupees(m.to_come_paise)} more will come back` : `${pct}% used`}</small></div></div>
      ${m.approved_paise ? html`<div class="ev-bar ${over ? 'is-over' : ''}"><span class="pctbars__track"><span class="pctbars__fill" data-w="${Math.min(100, pct)}"></span></span></div>` : ''}
      <p class="flat">${b.sheet_url ? html`<a href="${b.sheet_url}" target="_blank" rel="noopener noreferrer">Open the budget sheet</a>` : html`<span class="muted">No budget sheet link yet.</span>`}</p>`}</section>
      <section class="card"><header class="card__head"><h2 class="card__title">Expenses</h2>${lock ? '' : html`<button type="button" class="btn btn--sm" data-act="expense">Add expense</button>`}</header>${p.expenses.length ? html`<div data-expenses></div>` : html`<p class="muted flat">None yet. Add each cost as it is paid.</p>`}</section>`; };

  const returns = (lock) => html`<section class="card" id="ev-returns"><header class="card__head"><h2 class="card__title">Money to take back</h2>${lock ? '' : html`<button type="button" class="btn btn--sm" data-act="return">Add person</button>`}</header>
    ${p.returns.length ? html`<ul class="ev-returns">${p.returns.map((r) => html`<li><div class="ev-ret"><div><strong>${r.person_name}</strong> ${pill(...RETURN[r.state])}<br><span class="muted small">${r.person_kind === 'other' ? '' : `${r.person_kind === 'player' ? 'Player' : 'Coach'} · `}Deadline ${fmtDate(r.due_date)}${r.note ? ` · ${r.note}` : ''}</span></div>
        <div class="ev-ret__sum"><strong>${rupees(r.amount_paise)}</strong><span class="muted small">${rupees(r.received_paise)} back, ${rupees(r.left_paise)} left</span></div></div>
      ${r.payments.length ? html`<ul class="ev-pays">${r.payments.map((y) => html`<li>${rupees(y.amount_paise)} received on ${fmtDate(y.paid_on)}${y.noted_by ? `, ticked by ${y.noted_by}` : ''}${lock ? '' : html` <button type="button" class="linkish" data-act="unpay" data-id="${r.id}" data-pay="${y.id}">Undo</button>`}</li>`)}</ul>` : ''}
      ${lock ? '' : html`<div class="ev-ret__act"><label class="check"><input type="checkbox" data-act="half" data-id="${r.id}" ${r.received_paise * 2 >= r.amount_paise ? raw('checked disabled') : ''}> Half received</label><label class="check"><input type="checkbox" data-act="full" data-id="${r.id}" ${r.left_paise ? '' : raw('checked disabled')}> Full received</label>
        ${r.left_paise ? html`<button type="button" class="btn btn--sm" data-act="other" data-id="${r.id}">Other amount</button>` : ''}<button type="button" class="btn btn--sm btn--ghost" data-act="edit-return" data-id="${r.id}">Edit</button></div>`}</li>`)}</ul>` : html`<p class="muted flat">Nobody owes money. If you sponsor someone, add who returns how much and by when.</p>`}</section>`;

  const coaches = (lock) => html`<section class="card" id="ev-coaches"><header class="card__head"><h2 class="card__title">Coaches</h2>${lock ? '' : html`<button type="button" class="btn btn--sm" data-act="edit">${p.info.lead_ids.length ? 'Change coaches' : 'Choose who is in charge'}</button>`}</header>
    <ul class="ev-people">${ev.members.map((m) => { const r = p.coaches.find((x) => x.employee_id === m.employee_id); return html`<li class="ev-person"><div><strong>${m.full_name}</strong> ${p.info.lead_ids.includes(m.employee_id) ? pill('In charge', 'blue') : ''}${r.going == null ? pill('No answer yet', 'amber') : r.going ? pill('Going', 'green') : pill('Not going', 'grey')}<br>
      <span class="muted small">${r.going === false ? '' : `Checklist ${r.ticked} of ${r.total}${r.filled ? ', filled' : ''} · `}${!m.trip_id ? 'not left yet' : m.trip_end ? `away ${fmtDate(m.trip_start)} to ${fmtDate(m.trip_end)}` : `away since ${fmtDate(m.trip_start)}`}${r.note ? html`<br>${r.note}` : ''}</span></div>
      <span class="ev-btns">${lock ? '' : html`<button type="button" class="btn btn--sm btn--ghost" data-act="coach" data-id="${m.employee_id}">Going or not</button>`}<button type="button" class="btn btn--sm btn--ghost" data-act="duty" data-id="${m.employee_id}">Travel dates</button></span></li>`; })}</ul></section>`;

  const players = (lock) => { const final = !!p.players_final_at; const took = p.players.filter((x) => x.played).length;
    return html`<section class="card" id="ev-players"><header class="card__head"><h2 class="card__title">Players ${final ? pill('Final list', 'green') : pill('Draft', 'grey')}</h2><span class="ev-btns">${lock ? '' : html`${final ? '' : html`<button type="button" class="btn btn--sm btn--primary" data-act="add-players">Add players</button>`}<button type="button" class="btn btn--sm btn--ghost" data-act="final">${final ? 'Change back to draft' : 'Make list final'}</button>`}</span></header>
      ${p.players.length ? html`<div class="ev-took"><p class="flat">${p.info.started ? html`<strong>${took}</strong> of ${p.players_going} going took part` : html`<strong>${p.players_going}</strong> going. Tick who took part once the event starts.`}</p><span class="ev-btns">${!lock && p.info.started && p.players.some((x) => x.status === 'going' && !x.played) ? html`<button type="button" class="btn btn--sm" data-act="all-played">Everyone going took part</button>` : ''}<button type="button" class="btn btn--sm btn--ghost" data-act="copy-players">Copy for Google Sheets</button></span></div><div data-players></div>` : html`<p class="muted flat">None yet. Add them from the student lists or type their names.</p>`}</section>`; };

  const lists = (lock) => { const box = (side, title, hint) => { const items = p.checklist.filter((i) => i.side === side); return html`<div><h3>${title}</h3><p class="muted small">${hint}</p>
      <ul class="ev-check">${items.map((i) => html`<li>${side === 'admin' ? html`<label class="check"><input type="checkbox" data-act="tick" data-id="${i.id}" ${i.done_at ? raw('checked') : ''} ${lock ? raw('disabled') : ''}> <span>${i.title}${i.done_at ? html`<br><small class="muted">Closed on ${fmtDateTime(i.done_at)}, ${i.done_by || 'Removed user'}</small>` : ''}</span></label>`
        : html`<span>${i.title}<br><small class="muted">${i.coaches.length ? `Done by ${i.coaches.join(', ')}` : 'Nobody yet'}</small></span>`}${lock ? '' : html`<button type="button" class="linkish small" data-act="drop-item" data-id="${i.id}" aria-label="Remove ${i.title}">Remove</button>`}</li>`)}</ul>
      ${lock ? '' : html`<form class="ev-add" data-add-item="${side}" novalidate><label class="sr-only" for="add-${side}">New item</label><input id="add-${side}" name="title" type="text" maxlength="120" placeholder="Add an item"><button class="btn btn--sm" type="submit">Add</button></form>`}</div>`; };
    return html`<section class="card" id="ev-checklist"><div class="ev-lists">${box('admin', 'Organiser', 'Tick each thing when it is done. The date is saved.')}${box('coach', 'Coaches', 'Each coach ticks these in the phone app.')}</div></section>`; };

  const closing = () => { const k = p.closing; const line = (a, who) => html`<li class="${a ? 'is-done' : ''}"><span class="ev-dot" aria-hidden="true">${a ? '✓' : ''}</span><span>${a ? html`<strong>${a.name || 'Removed user'}</strong> approved` : who}</span><span class="muted">${a ? fmtDateTime(a.at) : 'Waiting'}</span></li>`;
    const why = !p.manager_id ? 'Choose who follows up first.' : !k.ended ? `You can approve from ${fmtDate(ev.end_date)}, the last day.` : p.money.to_come_paise ? `${rupees(p.money.to_come_paise)} is still to come back.` : k[k.mine] ? 'You have approved. The other approval is still needed.' : '';
    return html`<section class="card" id="ev-close"><header class="card__head"><h2 class="card__title">Close the event</h2>${p.closed ? '' : html`<button type="button" class="btn btn--sm" data-act="manager">Change person or reminder</button>`}</header>
      <p class="flat">${p.manager_name ? html`<strong>${p.manager_name}</strong> follows up this event.${p.closed ? '' : html` A notification goes out every ${p.remind_days} days until the event is closed. Next: ${fmtDate(p.next_reminder)}.`}` : html`<strong>Nobody follows up this event yet</strong>, so no reminder goes out.`}</p>
      ${push && push.state !== 'on' && !p.closed ? html`<p class="notice">${push.state === 'off' ? html`Notifications are off on this device. <button type="button" class="btn btn--sm" data-act="push">Turn on notifications</button>` : push.text}</p>` : ''}
      <ul class="ev-steps">${line(k.first, p.manager_name || 'The person who follows up')}${line(k.second, 'Another Super Admin')}</ul>
      <div class="ev-btns">${p.closed ? '' : html`<button type="button" class="btn btn--primary" data-act="close" ${why ? raw('disabled') : ''}>Approve closing</button>`}${k.first || k.second ? html`<button type="button" class="btn" data-act="reopen">${p.closed ? 'Reopen event' : 'Withdraw approval'}</button>` : ''}</div>
      ${p.closed ? '' : html`<p class="muted small">${why || 'Check what is pending before you approve.'} A change after an approval clears it.</p>`}</section>`; };

  function draw() {
    const lock = p.closed; const m = p.money;
    const pane = (k, body) => html`<div class="ev-pane" data-pane="${k}" ${k === tab ? '' : raw('hidden')}>${body}</div>`;
    el.innerHTML = String(html`<div class="page-head"><div><a class="link" href="#/events">← All events</a><h2 class="ev-title">${ev.name}</h2>
        <p class="ev-meta">${lock ? pill('Closed', 'grey') : p.info.outcome === 'cancelled' ? pill('Did not take place', 'red') : phaseBadge(ev.phase)}<span>${fmtDate(ev.start_date)}${ev.end_date === ev.start_date ? '' : ` to ${fmtDate(ev.end_date)}`}</span>${ev.venue ? html`<span>${ev.venue}</span>` : ''}<span>${KINDS[ev.kind]}, ${p.info.hosted ? 'we host' : 'we go'}</span></p></div>
      ${lock ? '' : html`<div class="page-actions"><button type="button" class="btn btn--ghost" data-act="delete">Delete</button><button type="button" class="btn" data-act="edit">Edit event</button></div>`}</div>
      ${lock ? html`<p class="notice">This event is closed and can only be read.</p>` : ''}
      <nav class="tabs ev-tabs" aria-label="Event sections">${TABS.map(([k, label]) => { const n = k === 'overview' || lock ? 0 : open(k); return html`<a class="tab ${k === tab ? 'is-active' : ''}" href="${show(k)}" data-tab="${k}" ${k === tab ? raw('aria-current="page"') : ''}>${label}${n ? html`<span class="ev-count">${n}<span class="sr-only"> to do</span></span>` : ''}</a>`; })}</nav>
      ${pane('overview', overview(lock))}${rich ? pane('budget', html`${budget(lock)}${returns(lock)}`) : ''}${pane('coaches', html`${coaches(lock)}${duties(lock)}`)}${pane('players', players(lock))}${pane('checklist', lists(lock))}${pane('finish', html`${outcome(lock)}${rich ? closing() : ''}`)}`);
    const none = { sortable: false, key: '_a', label: '' };
    if (rich && p.expenses.length) dataTable($('[data-expenses]', el), { rows: p.expenses, noun: 'expense', searchKeys: ['title'], searchPlaceholder: 'Search expenses', initialSort: { key: 'spent_on', dir: 'desc' }, filters: [{ key: 'category', label: 'Type', options: opts(CATEGORY) }], emptyTitle: 'No expenses yet', emptyText: 'Add each cost as it is paid.',
      columns: [{ key: 'title', label: 'What for' }, { key: 'category', label: 'Type', render: (r) => CATEGORY[r.category] }, { key: 'spent_on', label: 'Date', render: (r) => fmtDate(r.spent_on) }, { key: 'amount_paise', label: 'Amount', className: 'num', render: (r) => rupees(r.amount_paise) }, ...(lock ? [] : [{ ...none, render: (r) => html`<button type="button" class="btn btn--sm" data-act="edit-expense" data-id="${r.id}">Edit</button>` }])] });
    const final = lock || !!p.players_final_at;
    if (p.players.length) dataTable($('[data-players]', el), { rows: p.players, noun: 'player', pageSize: 200, searchKeys: ['full_name', 'coach_name'], searchPlaceholder: 'Search player or coach', initialSort: { key: 'full_name', dir: 'asc' }, filters: [{ key: 'played', label: 'Took part', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }], match: (r, v) => r.played === (v === 'yes') }, { key: 'status', label: 'Status', options: opts(STATUS) }], emptyTitle: 'No players yet', emptyText: 'Add them from the student lists or type their names.',
      columns: [{ key: 'full_name', label: 'Player', render: (r) => html`<strong>${r.full_name}</strong>${r.coach_name ? html`<br><span class="muted small">Coach ${r.coach_name}</span>` : ''}` },
        { key: 'status', label: 'Status', render: (r) => (final ? STATUS[r.status] : html`<select data-status="${r.id}" aria-label="Status of ${r.full_name}">${opts(STATUS).map((o) => html`<option value="${o.value}" ${o.value === r.status ? raw('selected') : ''}>${o.label}</option>`)}</select>`) },
        ...(p.info.started ? [{ key: 'played', label: 'Took part', sortValue: (r) => (r.played ? 1 : 0), render: (r) => html`<label class="check"><input type="checkbox" data-act="played" data-id="${r.id}" ${r.played ? raw('checked') : ''} ${lock || (final && r.status !== 'going') ? raw('disabled') : ''}> <span>${r.played ? 'Yes' : 'No'}<span class="sr-only">, ${r.full_name}</span></span></label>` }] : []),
        { key: 'signed_on', label: 'Signature (optional)', render: (r) => (r.status !== 'going' ? html`<span class="muted">Only if going</span>` : html`<label class="check"><input type="checkbox" data-act="sign" data-id="${r.id}" ${r.signed_on ? raw('checked') : ''} ${lock ? raw('disabled') : ''}> ${r.signed_on ? `Taken ${fmtDate(r.signed_on)}` : 'Taken'}</label>`) },
        ...(rich ? [{ key: 'return_left_paise', label: 'To return', className: 'num', render: (r) => (!r.return_count ? html`<span class="muted">—</span>` : r.return_left_paise ? rupees(r.return_left_paise) : html`<span class="text-green">All back</span>`) }] : []),
        ...(final ? [] : [{ ...none, render: (r) => html`<button type="button" class="btn btn--sm btn--ghost" data-act="drop-player" data-id="${r.id}">Remove</button>` }])] });
    applyWidths(el);
  }
  // Redraws with fresh data and keeps the scroll position and what was searched or filtered.
  const TABLES = ['[data-expenses]', '[data-players]'];
  const reload = async () => {
    const y = window.scrollY; await load();
    const kept = TABLES.map((t) => [...el.querySelectorAll(`${t} [data-q], ${t} [data-filter]`)].map((x) => x.value));
    draw();
    TABLES.forEach((t, i) => [...el.querySelectorAll(`${t} [data-q], ${t} [data-filter]`)].forEach((x, k) => { if (kept[i][k]) { x.value = kept[i][k]; x.dispatchEvent(new Event(x.matches('[data-q]') ? 'input' : 'change', { bubbles: true })); } }));
    window.scrollTo(0, y);
  };
  // Something that happens at once. The control is locked while it runs, and a refusal puts the screen back.
  const now = async (control, fn, done) => { control.disabled = true; control.setAttribute('aria-busy', 'true'); try { await fn(); if (done) toast(done); } catch (err) { toast(err.message, 'error'); } await reload(); };

  // ---------- Dialogs ----------
  const budgetForm = () => { const b = p.budget; const m = modal({ title: 'Budget', wide: true, submitLabel: 'Save budget', body: html`<div class="grid-2">
      ${field({ name: 'planned', label: 'Pre-budget (₹)', value: amount(b.planned_paise), maxLength: 11, placeholder: '60000', hint: 'What you expect the event to cost.' })}
      ${field({ name: 'sheet_url', label: 'Budget sheet link', value: b.sheet_url, maxLength: 500, placeholder: 'https://docs.google.com/…' })}
      ${field({ name: 'approved', label: 'The pre-budget is approved', type: 'checkbox', value: !!b.approved_paise })}<span></span>
      ${field({ name: 'approved_amount', label: 'Approved budget (₹)', value: amount(b.approved_paise), maxLength: 11, required: true, placeholder: '50000' })}
      ${field({ name: 'approved_by', label: 'Approved by', value: b.approved_by, maxLength: 80, required: true, placeholder: 'Name of the person who approved' })}
      ${field({ name: 'approved_on', label: 'Approved on', type: 'date', value: b.approved_on || p.today, max: p.today, required: true })}</div>`,
    onSubmit: async (f) => { await api.put(`${at}/budget`, formValues(f)); toast('Budget saved.'); await reload(); } });
    const sync = () => ['approved_amount', 'approved_by', 'approved_on'].forEach((n) => { const x = m.form.elements[n]; x.disabled = !m.form.elements.approved.checked; x.closest('.field').hidden = x.disabled; });
    m.form.elements.approved.addEventListener('change', () => { const f = m.form.elements; if (f.approved.checked && !f.approved_amount.value) f.approved_amount.value = f.planned.value; sync(); }); sync(); };
  const leftButton = (m, label, act) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn--ghost push-left'; b.textContent = label; $('.modal__foot', m.el).prepend(b); b.addEventListener('click', () => { m.close(true); act(); }); };
  const expenseForm = (x) => { const m = modal({ title: x ? 'Edit expense' : 'Add expense', submitLabel: x ? 'Save changes' : 'Add expense', body: html`<div class="stack">${field({ name: 'title', label: 'What for', required: true, maxLength: 80, value: x?.title, placeholder: 'Train tickets, 14 people' })}
      ${field({ name: 'category', label: 'Type', type: 'select', required: true, value: x?.category, options: opts(CATEGORY) })}${field({ name: 'amount', label: 'Amount (₹)', required: true, maxLength: 11, value: amount(x?.amount_paise), placeholder: '12000' })}${field({ name: 'spent_on', label: 'Paid on', type: 'date', required: true, value: x?.spent_on || p.today, max: p.today })}</div>`,
    onSubmit: async (f) => { await (x ? api.put(`${at}/expenses/${x.id}`, formValues(f)) : api.post(`${at}/expenses`, formValues(f))); toast('Expense saved.'); await reload(); } });
    if (x) leftButton(m, 'Delete', () => confirmDialog({ title: 'Delete this expense?', message: `${x.title}, ${rupees(x.amount_paise)}.`, confirmLabel: 'Delete', busyLabel: 'Deleting…', danger: true, onConfirm: async () => { await api.del(`${at}/expenses/${x.id}`); toast('Expense deleted.'); await reload(); } })); };
  const returnForm = (r) => {
    const rest = html`${field({ name: 'amount', label: r ? 'Amount to return (₹)' : 'Amount from each person (₹)', required: true, maxLength: 11, value: amount(r?.amount_paise), placeholder: '5000' })}${field({ name: 'due_date', label: 'Deadline', type: 'date', required: true, value: r?.due_date })}${field({ name: 'note', label: 'What it was for', maxLength: 200, value: r?.note, placeholder: 'Travel and entry fee sponsored' })}`;
    if (r) {
      const m = modal({ title: `Money to take back · ${r.person_name}`, submitLabel: 'Save', body: html`<div class="stack">${rest}</div>`, onSubmit: async (f) => { await api.put(`${at}/returns/${r.id}`, formValues(f)); toast('Saved.'); await reload(); } });
      leftButton(m, 'Delete', () => confirmDialog({ title: 'Delete this entry?', message: `${r.person_name}, ${rupees(r.amount_paise)}.`, confirmLabel: 'Delete', busyLabel: 'Deleting…', danger: true, onConfirm: async () => { await api.del(`${at}/returns/${r.id}`); toast('Entry deleted.'); await reload(); } }));
      return;
    }
    const groups = { player: p.players.filter((x) => x.status !== 'not_going').map((x) => ({ value: `player:${x.id}`, name: x.full_name, more: x.return_left_paise ? `already returns ${rupees(x.return_left_paise)}` : x.coach_name || '' })), coach: ev.members.map((x) => ({ value: `coach:${x.employee_id}`, name: x.full_name, more: '' })) };
    const chosen = new Set();
    const m = modal({ title: 'Money to take back', submitLabel: 'Save', body: html`<div class="stack">${field({ name: 'who', label: 'Who has to return it?', type: 'radio', required: true, value: 'player', options: [{ value: 'player', label: 'Players' }, { value: 'coach', label: 'Coaches' }, { value: 'other', label: 'Someone else' }] })}
        <div class="field" data-people><div class="ev-took"><span class="count-line" role="status" data-n></span><button type="button" class="linkish" data-all></button></div><div class="pick-list" role="group" aria-label="People" data-list></div><small class="error" role="alert" data-people-err></small></div>
        ${field({ name: 'other_name', label: 'Name', required: true, maxLength: 80 })}${rest}</div>`,
    onSubmit: async (f) => {
      const { who, ...v } = formValues(f);
      if (who !== 'other' && !chosen.size) { $('[data-people-err]', m.el).textContent = 'Choose at least one person.'; throw Object.assign(new Error('Choose at least one person.'), { fields: {} }); }
      const x = await api.post(`${at}/returns`, who === 'other' ? { ...v, person: 'other' } : { ...v, people: [...chosen] }); toast(x.added === 1 ? 'Saved.' : `Saved for ${x.added} people.`); await reload();
    } });
    const f = m.form.elements; const list = $('[data-list]', m.el);
    const sync = () => { const who = f.who.value; const all = groups[who] || []; const other = who === 'other';
      f.other_name.disabled = !other; f.other_name.closest('.field').hidden = !other; $('[data-people]', m.el).hidden = other; $('[data-people-err]', m.el).textContent = '';
      list.innerHTML = String(all.length ? html`${all.map((x) => html`<label><input type="checkbox" value="${x.value}" ${chosen.has(x.value) ? raw('checked') : ''}> <span>${x.name}${x.more ? html` <span class="muted small">${x.more}</span>` : ''}</span></label>`)}` : html`<p class="muted flat">No players in this event yet. <button type="button" class="linkish" data-add-players>Add players first</button></p>`);
      count(); };
    const count = () => { $('.form-error', m.el).hidden = true; const all = groups[f.who.value] || []; $('[data-n]', m.el).textContent = all.length ? `${chosen.size} chosen` : ''; const b = $('[data-all]', m.el); b.hidden = all.length < 2; b.textContent = chosen.size === all.length ? 'Clear all' : 'Choose all'; };
    m.el.addEventListener('change', (e) => { if (e.target.name === 'who') { chosen.clear(); sync(); } else if (e.target.closest('[data-list]')) { if (e.target.checked) chosen.add(e.target.value); else chosen.delete(e.target.value); $('[data-people-err]', m.el).textContent = ''; count(); } });
    m.el.addEventListener('click', (e) => { if (e.target.closest('[data-all]')) { const all = groups[f.who.value]; const clear = chosen.size === all.length; chosen.clear(); if (!clear) all.forEach((x) => chosen.add(x.value)); sync(); } if (e.target.closest('[data-add-players]')) { m.close(true); openTab('players'); if (!p.players_final_at) playersForm(); } });
    sync();
  };
  const payForm = (r, how) => { const half = Math.ceil(r.amount_paise / 2) - r.received_paise; const value = how === 'half' ? half : r.left_paise;
    modal({ title: `Money received · ${r.person_name}`, submitLabel: 'Save', body: html`<div class="stack">${how === 'other' ? field({ name: 'amount', label: 'Amount received (₹)', required: true, maxLength: 11, hint: `${rupees(r.left_paise)} is left to come back.` }) : html`<p><strong>${rupees(value)}</strong> came back${how === 'half' ? ', so half is received' : ', so nothing is left'}.</p>`}${field({ name: 'paid_on', label: 'Received on', type: 'date', required: true, value: p.today, max: p.today })}</div>`,
      onSubmit: async (f) => { const x = await api.post(`${at}/returns/${r.id}/payments`, { how, ...formValues(f) }); toast(`${rupees(x.amount_paise)} received.`); await reload(); } }); };
  const coachForm = (e) => { const r = p.coaches.find((x) => x.employee_id === e.employee_id); modal({ title: `Going or not · ${e.full_name}`, body: html`<div class="stack"><p class="muted">Coaches normally answer this in their phone app.</p>${field({ name: 'going', label: 'Is the coach going?', type: 'radio', required: true, value: r.going == null ? '' : String(r.going), options: [{ value: 'true', label: 'Going' }, { value: 'false', label: 'Not going' }] })}
      ${field({ name: 'note', label: 'Travel details', type: 'textarea', maxLength: 300, value: r.note, placeholder: 'Train, seat, arrival time, or why not going' })}</div>`, onSubmit: async (f) => { await api.put(`${at}/coaches/${e.employee_id}`, formValues(f)); toast('Saved.'); await reload(); } }); };
  const managerForm = () => modal({ title: 'Who follows up', body: html`<div class="stack">${field({ name: 'manager_id', label: 'Who follows up', type: 'select', required: true, value: p.manager_id, options: p.managers.map((m) => ({ value: m.id, label: m.display_name })), hint: 'Gets the reminders and gives the first approval to close.' })}
      ${field({ name: 'remind_days', label: 'Remind while the event is open', type: 'radio', required: true, value: p.remind_days, options: [{ value: 7, label: 'Every week' }, { value: 10, label: 'Every 10 days' }, { value: 15, label: 'Every 15 days' }] })}</div>`, onSubmit: async (f) => { await api.put(`${at}/manager`, formValues(f)); toast('Saved.'); await reload(); } });
  const playersForm = async () => {
    const all = c.can('students.manage') ? (await api.get('/students')).students : []; const have = new Set(p.players.map((x) => x.student_id)); const free = all.filter((s) => !have.has(s.id)); const chosen = new Set();
    const m = modal({ title: 'Add players', wide: true, submitLabel: 'Add players', body: html`${all.length ? html`<div class="field"><label for="pl-q">Choose from the student lists</label><input id="pl-q" type="search" maxlength="80" placeholder="Search student or coach"><p class="count-line" role="status" data-n></p><div class="pick-list" role="group" aria-label="Students" data-list></div></div>` : ''}
      ${field({ name: 'names', label: all.length ? 'Or type names, one on each line' : 'Names, one on each line', type: 'textarea', maxLength: 8000, placeholder: 'Aarav Shah' })}`,
    onSubmit: async (f) => { const r = await api.post(`${at}/players`, { names: f.elements.names.value, student_ids: [...chosen] }); toast(`${r.added} added${r.skipped ? `, ${r.skipped} already on the list` : ''}.`); await reload(); } });
    const box = $('[data-list]', m.el); if (!box) return;
    const list = () => { const q = $('#pl-q', m.el).value.trim().toLowerCase(); const hit = free.filter((s) => !q || `${s.full_name} ${s.coach_name}`.toLowerCase().includes(q)); box.innerHTML = String(hit.length ? html`${hit.slice(0, 200).map((s) => html`<label><input type="checkbox" value="${s.id}" ${chosen.has(s.id) ? raw('checked') : ''}> ${s.full_name} <span class="muted small">${s.coach_name}</span></label>`)}` : html`<p class="muted">No student found.</p>`); $('[data-n]', m.el).textContent = `${chosen.size} chosen, ${hit.length} shown${hit.length > 200 ? ' (first 200, search to narrow)' : ''}`; };
    $('#pl-q', m.el).addEventListener('input', list); box.addEventListener('change', (e) => { const n = Number(e.target.value); if (e.target.checked) chosen.add(n); else chosen.delete(n); list(); }); list();
  };

  const ACT = {
    edit: async () => { coachList ||= (await api.get('/employees')); eventForm(ev, coachList.filter((x) => x.status !== 'inactive' || ev.members.some((m) => m.employee_id === x.id)), reload); },
    delete: () => confirmDialog({ title: `Delete ${ev.name}?`, message: c.me.user.role === 'super_admin' ? 'Everything in it is deleted: players, checklists, budget, expenses, money returned, and event duty. Coaches who were on duty may then show as absent on those days. The coaches get a notification. This cannot be undone.' : 'Its players, checklists and coaches’ answers are deleted too. An event with money or travel recorded can only be deleted by a Super Admin.', confirmLabel: 'Delete event', busyLabel: 'Deleting…', danger: true, onConfirm: async () => { await api.del(`${at}?force=1`); toast('Event deleted.'); c.navigate('/events'); } }),
    give: async () => { coachList ||= (await api.get('/employees')); giveForm({ coaches: coachList.filter((x) => x.status !== 'inactive'), eventId: ev.id, onSaved: reload }); },
    held: (n, b) => now(b, () => api.put(`${at}/outcome`, { outcome: 'held' }), 'Saved. The event took place.'), unsay: (n, b) => now(b, () => api.put(`${at}/outcome`, { outcome: null })),
    cancelled: () => confirmDialog({ title: 'The event did not take place?', message: 'Coaches no longer see it on their phones, and it is not counted in their reports. You can change this again.', confirmLabel: 'Did not take place', busyLabel: 'Saving…', onConfirm: async () => { await api.put(`${at}/outcome`, { outcome: 'cancelled' }); toast('Saved.'); await reload(); } }),
    budget: budgetForm, expense: () => expenseForm(), return: () => returnForm(), manager: managerForm, 'add-players': playersForm,
    'edit-expense': (n) => expenseForm(p.expenses.find((x) => x.id === n)), 'edit-return': (n) => returnForm(p.returns.find((x) => x.id === n)),
    half: (n, b) => { b.checked = false; payForm(p.returns.find((x) => x.id === n), 'half'); }, full: (n, b) => { b.checked = false; payForm(p.returns.find((x) => x.id === n), 'full'); }, other: (n) => payForm(p.returns.find((x) => x.id === n), 'other'),
    unpay: (n, b) => confirmDialog({ title: 'Undo this payment?', message: 'The amount counts as still to come back again.', confirmLabel: 'Undo payment', onConfirm: async () => { await api.del(`${at}/returns/${n}/payments/${b.dataset.pay}`); toast('Payment removed.'); await reload(); } }),
    coach: (n) => coachForm(ev.members.find((x) => x.employee_id === n)), duty: (n) => dutyForm(ev, ev.members.find((x) => x.employee_id === n), reload),
    played: (n, b) => now(b, () => api.put(`${at}/players/${n}`, { played: b.checked })), 'all-played': (n, b) => now(b, () => api.post(`${at}/players-played`), 'Everyone going is ticked. Untick who did not play.'),
    'copy-players': () => copyRows([['Player', 'Coach', 'Status', 'Took part', 'Signature', ...(rich ? ['To return (Rs)'] : [])], ...p.players.map((x) => [x.full_name, x.coach_name || '', STATUS[x.status], x.played ? 'Yes' : 'No', x.signed_on ? fmtDate(x.signed_on) : '', ...(rich ? [x.return_count ? x.return_left_paise / 100 : ''] : [])])]),
    sign: (n, b) => now(b, () => api.put(`${at}/players/${n}`, { signed: b.checked })), 'drop-player': (n, b) => now(b, () => api.del(`${at}/players/${n}`), 'Player removed.'),
    final: (n, b) => now(b, () => api.put(`${at}/players-final`, { final: !p.players_final_at })), tick: (n, b) => now(b, () => api.put(`${at}/checklist/${n}`, { done: b.checked })), 'drop-item': (n, b) => now(b, () => api.del(`${at}/checklist/${n}`), 'Item removed.'),
    push: async (n, b) => { try { await busy(b, 'Turning on…', turnOn); toast('Notifications are on.'); } catch (err) { toast(err.message, 'error'); } push = await reminderState().catch(() => null); draw(); },
    close: () => confirmDialog({ title: 'Approve closing?', message: p.pending ? `Still pending: ${p.steps.filter((s) => !s.done).map((s) => s.label).join('; ')}. Approve anyway?` : 'Everything is done. After both approvals the event can only be read.', confirmLabel: 'Approve closing', onConfirm: async () => { const r = await api.post(`${at}/close`); toast(r.closed ? 'The event is closed.' : 'Approved. One more approval is needed.'); await reload(); } }),
    reopen: () => confirmDialog({ title: p.closed ? 'Reopen this event?' : 'Withdraw the approval?', message: p.closed ? 'It can be changed again, and both approvals are needed again.' : 'It has to be approved again before the event can close.', confirmLabel: p.closed ? 'Reopen' : 'Withdraw', onConfirm: async () => { await api.del(`${at}/close`); toast(p.closed ? 'The event is open again.' : 'Approval withdrawn.'); await reload(); } }),
  };
  // Tabs switch in place. The address keeps the tab, so a reload or a shared link opens the same one.
  const openTab = (k) => { tab = k; history.replaceState(null, '', show(k)); for (const x of el.querySelectorAll('[data-pane]')) x.hidden = x.dataset.pane !== k; for (const x of el.querySelectorAll('.ev-tabs a')) { const on = x.dataset.tab === k; x.classList.toggle('is-active', on); if (on) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); } window.scrollTo(0, 0); };
  el.addEventListener('click', (e) => { const a = e.target.closest('a[data-tab]'); if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); const inTabs = !!a.closest('.ev-tabs'); openTab(a.dataset.tab); if (!inTabs) $(`.ev-tabs [data-tab="${a.dataset.tab}"]`, el).focus(); });
  el.addEventListener('click', async (e) => { const b = e.target.closest('[data-act]'); if (!b || b.disabled) return; try { await ACT[b.dataset.act](Number(b.dataset.id), b); } catch (err) { toast(err.message, 'error'); } });
  el.addEventListener('change', (e) => { const s = e.target.closest('[data-status]'); if (s) now(s, () => api.put(`${at}/players/${s.dataset.status}`, { status: s.value })); });
  el.addEventListener('submit', (e) => { const f = e.target.closest('[data-add-item]'); if (!f) return; e.preventDefault(); const title = f.elements.title.value.trim(); if (title) now($('button', f), () => api.post(`${at}/checklist`, { side: f.dataset.addItem, title })); });
  draw();
}
