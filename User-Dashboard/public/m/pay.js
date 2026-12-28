// My pay: only the signed-in coach's own sessions and rate.
import { api, qs, downloadFile } from '/js/api.js';
import { html, $, busy, toast, emptyState, fmtDate, fmtMinutes, fmtMonth, todayOrg } from '/js/ui.js';
import { rupees, lineTime, lineTags, copyPay } from '/js/pay.js';

export async function pagePay(el, q) {
  const now = todayOrg().slice(0, 7);
  const month = /^20\d{2}-(0[1-9]|1[0-2])$/.test(q.month || '') && q.month <= now ? q.month : now;
  const step = (n) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + n, 1)).toISOString().slice(0, 7);
  const p = await api.get(`/pay/mine${qs({ month })}`);
  const part = (label, m) => (m ? html`<div><dt>${label}</dt><dd>${fmtMinutes(m)}</dd></div>` : '');
  el.innerHTML = String(html`<header class="m-head"><h1>My pay</h1><nav class="m-month" aria-label="Month"><a class="btn btn--sm" href="#pay?month=${step(-1)}" aria-label="Previous month">‹</a><strong>${fmtMonth(month)}</strong>
      ${month < now ? html`<a class="btn btn--sm" href="#pay?month=${step(1)}" aria-label="Next month">›</a>` : html`<span class="btn btn--sm is-disabled" aria-hidden="true">›</span>`}</nav></header>
    ${p.locked_at ? html`<p class="small"><span class="badge badge--green">Locked</span> This month is final.</p>` : ''}
    <section class="m-card m-summary"><div><span class="m-big">${rupees(p.amount_paise)}</span><span class="muted small">pay${month === now && !p.locked_at ? ' so far' : ''}</span></div><div><span class="m-big">${fmtMinutes(p.minutes)}</span><span class="muted small">coached</span></div></section>
    <section class="m-card"><dl class="m-dl"><div><dt>Rate per hour</dt><dd>${p.rate_paise == null ? 'Not set yet' : rupees(p.rate_paise)}</dd></div>${part('Regular', p.regular_minutes)}${part('External', p.external_minutes)}${part('Extra sessions', p.extra_minutes)}</dl></section>
    ${p.unpriced_minutes ? html`<p class="small text-amber">${fmtMinutes(p.unpriced_minutes)} has no rate yet, so it is not in your pay. Ask your admin.</p>` : ''}
    ${p.lines.length ? html`<div class="m-actions"><button class="btn btn--primary btn--block" type="button" data-copy>Copy for Google Sheets</button><button class="btn btn--block" type="button" data-xlsx>Download Excel</button></div>` : ''}
    <h2 class="m-section">Day by day</h2>
    ${p.lines.length ? html`<ul class="m-card m-list">${p.lines.slice().reverse().map((l) => html`<li><div><strong>${fmtDate(l.date)}</strong>${lineTags(l)}<br><span class="muted small">${l.place || 'Session'}<br>${lineTime(l)} · ${l.open ? 'not checked out' : fmtMinutes(l.minutes)}</span></div><strong class="nowrap">${rupees(l.amount_paise)}</strong></li>`)}</ul>` : emptyState('Nothing coached in this month', 'Your sessions show up here after check-in.')}
    <p class="muted small">Regular sessions are paid for the time inside the session. External duty is paid from check-in to check-out. Only you and the Super Admins can see this.</p>`);
  $('[data-copy]', el)?.addEventListener('click', async () => { try { (await copyPay([p])).el.classList.add('m-sheet'); } catch (e) { toast(e.message, 'error'); } });
  $('[data-xlsx]', el)?.addEventListener('click', async (e) => { try { await busy(e.currentTarget, 'Preparing…', () => downloadFile(`/pay/mine/export${qs({ month })}`, 'my-pay.xlsx')); } catch (err) { toast(err.message, 'error'); } });
}
