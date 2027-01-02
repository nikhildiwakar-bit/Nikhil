import { api, qs } from '../api.js';
import { html, raw, $, dataTable, modal, confirmDialog, field, formValues, toast, stat, fmtDate, fmtMonth } from '../ui.js';
import { showObservation, PLAYER_LEVELS } from '../observations.js';

const LEVEL_OPTIONS = Object.entries(PLAYER_LEVELS).map(([value, label]) => ({ value, label }));
const OTHER = '__other';
const weekday = (d) => new Date(`${d}T00:00:00Z`).getUTCDay() || 7;

function form(data, o, onSaved) {
  const coaches = data.coaches.filter((c) => (c.status !== 'inactive' && !c.me) || c.id === o?.employee_id);
  const grounds = (id) => { const own = data.coaches.find((c) => String(c.id) === String(id))?.places || []; return o && data.places.includes(o.place) && !own.includes(o.place) ? [...own, o.place] : own; };
  const known = !o || data.places.includes(o.place);
  const choices = (id, value) => html`${id ? [...grounds(id).map((p) => [p, p]), [OTHER, 'Another place']].map(([v, l]) => html`<label class="radio"><input type="radio" name="place" value="${v}" ${v === value ? raw('checked') : ''}> ${l}</label>`) : html`<span class="muted">Choose a coach first.</span>`}`;
  const m = modal({ title: o ? 'Edit observation' : 'New observation', wide: true, submitLabel: o ? 'Save changes' : 'Save and notify coach',
    body: html`<div class="grid-2">
      ${field({ name: 'employee_id', label: 'Coach', type: 'select', required: true, value: o?.employee_id, placeholder: 'Choose a coach', disabled: !!o, options: coaches.map((c) => ({ value: c.id, label: c.full_name })) })}
      ${field({ name: 'obs_date', label: 'Date of the session', type: 'date', required: true, value: o?.obs_date || data.today, max: data.today })}
      ${field({ name: 'place', label: 'Ground', type: 'radio', required: true, options: [], full: true })}
      ${field({ name: 'other', label: 'Name of the place', required: true, maxLength: 80, value: known ? '' : o.place, placeholder: 'Mumbai tournament' })}
      ${field({ name: 'topic', label: 'What was being coached', maxLength: 120, value: o?.topic, placeholder: 'e.g. Forehand throws', full: true })}
      ${field({ name: 'player_level', label: 'Level of the players', type: 'radio', value: o?.player_level || '', options: [{ value: '', label: 'Not noted' }, ...LEVEL_OPTIONS], full: true })}
      ${field({ name: 'went_well', label: 'What went well', type: 'textarea', required: true, maxLength: 2000, value: o?.went_well, full: true })}
      ${field({ name: 'to_improve', label: 'What to improve', type: 'textarea', maxLength: 2000, value: o?.to_improve, full: true })}</div>`,
    onSubmit: async (f) => {
      const { other, ...v } = formValues(f); if (o) v.employee_id = o.employee_id;
      if (v.place === OTHER) v.place = other;
      v.player_level = v.player_level || null;
      const name = data.coaches.find((c) => c.id === Number(v.employee_id))?.full_name;
      if (o) { await api.put(`/observations/${o.id}`, v); toast('Observation saved.'); } else {
        const r = await api.post('/observations', v); toast(r.told ? `Saved. ${name} was notified.` : `Saved. ${name} has no notifications turned on and will see it in the app.`);
      }
      await onSaved();
    } });
  const f = m.form.elements; const box = $('.radios', $('#f-place-label', m.el).closest('.field'));
  const picked = () => $('[name=place]:checked', box)?.value || ''; const show = (id, value) => { box.innerHTML = String(choices(id, value)); };
  show(o?.employee_id, o ? (known ? o.place : OTHER) : '');
  const sync = () => { const on = picked() === OTHER; f.other.disabled = !on; f.other.closest('.field').hidden = !on; };
  // Only this coach's grounds. The one of that weekday is chosen already, until a ground is chosen by hand.
  let touched = !!o;
  const guess = () => { if (touched) return; const s = data.coaches.find((c) => String(c.id) === f.employee_id.value)?.slots || []; const day = f.obs_date.value ? [...new Set(s.filter((x) => x.weekday === weekday(f.obs_date.value)).map((x) => x.location_name))] : []; show(f.employee_id.value, day.length === 1 ? day[0] : ''); sync(); };
  m.form.addEventListener('change', (e) => { if (e.target.name === 'place') { touched = true; sync(); } if (e.target.name === 'employee_id') touched = false; if (['employee_id', 'obs_date'].includes(e.target.name)) guess(); });
  sync();
}

