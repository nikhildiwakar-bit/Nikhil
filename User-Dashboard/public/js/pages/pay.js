import { api, qs, downloadFile } from '../api.js';
import { html, $, avatar, dataTable, stat, busy, toast, fmtDate, fmtMinutes, fmtMonth, modal, field, formValues, confirmDialog } from '../ui.js';
import { rupees, KIND, lineTime, lineTags, copyPay } from '../pay.js';

const back = (ym, n) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 - n, 1)).toISOString().slice(0, 7);

function rateDialog(coach, startDate, onSaved) {
  const m = modal({ title: `Hourly rate · ${coach.full_name}`, submitLabel: 'Save rate', busyLabel: 'Saving…',
    body: html`<div class="stack">${field({ name: 'rate', label: 'Rate per hour (₹)', type: 'text', required: true, maxLength: 9, value: coach.rate_paise == null ? '' : String(coach.rate_paise / 100), placeholder: '300' })}
      ${field({ name: 'valid_from', label: 'From date', type: 'date', required: true, min: '2020-01-01', value: startDate, hint: 'Pay from this date on uses the new rate. Earlier days keep the old one.' })}
      ${coach.rates.length ? html`<div><h3 class="tt-sub">Rates so far</h3><ul class="paste-list">${coach.rates.map((r) => html`<li><span>From ${fmtDate(r.valid_from)}: <strong>${rupees(r.rate_paise)}</strong> per hour</span><button type="button" class="btn btn--sm btn--ghost" data-del="${r.valid_from}">Remove</button></li>`)}</ul></div>` : ''}</div>`,
    onSubmit: async (form) => { await api.put(`/pay/${coach.employee_id}/rate`, formValues(form)); toast('Rate saved.'); await onSaved(); } });
  m.el.addEventListener('click', (e) => {
    const d = e.target.closest('[data-del]'); if (!d) return;
    confirmDialog({ title: 'Remove this rate?', message: `Days from ${fmtDate(d.dataset.del)} will use the rate before it, or no rate if there is none.`, confirmLabel: 'Remove', busyLabel: 'Removing…', danger: true,
      onConfirm: async () => { await api.del(`/pay/${coach.employee_id}/rate/${d.dataset.del}`); toast('Rate removed.'); await onSaved(); } });
  });
}

