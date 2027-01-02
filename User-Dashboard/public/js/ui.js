// Reusable UI building blocks. Everything interpolated into HTML is escaped unless wrapped in raw().
import { DATE_TYPES, dateText } from './dates.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(s);
const piece = (v) => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(piece).join('') : v === false || v == null ? '' : esc(v));
export function html(strings, ...vals) {
  let out = strings[0];
  vals.forEach((v, i) => { out += piece(v) + strings[i + 1]; });
  return raw(out);
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---------- Formatting ----------
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const state = { tz: 'UTC' };
// Today's date (YYYY-MM-DD) in the organization's timezone.
export function todayOrg() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: state.tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export const fmtDate = (iso) => (iso ? `${iso.slice(8, 10)}-${MONTHS[Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}` : '—');
export const fmtMonth = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]}-${ym.slice(0, 4)}`;
export function fmtTime(instant) {
  if (!instant) return '—';
  return new Intl.DateTimeFormat('en-GB', { timeZone: state.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(instant));
}
export function fmtDateTime(instant) {
  if (!instant) return '—';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: state.tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(instant)).map((x) => [x.type, x.value]));
  return `${fmtDate(`${p.year}-${p.month}-${p.day}`)} ${p.hour}:${p.minute}`;
}
// 'YYYY-MM-DDTHH:MM' in the org timezone, for correction inputs.
export function toLocalInput(instant) {
  if (!instant) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: state.tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(instant)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export const fmtMinutes = (m) => (m ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : '0h 00m');
export const fmtPct = (v) => (v == null ? '—' : `${v}%`);
export const STATUS_LABEL = { present: 'Present', half_day: 'Half day', absent: 'Absent', on_leave: 'On leave', on_event: 'On event', waiting: 'Not in yet', no_session: 'No session', pending: 'Pending', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled', active: 'Active', on_notice: 'On notice', inactive: 'Inactive' };
const STATUS_TONE = { present: 'green', approved: 'green', active: 'green', half_day: 'amber', pending: 'amber', on_notice: 'amber', absent: 'red', rejected: 'red', inactive: 'grey', cancelled: 'grey', on_leave: 'leave', on_event: 'event' };
export const badge = (status, label) => html`<span class="badge badge--${STATUS_TONE[status] || 'grey'}">${label || STATUS_LABEL[status] || status}</span>`;

// A coach's photo, or their initials when there is none. p: { id, full_name, photo_at }
export const initials = (name) => name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
export const avatar = (p, cls = 'avatar') => (p.photo_at ? html`<img class="${cls}" src="/api/employees/${p.id}/photo?v=${encodeURIComponent(p.photo_at)}" alt="">` : html`<span class="${cls}" aria-hidden="true">${initials(p.full_name)}</span>`);

// ---------- Feedback ----------
export function toast(message, tone = 'ok') {
  let box = $('#toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); document.body.append(box); }
  const t = document.createElement('div');
  t.className = `toast toast--${tone}`;
  t.textContent = message;
  box.append(t);
  setTimeout(() => t.remove(), 4500);
}
export const loading = (label = 'Loading…') => html`<div class="state state--loading" role="status"><span class="spinner" aria-hidden="true"></span>${label}</div>`;
export const emptyState = (title, text = '') => html`<div class="state state--empty"><strong>${title}</strong><p>${text}</p></div>`;
export const errorState = (message) => html`<div class="state state--error" role="alert"><strong>Could not load this.</strong><p>${message}</p><button class="btn" data-retry>Try again</button></div>`;

// ---------- Buttons show they are working ----------
export async function busy(button, label, fn) {
  const old = button.textContent;
  button.disabled = true; button.textContent = label; button.setAttribute('aria-busy', 'true');
  try { return await fn(); } finally { button.disabled = false; button.textContent = old; button.removeAttribute('aria-busy'); }
}

// ---------- Modal ----------
export function modal({ title, body, submitLabel = 'Save', busyLabel = 'Saving…', onSubmit, danger = false, wide = false, closeLabel = onSubmit ? 'Cancel' : 'Close' }) {
  const prevFocus = document.activeElement;
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = String(html`
    <div class="modal ${wide ? 'modal--wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <form class="modal__form" novalidate>
        <header class="modal__head"><h2 id="modal-title">${title}</h2><button type="button" class="icon-btn" data-close aria-label="Close"><svg class="icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button></header>
        <div class="modal__body">${body}<p class="form-error" role="alert" hidden></p></div>
        <footer class="modal__foot">
          <button type="button" class="btn" data-close>${closeLabel}</button>
          ${onSubmit ? html`<button type="submit" class="btn ${danger ? 'btn--danger' : 'btn--primary'}">${submitLabel}</button>` : ''}
        </footer>
      </form>
    </div>`);
  document.body.append(wrap);
  const form = $('form', wrap);
  let dirty = false;
  form.addEventListener('input', () => { dirty = true; });
  const close = (force = false) => {
    if (!force && dirty && onSubmit && !confirm('Discard unsaved changes?')) return;
    wrap.remove(); document.removeEventListener('keydown', onKey); prevFocus?.focus?.();
  };
  const onKey = (e) => {
    if ($$('.modal-backdrop').pop() !== wrap) return; // another dialog is open on top of this one
    if (e.key === 'Escape') close();
    if (e.key === 'Tab') { // focus trap
      const f = $$('button, input, select, textarea, a[href]', wrap).filter((x) => !x.disabled);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  };
  document.addEventListener('keydown', onKey);
  wrap.closeNow = () => close(true);
  $$('[data-close]', wrap).forEach((b) => b.addEventListener('click', () => close()));
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!onSubmit) return;
    clearErrors(form);
    const btn = $('button[type=submit]', form);
    try {
      await busy(btn, busyLabel, () => onSubmit(form));
      close(true);
    } catch (err) { showErrors(form, err); }
  });
  setTimeout(() => ($('input:not([type=hidden]), select, textarea', form) || $('[data-close]', wrap)).focus(), 0);
  return { el: wrap, form, close };
}

export function confirmDialog({ title, message, confirmLabel = 'Confirm', busyLabel = 'Working…', danger = false, onConfirm }) {
  return modal({ title, body: html`<p>${message}</p>`, submitLabel: confirmLabel, busyLabel, danger, onSubmit: onConfirm });
}

// ---------- Forms ----------
// field({ name, label, type, value, required, options, max, min, hint, maxLength, placeholder, disabled })
export function field(f) {
  const id = `f-${f.name}`;
  const req = f.required ? html`<span class="req" aria-hidden="true">*</span>` : '';
  const common = html`id="${id}" name="${f.name}" ${f.required ? raw('required') : ''} ${f.disabled ? raw('disabled') : ''} aria-describedby="${id}-hint ${id}-err"`;
  let control;
  if (f.type === 'select') {
    control = html`<select ${common}>${f.placeholder !== false ? html`<option value="">${f.placeholder || 'Choose…'}</option>` : ''}
      ${(f.options || []).map((o) => html`<option value="${o.value}" ${String(o.value) === String(f.value ?? '') ? raw('selected') : ''}>${o.label}</option>`)}</select>`;
  } else if (f.type === 'radio') {
    control = html`<div class="radios" role="radiogroup" aria-labelledby="${id}-label">${(f.options || []).map((o) => html`
      <label class="radio"><input type="radio" name="${f.name}" value="${o.value}" ${String(o.value) === String(f.value ?? '') ? raw('checked') : ''}> ${o.label}</label>`)}</div>`;
  } else if (f.type === 'checkbox') {
    return html`<div class="field field--check"><label class="check"><input type="checkbox" ${common} ${f.value ? raw('checked') : ''}> ${f.label}</label>
      ${f.hint ? html`<small class="hint" id="${id}-hint">${f.hint}</small>` : ''}<small class="error" id="${id}-err"></small></div>`;
  } else if (f.type === 'textarea') {
    control = html`<textarea ${common} rows="3" maxlength="${f.maxLength || 500}" placeholder="${f.placeholder || ''}">${f.value ?? ''}</textarea>`;
  } else if (DATE_TYPES[f.type]) {
    const limits = ['min', 'max'].map((k) => (f[k] != null ? `${k}="${esc(f[k])}"` : '')).join(' ');
    control = html`<span class="dt"><input type="text" class="dt__text" id="${id}" value="${dateText(f.type, f.value)}" placeholder="${DATE_TYPES[f.type]}" maxlength="24" autocomplete="off" ${f.required ? raw('required') : ''} ${f.disabled ? raw('disabled') : ''} aria-describedby="${id}-hint ${id}-err">
      <input type="${f.type}" class="dt__cal" name="${f.name}" value="${f.value ?? ''}" tabindex="-1" aria-label="${f.label}: open the calendar" ${raw(limits)} ${f.disabled ? raw('disabled') : ''}>
      <svg class="icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/></svg></span>`;
  } else {
    control = html`<input ${common} type="${f.type || 'text'}" value="${f.value ?? ''}" placeholder="${f.placeholder || ''}"
      ${f.maxLength ? raw(`maxlength="${Number(f.maxLength)}"`) : ''} ${f.min != null ? raw(`min="${esc(f.min)}"`) : ''} ${f.max != null ? raw(`max="${esc(f.max)}"`) : ''}
      ${f.autocomplete ? raw(`autocomplete="${esc(f.autocomplete)}"`) : ''}>`;
  }
  return html`<div class="field ${f.full ? 'field--full' : ''}">
    <label for="${id}" id="${id}-label">${f.label}${req}</label>${control}
    ${f.hint ? html`<small class="hint" id="${id}-hint">${f.hint}</small>` : ''}
    <small class="error" id="${id}-err"></small></div>`;
}