export async function render(el, c) {
  let data = await api.get('/observations');
  const now = data.today.slice(0, 7);
  const months = [...new Set([now, ...data.observations.map((o) => o.obs_date.slice(0, 7)), ...(/^\d{4}-\d{2}$/.test(c.query.month || '') ? [c.query.month] : [])])].sort().reverse();
  const month = c.query.month || now; const link = (x) => `#/observations${qs({ month, ...x })}`;
  el.innerHTML = String(html`<div class="page-head"><p class="muted">Write what you saw in a coach’s session. The coach gets a notification and can comment. Coaches see only their own.</p>
      <div class="page-actions"><label class="filter"><span class="sr-only">Month</span><select data-month aria-label="Month">${months.map((m) => html`<option value="${m}" ${m === month ? 'selected' : ''}>${fmtMonth(m)}</option>`)}</select></label><button class="btn btn--primary" type="button" data-add>New observation</button></div></div>
    <div class="stats" data-stats></div>
    <h2 class="section-title">Observations in ${fmtMonth(month)}</h2><section class="card" data-table></section>
    <h2 class="section-title">By coach in ${fmtMonth(month)}</h2><section class="card" data-coaches></section>`);
  const inMonth = () => data.observations.filter((o) => o.obs_date.startsWith(month));
  const observers = [...new Map(data.observations.map((o) => [o.observer_id, o.observer_name || 'Removed user']))].map(([value, label]) => ({ value: String(value), label }));
  const perCoach = () => data.coaches.filter((x) => x.status !== 'inactive' || inMonth().some((o) => o.employee_id === x.id)).map((x) => {
    const mine = inMonth().filter((o) => o.employee_id === x.id); return { id: x.id, full_name: x.full_name, count: mine.length, dates: mine.map((o) => o.obs_date).sort(), last: data.observations.find((o) => o.employee_id === x.id)?.obs_date || null, state: mine.length ? 'yes' : 'no' };
  });
  const table = dataTable($('[data-table]', el), { rows: inMonth(), noun: 'observation', searchKeys: ['coach_name', 'place', 'topic'], searchPlaceholder: 'Search coach, ground or topic', initialSort: { key: 'obs_date', dir: 'desc' },
    filters: [{ key: 'observer_id', label: 'Observer', value: c.query.observer || '', options: observers }, { key: 'employee_id', label: 'Coach', value: c.query.coach || '', options: data.coaches.map((x) => ({ value: x.id, label: x.full_name })) },
      { key: 'comments', label: 'Comments', value: c.query.comments || '', options: [{ value: 'yes', label: 'With comments' }, { value: 'no', label: 'No comments' }], match: (r, v) => (r.comments ? 'yes' : 'no') === v },
      { key: 'player_level', label: 'Level', options: [...LEVEL_OPTIONS, { value: 'none', label: 'Not noted' }], match: (r, v) => (r.player_level || 'none') === v }],
    emptyTitle: 'No observations in this month', emptyText: 'Add one after you have watched a session.',
    columns: [{ key: 'obs_date', label: 'Date', render: (o) => html`<button type="button" class="linkish nowrap" data-open="${o.id}">${fmtDate(o.obs_date)}</button>` }, { key: 'coach_name', label: 'Coach' },
      { key: 'place', label: 'Ground', render: (o) => html`${o.place}${o.topic ? html`<br><span class="muted small">${o.topic}</span>` : ''}` }, { key: 'player_level', label: 'Level', render: (o) => PLAYER_LEVELS[o.player_level] || html`<span class="muted">Not noted</span>` }, { key: 'observer_name', label: 'Observer', render: (o) => o.observer_name || 'Removed user' },
      { key: 'seen_at', label: 'Read by coach', render: (o) => (o.seen_at ? html`<span class="badge badge--green">Read</span>` : html`<span class="badge badge--grey">Not yet</span>`) }, { key: 'comments', label: 'Comments', className: 'num' }] });
  const coachTable = dataTable($('[data-coaches]', el), { rows: perCoach(), noun: 'coach', nounPlural: 'coaches', initialSort: { key: 'count', dir: 'desc' }, filters: [{ key: 'state', label: 'Observed', value: c.query.observed || '', options: [{ value: 'yes', label: 'Observed' }, { value: 'no', label: 'Not observed' }] }],
    columns: [{ key: 'full_name', label: 'Coach', render: (x) => html`<a class="strong" href="${link({ coach: x.id })}">${x.full_name}</a>` }, { key: 'count', label: 'Observations', className: 'num' },
      { key: 'dates', label: 'Dates', sortable: false, render: (x) => (x.dates.length ? x.dates.map((d) => fmtDate(d)).join(', ') : html`<span class="muted">Not in this month</span>`) }, { key: 'last', label: 'Last observed', render: (x) => (x.last ? fmtDate(x.last) : 'Never') }] });
  const draw = () => {
    const list = inMonth(); const by = observers.map((o) => [o, list.filter((x) => String(x.observer_id) === o.value).length]).filter(([, n]) => n);
    $('[data-stats]', el).innerHTML = String(html`${stat({ label: `Observations in ${fmtMonth(month)}`, value: list.length, href: link({}) })}${by.map(([o, n]) => stat({ label: `By ${o.label}`, value: n, href: link({ observer: o.value }) }))}
      ${stat({ label: 'Coaches not observed', value: perCoach().filter((x) => !x.count).length, href: link({ observed: 'no' }) })}${stat({ label: 'No comments yet', value: list.filter((o) => !o.comments).length, href: link({ comments: 'no' }) })}`);
  };
  draw();
  const reload = async () => { data = await api.get('/observations'); table.setRows(inMonth()); coachTable.setRows(perCoach()); draw(); };
  const open = async (id) => {
    const m = modal({ title: 'Observation', wide: true, body: html`<div class="obs" data-box></div>` }); const box = $('[data-box]', m.el);
    // The comment form cannot sit inside the dialog's own form.
    const outer = m.form; const div = document.createElement('div'); div.className = outer.className; div.append(...outer.childNodes); outer.replaceWith(div);
    const buttons = (o) => { m.el.querySelectorAll('[data-own]').forEach((b) => b.remove()); if (!o.can_delete) return;
      for (const [label, act] of [['Delete', () => confirmDialog({ title: 'Delete this observation?', message: `Its comments go too. It disappears for ${o.coach_name}, who gets a notification.`, confirmLabel: 'Delete', busyLabel: 'Deleting…', danger: true, onConfirm: async () => { await api.del(`/observations/${o.id}`); toast('Observation deleted.'); await reload(); } })], ...(o.can_edit ? [['Edit', () => form(data, o, async () => c.reload())]] : [])]) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn--ghost'; b.dataset.own = ''; b.textContent = label; b.addEventListener('click', () => { m.close(true); act(); }); $('.modal__foot', m.el).prepend(b);
      } };
    try { const o = await showObservation(box, id, reload); $('#modal-title', m.el).textContent = o.coach_name; buttons(o); } catch (err) { m.close(true); toast(err.message, 'error'); }
  };
  $('[data-month]', el).addEventListener('change', (e) => c.navigate(`/observations${qs({ month: e.target.value })}`));
  el.addEventListener('click', (e) => { if (e.target.closest('[data-add]')) form(data, null, async () => c.reload()); const o = e.target.closest('[data-open]'); if (o) open(o.dataset.open); });
  if (/^\d+$/.test(c.query.id || '')) setTimeout(() => open(c.query.id), 0); // from a notification
}
