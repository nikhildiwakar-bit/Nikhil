// One event for a coach: when and where, going or not, and the coach's own checklist. No money is shown here.
import { api } from '/js/api.js';
import { html, raw, $, busy, toast, field, formValues, clearErrors, showErrors, fmtDate } from '/js/ui.js';

export async function pageEvent(el, q) {
  const e = await api.get(`/events/${Number(q.id) || 0}/mine`);
  el.innerHTML = String(html`<header class="m-head"><h1>${e.name}</h1><a class="btn btn--sm" href="#events">Back</a></header>
    <section class="m-card ev-mine"><p><strong>${fmtDate(e.start_date)} to ${fmtDate(e.end_date)}</strong>${e.venue ? html`<br>${e.venue}` : ''}</p>${e.notes ? html`<p class="muted">${e.notes}</p>` : ''}
      ${e.cancelled ? html`<p class="text-red"><strong>This event is not taking place.</strong></p>` : ''}<p><span class="muted small">In charge</span><br>${e.in_charge ? html`<strong>You${e.others_in_charge ? ` and ${e.others_in_charge}` : ''}</strong>` : e.lead_name || 'Not chosen yet'}</p>
      <p><span class="muted small">Coaches</span><br>${e.coaches.join(', ')}</p>
      <p><span class="muted small">Players going${e.players_final ? '' : ' (list not final)'}</span><br>${e.players_going}${e.my_players.length ? `. Yours: ${e.my_players.join(', ')}` : ''}</p></section>
    <form class="m-card ev-mine" novalidate>
      ${field({ name: 'going', label: 'Are you going?', type: 'radio', required: true, value: e.going == null ? '' : String(e.going), options: [{ value: 'true', label: 'Yes, I am going' }, { value: 'false', label: 'No' }] })}
      ${field({ name: 'note', label: 'Travel details', type: 'textarea', maxLength: 300, value: e.note, placeholder: 'Train, seat, arrival time, or why you are not going' })}
      ${e.items.length ? html`<fieldset class="ev-mine__list" data-items><legend>My checklist</legend>${e.items.map((i) => html`<label class="check"><input type="checkbox" value="${i.id}" ${i.done ? raw('checked') : ''}> <span>${i.title}</span></label>`)}</fieldset>` : ''}
      <p class="form-error" role="alert" hidden></p>${e.closed ? html`<p class="muted">This event is closed.</p>` : html`<button class="btn btn--primary btn--block" type="submit">Save</button>`}</form>`);
  const form = $('form', el); const box = $('[data-items]', el);
  const sync = () => { if (box) { box.disabled = e.closed || form.elements.going.value !== 'true'; } };
  form.addEventListener('change', sync); sync();
  if (e.closed) { for (const x of form.elements) x.disabled = true; return; }
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault(); clearErrors(form);
    const { going, note } = formValues(form); const done = [...form.querySelectorAll('[data-items] input:checked')].map((x) => Number(x.value));
    try { const r = await busy($('button[type=submit]', form), 'Saving…', () => api.put(`/events/${e.id}/mine`, { going, note, done })); toast(r.filled ? 'Saved. Your checklist is complete.' : 'Saved. Some items are still open.'); } catch (err) { showErrors(form, err); }
  });
}
