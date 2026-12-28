import { api, qs } from '../api.js';
import { reminderState, turnOn, turnOff } from '/m/push.js';
import { html, $, busy, dataTable, modal, confirmDialog, field, formValues, toast, fmtDate, fmtMonth, stat, todayOrg } from '../ui.js';

const PLATFORM = { instagram: 'Instagram', youtube: 'YouTube', facebook: 'Facebook', whatsapp: 'WhatsApp', x: 'X', linkedin: 'LinkedIn', other: 'Other' };
const FORMAT = { photo: 'Photo', reel: 'Reel', video: 'Video', story: 'Story or status', live: 'Live', text: 'Text' };
const STATUS = { idea: ['Idea', 'grey'], planned: ['Planned', 'blue'], posted: ['Posted', 'green'] };
const NUMBERS = [['views', 'Views'], ['likes', 'Likes'], ['comments', 'Comments'], ['shares', 'Shares']];
const options = (map) => Object.entries(map).map(([value, l]) => ({ value, label: Array.isArray(l) ? l[0] : l }));
const num = (n) => (n == null ? '—' : n.toLocaleString('en-IN'));
const statusBadge = (p) => (p.overdue ? html`<span class="badge badge--red">Overdue</span>` : html`<span class="badge badge--${STATUS[p.status][1]}">${STATUS[p.status][0]}</span>`);

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const WEEK = { done: ['Updated', 'green'], due: ['Not yet', 'amber'], missed: ['Missed', 'red'] };
const weekOf = (d) => { const t = Date.parse(`${d}T00:00:00Z`); return new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10); };

// A post from a week that is over: everything to read, nothing to change.
const viewPost = (p) => modal({ title: p.title, body: html`<p class="notice">That week is over, so this can no longer be changed.</p>
  <dl class="diff">${[['Date', fmtDate(p.post_date)], ['Platform', PLATFORM[p.platform]], ['Format', FORMAT[p.format]], ['Added by', p.added_by], ['Handled by', p.employee_name], ['Event', p.event_name], ...NUMBERS.map(([k, l]) => [l, p[k] == null ? '' : num(p[k])]), ['Caption or notes', p.notes]]
    .filter(([, v]) => v).map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>${p.link ? html`<p><a href="${p.link}" target="_blank" rel="noopener noreferrer">Open the post</a></p>` : ''}` });

function planForm(w, onSaved) {
  modal({ title: 'Weekly reminder', submitLabel: 'Save', body: html`<div class="stack"><p class="muted">One notification a week, not sent when ${w.goal} updates are already recorded.</p>
      ${field({ name: 'user_id', label: 'Who gets it', type: 'select', required: true, value: w.plan.user_id, options: w.people.map((u) => ({ value: u.id, label: u.name })) })}
      ${field({ name: 'weekday', label: 'Day', type: 'select', required: true, placeholder: false, value: w.plan.weekday, options: DAYS.map((label, i) => ({ value: i + 1, label })) })}
      ${field({ name: 'time', label: 'Time', type: 'time', required: true, value: w.plan.time, min: '08:00', max: '20:59', hint: 'From 08:00 to 20:59.' })}</div>`,
    onSubmit: async (form) => { await api.put('/social/plan', formValues(form)); toast('Reminder saved.'); await onSaved(); } });
}

