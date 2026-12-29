// My responsibilities: what an admin gave the signed-in coach, ticked here when it is done.
import { api } from '/js/api.js';
import { html, raw, $, emptyState, toast, fmtDate } from '/js/ui.js';

export async function pageDuties(el, q = {}) {
  let rows = await api.get('/duties/mine');
  const row = (r) => html`<li class="m-duty ${String(r.id) === q.id ? 'is-opened' : ''}"><label class="check"><input type="checkbox" value="${r.id}" ${r.done_at ? raw('checked') : ''}> <span><strong>${r.title}</strong><br><span class="muted small">${r.event_name ? `${r.event_name} · ` : ''}${r.done_at ? `Done ${fmtDate(r.done_at.slice(0, 10))}` : r.due_date ? html`<span class="${r.state === 'overdue' ? 'text-red' : ''}">Do it by ${fmtDate(r.due_date)}</span>` : 'No date'}${r.given_by ? ` · from ${r.given_by}` : ''}</span>${r.note ? html`<br><span class="small">${r.note}</span>` : ''}</span></label></li>`;
  const draw = () => { const open = rows.filter((r) => !r.done_at); const done = rows.filter((r) => r.done_at);
    el.innerHTML = String(html`<header class="m-head"><h1>My responsibilities</h1><a class="btn btn--sm" href="#me">Back</a></header>
      ${rows.length ? html`<h2 class="m-section">To do (${open.length})</h2>${open.length ? html`<ul class="m-card m-list">${open.map(row)}</ul>` : html`<p class="muted">Everything is done.</p>`}${done.length ? html`<h2 class="m-section">Done (${done.length})</h2><ul class="m-card m-list">${done.map(row)}</ul>` : ''}` : emptyState('No responsibilities yet', 'When an admin gives you one, you get a notification and see it here.')}`); };
  draw(); requestAnimationFrame(() => $('.is-opened', el)?.scrollIntoView({ block: 'center' }));
  el.addEventListener('change', async (e) => { const b = e.target.closest('.m-duty input'); if (!b) return; b.disabled = true;
    try { await api.put(`/duties/mine/${b.value}`, { done: b.checked }); toast(b.checked ? 'Marked as done.' : 'Back on your list.'); rows = await api.get('/duties/mine'); draw(); } catch (err) { toast(err.message, 'error'); b.checked = !b.checked; b.disabled = false; } });
}
