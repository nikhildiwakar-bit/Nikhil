// One event on one page: budget, money to take back, coaches, players, checklists, closing.
import { api } from '../api.js';
import { html, raw, $, applyWidths, busy, modal, confirmDialog, field, formValues, toast, stat, dataTable, fmtDate, fmtDateTime } from '../ui.js';
import { rupees } from '../pay.js';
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

  const steps = () => html`<section class="card" id="ev-steps"><header class="card__head"><h2 class="card__title">What is pending</h2><span class="muted">${p.steps.length - p.pending} of ${p.steps.length} done</span></header>
    <ul class="ev-steps">${p.steps.map((s) => html`<li class="${s.done ? 'is-done' : ''}"><span class="ev-dot" aria-hidden="true">${s.done ? '✓' : ''}</span><a href="${show(s.section)}">${s.label}</a><span class="muted">${s.detail}<span class="sr-only">${s.done ? ', done' : ', pending'}</span></span></li>`)}</ul></section>`;

  const host = (lock) => { const i = p.info; const answer = i.outcome === 'held' ? pill('Yes, it took place', 'green') : i.outcome ? pill('No, it did not take place', 'red') : i.started ? pill('Not confirmed yet', 'amber') : html`<span class="muted">Not started</span>`;
    return html`<section class="card" id="ev-host"><header class="card__head"><h2 class="card__title">Main in charge and responsibilities</h2>${lock ? '' : html`<span class="ev-btns"><button type="button" class="btn btn--sm" data-act="edit">${i.lead_id ? 'Change' : 'Choose main in charge'}</button><button type="button" class="btn btn--sm btn--primary" data-act="give">Give a responsibility</button></span>`}</header>
      <dl class="ev-facts"><div><dt>Main in charge</dt><dd>${i.lead_name ? html`<strong>${i.lead_name}</strong>` : pill('Not chosen', 'amber')}</dd></div><div><dt>Host</dt><dd>${i.hosted ? 'We host it (internal)' : 'We go to it (outside)'}</dd></div><div><dt>Did it take place?</dt><dd>${answer}</dd></div></dl>
      ${lock ? '' : html`<div class="ev-btns ev-result">${i.outcome ? html`<button type="button" class="btn btn--sm" data-act="unsay">Change answer</button>` : html`${i.started ? html`<button type="button" class="btn btn--sm btn--primary" data-act="held">Yes, it took place</button>` : ''}<button type="button" class="btn btn--sm" data-act="cancelled">Did not take place</button>`}</div>`}
      ${p.duties.length ? html`<ul class="ev-steps">${p.duties.map((d) => html`<li class="${d.done_at ? 'is-done' : ''}"><span class="ev-dot" aria-hidden="true">${d.done_at ? '✓' : ''}</span><span><strong>${d.title}</strong><br><span class="muted small">${d.full_name}${d.note ? ` · ${d.note}` : ''}</span></span><span class="muted">${d.done_at ? `Done ${fmtDate(d.done_at.slice(0, 10))}` : d.due_date ? `By ${fmtDate(d.due_date)}` : 'Open'}</span></li>`)}</ul>` : html`<p class="muted flat">No responsibility given for this event yet.</p>`}</section>`; };

  const budget = (lock) => { const m = p.money; const b = p.budget; const pct = m.approved_paise ? Math.round((Math.max(0, m.used_paise) / m.approved_paise) * 100) : 0; const over = m.left_paise != null && m.left_paise < 0;
    return html`<section class="card" id="ev-budget"><header class="card__head"><h2 class="card__title">Budget and expenses</h2>${lock ? '' : html`<button type="button" class="btn btn--sm" data-act="budget">${b.planned_paise || b.approved_paise ? 'Change budget' : 'Set budget'}</button>`}</header>
      <dl class="ev-facts"><div><dt>Pre-budget</dt><dd>${rupees(b.planned_paise)}</dd></div>
        <div><dt>Approved budget</dt><dd>${b.approved_paise ? html`${rupees(b.approved_paise)} <span class="muted small">by ${b.approved_by}, ${fmtDate(b.approved_on)}</span>` : pill('Not approved yet', 'amber')}</dd></div>
        <div><dt>Budget sheet</dt><dd>${b.sheet_url ? html`<a href="${b.sheet_url}" target="_blank" rel="noopener noreferrer">Open sheet</a>` : html`<span class="muted">No link yet</span>`}</dd></div></dl>
      ${b.planned_paise == null && !b.approved_paise && !lock && !p.info.outcome ? html`<p class="${p.budget_due < p.today ? 'text-red' : 'text-amber'} flat">${p.budget_due < p.today ? `The budget was due on ${fmtDate(p.budget_due)}.` : `Make the budget by ${fmtDate(p.budget_due)}.`}</p>` : ''}
      <dl class="ev-sum"><div><dt>Spent</dt><dd>${rupees(m.spent_paise)}</dd></div><div><dt>Money received back</dt><dd>− ${rupees(m.received_paise)}</dd></div><div class="is-total"><dt>Budget used</dt><dd>${rupees(m.used_paise)}</dd></div></dl>
      ${m.approved_paise ? html`<div class="ev-bar ${over ? 'is-over' : ''}"><span class="pctbars__track"><span class="pctbars__fill" data-w="${Math.min(100, pct)}"></span></span><p><strong class="${over ? 'text-red' : 'text-green'}">${over ? `Over budget by ${rupees(-m.left_paise)}` : `Within budget, ${rupees(m.left_paise)} left`}</strong>
        <span class="muted">${pct}% used${m.to_come_paise ? `. When the other ${rupees(m.to_come_paise)} is back: ${m.left_paise + m.to_come_paise < 0 ? `over by ${rupees(-m.left_paise - m.to_come_paise)}` : `${rupees(m.left_paise + m.to_come_paise)} left`}` : ''}</span></p></div>` : ''}
      <div class="ev-sub"><h3>Expenses</h3>${lock ? '' : html`<button type="button" class="btn btn--sm btn--primary" data-act="expense">Add expense</button>`}</div><div data-expenses></div></section>`; };

  const returns = (lock) => html`<section class="card" id="ev-returns"><header class="card__head"><h2 class="card__title">Money to take back</h2>${lock ? '' : html`<button type="button" class="btn btn--sm btn--primary" data-act="return">Add person</button>`}</header>
    <p class="muted flat">If you sponsored someone, add who has to return how much and by when.</p>
    ${p.returns.length ? html`<ul class="ev-returns">${p.returns.map((r) => html`<li><div class="ev-ret"><div><strong>${r.person_name}</strong> ${pill(...RETURN[r.state])}<br><span class="muted small">Deadline ${fmtDate(r.due_date)}${r.note ? ` · ${r.note}` : ''}</span></div>
        <div class="ev-ret__sum"><strong>${rupees(r.amount_paise)}</strong><span class="muted small">${rupees(r.received_paise)} back, ${rupees(r.left_paise)} left</span></div></div>
      ${r.payments.length ? html`<ul class="ev-pays">${r.payments.map((y) => html`<li>${rupees(y.amount_paise)} received on ${fmtDate(y.paid_on)}${y.noted_by ? `, ticked by ${y.noted_by}` : ''}${lock ? '' : html` <button type="button" class="linkish" data-act="unpay" data-id="${r.id}" data-pay="${y.id}">Undo</button>`}</li>`)}</ul>` : ''}
      ${lock ? '' : html`<div class="ev-ret__act"><label class="check"><input type="checkbox" data-act="half" data-id="${r.id}" ${r.received_paise * 2 >= r.amount_paise ? raw('checked disabled') : ''}> Half received</label><label class="check"><input type="checkbox" data-act="full" data-id="${r.id}" ${r.left_paise ? '' : raw('checked disabled')}> Full received</label>
        ${r.left_paise ? html`<button type="button" class="btn btn--sm" data-act="other" data-id="${r.id}">Other amount</button>` : ''}<button type="button" class="btn btn--sm btn--ghost" data-act="edit-return" data-id="${r.id}">Edit</button></div>`}</li>`)}</ul>` : html`<p class="muted flat">Nobody owes money for this event.</p>`}</section>`;

  const coaches = (lock) => html`<section class="card" id="ev-coaches"><header class="card__head"><h2 class="card__title">Coaches</h2><span class="muted">${p.coaches_going} going</span></header>
    <ul class="ev-people">${ev.members.map((m) => { const r = p.coaches.find((x) => x.employee_id === m.employee_id); return html`<li class="ev-person"><div><strong>${m.full_name}</strong> ${r.going == null ? pill('No answer yet', 'amber') : r.going ? pill('Going', 'green') : pill('Not going', 'grey')}<br>
      <span class="muted small">${r.going === false ? '' : `Checklist ${r.ticked} of ${r.total}${r.filled ? ', filled' : ''} · `}${!m.trip_id ? 'not left yet' : m.trip_end ? `away ${fmtDate(m.trip_start)} to ${fmtDate(m.trip_end)}` : `away since ${fmtDate(m.trip_start)}`}${r.note ? html`<br>${r.note}` : ''}</span></div>
      <span class="ev-btns">${lock ? '' : html`<button type="button" class="btn btn--sm" data-act="coach" data-id="${m.employee_id}">Going or not</button>`}<button type="button" class="btn btn--sm btn--ghost" data-act="duty" data-id="${m.employee_id}">Travel dates</button></span></li>`; })}</ul></section>`;

  const players = (lock) => { const final = !!p.players_final_at;
    return html`<section class="card" id="ev-players"><header class="card__head"><h2 class="card__title">Players ${final ? pill('Final list', 'green') : pill('Draft', 'grey')}</h2><span class="ev-btns">${lock ? '' : html`${final ? '' : html`<button type="button" class="btn btn--sm btn--primary" data-act="add-players">Add players</button>`}<button type="button" class="btn btn--sm" data-act="final">${final ? 'Change back to draft' : 'Make list final'}</button>`}</span></header>
      <div data-players></div></section>`; };

  const lists = (lock) => { const box = (side, title, hint) => { const items = p.checklist.filter((i) => i.side === side); return html`<div><h3>${title}</h3><p class="muted small">${hint}</p>
      <ul class="ev-check">${items.map((i) => html`<li>${side === 'admin' ? html`<label class="check"><input type="checkbox" data-act="tick" data-id="${i.id}" ${i.done_at ? raw('checked') : ''} ${lock ? raw('disabled') : ''}> <span>${i.title}${i.done_at ? html`<br><small class="muted">Closed on ${fmtDateTime(i.done_at)}, ${i.done_by || 'Removed user'}</small>` : ''}</span></label>`
        : html`<span>${i.title}<br><small class="muted">${i.coaches.length ? `Done by ${i.coaches.join(', ')}` : 'Nobody yet'}</small></span>`}${lock ? '' : html`<button type="button" class="linkish small" data-act="drop-item" data-id="${i.id}" aria-label="Remove ${i.title}">Remove</button>`}</li>`)}</ul>
      ${lock ? '' : html`<form class="ev-add" data-add-item="${side}" novalidate><label class="sr-only" for="add-${side}">New item</label><input id="add-${side}" name="title" type="text" maxlength="120" placeholder="Add an item"><button class="btn btn--sm" type="submit">Add</button></form>`}</div>`; };
    return html`<section class="card" id="ev-checklist"><header class="card__head"><h2 class="card__title">Checklist</h2></header><div class="ev-lists">${box('admin', 'Organiser', 'Tick each thing when it is done. The date you tick it is saved as its closing date.')}${box('coach', 'Coaches', 'Each coach ticks these in the phone app.')}</div></section>`; };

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
    el.innerHTML = String(html`<div class="page-head"><div><a class="link" href="#/events">← All events</a><h2 class="ev-title">${ev.name}</h2>
        <p class="ev-meta">${phaseBadge(ev.phase)} ${lock ? pill('Closed', 'grey') : pill('Open', 'blue')} <span>${KINDS[ev.kind]}</span> <span>${fmtDate(ev.start_date)} to ${fmtDate(ev.end_date)}</span>${ev.venue ? html`<span>${ev.venue}</span>` : ''}</p>${ev.notes ? html`<p class="ev-notes">${ev.notes}</p>` : ''}</div>
      ${lock ? '' : html`<div class="page-actions"><button type="button" class="btn btn--ghost" data-act="delete">Delete</button><button type="button" class="btn" data-act="edit">Edit event</button></div>`}</div>
      ${lock ? html`<p class="notice">This event is closed. Everything stays here to read. Reopen it to make changes.</p>` : ''}
      <div class="stats">${rich ? html`${stat({ label: 'Approved budget', value: rupees(m.approved_paise), href: show('budget') })}${stat({ label: 'Budget used', value: rupees(m.used_paise), tone: m.left_paise < 0 ? 'red' : '', href: show('budget') })}${stat({ label: 'To take back', value: rupees(m.to_come_paise), tone: p.returns.some((r) => r.state === 'overdue') ? 'red' : m.to_come_paise ? 'amber' : '', href: show('returns') })}` : ''}
        ${stat({ label: 'Coaches going', value: p.coaches_going, href: show('coaches') })}${stat({ label: 'Players going', value: p.players_going, href: show('players') })}${stat({ label: 'Pending', value: p.pending, tone: p.pending ? 'amber' : 'green', href: show('steps') })}</div>
      ${steps()}${host(lock)}${rich ? html`${budget(lock)}${returns(lock)}` : ''}${coaches(lock)}${players(lock)}${lists(lock)}${rich ? closing() : ''}`);
    const none = { sortable: false, key: '_a', label: '' };
    if (rich) dataTable($('[data-expenses]', el), { rows: p.expenses, noun: 'expense', searchKeys: ['title'], searchPlaceholder: 'Search expenses', initialSort: { key: 'spent_on', dir: 'desc' }, filters: [{ key: 'category', label: 'Type', options: opts(CATEGORY) }], emptyTitle: 'No expenses yet', emptyText: 'Add each cost as it is paid.',
      columns: [{ key: 'title', label: 'What for' }, { key: 'category', label: 'Type', render: (r) => CATEGORY[r.category] }, { key: 'spent_on', label: 'Date', render: (r) => fmtDate(r.spent_on) }, { key: 'amount_paise', label: 'Amount', className: 'num', render: (r) => rupees(r.amount_paise) }, ...(lock ? [] : [{ ...none, render: (r) => html`<button type="button" class="btn btn--sm" data-act="edit-expense" data-id="${r.id}">Edit</button>` }])] });
    const final = lock || !!p.players_final_at;
    dataTable($('[data-players]', el), { rows: p.players, noun: 'player', pageSize: 200, searchKeys: ['full_name', 'coach_name'], searchPlaceholder: 'Search player or coach', initialSort: { key: 'full_name', dir: 'asc' }, filters: [{ key: 'status', label: 'Status', options: opts(STATUS) }, { key: 'signed', label: 'Signature', options: [{ value: 'yes', label: 'Taken' }, { value: 'no', label: 'Not taken' }], match: (r, v) => (r.signed_on ? 'yes' : 'no') === v }], emptyTitle: 'No players yet', emptyText: 'Add them from the student lists or type their names.',
      columns: [{ key: 'full_name', label: 'Player', render: (r) => html`<strong>${r.full_name}</strong>${r.coach_name ? html`<br><span class="muted small">Coach ${r.coach_name}</span>` : ''}` },
        { key: 'status', label: 'Status', render: (r) => (final ? STATUS[r.status] : html`<select data-status="${r.id}" aria-label="Status of ${r.full_name}">${opts(STATUS).map((o) => html`<option value="${o.value}" ${o.value === r.status ? raw('selected') : ''}>${o.label}</option>`)}</select>`) },
        { key: 'signed_on', label: 'Signature', render: (r) => (r.status !== 'going' ? html`<span class="muted">Only if going</span>` : html`<label class="check"><input type="checkbox" data-act="sign" data-id="${r.id}" ${r.signed_on ? raw('checked') : ''} ${lock ? raw('disabled') : ''}> ${r.signed_on ? `Taken ${fmtDate(r.signed_on)}` : 'Taken'}</label>`) },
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
  const returnForm = (r) => { const people = [...ev.members.map((m) => ({ value: `coach:${m.employee_id}`, label: `${m.full_name} (coach)` })), ...p.players.map((x) => ({ value: `player:${x.id}`, label: `${x.full_name} (player)` })), { value: 'other', label: 'Someone else' }];
    const m = modal({ title: r ? `Money to take back · ${r.person_name}` : 'Money to take back', submitLabel: 'Save', body: html`<div class="stack">${r ? '' : html`${field({ name: 'person', label: 'Who has to return it', type: 'select', required: true, placeholder: 'Choose a person', options: people })}${field({ name: 'other_name', label: 'Name', required: true, maxLength: 80 })}`}
      ${field({ name: 'amount', label: 'Amount to return (₹)', required: true, maxLength: 11, value: amount(r?.amount_paise), placeholder: '5000' })}${field({ name: 'due_date', label: 'Deadline', type: 'date', required: true, value: r?.due_date })}${field({ name: 'note', label: 'What it was for', maxLength: 200, value: r?.note, placeholder: 'Travel and entry fee sponsored' })}</div>`,
    onSubmit: async (f) => { await (r ? api.put(`${at}/returns/${r.id}`, formValues(f)) : api.post(`${at}/returns`, formValues(f))); toast('Saved.'); await reload(); } });
    if (r) leftButton(m, 'Delete', () => confirmDialog({ title: 'Delete this entry?', message: `${r.person_name}, ${rupees(r.amount_paise)}.`, confirmLabel: 'Delete', busyLabel: 'Deleting…', danger: true, onConfirm: async () => { await api.del(`${at}/returns/${r.id}`); toast('Entry deleted.'); await reload(); } }));
    else { const f = m.form.elements; const sync = () => { f.other_name.disabled = f.person.value !== 'other'; f.other_name.closest('.field').hidden = f.other_name.disabled; }; f.person.addEventListener('change', sync); sync(); } };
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
    delete: () => confirmDialog({ title: `Delete ${ev.name}?`, message: 'Its players, checklists and coaches’ answers are deleted too. An event with money or travel recorded cannot be deleted.', confirmLabel: 'Delete event', busyLabel: 'Deleting…', danger: true, onConfirm: async () => { await api.del(at); toast('Event deleted.'); c.navigate('/events'); } }),
    give: async () => { coachList ||= (await api.get('/employees')); giveForm({ coaches: coachList.filter((x) => x.status !== 'inactive'), eventId: ev.id, onSaved: reload }); },
    held: (n, b) => now(b, () => api.put(`${at}/outcome`, { outcome: 'held' }), 'Saved. The event took place.'), unsay: (n, b) => now(b, () => api.put(`${at}/outcome`, { outcome: null })),
    cancelled: () => confirmDialog({ title: 'The event did not take place?', message: 'Coaches no longer see it on their phones, and it is not counted in their reports. You can change this again.', confirmLabel: 'Did not take place', busyLabel: 'Saving…', onConfirm: async () => { await api.put(`${at}/outcome`, { outcome: 'cancelled' }); toast('Saved.'); await reload(); } }),
    budget: budgetForm, expense: () => expenseForm(), return: () => returnForm(), manager: managerForm, 'add-players': playersForm,
    'edit-expense': (n) => expenseForm(p.expenses.find((x) => x.id === n)), 'edit-return': (n) => returnForm(p.returns.find((x) => x.id === n)),
    half: (n, b) => { b.checked = false; payForm(p.returns.find((x) => x.id === n), 'half'); }, full: (n, b) => { b.checked = false; payForm(p.returns.find((x) => x.id === n), 'full'); }, other: (n) => payForm(p.returns.find((x) => x.id === n), 'other'),
    unpay: (n, b) => confirmDialog({ title: 'Undo this payment?', message: 'The amount counts as still to come back again.', confirmLabel: 'Undo payment', onConfirm: async () => { await api.del(`${at}/returns/${n}/payments/${b.dataset.pay}`); toast('Payment removed.'); await reload(); } }),
    coach: (n) => coachForm(ev.members.find((x) => x.employee_id === n)), duty: (n) => dutyForm(ev, ev.members.find((x) => x.employee_id === n), reload),
    sign: (n, b) => now(b, () => api.put(`${at}/players/${n}`, { signed: b.checked })), 'drop-player': (n, b) => now(b, () => api.del(`${at}/players/${n}`), 'Player removed.'),
    final: (n, b) => now(b, () => api.put(`${at}/players-final`, { final: !p.players_final_at })), tick: (n, b) => now(b, () => api.put(`${at}/checklist/${n}`, { done: b.checked })), 'drop-item': (n, b) => now(b, () => api.del(`${at}/checklist/${n}`), 'Item removed.'),
    push: async (n, b) => { try { await busy(b, 'Turning on…', turnOn); toast('Notifications are on.'); } catch (err) { toast(err.message, 'error'); } push = await reminderState().catch(() => null); draw(); },
    close: () => confirmDialog({ title: 'Approve closing?', message: p.pending ? `Still pending: ${p.steps.filter((s) => !s.done).map((s) => s.label).join('; ')}. Approve anyway?` : 'Everything is done. After both approvals the event can only be read.', confirmLabel: 'Approve closing', onConfirm: async () => { const r = await api.post(`${at}/close`); toast(r.closed ? 'The event is closed.' : 'Approved. One more approval is needed.'); await reload(); } }),
    reopen: () => confirmDialog({ title: p.closed ? 'Reopen this event?' : 'Withdraw the approval?', message: p.closed ? 'It can be changed again, and both approvals are needed again.' : 'It has to be approved again before the event can close.', confirmLabel: p.closed ? 'Reopen' : 'Withdraw', onConfirm: async () => { await api.del(`${at}/close`); toast(p.closed ? 'The event is open again.' : 'Approval withdrawn.'); await reload(); } }),
  };
  el.addEventListener('click', async (e) => { const b = e.target.closest('[data-act]'); if (!b || b.disabled) return; try { await ACT[b.dataset.act](Number(b.dataset.id), b); } catch (err) { toast(err.message, 'error'); } });
  el.addEventListener('change', (e) => { const s = e.target.closest('[data-status]'); if (s) now(s, () => api.put(`${at}/players/${s.dataset.status}`, { status: s.value })); });
  el.addEventListener('submit', (e) => { const f = e.target.closest('[data-add-item]'); if (!f) return; e.preventDefault(); const title = f.elements.title.value.trim(); if (title) now($('button', f), () => api.post(`${at}/checklist`, { side: f.dataset.addItem, title })); });
  draw();
  if (/^[a-z]+$/.test(c.query.show || '')) setTimeout(() => { const s = $(`#ev-${c.query.show}`, el); if (s) { s.scrollIntoView({ block: 'start' }); } }, 60);
}
