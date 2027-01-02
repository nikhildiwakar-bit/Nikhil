import { api } from '../api.js';
import { html, $, dataTable, modal, confirmDialog, field, formValues, toast, badge, busy } from '../ui.js';

const mapUrl = (lat, lng) => `https://www.google.com/maps?q=${lat},${lng}`;

function locationForm(existing, onSaved) {
  const l = existing || { radius_m: 15, active: 1 };
  const m = modal({
    title: existing ? `Edit ${l.name}` : 'Add location', submitLabel: existing ? 'Save changes' : 'Add location', wide: true,
    body: html`<div class="grid-2">
      ${field({ name: 'name', label: 'Location name', required: true, value: l.name, maxLength: 80, placeholder: 'e.g. Practice Ground' })}
      ${field({ name: 'address', label: 'Address', value: l.address, maxLength: 200, placeholder: 'Shown to coaches' })}
      ${field({ name: 'latitude', label: 'Latitude', type: 'number', required: true, value: l.latitude, min: -90, max: 90, hint: 'e.g. 21.170240' })}
      ${field({ name: 'longitude', label: 'Longitude', type: 'number', required: true, value: l.longitude, min: -180, max: 180, hint: 'e.g. 72.831062' })}
      <div class="field--full geo-tools">
        <button type="button" class="btn" data-here>Use my current location</button>
        <a class="btn btn--ghost" data-map target="_blank" rel="noopener" href="#">Check on Google Maps</a>
        <p class="hint">Stand at the ground entrance and press "Use my current location", or copy the coordinates from Google Maps (long-press the place → the numbers at the top).</p>
      </div>
      ${field({ name: 'radius_m', label: 'Allowed radius (metres)', type: 'number', required: true, value: l.radius_m, min: 5, max: 15, hint: 'Coaches must be within this distance. 15 m is the most allowed.' })}
      ${existing ? field({ name: 'active', label: 'Active', type: 'checkbox', value: !!l.active, hint: 'Inactive locations cannot be used to check in.' }) : ''}
    </div>`,
    onSubmit: async (form) => {
      const v = formValues(form); if (!existing) v.active = true;
      await (existing ? api.put(`/locations/${l.id}`, v) : api.post('/locations', v));
      toast(existing ? 'Location saved.' : 'Location added.');
      await onSaved();
    },
  });
  m.form.querySelector('[name=latitude]').step = 'any';
  m.form.querySelector('[name=longitude]').step = 'any';
  const link = $('[data-map]', m.el);
  const sync = () => { const a = m.form.latitude.value; const b = m.form.longitude.value; link.href = a && b ? mapUrl(a, b) : '#'; link.classList.toggle('is-disabled', !(a && b)); };
  m.form.addEventListener('input', sync); sync();
  $('[data-here]', m.el).addEventListener('click', async (e) => {
    if (!('geolocation' in navigator) || !window.isSecureContext) { toast('Location needs a secure (https) connection in this browser.', 'error'); return; }
    try {
      const pos = await busy(e.currentTarget, 'Finding location…', () => new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 })));
      m.form.latitude.value = pos.coords.latitude.toFixed(6); m.form.longitude.value = pos.coords.longitude.toFixed(6);
      m.form.dispatchEvent(new Event('input')); sync();
      toast(`Location filled in (±${Math.round(pos.coords.accuracy)} m).`);
    } catch (err) { toast(err.code === 1 ? 'Location permission was blocked in this browser.' : 'Could not get your location.', 'error'); }
  });
}

export async function render(el, c) {
  const rows = await api.get('/locations');
  el.innerHTML = String(html`<div class="page-head"><p class="muted">Phone check-in works only inside a location’s radius. A coach with no assigned location can use any of these.</p>
    <div class="page-actions"><button class="btn btn--primary" data-add>Add location</button></div></div><section class="card" data-table></section>`);
  let current = rows;
  const table = dataTable($('[data-table]', el), {
    rows, noun: 'location', searchKeys: ['name', 'address'], searchPlaceholder: 'Search by name or address…', initialSort: { key: 'name', dir: 'asc' },
    filters: [{ key: 'active', label: 'State', options: [{ value: '1', label: 'Active' }, { value: '0', label: 'Inactive' }] }],
    emptyTitle: 'No locations yet', emptyText: 'Add your ground so coaches can check in from their phones.',
    columns: [
      { key: 'name', label: 'Location', render: (r) => html`<strong>${r.name}</strong><br><span class="muted small">${r.address || ''}</span>` },
      { key: 'latitude', label: 'Coordinates', sortable: false, render: (r) => html`<span class="mono">${r.latitude.toFixed(6)}, ${r.longitude.toFixed(6)}</span><br><a class="small" href="${mapUrl(r.latitude, r.longitude)}" target="_blank" rel="noopener">Open map</a>` },
      { key: 'radius_m', label: 'Radius', render: (r) => `${r.radius_m} m`, className: 'num' },
      { key: 'employee_count', label: 'Coaches', className: 'num', render: (r) => html`<a href="#/timetable?location=${r.id}">${r.employee_count}</a>` },
      { key: 'active', label: 'State', render: (r) => badge(r.active ? 'active' : 'inactive') },
      { key: '_a', label: 'Actions', sortable: false, render: (r) => html`<div class="btn-row"><button class="btn btn--sm" data-edit="${r.id}">Edit</button> <button class="btn btn--sm btn--ghost" data-drop="${r.id}">Delete</button></div>` },
    ],
  });
  const reload = async () => { current = await api.get('/locations'); table.setRows(current); };
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-add]')) locationForm(null, reload);
    const dr = e.target.closest('[data-drop]'); if (dr) { const r = current.find((x) => String(x.id) === dr.dataset.drop); confirmDialog({ title: `Delete ${r.name}?`, message: 'Only possible when it was never used.', confirmLabel: 'Delete', busyLabel: 'Deleting…', danger: true, onConfirm: async () => { await api.del(`/locations/${r.id}`); toast('Deleted.'); await reload(); } }); }
    const ed = e.target.closest('[data-edit]'); if (ed) locationForm(current.find((x) => String(x.id) === ed.dataset.edit), reload);
  });
  void c;
}
