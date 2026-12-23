import { api } from '../api.js';
import { html, $, $$, modal, field, formValues, toast, clearErrors, emptyState } from '../ui.js';
import { DAYS, parseTimetable, clashes, keyOf } from '../parse-timetable.js';

const mapUrl = (a, b) => `https://www.google.com/maps?q=${a},${b}`;
const fail = (fields) => { throw Object.assign(new Error('Please fix the highlighted fields.'), { fields }); };

// One coach's week as editable rows.
function editDialog(coach, locations, onSaved) {
  const grounds = locations.filter((l) => l.active);
  const row = (s = {}) => html`<div class="tt-row" data-row>
    <select data-k="weekday" aria-label="Day">${DAYS.map((d, i) => html`<option value="${i + 1}" ${i + 1 === s.weekday ? 'selected' : ''}>${d}</option>`)}</select>
    <input type="time" data-k="start_time" value="${s.start_time || ''}" aria-label="Start time"><span class="muted">to</span><input type="time" data-k="end_time" value="${s.end_time || ''}" aria-label="End time">
    <select data-k="location_id" aria-label="Ground">${grounds.map((l) => html`<option value="${l.id}" ${l.id === s.location_id ? 'selected' : ''}>${l.name}</option>`)}</select>
    <button type="button" class="btn btn--sm" data-remove>Remove</button></div>`;
  const m = modal({ title: `Timetable · ${coach.full_name}`, wide: true, submitLabel: 'Save timetable',
    body: html`<div data-rows>${coach.slots.map(row)}</div><p class="muted" data-none>No sessions. This coach follows their shift.</p><button type="button" class="btn btn--sm" data-more>Add session</button>
      <p class="muted small">Changes start today. Earlier days keep the old timetable.</p><div class="field"><small class="error" id="f-list-err"></small><input type="hidden" name="list"></div>`,
    onSubmit: async () => {
      const slots = $$('[data-row]', m.el).map((r) => Object.fromEntries($$('[data-k]', r).map((x) => [x.dataset.k, /time/.test(x.dataset.k) ? x.value : Number(x.value)])));
      await api.put(`/timetable/${coach.id}`, { slots }); toast('Timetable saved.'); await onSaved();
    } });
  const none = () => { $('[data-none]', m.el).hidden = !!$('[data-row]', m.el); }; none();
  m.el.addEventListener('click', (e) => {
    if (e.target.closest('[data-more]')) { const last = $$('[data-row]', m.el).pop(); const v = (k) => last && $(`[data-k=${k}]`, last).value;
      $('[data-rows]', m.el).insertAdjacentHTML('beforeend', String(row({ weekday: last ? (Number(v('weekday')) % 7) + 1 : 1, start_time: v('start_time'), end_time: v('end_time'), location_id: Number(v('location_id')) }))); none(); }
    const rm = e.target.closest('[data-remove]'); if (rm) { rm.closest('[data-row]').remove(); none(); }
  });
}