export function formValues(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; }
    else out[el.name] = el.value;
  }
  return out;
}

export function clearErrors(form) {
  $$('.is-invalid', form).forEach((x) => x.classList.remove('is-invalid'));
  $$('[aria-invalid]', form).forEach((x) => x.removeAttribute('aria-invalid'));
  $$('.error', form).forEach((x) => { x.textContent = ''; });
  const fe = $('.form-error', form); if (fe) { fe.hidden = true; fe.textContent = ''; }
}

export function showErrors(form, err) {
  const fields = err.fields || {};
  let first = null;
  for (const [name, msg] of Object.entries(fields)) {
    const input = form.elements[name];
    const box = $(`#f-${CSS.escape(name)}-err`, form);
    if (box) box.textContent = msg;
    const el = input && (input.length && !input.tagName ? input[0] : input);
    if (el) { el.closest('.field')?.classList.add('is-invalid'); el.setAttribute('aria-invalid', 'true'); first ||= el.matches('.dt__cal') ? el.parentElement.querySelector('.dt__text') : el; }
  }
  const fe = $('.form-error', form);
  if (fe) { fe.textContent = err.message || 'Something went wrong.'; fe.hidden = false; }
  (first || fe)?.focus?.();
}

// ---------- Stat card (clickable when href is given) ----------
export const stat = ({ label, value, hint, tone = '', href }) => {
  const inner = html`<span class="stat__label">${label}</span><span class="stat__value ${String(value).length > 5 ? 'stat__value--long' : ''}">${value}</span>${hint ? html`<span class="stat__hint">${hint}</span>` : ''}`;
  return href ? html`<a class="stat stat--${tone} stat--link" href="${href}">${inner}</a>` : html`<div class="stat stat--${tone}">${inner}</div>`;
};

