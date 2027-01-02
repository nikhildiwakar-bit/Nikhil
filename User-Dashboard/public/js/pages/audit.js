import { api, qs } from '../api.js';
import { html, $, fmtDateTime, emptyState, busy, toast } from '../ui.js';

const ENTITIES = ['attendance', 'leave_request', 'employee', 'user', 'shift', 'department', 'leave_type', 'organization', 'permissions', 'report', 'event', 'event_money', 'event_trip', 'duty', 'location', 'social_post', 'social_plan', 'student', 'pay', 'month_lock', 'observation', 'student_attendance', 'student_report', 'employee_photo'];
const ENTITY_LABEL = { employee: 'coach', organization: 'settings', event_trip: 'event duty', duty: 'responsibility', student_skills: 'student level', event_money: 'event money', social_post: 'social post', social_plan: 'social reminder', month_lock: 'month lock' };
const entityLabel = (e) => ENTITY_LABEL[e] || e.replace('_', ' ');
const PAGE = 50;

const shown = (v) => (v === null || v === undefined || v === '' ? 'empty' : typeof v === 'object' ? JSON.stringify(v) : String(v));
function diff(before, after) {
  const b = before ? JSON.parse(before) : {}; const a = after ? JSON.parse(after) : {};
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !['created_at', 'updated_at', 'password_hash'].includes(k) && JSON.stringify(b[k]) !== JSON.stringify(a[k]));
  if (!keys.length) return '';
  return html`<dl class="diff">${keys.map((k) => html`<div><dt>${k}</dt><dd>${before ? html`<del>${shown(b[k])}</del> → ` : ''}<ins>${shown(a[k])}</ins></dd></div>`)}</dl>`;
}

export async function render(el, c) {
  const st = { entity: c.query.entity || '', q: c.query.q || '', offset: 0 };
  el.innerHTML = String(html`<p class="muted">Who changed what, and when. Entries cannot be edited or deleted.</p>
    <form class="table-toolbar card" data-f novalidate>
      <label class="search"><span class="sr-only">Search</span><input type="search" name="q" value="${st.q}" placeholder="Search by user or reason…" maxlength="100"></label>
      <label class="filter"><span class="sr-only">Type</span><select name="entity" aria-label="Type"><option value="">Type: All</option>${ENTITIES.map((e) => html`<option value="${e}" ${e === st.entity ? 'selected' : ''}>${entityLabel(e)}</option>`)}</select></label>
      <button class="btn btn--primary" type="submit">Filter</button><button class="btn btn--ghost btn--sm" type="button" data-clear>Clear filters</button>
    </form><p class="count-line" role="status" data-count></p><section class="card" data-list></section><nav class="pager" data-pager></nav>`);
  async function load() {
    const r = await api.get(`/audit${qs({ entity: st.entity, q: st.q, limit: PAGE, offset: st.offset })}`);
    $('[data-count]', el).textContent = `${r.total.toLocaleString('en-IN')} entr${r.total === 1 ? 'y' : 'ies'}`;
    $('[data-list]', el).innerHTML = String(r.rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">Action</th><th scope="col">Item</th><th scope="col">Change</th><th scope="col">Reason</th></tr></thead><tbody>
      ${r.rows.map((a) => html`<tr><td data-label="When" class="nowrap">${fmtDateTime(a.at)}</td><td data-label="Who">${a.user_name}</td><td data-label="Action"><span class="tag">${a.action.replace('_', ' ')}</span></td>
      <td data-label="Item">${entityLabel(a.entity)}${a.entity_id ? ` #${a.entity_id}` : ''}</td><td data-label="Change">${diff(a.before_json, a.after_json)}</td><td data-label="Reason">${a.reason || '—'}</td></tr>`)}</tbody></table></div>`
      : emptyState('No entries', 'Nothing matches these filters.'));
    const page = Math.floor(st.offset / PAGE) + 1; const pages = Math.max(1, Math.ceil(r.total / PAGE));
    $('[data-pager]', el).innerHTML = pages > 1 ? String(html`<button class="btn btn--sm" data-p="-1" ${page === 1 ? 'disabled' : ''}>Previous</button><span>Page ${page} of ${pages}</span><button class="btn btn--sm" data-p="1" ${page === pages ? 'disabled' : ''}>Next</button>`) : '';
  }
  $('[data-f]', el).addEventListener('submit', async (e) => {
    e.preventDefault(); st.q = e.target.q.value.trim(); st.entity = e.target.entity.value; st.offset = 0;
    try { await busy($('button[type=submit]', e.target), 'Filtering…', load); } catch (err) { toast(err.message, 'error'); }
  });
  el.addEventListener('click', async (e) => {
    if (e.target.closest('[data-clear]')) { const f = $('[data-f]', el); f.q.value = ''; f.entity.value = ''; st.q = ''; st.entity = ''; st.offset = 0; await load(); }
    const p = e.target.closest('[data-p]'); if (p) { st.offset = Math.max(0, st.offset + Number(p.dataset.p) * PAGE); await load(); }
  });
  await load();
}