export async function render(el, c) {
  const data = await api.get(`/pay${qs({ month: c.query.month })}`);
  const { month } = data; const now = data.today.slice(0, 7);
  const coach = data.coaches.find((x) => String(x.employee_id) === c.query.coach) || null;
  const list = coach ? [coach] : data.coaches; const sum = (k) => list.reduce((n, x) => n + x[k], 0);
  const link = (o) => `#/pay${qs({ month, coach: coach?.employee_id, ...o })}`;
  const none = list.filter((x) => x.rate_paise == null).length;
  el.innerHTML = String(html`<div class="page-head"><p class="muted">${coach ? html`<a class="link" href="${link({ coach: '' })}">← All coaches</a>` : 'Time coached × each coach’s hourly rate. Only Super Admins see this page. Each coach sees only their own pay, in the phone app.'}</p>
      <div class="page-actions"><label class="filter"><span class="sr-only">Month</span><select data-month aria-label="Month">${[...new Set([...Array.from({ length: 12 }, (_, i) => back(now, i)), month])].map((m) => html`<option value="${m}" ${m === month ? 'selected' : ''}>${fmtMonth(m)}</option>`)}</select></label>
        ${coach ? html`<button class="btn btn--primary" type="button" data-rate="${coach.employee_id}">${coach.rate_paise == null ? 'Set rate' : 'Change rate'}</button>` : ''}
        <a class="btn" href="#/coach-reports?period=${month}&show=months">Processed or pending</a><button class="btn" type="button" data-copy>Copy for Google Sheets</button><button class="btn" type="button" data-xlsx>Download Excel</button></div></div>
    ${data.locked_at ? html`<p class="muted" role="status"><span class="badge badge--green">Locked</span> ${fmtMonth(month)} is final. To change it, unlock it under <a href="#/months">Month lock</a>.</p>` : ''}
    <div class="stats">${coach ? stat({ label: 'Rate per hour', value: coach.rate_paise == null ? 'Not set' : rupees(coach.rate_paise) }) : ''}${stat({ label: `Pay, ${fmtMonth(month)}`, value: rupees(sum('amount_paise')), tone: 'green' })}
      ${stat({ label: 'Regular', value: fmtMinutes(sum('regular_minutes')) })}${stat({ label: 'External', value: fmtMinutes(sum('external_minutes')) })}${stat({ label: 'Extra sessions', value: fmtMinutes(sum('extra_minutes')) })}
      ${coach ? '' : stat({ label: 'No rate set', value: none, tone: none ? 'red' : '', href: link({ rate: 'none' }) })}${stat({ label: 'Not checked out', value: sum('open_count'), tone: sum('open_count') ? 'amber' : '', href: coach ? link({ state: 'open' }) : link({ open: '1' }) })}</div>
    ${sum('unpriced_minutes') ? html`<p class="notice text-amber" role="status">${fmtMinutes(sum('unpriced_minutes'))} of coaching has no rate on its date, so it is not in the pay yet.</p>` : ''}
    <section class="card" data-table></section>
    <p class="muted small">Regular sessions are paid for the time inside the session. External and extra sessions are paid from check-in to check-out. A session without a check-out pays nothing until it is corrected under Attendance.</p>`);

  if (coach) dataTable($('[data-table]', el), { rows: coach.lines, noun: 'session', initialSort: { key: 'date', dir: 'desc' }, searchKeys: ['place'], searchPlaceholder: 'Search a place',
    filters: [{ key: 'kind', label: 'Type', options: Object.entries(KIND).map(([value, label]) => ({ value, label })) }, { key: 'open', label: 'Check-out', value: c.query.state || '', options: [{ value: 'open', label: 'Not checked out' }, { value: 'done', label: 'Checked out' }], match: (r, v) => r.open === (v === 'open') }],
    emptyTitle: 'Nothing coached in this month', emptyText: 'Sessions show up here after check-in.',
    columns: [{ key: 'date', label: 'Date', render: (r) => html`<span class="nowrap">${fmtDate(r.date)}</span>` }, { key: 'place', label: 'Place', render: (r) => html`${r.place || '—'}${lineTags(r)}` }, { key: 'planned', label: 'Session', render: (r) => r.planned || '—' },
      { key: 'check_in_at', label: 'In and out', render: (r) => html`<span class="nowrap ${r.open ? 'text-amber' : ''}">${lineTime(r)}</span>` }, { key: 'minutes', label: 'Time paid', className: 'num', render: (r) => fmtMinutes(r.minutes) },
      { key: 'rate_paise', label: 'Rate', className: 'num', render: (r) => rupees(r.rate_paise) }, { key: 'amount_paise', label: 'Pay', className: 'num', render: (r) => html`<strong>${rupees(r.amount_paise)}</strong>` }] });
  else dataTable($('[data-table]', el), { rows: list, noun: 'coach', nounPlural: 'coaches', initialSort: { key: 'full_name', dir: 'asc' }, searchKeys: ['full_name', 'code'], searchPlaceholder: 'Search a coach',
    filters: [{ key: 'rate', label: 'Rate', value: c.query.rate || '', options: [{ value: 'none', label: 'Not set' }, { value: 'set', label: 'Set' }], match: (r, v) => (r.rate_paise == null ? 'none' : 'set') === v }, { key: 'open', label: 'Check-out', value: c.query.open || '', options: [{ value: '1', label: 'Something not checked out' }], match: (r) => r.open_count > 0 }],
    emptyTitle: 'No coaches yet', emptyText: 'Add them under All coaches.',
    columns: [{ key: 'full_name', label: 'Coach', render: (r) => html`<a class="strong" href="${link({ coach: r.employee_id })}">${r.full_name}</a>` }, { key: 'rate_paise', label: 'Rate per hour', className: 'num', render: (r) => (r.rate_paise == null ? html`<span class="text-red">Not set</span>` : rupees(r.rate_paise)) },
      { key: 'regular_minutes', label: 'Regular', className: 'num', render: (r) => fmtMinutes(r.regular_minutes) }, { key: 'external_minutes', label: 'External', className: 'num', render: (r) => fmtMinutes(r.external_minutes) }, { key: 'extra_minutes', label: 'Extra', className: 'num', render: (r) => fmtMinutes(r.extra_minutes) },
      { key: 'minutes', label: 'Total time', className: 'num', render: (r) => fmtMinutes(r.minutes) }, { key: 'amount_paise', label: 'Pay', className: 'num', render: (r) => html`<strong>${rupees(r.amount_paise)}</strong>` },
      { key: '_a', label: 'Actions', sortable: false, render: (r) => html`<span class="btn-row"><button class="btn btn--sm" type="button" data-rate="${r.employee_id}">${r.rate_paise == null ? 'Set rate' : 'Change rate'}</button></span>` }] });

  $('[data-month]', el).addEventListener('change', (e) => c.navigate(link({ month: e.target.value }).slice(1)));
  el.addEventListener('click', async (e) => {
    const b = (k) => e.target.closest(`[data-${k}]`);
    try {
      if (b('rate')) rateDialog(data.coaches.find((x) => String(x.employee_id) === b('rate').dataset.rate), `${data.locked_at ? back(month, -1) : month}-01`, async () => c.reload());
      if (b('copy')) await copyPay(list);
      if (b('xlsx')) await busy(b('xlsx'), 'Preparing…', () => downloadFile(`/pay/export${qs({ month, employee_id: coach?.employee_id })}`, 'pay.xlsx'));
    } catch (err) { toast(err.message, 'error'); }
  });
}
