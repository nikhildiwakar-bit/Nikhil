// My observations: what was written about the signed-in coach's own sessions, and the comments on it.
import { api } from '/js/api.js';
import { html, $, emptyState, fmtDate } from '/js/ui.js';
import { showObservation } from '/js/observations.js';

export async function pageObservations(el, q) {
  if (/^\d+$/.test(q.id || '')) {
    el.innerHTML = String(html`<header class="m-head"><h1>Observation</h1><a class="btn btn--sm" href="#observations">All</a></header><section class="m-card obs" data-box></section>`);
    await showObservation($('[data-box]', el), q.id);
    return;
  }
  const rows = await api.get('/observations/mine');
  el.innerHTML = String(html`<header class="m-head"><h1>My observations</h1><a class="btn btn--sm" href="#me">Back</a></header>
    ${rows.length ? html`<ul class="m-card m-list">${rows.map((o) => html`<li><a href="#observations?id=${o.id}"><strong>${fmtDate(o.obs_date)}</strong>${o.is_new ? html` <span class="badge badge--green">New</span>` : ''}<br>
      <span class="muted small">${o.place} · by ${o.observer_name || 'a removed user'}<br>${o.comments} comment${o.comments === 1 ? '' : 's'}</span></a><a class="btn btn--sm" href="#observations?id=${o.id}">Open</a></li>`)}</ul>` : emptyState('No observations yet', 'When an admin watches your session and writes about it, you read it here.')}
    <p class="muted small">Only you and the Super Admins can see this.</p>`);
}
