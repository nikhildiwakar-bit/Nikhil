import { api, qs } from '../api.js';
import { html, $, dataTable, modal, confirmDialog, field, formValues, toast, fmtDate, fmtMonth, stat, todayOrg } from '../ui.js';

const PLATFORM = { instagram: 'Instagram', youtube: 'YouTube', facebook: 'Facebook', whatsapp: 'WhatsApp', x: 'X', linkedin: 'LinkedIn', other: 'Other' };
const FORMAT = { photo: 'Photo', reel: 'Reel', video: 'Video', story: 'Story', live: 'Live', text: 'Text' };
const STATUS = { idea: ['Idea', 'grey'], planned: ['Planned', 'blue'], posted: ['Posted', 'green'] };
const NUMBERS = [['views', 'Views'], ['likes', 'Likes'], ['comments', 'Comments'], ['shares', 'Shares']];
const options = (map) => Object.entries(map).map(([value, l]) => ({ value, label: Array.isArray(l) ? l[0] : l }));
const num = (n) => (n == null ? '—' : n.toLocaleString('en-IN'));
const statusBadge = (p) => (p.overdue ? html`<span class="badge badge--red">Overdue</span>` : html`<span class="badge badge--${STATUS[p.status][1]}">${STATUS[p.status][0]}</span>`);

function postForm(existing, coaches, events, onSaved) {
  const p = existing || { platform: 'instagram', format: 'reel', status: 'planned' };
  const m = modal({
    title: existing ? 'Edit post' : 'Add post', wide: true, submitLabel: existing ? 'Save changes' : 'Add post',
    body: html`<div class="grid-2">
      ${field({ name: 'title', label: 'What is the post about?', required: true, value: p.title, maxLength: 120, placeholder: 'e.g. Saturday practice highlights', full: true })}
      ${field({ name: 'platform', label: 'Platform', type: 'select', required: true, value: p.platform, placeholder: false, options: options(PLATFORM) })}
      ${field({ name: 'format', label: 'Format', type: 'select', required: true, value: p.format, placeholder: false, options: options(FORMAT) })}
      ${field({ name: 'status', label: 'Status', type: 'radio', required: true, value: p.status, options: options(STATUS) })}
      ${field({ name: 'post_date', label: 'Date', type: 'date', value: p.post_date, min: '2000-01-01', max: '2100-12-31', hint: 'The day it goes out, or went out.' })}
      ${field({ name: 'employee_id', label: 'Handled by', type: 'select', value: p.employee_id, placeholder: 'Nobody yet', options: coaches.map((c) => ({ value: c.id, label: c.full_name })) })}
      ${field({ name: 'event_id', label: 'Event', type: 'select', value: p.event_id, placeholder: 'Not about an event', options: events.map((e) => ({ value: e.id, label: e.name })) })}
      ${field({ name: 'link', label: 'Link to the post', value: p.link, maxLength: 500, placeholder: 'https://', full: true })}
      ${field({ name: 'notes', label: 'Caption or notes', type: 'textarea', value: p.notes, maxLength: 1000, full: true })}
      <fieldset class="numbers field--full" data-numbers><legend>Numbers</legend><p class="hint" data-why></p>
        <div class="numbers__row">${NUMBERS.map(([name, label]) => field({ name, label, type: 'number', value: p[name], min: 0, max: 1000000000 }))}</div></fieldset>
    </div>`,
    onSubmit: async (form) => {
      const v = formValues(form);
      await (existing ? api.put(`/social/${p.id}`, v) : api.post('/social', v));
      toast(existing ? 'Post saved.' : 'Post added.');
      await onSaved();
    },
  });
  const sync = () => {
    const posted = m.form.elements.status.value === 'posted';
    NUMBERS.forEach(([n]) => { const i = m.form.elements[n]; i.disabled = !posted; if (!posted) i.value = ''; });
    $('[data-why]', m.el).textContent = posted ? 'Copy these from the app’s insights. They do not update by themselves.' : 'You can fill these in once the post is out.';
  };
  m.form.addEventListener('change', (e) => { if (e.target.name === 'status') sync(); });
  sync();
  if (existing) {
    const del = document.createElement('button'); del.type = 'button'; del.className = 'btn btn--ghost push-left'; del.textContent = 'Delete';
    $('.modal__foot', m.el).prepend(del);
    del.addEventListener('click', () => {
      m.close(true);
      confirmDialog({ title: 'Delete this post?', message: `“${p.title}” will be removed from the tracker. This does not delete it from ${PLATFORM[p.platform]}.`, confirmLabel: 'Delete', busyLabel: 'Deleting…', danger: true,
        onConfirm: async () => { await api.del(`/social/${p.id}`); toast('Post deleted.'); await onSaved(); } });
    });
  }
}

