// One observation with its comments, shared by the admin website and the phone app.
import { api } from '/js/api.js';
import { STAGES } from '/js/skills.js';
import { html, $, busy, toast, field, formValues, clearErrors, showErrors, fmtDate, fmtDateTime } from '/js/ui.js';

export const PLAYER_LEVELS = { ...STAGES, mixed: 'Mixed group' };
const para = (title, text) => (text ? html`<h3 class="obs__h">${title}</h3><p class="obs__text">${text}</p>` : '');

// Fills box with the observation and keeps the comments current after each one. onComment runs after a comment is saved.
export async function showObservation(box, id, onComment = () => {}) {
  const o = await api.get(`/observations/${id}`);
  box.innerHTML = String(html`<p class="muted">${fmtDate(o.obs_date)} · ${o.place}<br>Observed by ${o.observer_name || 'a removed user'}</p>
    ${para('What was being coached', o.topic)}${para('Level of the players', PLAYER_LEVELS[o.player_level])}${para('What went well', o.went_well)}${para('What to improve', o.to_improve)}
    <h3 class="obs__h">Comments</h3>
    ${o.thread.length ? html`<ul class="obs__thread">${o.thread.map((c) => html`<li class="${c.mine ? 'is-mine' : ''}"><p><strong>${c.name}</strong> <span class="muted small">${c.coach ? 'coach · ' : ''}${fmtDateTime(c.at)}</span></p><p class="obs__text">${c.body}</p></li>`)}</ul>` : html`<p class="muted">No comments yet.</p>`}
    <form novalidate data-comment>${field({ name: 'body', label: 'Your comment', type: 'textarea', required: true, maxLength: 1000 })}
      <p class="form-error" role="alert" hidden></p><button class="btn btn--primary" type="submit">Send comment</button></form>`);
  const form = $('[data-comment]', box);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); e.stopPropagation(); clearErrors(form);
    try {
      await busy($('button', form), 'Sending…', () => api.post(`/observations/${id}/comments`, formValues(form)));
      toast('Comment sent.'); await showObservation(box, id, onComment); await onComment();
    } catch (err) { showErrors(form, err); }
  });
  return o;
}