// ---------- Charts (SVG, no library) ----------
// Stacked bar chart. series: [{ key, label, color }], data: [{ label, [key]: number }]
export function barChart({ data, series, height = 220, ariaLabel }) {
  if (!data.length) return emptyState('No data yet', 'The chart fills in as attendance is recorded.');
  const W = 640; const H = height; const pad = { l: 34, r: 8, t: 10, b: 34 };
  const max = Math.max(1, ...data.map((d) => series.reduce((s, x) => s + (d[x.key] || 0), 0)));
  const step = (W - pad.l - pad.r) / data.length;
  const bw = Math.max(6, Math.min(36, step * 0.6));
  const y = (v) => H - pad.b - (v / max) * (H - pad.t - pad.b);
  const ticks = [0, Math.round(max / 2), max];
  let bars = '';
  data.forEach((d, i) => {
    let acc = 0;
    const x = pad.l + i * step + (step - bw) / 2;
    const tip = `${d.label}: ` + series.map((s) => `${s.label} ${d[s.key] || 0}`).join(', ');
    bars += `<g><title>${esc(tip)}</title>`;
    for (const s of series) {
      const v = d[s.key] || 0; if (!v) continue;
      bars += `<rect x="${x.toFixed(1)}" y="${y(acc + v).toFixed(1)}" width="${bw.toFixed(1)}" height="${(y(acc) - y(acc + v)).toFixed(1)}" class="bar bar--${s.color}" rx="2"></rect>`;
      acc += v;
    }
    bars += `</g><text x="${(x + bw / 2).toFixed(1)}" y="${H - pad.b + 16}" class="axis" text-anchor="middle">${esc(d.short || d.label)}</text>`;
  });
  const grid = ticks.map((t) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(t)}" y2="${y(t)}" class="grid"></line><text x="${pad.l - 6}" y="${y(t) + 4}" class="axis" text-anchor="end">${t}</text>`).join('');
  return html`<figure class="chart">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${ariaLabel}" preserveAspectRatio="none">${raw(grid)}${raw(bars)}</svg>
    <figcaption class="legend">${series.map((s) => html`<span><i class="swatch swatch--${s.color}"></i>${s.label}</span>`)}</figcaption>
  </figure>`;
}