// Paste the sheet, check everything, save once.
function pasteDialog(coaches, locations, onSaved) {
  let d = { coaches: [], grounds: [], problems: [] }; let run = 0;
  const m = modal({ title: 'Paste timetable', wide: true, submitLabel: 'Save timetable',
    body: html`<div class="stack">${field({ name: 'list', label: 'Coaches, grounds and timings', type: 'textarea', maxLength: 60000, placeholder: 'Coach Name    School/Ground Name    Time Duration    Location    Contact Number    Email ID',
      hint: 'Copy the whole table from Google Sheets or Excel, headings included, and paste it here. Times look like 3:00pm to 5:00pm (Monday - Friday).' })}<div data-preview></div>
      <div data-pass hidden>${field({ name: 'password', label: 'First password for new coaches', type: 'password', maxLength: 128, autocomplete: 'new-password', hint: 'At least 8 characters, with letters and numbers. Tell it to the new coach.' })}</div></div>`,
    onSubmit: async (form) => {
      if (!d.coaches.length) fail({ list: 'Paste the list first.' });
      if (d.problems.length) fail({ list: 'Some rows could not be read. Correct them in the box above.' });
      const pos = d.grounds.filter((g) => !g.id && !g.at); if (pos.length) fail({ list: `Enter the position of ${pos.map((g) => g.name).join(', ')}.` });
      const hit = d.coaches.filter((c) => clashes(c.slots).size); if (hit.length) fail({ list: `${hit.map((c) => c.full_name).join(', ')}: two sessions at the same time. Remove one of them.` });
      const v = formValues(form);
      const r = await api.post('/timetable/import', { password: v.password, locations: d.grounds.map((g) => ({ key: g.key, id: g.id, name: g.name, latitude: g.at?.[0], longitude: g.at?.[1] })),
        coaches: d.coaches.map((c) => ({ employee_id: c.id, full_name: c.full_name, email: c.email, phone: c.phone, slots: c.slots })) });
      toast(`Timetable saved for ${r.coaches} coaches${r.added ? `, ${r.added} new` : ''}.`); await onSaved();
    } });
  const area = m.form.elements.list; const box = $('[data-preview]', m.el); area.rows = 6;
  const draw = () => {
    $('[data-pass]', m.el).hidden = !d.coaches.some((c) => !c.id);
    box.innerHTML = String(html`${d.problems.map((p) => html`<p class="text-amber">${p}</p>`)}
      ${d.grounds.length ? html`<h3 class="tt-sub">Grounds</h3><ul class="paste-list">${d.grounds.map((g, i) => html`<li class="tt-ground"><div><strong>${g.name}</strong><span class="muted small">${g.id ? 'Already in the app' : g.busy ? 'Reading the map link…' : g.at ? 'New ground, 50 m check-in' : ''}</span>${g.note ? html`<span class="text-amber small">${g.note}</span>` : ''}</div>
        ${g.id || g.busy ? '' : html`<span class="btn-row"><input type="text" data-pos="${i}" maxlength="60" value="${g.at ? g.at.join(', ') : ''}" placeholder="21.241944, 72.750667" aria-label="Position of ${g.name}">${g.at ? html`<a class="btn btn--sm" href="${mapUrl(...g.at)}" target="_blank" rel="noopener">Check on map</a>` : g.link ? html`<a class="btn btn--sm" href="${g.link}" target="_blank" rel="noopener">Open link</a>` : ''}</span>`}</li>`)}</ul>` : ''}
      ${d.coaches.length ? html`<h3 class="tt-sub">Coaches</h3><ul class="paste-list">${d.coaches.map((c, i) => { const bad = clashes(c.slots); return html`<li><div><strong>${c.full_name}${c.id ? '' : html` <span class="tag">new coach</span>`}</strong><span class="muted small">${[c.phone, c.email].filter(Boolean).join(' · ')}</span>
        ${bad.size ? html`<span class="text-red small">Two sessions at the same time. Remove one.</span>` : ''}
        <ul class="tt-slots">${c.slots.map((s, j) => html`<li class="${bad.has(s) ? 'is-bad' : ''}"><b>${DAYS[s.weekday - 1].slice(0, 3)}</b><span>${s.start_time} to ${s.end_time}</span><span class="muted">${d.grounds.find((g) => g.key === s.location).name}</span>${bad.has(s) ? html`<button type="button" class="btn btn--sm" data-drop="${i}|${j}">Remove</button>` : ''}</li>`)}</ul></div></li>`; })}</ul>` : ''}`);
  };
  const read = async () => {
    clearErrors(m.form); const mine = ++run; const next = parseTimetable(area.value);
    next.coaches.forEach((c) => { const e = coaches.find((x) => keyOf(x.full_name) === keyOf(c.full_name)); c.id = e?.id; if (e) c.full_name = e.full_name; });
    next.grounds.forEach((g) => { g.id = locations.find((l) => l.active && keyOf(l.name) === g.key)?.id; g.busy = !g.id && !!g.link; if (!g.id && !g.link) g.note = 'No map link. Type the position.'; });
    d = next; area.rows = d.coaches.length ? 3 : 6; draw();
    await Promise.all(next.grounds.filter((g) => g.busy).map(async (g) => {
      let r; try { r = await api.post('/locations/read-link', { link: g.link }); } catch (e) { r = { error: e.message }; }
      g.busy = false; if (r.error) g.note = r.error; else { g.at = [r.latitude, r.longitude]; if (r.approx) g.note = 'This may be the middle of the map, not the exact place. Check it.'; }
    }));
    if (mine === run) draw();
  };
  let timer; area.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(read, 250); });
  box.addEventListener('change', (e) => {
    const i = e.target.dataset.pos; if (i === undefined) return;
    const p = e.target.value.match(/^\s*(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)\s*$/); const g = d.grounds[i];
    g.at = p ? [Number(p[1]), Number(p[2])] : null; g.note = p ? '' : 'Write it like 21.241944, 72.750667.'; draw();
  });
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-drop]'); if (b) { const [i, j] = b.dataset.drop.split('|').map(Number); d.coaches[i].slots.splice(j, 1); clearErrors(m.form); draw(); } });
}