function postForm(existing, coaches, events, onSaved, status = 'posted') {
  const today = todayOrg();
  const p = existing || { platform: 'instagram', format: status === 'posted' ? 'story' : 'reel', status, post_date: status === 'posted' ? today : '' };
  const m = modal({
    title: existing ? 'Edit post' : status === 'posted' ? 'Add an update' : 'Plan a post', wide: true, submitLabel: existing ? 'Save changes' : status === 'posted' ? 'Add update' : 'Add plan',
    body: html`<div class="grid-2">
      ${field({ name: 'title', label: 'What is the post about?', required: true, value: p.title, maxLength: 120, placeholder: 'e.g. Saturday practice highlights', full: true })}
      ${field({ name: 'platform', label: 'Platform', type: 'select', required: true, value: p.platform, placeholder: false, options: options(PLATFORM) })}
      ${field({ name: 'format', label: 'Format', type: 'select', required: true, value: p.format, placeholder: false, options: options(FORMAT) })}
      ${field({ name: 'status', label: 'Status', type: 'radio', required: true, value: p.status, options: options(STATUS) })}
      ${field({ name: 'post_date', label: 'Date', type: 'date', value: p.post_date, min: '2000-01-01', max: '2100-12-31', hint: `The day it goes out, or went out. Something already posted must be from this week (since ${fmtDate(weekOf(today))}).` })}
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
  let [rows, weeks, coaches, events] = await Promise.all([api.get('/social'), api.get('/social/weeks'), optional('employees.view', '/employees'), optional('events.manage', '/events')]);
  const month = todayOrg().slice(0, 7);
  let current = rows;
  el.innerHTML = String(html`<div class="page-head"><p class="muted">Add every post, story or status here with its date. Aim for one or two a week.</p>
    <div class="page-actions"><button class="btn" data-plan-post>Plan a post</button><button class="btn btn--primary" data-add>Add an update</button></div></div>
    <div class="stats" data-stats></div>
    <section class="card social-remind" data-remind></section>
    <h2 class="section-title">Week by week</h2><section class="card" data-weeks></section>
    <h2 class="section-title">All posts</h2><section class="card" data-table></section>`);
  const show = (extra) => `#/social${qs(extra)}`;
  const inMonth = (p) => p.status === 'posted' && p.post_date.startsWith(month);
  const draw = () => {
    const posted = current.filter(inMonth);
    const wk = weeks.weeks[0];
    $('[data-stats]', el).innerHTML = String(html`
      ${stat({ label: 'Updates this week', value: wk.count, tone: wk.count ? 'green' : 'amber', hint: `Aim for 1 to ${weeks.goal}`, href: show({ week: wk.from }) })}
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
      { key: 'week', label: 'Week', value: c.query.week || '', options: weeks.weeks.map((w) => ({ value: w.from, label: `${fmtDate(w.from)} to ${fmtDate(w.to)}` })), match: (r, v) => r.status === 'posted' && weekOf(r.post_date) === v },
      { key: 'month', label: 'Month', value: c.query.month || '', options: months.map((m) => ({ value: m, label: fmtMonth(m) })), match: (r, v) => (r.post_date || '').startsWith(v) },
    ],
    emptyTitle: 'No posts yet', emptyText: 'Add the next thing you want to put out, even if it is only an idea.',
    columns: [
      { key: 'title', label: 'Post', render: (r) => html`<button type="button" class="linkish" data-open="${r.id}">${r.title}</button><br><span class="muted small">${PLATFORM[r.platform]} · ${FORMAT[r.format]}${r.event_name ? ` · ${r.event_name}` : ''}${r.added_by ? ` · added by ${r.added_by}` : ''}</span>` },
      { key: 'post_date', label: 'Date', render: (r) => html`<span class="nowrap">${fmtDate(r.post_date)}</span>` },
      { key: 'status', label: 'Status', render: statusBadge },
      { key: 'employee_name', label: 'Handled by' },
      ...NUMBERS.map(([key, label]) => ({ key, label, className: 'num', render: (r) => num(r[key]) })),
      { key: 'link', label: 'Link', sortable: false, render: (r) => (r.link ? html`<a href="${r.link}" target="_blank" rel="noopener noreferrer">Open</a>` : '—') },
    ],
  });
  const weekTable = dataTable($('[data-weeks]', el), { rows: weeks.weeks, noun: 'week', pageSize: 8, initialSort: { key: 'from', dir: 'desc' },
    filters: [{ key: 'state', label: 'Status', options: options(WEEK) }],
    columns: [{ key: 'from', label: 'Week', render: (w) => html`<span class="nowrap">${fmtDate(w.from)}</span> to <span class="nowrap">${fmtDate(w.to)}</span>${w.current ? html`<br><span class="muted small">this week</span>` : ''}` },
      { key: 'state', label: 'Status', render: (w) => html`<span class="badge badge--${WEEK[w.state][1]}">${WEEK[w.state][0]}</span>` },
      { key: 'count', label: 'Updates', className: 'num' },
      { key: 'posts', label: 'What went out', sortable: false, render: (w) => (w.posts.length ? html`<ul class="week-posts">${w.posts.map((p) => html`<li><button type="button" class="linkish" data-open="${p.id}">${p.title}</button> <span class="muted small">${fmtDate(p.post_date)} · ${PLATFORM[p.platform]} · ${FORMAT[p.format]}</span></li>`)}</ul>` : html`<span class="muted">${w.current ? 'Nothing yet' : 'Nothing was recorded'}</span>`) }] });
  const drawReminder = async () => {
    const { plan } = weeks; const box = $('[data-remind]', el);
    const s = plan.mine ? await reminderState().catch(() => null) : null;
    box.innerHTML = String(html`<div><strong>${plan.user_name ? `${plan.user_name} is reminded every ${DAYS[plan.weekday - 1]} at ${plan.time}` : 'Nobody is reminded yet'}</strong><br>
      <span class="muted small">${s ? (s.state === 'on' ? 'Notifications are on for this device.' : s.state === 'off' ? 'Turn on notifications on this device to get it.' : s.text) : !plan.user_name ? 'Choose who gets a notification once a week.' : plan.phone ? 'Notifications are on.' : `${plan.user_name} must sign in and turn on notifications on this page.`}</span></div>
      <div class="page-actions">${s && ['on', 'off'].includes(s.state) ? html`<button class="btn ${s.state === 'off' ? 'btn--primary' : ''}" type="button" data-push="${s.state}">${s.state === 'off' ? 'Turn on notifications' : 'Turn off'}</button>` : ''}
        ${weeks.people ? html`<button class="btn" type="button" data-plan>Change reminder</button>` : ''}</div>`);
  };
  await drawReminder();
  const reload = async () => { [current, weeks] = await Promise.all([api.get('/social'), api.get('/social/weeks')]); table.setRows(current); weekTable.setRows(weeks.weeks); draw(); await drawReminder(); };
  const people = (p) => coaches.filter((x) => x.status !== 'inactive' || x.id === p?.employee_id);
  el.addEventListener('click', async (e) => {
    const push = e.target.closest('[data-push]');
    if (push) { try { await busy(push, push.dataset.push === 'off' ? 'Turning on…' : 'Turning off…', push.dataset.push === 'off' ? turnOn : turnOff); await reload(); } catch (err) { toast(err.message, 'error'); } return; }
    if (e.target.closest('[data-plan]')) planForm(weeks, reload);
    if (e.target.closest('[data-plan-post]')) postForm(null, people(), events, reload, 'planned');
    if (e.target.closest('[data-add]')) postForm(null, people(), events, reload);
    const o = e.target.closest('[data-open]');
    if (o) { const p = current.find((x) => String(x.id) === o.dataset.open); if (p.locked) viewPost(p); else postForm(p, people(p), events, reload); }
  });
}