// Horizontal percentage bars (e.g. attendance % by department).
export function pctBars(items) {
  if (!items.length) return emptyState('No departments yet');
  return html`<ul class="pctbars">${items.map((it) => html`<li>
    <span class="pctbars__label">${it.label}</span>
    <span class="pctbars__track"><span class="pctbars__fill" data-w="${it.value ?? 0}"></span></span>
    <span class="pctbars__value">${fmtPct(it.value)}</span></li>`)}</ul>`;
}
// CSP blocks inline style attributes, so widths are applied through the CSSOM after render.
export function applyWidths(root) {
  $$('[data-left]', root).forEach((el) => { el.style.left = `${el.dataset.left}%`; });
  $$('[data-w]', root).forEach((el) => { el.style.width = `${Math.max(0, Math.min(100, Number(el.dataset.w)))}%`; }); }

// ---------- Data table: search, filters, sortable headers, count line, pagination ----------
// columns: [{ key, label, sortable = true, render(row), sortValue(row), className }]
// filters: [{ key, label, options: [{ value, label }], match(row, value) }]
export function dataTable(container, { columns, rows, searchKeys = [], searchPlaceholder = 'Search…', filters = [], emptyTitle = 'Nothing here yet', emptyText = '', pageSize = 25, initialSort, toolbarExtra = '', onRender, noun = 'record', nounPlural = `${noun}s` }) {
  // A long row of filters is hard to read: the first two stay, the rest wait behind one button.
  const split = filters.length > 3 ? 2 : filters.length; const rest = filters.slice(split); const restOpen = rest.some((f) => f.value);
  const select = (f) => html`<label class="filter"><span class="sr-only">${f.label}</span><select data-filter="${f.key}" aria-label="${f.label}">
        <option value="">${f.label}: All</option>${f.options.map((o) => html`<option value="${o.value}" ${String(o.value) === String(f.value || '') ? raw('selected') : ''}>${o.label}</option>`)}</select></label>`;
  const st = { q: '', f: Object.fromEntries(filters.map((f) => [f.key, f.value || ''])), sort: initialSort || null, page: 1 };
  container.innerHTML = String(html`
    <div class="table-toolbar">
      ${searchKeys.length ? html`<label class="search"><span class="sr-only">Search</span><input type="search" placeholder="${searchPlaceholder}" data-q maxlength="100"></label>` : ''}
      ${filters.slice(0, split).map(select)}
      ${rest.length ? html`<button type="button" class="btn" data-more aria-expanded="${restOpen}">${restOpen ? 'Fewer filters' : 'More filters'}</button>` : ''}
      <button type="button" class="btn btn--ghost btn--sm" data-clear hidden>Clear filters</button>
      <span class="toolbar-spacer"></span>${toolbarExtra}
    </div>${rest.length ? html`<div class="table-toolbar table-more" data-rest ${restOpen ? '' : raw('hidden')}>${rest.map(select)}</div>` : ''}
    <p class="count-line" role="status" aria-live="polite" data-count></p>
    <div class="table-wrap" data-body></div>
    <nav class="pager" data-pager aria-label="Pagination"></nav>`);
  const body = $('[data-body]', container);

  function filtered() {
    const q = st.q.toLowerCase();
    let list = rows.filter((r) => (!q || searchKeys.some((k) => String(r[k] ?? '').toLowerCase().includes(q)))
      && filters.every((f) => !st.f[f.key] || (f.match ? f.match(r, st.f[f.key]) : String(r[f.key]) === String(st.f[f.key]))));
    if (st.sort) {
      const col = columns.find((c) => c.key === st.sort.key);
      const val = col?.sortValue || ((r) => r[st.sort.key]);
      list = list.slice().sort((a, b) => {
        const x = val(a); const y = val(b);
        const c = x == null ? 1 : y == null ? -1 : typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
        return st.sort.dir === 'asc' ? c : -c;
      });
    }
    return list;
  }

  // Closed while one of them is in use: the button says so.
  function label() {
    const more = $('[data-more]', container); if (!more) return;
    const n = rest.filter((f) => st.f[f.key]).length; const shown = more.getAttribute('aria-expanded') === 'true';
    more.textContent = shown ? 'Fewer filters' : n ? `More filters (${n} on)` : 'More filters';
  }

  function render() {
    const list = filtered();
    const pages = Math.max(1, Math.ceil(list.length / pageSize));
    st.page = Math.min(st.page, pages);
    const pageRows = list.slice((st.page - 1) * pageSize, st.page * pageSize);
    const active = st.q || Object.values(st.f).some(Boolean);
    $('[data-clear]', container).hidden = !active;
    label();
    const plural = (n) => `${n.toLocaleString('en-IN')} ${n === 1 ? noun : nounPlural}`;
    $('[data-count]', container).textContent = active ? `Showing ${plural(list.length)} of ${rows.length.toLocaleString('en-IN')}` : `${plural(rows.length)}`;
    if (!list.length) {
      body.innerHTML = String(active ? emptyState('No matches', 'Try a different search or clear the filters.') : emptyState(emptyTitle, emptyText));
    } else {
      body.innerHTML = String(html`<table class="table"><thead><tr>${columns.map((c) => {
        const sorted = st.sort?.key === c.key ? (st.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
        return c.sortable === false ? html`<th scope="col" class="${c.className || ''}">${c.label}</th>`
          : html`<th scope="col" aria-sort="${sorted}" class="${c.className || ''}"><button type="button" class="sort" data-sort="${c.key}">${c.label}<span class="sort__icon" aria-hidden="true">${sorted === 'ascending' ? '▲' : sorted === 'descending' ? '▼' : '↕'}</span></button></th>`;
      })}</tr></thead>
      <tbody>${pageRows.map((r) => html`<tr>${columns.map((c) => html`<td class="${c.className || ''}" data-label="${c.label}">${c.render ? c.render(r) : r[c.key] ?? '—'}</td>`)}</tr>`)}</tbody></table>`);
    }
    const pager = $('[data-pager]', container);
    pager.innerHTML = pages > 1 ? String(html`<button class="btn btn--sm" data-page="${st.page - 1}" ${st.page === 1 ? raw('disabled') : ''}>Previous</button>
      <span>Page ${st.page} of ${pages}</span><button class="btn btn--sm" data-page="${st.page + 1}" ${st.page === pages ? raw('disabled') : ''}>Next</button>`) : '';
    onRender?.(body, pageRows);
  }

  container.addEventListener('input', (e) => { if (e.target.matches('[data-q]')) { st.q = e.target.value.trim(); st.page = 1; render(); } });
  container.addEventListener('change', (e) => { if (e.target.matches('[data-filter]')) { st.f[e.target.dataset.filter] = e.target.value; st.page = 1; render(); } });
  container.addEventListener('click', (e) => {
    const s = e.target.closest('[data-sort]');
    if (s) { const k = s.dataset.sort; st.sort = st.sort?.key === k ? { key: k, dir: st.sort.dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: 'asc' }; render(); return; }
    const p = e.target.closest('[data-page]'); if (p) { st.page = Number(p.dataset.page); render(); return; }
    const more = e.target.closest('[data-more]');
    if (more) { const box = $('[data-rest]', container); box.hidden = !box.hidden; more.setAttribute('aria-expanded', String(!box.hidden)); label(); return; }
    if (e.target.closest('[data-clear]')) {
      st.q = ''; Object.keys(st.f).forEach((k) => { st.f[k] = ''; }); st.page = 1;
      const qi = $('[data-q]', container); if (qi) qi.value = '';
      $$('[data-filter]', container).forEach((x) => { x.value = ''; });
      render();
    }
  });
  render();
  return { setRows(r) { rows = r; render(); }, render };
}

export const download = (url) => { const a = document.createElement('a'); a.href = url; a.rel = 'noopener'; document.body.append(a); a.click(); a.remove(); };

// Tables that do not fit become cards. Checked after every render and on resize.
function fitTables() {
  $$('.table-wrap').forEach((w) => {
    if (!w.querySelector(':scope > .table:not(.table--matrix)')) return;
    w.classList.remove('is-cards');
    if (w.scrollWidth > w.clientWidth + 1) w.classList.add('is-cards');
  });
}
let fitQueued = false;
const queueFit = () => { if (fitQueued) return; fitQueued = true; requestAnimationFrame(() => { fitQueued = false; fitTables(); }); };
new MutationObserver(queueFit).observe(document.documentElement, { childList: true, subtree: true });
window.addEventListener('resize', queueFit);
document.fonts?.ready.then(queueFit);