export async function render(el, c) {
  const load = () => Promise.all([api.get('/timetable'), api.get('/locations')]);
  let [coaches, locations] = await load(); let ground = c.query.location || '';
  const manage = c.can('shifts.manage'); const paste = manage && c.can('employees.manage') && c.can('locations.manage');
  el.innerHTML = String(html`<div class="page-head"><p class="muted">Where each coach teaches, day by day. Check-in opens 60 minutes before a session, only at that ground.</p>${paste ? html`<div class="page-actions"><button class="btn btn--primary" type="button" data-paste>Paste timetable</button></div>` : ''}</div>
    <section class="card"><div class="table-toolbar"><label class="filter"><span class="sr-only">Ground</span><select data-ground aria-label="Ground"></select></label><p class="count-line" role="status" data-count></p></div><div data-grid></div></section>`);
  const draw = () => {
    $('[data-ground]', el).innerHTML = String(html`<option value="">Ground: All</option>${locations.filter((l) => l.active).map((l) => html`<option value="${l.id}" ${String(l.id) === ground ? 'selected' : ''}>${l.name}</option>`)}`);
    const list = coaches.map((x) => ({ ...x, show: x.slots.filter((s) => !ground || String(s.location_id) === ground) })).filter((x) => !ground || x.show.length);
    $('[data-count]', el).textContent = `${list.length} coach${list.length === 1 ? '' : 'es'}`;
    $('[data-grid]', el).innerHTML = String(list.length ? html`<div class="tt" role="table" aria-label="Weekly timetable"><div class="tt__row tt__row--head" role="row"><span role="columnheader">Coach</span>${DAYS.map((x) => html`<span role="columnheader">${x.slice(0, 3)}</span>`)}</div>
      ${list.map((x) => html`<div class="tt__row" role="row"><div class="tt__who" role="rowheader"><a href="#/employees/${x.id}">${x.full_name}</a>${manage ? html`<button type="button" class="btn btn--sm" data-edit="${x.id}">Edit</button>` : ''}</div>
        ${x.slots.length ? DAYS.map((n, i) => { const s = x.show.filter((y) => y.weekday === i + 1); return html`<div class="tt__day ${s.length ? '' : 'is-empty'}" role="cell"><span class="tt__label">${n}</span>${s.map((y) => html`<div class="tt__slot"><b>${y.start_time} to ${y.end_time}</b><span>${y.location_name}</span></div>`)}</div>`; }) : html`<div class="tt__none muted" role="cell">No timetable. Follows their shift.</div>`}</div>`)}</div>` : emptyState('No sessions at this ground'));
  };
  draw();
  const reload = async () => { [coaches, locations] = await load(); draw(); };
  $('[data-ground]', el).addEventListener('change', (e) => { ground = e.target.value; draw(); });
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-paste]')) pasteDialog(coaches, locations, reload);
    const ed = e.target.closest('[data-edit]'); if (ed) editDialog(coaches.find((x) => String(x.id) === ed.dataset.edit), locations, reload);
  });
}
