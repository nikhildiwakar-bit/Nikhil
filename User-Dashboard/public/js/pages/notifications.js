import { api, qs } from '../api.js';
import { html, $, fmtDateTime, emptyState, busy } from '../ui.js';

const PAGE = 50;
const TYPES = { absence: 'Cannot come', observation: 'Observation comments', event: 'Events', budget: 'Event budgets', social: 'Social media' };
const bell = (n) => window.dispatchEvent(new CustomEvent('notices', { detail: n }));

// Used here and on the dashboard. Opening one marks it read.
export const noticeRow = (n) => { const body = html`<strong>${n.title}</strong><small>${n.body}</small><time>${fmtDateTime(n.created_at)}</time>`; const cls = `notice-row ${n.seen_at ? '' : 'is-new'}`;
  return html`<li>${n.url ? html`<a class="${cls}" href="#${n.url}" data-notice="${n.id}">${body}<i aria-hidden="true">›</i></a>` : n.seen_at ? html`<div class="${cls}">${body}</div>` : html`<button type="button" class="${cls}" data-notice="${n.id}">${body}<i>Mark read</i></button>`}</li>`; };
export function wireNotices(el, after) {
  el.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-notice]'); if (!a) return;
    const done = api.put(`/notifications/${a.dataset.notice}/read`).then((r) => bell(r.unread));
    if (a.tagName === 'BUTTON') { await done; await after(); } else done.catch(() => {});
  });
}

export async function render(el, c) {
  const st = { q: c.query.q || '', type: c.query.type || '', state: c.query.state || '', offset: 0 };
  el.innerHTML = String(html`<div class="page-head"><p class="muted">Everything you were notified about, newest first.</p><div class="page-actions"><button class="btn" data-all hidden>Mark all as read</button></div></div>
    <form class="table-toolbar card" data-f novalidate>
      <label class="search"><span class="sr-only">Search</span><input type="search" name="q" value="${st.q}" placeholder="Search by coach or reason…" maxlength="100"></label>
      <label class="filter"><select name="type" aria-label="Type"><option value="">Type: All</option>${Object.entries(TYPES).map(([k, t]) => html`<option value="${k}" ${k === st.type ? 'selected' : ''}>${t}</option>`)}</select></label>
      <label class="filter"><select name="state" aria-label="Read or new"><option value="">Read and new</option><option value="new" ${st.state === 'new' ? 'selected' : ''}>New only</option></select></label>
      <button class="btn btn--ghost btn--sm" type="button" data-clear>Clear filters</button>
    </form><p class="count-line" role="status" data-count></p><section class="card" data-list></section><nav class="pager" data-pager></nav>`);
  const form = $('[data-f]', el); let turn = 0;
  async function load() {
    const mine = ++turn; const r = await api.get(`/notifications${qs({ ...st, limit: PAGE })}`); if (mine !== turn) return;
    bell(r.unread); $('[data-all]', el).hidden = !r.unread;
    $('[data-count]', el).textContent = `${r.total} notification${r.total === 1 ? '' : 's'}${r.unread ? `, ${r.unread} new` : ''}`;
    $('[data-list]', el).innerHTML = String(r.rows.length ? html`<ul class="notice-list">${r.rows.map(noticeRow)}</ul>` : st.q || st.type || st.state ? emptyState('No notifications', 'Nothing matches these filters.') : emptyState('No notifications yet', 'When a coach cannot come or comments on an observation, it shows here and stays here.'));
    const page = Math.floor(st.offset / PAGE) + 1; const pages = Math.max(1, Math.ceil(r.total / PAGE));
    $('[data-pager]', el).innerHTML = pages > 1 ? String(html`<button class="btn btn--sm" data-p="-1" ${page === 1 ? 'disabled' : ''}>Previous</button><span>Page ${page} of ${pages}</span><button class="btn btn--sm" data-p="1" ${page === pages ? 'disabled' : ''}>Next</button>`) : '';
  }
  const apply = () => { for (const k of ['q', 'type', 'state']) st[k] = form.elements[k].value.trim(); st.offset = 0; return load(); };
  let wait; form.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(apply, 250); });
  form.addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(wait); apply(); });
  $('[data-clear]', el).addEventListener('click', () => { for (const k of ['q', 'type', 'state']) form.elements[k].value = ''; apply(); });
  $('[data-all]', el).addEventListener('click', (e) => busy(e.currentTarget, 'Saving…', async () => { await api.put('/notifications/read'); await load(); }));
  $('[data-pager]', el).addEventListener('click', (e) => { const p = e.target.closest('[data-p]'); if (p) { st.offset = Math.max(0, st.offset + Number(p.dataset.p) * PAGE); load(); } });
  wireNotices(el, load);
  await load();
}