export async function render(el, c) {
  const optional = (perm, url) => (c.can(perm) ? api.get(url) : Promise.resolve([]));
  const [rows, coaches, events] = await Promise.all([api.get('/social'), optional('employees.view', '/employees'), optional('events.manage', '/events')]);
  const month = todayOrg().slice(0, 7);
  let current = rows;
  el.innerHTML = String(html`<div class="page-head"><p class="muted">Plan what goes out, then record how it did.</p>
    <div class="page-actions"><button class="btn btn--primary" data-add>Add post</button></div></div>
    <div class="stats" data-stats></div><section class="card" data-table></section>`);
  const show = (extra) => `#/social${qs(extra)}`;
  const inMonth = (p) => p.status === 'posted' && p.post_date.startsWith(month);
  const draw = () => {
    const posted = current.filter(inMonth);
    $('[data-stats]', el).innerHTML = String(html`
      ${stat({ label: 'Overdue', value: current.filter((p) => p.overdue).length, tone: current.some((p) => p.overdue) ? 'red' : '', href: show({ status: 'overdue' }) })}
      ${stat({ label: 'Planned', value: current.filter((p) => p.status === 'planned' && !p.overdue).length, href: show({ status: 'planned' }) })}
      ${stat({ label: `Posted in ${fmtMonth(month)}`, value: posted.length, href: show({ status: 'posted', month }) })}
      ${stat({ label: `Views in ${fmtMonth(month)}`, value: num(posted.reduce((n, p) => n + (p.views || 0), 0)), hint: 'From the numbers entered', href: show({ status: 'posted', month }) })}`);
  };
  draw();
  const months = [...new Set([month, ...rows.filter((p) => p.post_date).map((p) => p.post_date.slice(0, 7)), ...(c.query.month ? [c.query.month] : [])])].filter((m) => /^\d{4}-\d{2}$/.test(m)).sort().reverse();
  const table = dataTable($('[data-table]', el), {
    rows, noun: 'post', searchKeys: ['title', 'notes', 'employee_name', 'event_name'], searchPlaceholder: 'Search title, coach or event', initialSort: { key: 'post_date', dir: 'desc' },
    filters: [
      { key: 'status', label: 'Status', value: c.query.status || '', options: [{ value: 'overdue', label: 'Overdue' }, ...options(STATUS)], match: (r, v) => (v === 'overdue' ? r.overdue : r.status === v && !r.overdue) },
      { key: 'platform', label: 'Platform', options: options(PLATFORM) },
      { key: 'month', label: 'Month', value: c.query.month || '', options: months.map((m) => ({ value: m, label: fmtMonth(m) })), match: (r, v) => (r.post_date || '').startsWith(v) },
    ],
    emptyTitle: 'No posts yet', emptyText: 'Add the next thing you want to put out, even if it is only an idea.',
    columns: [
      { key: 'title', label: 'Post', render: (r) => html`<button type="button" class="linkish" data-open="${r.id}">${r.title}</button><br><span class="muted small">${PLATFORM[r.platform]} · ${FORMAT[r.format]}${r.event_name ? ` · ${r.event_name}` : ''}</span>` },
      { key: 'post_date', label: 'Date', render: (r) => html`<span class="nowrap">${fmtDate(r.post_date)}</span>` },
      { key: 'status', label: 'Status', render: statusBadge },
      { key: 'employee_name', label: 'Handled by' },
      ...NUMBERS.map(([key, label]) => ({ key, label, className: 'num', render: (r) => num(r[key]) })),
      { key: 'link', label: 'Link', sortable: false, render: (r) => (r.link ? html`<a href="${r.link}" target="_blank" rel="noopener noreferrer">Open</a>` : '—') },
    ],
  });
  const reload = async () => { current = await api.get('/social'); table.setRows(current); draw(); };
  const people = (p) => coaches.filter((x) => x.status !== 'inactive' || x.id === p?.employee_id);
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-add]')) postForm(null, people(), events, reload);
    const o = e.target.closest('[data-open]');
    if (o) { const p = current.find((x) => String(x.id) === o.dataset.open); postForm(p, people(p), events, reload); }
  });
}
