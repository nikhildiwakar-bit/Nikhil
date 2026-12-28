// Employee phone app: Today (geofenced check-in/out), History, Leave, Me.
import { pagePay } from './pay.js';
import { pageObservations } from './observations.js';
import { pageDuties } from './duties.js';
import { pageEvent } from './event.js';
import { rupees } from '/js/pay.js';
import { api, qs, setUnauthorizedHandler } from '/js/api.js';
import { html, $, $$, state, field, formValues, clearErrors, showErrors, busy, toast, modal, confirmDialog,
  fmtDate, fmtTime, fmtMinutes, fmtPct, fmtMonth, badge, todayOrg, loading, errorState, emptyState, STATUS_LABEL, avatar, applyWidths } from '/js/ui.js';
import { pageCalendar } from '/m/calendar.js';
import { pageStudents, pageStudentReport } from '/m/students.js';
import { icon } from '/js/icons.js';
import { reminderState, turnOn, turnOff } from '/m/push.js';
import { fullLogo, themeToggleButton, wireThemeToggles } from '/js/theme.js';

const root = $('#m-app');
const app = { me: null, watch: null, timers: [] };

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/m/sw.js', { scope: '/m/' }).catch(() => {});
setUnauthorizedHandler(() => { app.me = null; showLogin(); });

// ---------- Geolocation ----------
function distanceM(lat1, lng1, lat2, lng2) {
  const R = 6371000; const r = (d) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(a))));
}
const fmtDist = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);
const GEO_OPTS = { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 };
const FRESH_MS = 15000; // a fix from the live watch this recent is used as-is
const geoError = (e) => ({
  1: 'Location permission is blocked. Allow location for this app in your phone or browser settings, then tap Refresh.',
  2: 'Your phone could not find your location. Turn on GPS / Location and try again.',
  3: 'Getting your location took too long. Move near a window or outdoors and tap Refresh.',
}[e && e.code] || 'Location is not available on this device.');
function currentPosition() {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject({ code: 0 });
    if (!window.isSecureContext) return reject({ code: 0, insecure: true });
    navigator.geolocation.getCurrentPosition(resolve, reject, GEO_OPTS);
  });
}
const stopWatch = () => { if (app.watch != null) { navigator.geolocation.clearWatch(app.watch); app.watch = null; } };
const clearTimers = () => { app.timers.forEach(clearInterval); app.timers = []; };

// ---------- Boot ----------
async function loadMe() {
  try { const me = await api.get('/auth/me'); app.me = me; state.tz = me.org?.timezone || 'UTC'; return true; } catch { return false; }
}

async function boot() {
  if (!(await loadMe())) return showLogin();
  if (app.me.user.must_change_password) return showChangePassword();
  if (!app.me.user.employee) return showNotLinked();
  renderShell();
}

function authCard(title, sub, body) {
  return html`<div class="m-auth"><div class="m-auth__brand">${fullLogo()}<h1>${title}</h1><p>${sub}</p></div>${body}</div><div class="auth-theme">${themeToggleButton()}</div>`;
}

function showLogin() {
  stopWatch(); clearTimers();
  root.className = 'm-public';
  root.innerHTML = String(authCard('Coach sign in', 'Sign in to check in and out', html`<form novalidate class="m-form">
    ${field({ name: 'username', label: 'Username or email', required: true, maxLength: 254, autocomplete: 'username' })}
    ${field({ name: 'password', label: 'Password', type: 'password', required: true, maxLength: 128, autocomplete: 'current-password' })}
    <p class="form-error" role="alert" hidden></p>
    <button class="btn btn--primary btn--block btn--xl" type="submit">Sign in</button>
    <p class="muted small center">Forgot your password? Ask your admin to reset it.</p></form>`));
  const form = $('form', root);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); clearErrors(form);
    try { await busy($('button[type=submit]', form), 'Signing in…', () => api.post('/auth/login', formValues(form))); await boot(); }
    catch (err) { showErrors(form, err); }
  });
}

function showChangePassword() {
  root.className = 'm-public';
  root.innerHTML = String(authCard('Set your password', 'Your admin gave you a temporary password. Choose your own to continue.', html`<form novalidate class="m-form">
    ${field({ name: 'current_password', label: 'Temporary password', type: 'password', required: true, maxLength: 128, autocomplete: 'current-password' })}
    ${field({ name: 'new_password', label: 'New password', type: 'password', required: true, maxLength: 128, hint: 'At least 8 characters, with letters and numbers.', autocomplete: 'new-password' })}
    ${field({ name: 'confirm', label: 'Confirm new password', type: 'password', required: true, maxLength: 128, autocomplete: 'new-password' })}
    <p class="form-error" role="alert" hidden></p><button class="btn btn--primary btn--block btn--xl" type="submit">Save password</button></form>`));
  const form = $('form', root);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); clearErrors(form);
    const v = formValues(form);
    if (v.new_password !== v.confirm) return showErrors(form, { message: 'Please fix the highlighted fields.', fields: { confirm: 'Passwords do not match.' } });
    try { await busy($('button[type=submit]', form), 'Saving…', () => api.post('/auth/password', { current_password: v.current_password, new_password: v.new_password })); await boot(); }
    catch (err) { showErrors(form, err); }
  });
}

function showNotLinked() {
  root.className = 'm-public';
  root.innerHTML = String(authCard('No coach record', 'Your account is not linked to a coach, so there is nothing to check in.',
    html`<div class="m-form"><p class="muted center">This app is for coaches. If you are a coach, ask your admin to link your account.</p>
    ${app.me.permissions.includes('observations.manage') ? html`<a class="btn btn--primary btn--block" href="/#/observations">Open the admin website</a>` : ''}<button class="btn btn--block" data-logout>Sign out</button></div>`));
  $('[data-logout]', root).addEventListener('click', logout);
}

async function logout(e) {
  await busy(e.currentTarget, 'Signing out…', async () => { await turnOff().catch(() => {}); await api.post('/auth/logout').catch(() => {}); });
  app.me = null; showLogin();
}

// ---------- Shell with bottom tabs ----------
const TABS = [
  ['today', 'Today', 'today'],
  ['students', 'Students', 'students'],
  ['calendar', 'Calendar', 'leave'],
  ['leave', 'Leave', 'approvals'],
  ['me', 'Me', 'profile'],
];

function renderShell() {
  root.className = 'm-shell';
  root.innerHTML = String(html`<main id="m-main" tabindex="-1"></main>
    <nav class="m-tabs" aria-label="Main">${TABS.map(([k, l, d]) => html`<a href="#${k}" data-tab="${k}">${icon(d, 22)}<span>${l}</span></a>`)}</nav>`);
  route();
}

const PAGES = { today: pageToday, students: (el, q) => pageStudents(el, q, route), 'students-report': pageStudentReport, history: pageHistory, calendar: (el, q) => pageCalendar(el, q, app.me.user.employee.id), leave: pageLeave, pay: pagePay, observations: pageObservations, event: pageEvent, duties: pageDuties, me: pageMe };
let token = 0;
async function route() {
  if (!$('#m-main')) return;
  stopWatch(); clearTimers();
  const [name, q = ''] = (location.hash.slice(1) || 'today').split('?');
  const key = PAGES[name] ? name : 'today';
  $$('[data-tab]').forEach((a) => { const on = a.dataset.tab === (key === 'history' ? 'calendar' : ['pay', 'observations'].includes(key) ? 'me' : key === 'event' ? 'today' : key.split('-')[0]); a.classList.toggle('is-active', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  const main = $('#m-main');
  const t = ++token;
  main.innerHTML = String(loading());
  try {
    const el = document.createElement('div'); el.className = 'm-page';
    await PAGES[key](el, Object.fromEntries(new URLSearchParams(q)));
    if (t !== token) return;
    main.replaceChildren(el); main.scrollTop = 0; window.scrollTo(0, 0);
  } catch (err) {
    if (t !== token) return;
    main.innerHTML = String(errorState(err.message));
    $('[data-retry]', main)?.addEventListener('click', route);
  }
}
window.addEventListener('hashchange', route);
// A tapped notification says which page to show.
navigator.serviceWorker?.addEventListener('message', (e) => { const h = String(e.data?.open || '').split('#')[1]; if (h) location.hash = h; });
document.addEventListener('click', (e) => { const a = e.target.closest('a[href^="#"]'); if (a && a.getAttribute('href') === location.hash) { e.preventDefault(); route(); } });

// ---------- Today ----------
const addDay = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
// How far through the shift the clock is, 0 to 100. Works for a shift that ends after midnight.
function shiftProgress(shift, now) {
  const min = (x) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5));
  const start = min(shift.start_time); let end = min(shift.end_time); let at = min(now);
  if (end <= start) { end += 1440; if (at < end - 1440) at += 1440; }
  return Math.max(0, Math.min(100, ((at - start) / (end - start)) * 100));
}
async function pageToday(el) {
  const day0 = todayOrg();
  const monday = addDay(day0, -((new Date(`${day0}T00:00:00Z`).getUTCDay() + 6) % 7));
  // The week and the students are extras: if one fails to load, check-in still works.
  const [t, week, group, pay, obs] = await Promise.all([api.get('/attendance/me/today'),
    api.get(`/attendance${qs({ from: monday, to: day0, employee_id: app.me.user.employee.id })}`).then((x) => x.rows).catch(() => null),
    app.me.permissions.includes('students.own') ? api.get('/students/mine').then((x) => x.students).catch(() => null) : null,
    app.me.permissions.includes('pay.own') ? api.get('/pay/mine').catch(() => null) : null,
    app.me.permissions.includes('observations.own') ? api.get('/observations/mine').catch(() => null) : null]);
  const r = t.record;
  const u = app.me.user;
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: state.tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const onLeave = r && r.status === 'on_leave';
  const trip = t.trip;
  const done = r && r.check_out_at;
  // With a timetable the server says whether a session can be started now; there can be several a day.
  const ses = t.sessions || null; const next = ses?.find((s) => s.state === 'now' || s.state === 'next');
  const action = t.month_locked && !t.open ? null : onLeave || trip ? null : t.open ? 'check-out' : ses ? (t.can_check_in ? 'check-in' : null) : done || r ? null : 'check-in';
  const ext = !t.month_locked && t.external.can && t.allow_self_checkin; const awayNow = t.external.now; // external duty: any place
  const locNames = t.locations.map((l) => l.name).join(', ');

  const statusText = trip ? html`<strong>On event duty</strong><span>${trip.event_name}${trip.venue ? `, ${trip.venue}` : ''} · since ${fmtDate(trip.start_date)}</span>`
    : t.month_locked && !t.open ? html`<strong>${fmtMonth(t.today.slice(0, 7))} is locked</strong><span>Check-in opens again next month.</span>`
    : onLeave ? html`<strong>On leave today</strong><span>Enjoy your day off.</span>`
    : t.open ? html`<strong>Checked in at ${fmtTime(r.check_in_at)}</strong><span>${awayNow ? `External: ${awayNow} · ` : ''}<span data-elapsed></span> so far${r.late_minutes ? ` · ${fmtMinutes(r.late_minutes)} late` : ''}</span>`
    : ses && next && !(r && r.corrected) ? html`<strong>${next.state === 'now' ? 'Session has started' : `Next session at ${next.start_time}`}</strong><span>${next.location_name}${next.state === 'now' ? `, since ${next.start_time}` : ''}${t.opens_at ? `. Check-in opens at ${t.opens_at}.` : ''}</span>`
    : ses && !ses.length && !r ? html`<strong>No session today</strong><span>Teaching an extra one? You can still check in at your ground.</span>`
    : ses && !r ? html`<strong>No check-in today</strong><span>Your sessions are over. Ask your admin if this is wrong.</span>`
    : done ? html`<strong>Day complete</strong><span>${fmtTime(r.check_in_at)} to ${fmtTime(r.check_out_at)} · worked ${fmtMinutes(r.worked_minutes)}${r.late_minutes ? ` · ${fmtMinutes(r.late_minutes)} late` : ''}${r.early_minutes ? ` · left ${fmtMinutes(r.early_minutes)} early` : ''}</span>`
    : r ? html`<strong>${STATUS_LABEL[r.status]}</strong><span>Recorded by an admin.</span>`
    : html`<strong>Not checked in yet</strong><span>${t.shift ? `Your shift ${shiftProgress(t.shift, fmtTime(new Date())) > 0 ? 'started' : 'starts'} at ${t.shift.start_time}.` : 'No shift is set for you.'}</span>`;
  const n = group && { total: group.length, p: group.filter((x) => x.mark === 'P').length, a: group.filter((x) => x.mark === 'A').length };
  el.innerHTML = String(html`
    <header class="t-top"><div><p>${greet}</p><h1>${u.employee.full_name}</h1></div><a href="#me" aria-label="My profile">${avatar(u.employee, 't-face')}</a></header>
    ${t.new_observations.map((o) => html`<a class="t-lock" href="#observations?id=${o.id}"><strong>${o.seen ? 'New comment on your observation' : 'New observation of your session'}</strong><span>${fmtDate(o.obs_date)}, ${o.place} · by ${o.observer_name || 'an admin'}. Tap to read.</span></a>`)}
    ${t.events_to_fill.map((ev) => html`<a class="t-lock" href="#event?id=${ev.id}"><strong>${ev.name}: fill your checklist</strong><span>${ev.venue ? `${ev.venue}, ` : ''}${fmtDate(ev.start_date)} to ${fmtDate(ev.end_date)}. Say if you are going.</span></a>`)}
    ${t.duties.length ? html`<a class="t-lock" href="#duties"><strong>${t.duties.length === 1 ? t.duties[0].title : `${t.duties.length} responsibilities for you`}</strong><span>${t.duties.length === 1 ? `Your responsibility${t.duties[0].event_name ? ` for ${t.duties[0].event_name}` : ''}${t.duties[0].due_date ? `, by ${fmtDate(t.duties[0].due_date)}` : ''}. Tap to open.` : `First: ${t.duties[0].title}. Tap to open.`}</span></a>` : ''}
    ${t.new_lock ? html`<a class="t-lock" href="#pay?month=${t.new_lock}"><strong>${fmtMonth(t.new_lock)} is locked</strong><span>Your attendance and pay for this month are final. Tap to see them.</span></a>` : ''}
    <section class="t-board">
      <div class="t-board__row"><p class="t-date"><strong>${new Intl.DateTimeFormat('en-GB', { timeZone: state.tz, weekday: 'long' }).format(new Date())}</strong>${fmtDate(t.today)}</p><p class="t-clock" data-clock aria-live="off"></p></div>
      ${t.shift ? html`<div class="t-shift"><span class="t-shift__bar"><span data-shift></span></span><p><span>${t.shift.start_time}</span><span>${ses ? t.shift.name : `${t.shift.name} shift`}</span><span>${t.shift.end_time}</span></p></div>` : ''}
      <div class="m-status t-status">${statusText}</div>
      ${trip ? html`<button class="t-punch" data-trip-end type="button">I am back</button><p class="t-note">Press this on the day you return.</p>` : ''}
      ${ext ? html`<fieldset class="t-mode"><legend class="sr-only">Type of attendance</legend>
        <label><input type="radio" name="att-mode" value="regular" checked><span>Regular</span></label><label><input type="radio" name="att-mode" value="external"><span>External</span></label></fieldset>
        <div class="t-place" data-place hidden><label for="ext-place">Tournament or place</label><input id="ext-place" type="text" maxlength="80" value="${t.external.last}" placeholder="Mumbai tournament" autocomplete="off" aria-describedby="ext-err"><p id="ext-err" role="alert" data-place-err></p></div>` : ''}
      ${action || ext ? t.allow_self_checkin ? html`<button class="t-punch t-punch--${action || 'check-in'}" data-punch type="button" ${action ? '' : 'hidden'}>${action === 'check-out' ? 'Check out' : 'Check in'}</button>` : html`<p class="t-note">Self check-in is turned off. An admin records attendance.</p>` : ''}
      ${action || ext ? html`<div class="t-geo" data-geo ${action ? '' : 'hidden'}><i aria-hidden="true"></i><div><strong data-geo-title>Finding your location…</strong><span data-geo-sub>${t.require_location ? `You must be at ${locNames || 'your ground'}.` : 'Location is recorded but not required.'}</span></div>
        <button data-refresh type="button">Refresh</button></div>` : ''}
    </section>
    ${!trip && !t.open && t.events_to_start.length ? html`<section class="t-block"><h2>Going to an event?</h2>${t.events_to_start.map((ev) => html`<div class="m-ev"><div><a href="#event?id=${ev.id}"><strong>${ev.name}</strong></a><br><span class="muted small">${ev.venue ? `${ev.venue} · ` : ''}${fmtDate(ev.start_date)} to ${fmtDate(ev.end_date)}</span></div>
      <button class="btn btn--primary btn--sm" data-trip-start="${ev.id}" type="button">I am leaving</button></div>`)}
      <p class="muted small">Press this on the day you leave. No daily check-in is needed until you return.</p></section>` : ''}
    ${ses && ses.length > 1 ? html`<section class="t-block"><h2>Today’s sessions</h2><ul class="t-sess">${ses.map((s) => html`<li class="is-${s.state}"><b>${s.start_time || fmtTime(s.check_in_at)}</b><div><strong>${s.location_name || 'Extra session'}</strong><span class="muted small">${s.start_time ? `${s.start_time} to ${s.end_time}` : s.external ? 'Away' : 'Extra session'}${s.check_in_at ? ` · in ${fmtTime(s.check_in_at)}${s.check_out_at ? `, out ${fmtTime(s.check_out_at)}` : ''}` : ''}</span></div><em>${{ next: 'Next', now: 'Now', in: 'Checked in', done: 'Done', missed: 'Missed' }[s.state]}</em></li>`)}</ul></section>` : ''}
    ${n ? html`<section class="t-block"><h2>Students today <a href="#students">${n.total ? 'Open list' : 'Add students'}</a></h2>
      ${n.total ? html`<a class="t-students" href="#students"><span class="t-split" aria-hidden="true"><i class="is-p" data-w="${(n.p / n.total) * 100}"></i><i class="is-a" data-w="${(n.a / n.total) * 100}"></i></span>
        <span class="t-nums"><span><b class="text-green">${n.p}</b>present</span><span><b class="text-red">${n.a}</b>absent</span><span><b>${n.total - n.p - n.a}</b>not marked</span><span><b>${n.total}</b>total</span></span></a>`
        : html`<p class="muted">Paste your list once, then mark P or A here every day.</p>`}</section>` : ''}
    ${obs ? html`<section class="t-block"><h2>My observations <a href="#observations">Open</a></h2><p class="muted">${obs.length ? `${obs.length} so far. Last: ${fmtDate(obs[0].obs_date)}, ${obs[0].place}, by ${obs[0].observer_name || 'an admin'}.` : 'None yet. When an admin writes about your session, you read it here and can comment.'}</p></section>` : ''}
    ${pay ? html`<section class="t-block"><h2>My pay this month <a href="#pay">Details</a></h2><a class="t-pay" href="#pay"><strong>${rupees(pay.amount_paise)}</strong><span class="muted">${fmtMinutes(pay.minutes)} coached${pay.rate_paise == null ? '. Rate not set yet' : ` at ${rupees(pay.rate_paise)} an hour`}</span></a></section>` : ''}
    ${week ? html`<section class="t-block"><h2>This week <a href="#calendar">Calendar</a></h2><ol class="t-week">${Array.from({ length: 7 }, (_, i) => { const d = addDay(monday, i); const w = week.find((x) => x.date === d);
      const mine = d === day0 && !w?.check_in_at && w?.status !== 'on_leave' && w?.status !== 'on_event' ? null : w;
      return html`<li class="${d === day0 ? 'is-today' : ''}"><span>${new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`))}</span><b class="${mine ? `is-${mine.status}` : ''}">${Number(d.slice(8))}</b><small>${mine ? { present: 'Present', half_day: 'Half', absent: 'Absent', on_leave: 'Leave', on_event: 'Event' }[mine.status] : d === day0 ? 'Today' : ''}</small></li>`; })}</ol></section>` : ''}
    ${!trip && t.events_upcoming.length ? html`<section class="t-block"><h2>Coming up</h2><ul class="m-list">${t.events_upcoming.map((ev) => html`<li><div><a href="#event?id=${ev.id}"><strong>${ev.name}</strong></a><br><span class="muted small">${ev.venue ? `${ev.venue} · ` : ''}${fmtDate(ev.start_date)} to ${fmtDate(ev.end_date)}</span></div></li>`)}</ul></section>` : ''}
    ${t.week?.length ? html`<section class="t-block"><h2>My timetable</h2><ul class="t-plan">${[1, 2, 3, 4, 5, 6, 7].map((d) => [d, t.week.filter((s) => s.weekday === d)]).filter(([, l]) => l.length).map(([d, l]) => html`<li><b>${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][d - 1]}</b><div>${l.map((s) => html`<p><strong>${s.start_time} to ${s.end_time}</strong><a href="https://www.google.com/maps?q=${s.latitude},${s.longitude}" target="_blank" rel="noopener">${s.location_name}</a></p>`)}</div></li>`)}</ul></section>`
      : t.locations.length ? html`<section class="t-block"><h2>Your ground${t.locations.length > 1 ? 's' : ''}</h2>
      <ul class="m-list">${t.locations.map((l) => html`<li><div><strong>${l.name}</strong><br><span class="muted small">${l.address ? `${l.address} · ` : ''}Check in within ${l.radius_m} m</span></div>
      <a class="btn btn--sm" href="https://www.google.com/maps?q=${l.latitude},${l.longitude}" target="_blank" rel="noopener">Map</a></li>`)}</ul></section>` : ''}
    <div data-remind-slot></div>`);
  applyWidths(el);

  showReminderPrompt(el);

  // Live clock and elapsed time.
  const clock = $('[data-clock]', el);
  const tick = () => {
    clock.textContent = new Intl.DateTimeFormat('en-GB', { timeZone: state.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
    const bar = $('[data-shift]', el);
    if (bar) bar.style.width = `${shiftProgress(t.shift, clock.textContent)}%`;
    const ela = $('[data-elapsed]', el);
    if (ela && r) { const m = Math.max(0, Math.floor((Date.now() - Date.parse(r.check_in_at)) / 60000)); ela.textContent = fmtMinutes(m); }
  };
  tick(); app.timers.push(setInterval(tick, 1000));
  // Between sessions: show the button as soon as check-in opens.
  const external = () => !!awayNow || $('[name=att-mode]:checked', el)?.value === 'external';
  if (t.opens_at) app.timers.push(setInterval(() => { if (clock.textContent >= t.opens_at && !external() && !document.querySelector('.modal-backdrop')) route(); }, 15000));
  el.addEventListener('click', async (e) => {
    const st = e.target.closest('[data-trip-start]'); const en = e.target.closest('[data-trip-end]');
    try {
      if (st) { await busy(st, 'Saving…', () => api.post(`/events/${st.dataset.tripStart}/start`)); toast('Event duty started. Safe travels!'); route(); }
      if (en) { await busy(en, 'Saving…', () => api.post('/trips/end')); toast('Welcome back. Event duty ended.'); route(); }
    } catch (err) { toast(err.message, 'error'); }
  });
  if (!action && !ext) return;

  // Live location status (a hint for the person; the server makes the real decision).
  const geoBox = $('[data-geo]', el); const punch = $('[data-punch]', el);
  let last = null;
  const show = (tone, title, sub) => {
    geoBox.dataset.tone = tone;
    $('[data-geo-title]', el).textContent = title; $('[data-geo-sub]', el).textContent = sub;
    if (punch && t.require_location) punch.disabled = tone !== 'ok' && tone !== 'wait';
  };
  const evaluate = (pos) => {
    last = pos;
    const { latitude, longitude, accuracy } = pos.coords;
    const acc = Math.round(accuracy);
    if (external()) return show('ok', 'Location found', `Any place is accepted, and it is saved (±${acc} m).`);
    if (!t.require_location) return show('ok', 'Location found', `±${acc} m. It will be saved with your ${action === 'check-in' ? 'check-in' : 'check-out'}.`);
    if (!t.locations.length) return show('bad', 'No location set', 'Ask your admin to assign your location.');
    const ranked = t.locations.map((l) => ({ l, d: distanceM(latitude, longitude, l.latitude, l.longitude) })).sort((a, b) => (a.d - a.l.radius_m) - (b.d - b.l.radius_m));
    const best = ranked[0];
    if (acc > t.max_accuracy_m) return show('warn', `Location not precise enough (±${acc} m)`, `Turn on precise location / GPS and move near a window. Up to ±${t.max_accuracy_m} m is accepted.`);
    if (best.d <= best.l.radius_m) return show('ok', `You are at ${best.l.name}`, `${fmtDist(best.d)} from the centre · ±${acc} m`);
    return show('bad', `${fmtDist(best.d)} from ${best.l.name}`, `Come within ${best.l.radius_m} m to ${action === 'check-in' ? 'check in' : 'check out'}.`);
  };
  const fail = (e) => show('warn', e && e.insecure ? 'Location needs a secure (https) connection' : 'Location unavailable', e && e.insecure ? 'Open the app over https to use location.' : geoError(e));
  const startWatch = () => {
    stopWatch();
    if (!('geolocation' in navigator) || !window.isSecureContext) return fail({ code: 0, insecure: !window.isSecureContext });
    show('wait', 'Finding your location…', 'This can take a few seconds.');
    app.watch = navigator.geolocation.watchPosition(evaluate, fail, { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 });
  };
  if (action) startWatch();
  el.querySelectorAll('[name=att-mode]').forEach((x) => x.addEventListener('change', () => {
    const on = external(); $('[data-place]', el).hidden = !on; $('[data-place-err]', el).textContent = '';
    punch.hidden = geoBox.hidden = !on && !action;
    if (punch.hidden) stopWatch(); else if (last) evaluate(last); else startWatch();
    if (on && !$('#ext-place', el).value) $('#ext-place', el).focus();
  }));
  $('#ext-place', el)?.addEventListener('input', () => { $('[data-place-err]', el).textContent = ''; });
  $('[data-refresh]', el).addEventListener('click', startWatch);

  punch?.addEventListener('click', async () => {
    const label = action === 'check-out' ? 'Checking out…' : 'Checking in…';
    const away = external(); const place = away && !awayNow ? $('#ext-place', el).value.trim() : '';
    if (away && !awayNow && place.length < 3) { $('[data-place-err]', el).textContent = 'Type the tournament or place, at least 3 letters.'; $('#ext-place', el).focus(); return; }
    try {
      const res = await busy(punch, label, async () => {
        let body = {};
        try {
          const pos = last && Date.now() - last.timestamp < FRESH_MS ? last : await currentPosition();
          evaluate(pos);
          body = { latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy };
        } catch (e) {
          if (t.require_location) { fail(e); throw new Error(geoError(e)); }
          if (last) body = { latitude: last.coords.latitude, longitude: last.coords.longitude, accuracy: last.coords.accuracy };
        }
        return api.post(`/attendance/${action || 'check-in'}`, away && !awayNow ? { ...body, mode: 'external', place } : body);
      });
      resultSheet(true, action === 'check-out' ? 'Checked out' : 'Checked in',
        res.external ? `${fmtTime(res.check_in_at)} · External: ${res.external}` : action === 'check-in' ? `${fmtTime(res.check_in_at)}${res.late_minutes ? ` · ${fmtMinutes(res.late_minutes)} late` : ' · on time'}${res.check_in_distance_m != null ? ` · ${fmtDist(res.check_in_distance_m)} from the centre` : ''}`
          : `${fmtTime(res.check_out_at)} · worked ${fmtMinutes(res.worked_minutes)} · ${STATUS_LABEL[res.status]}`);
      route();
    } catch (err) { resultSheet(false, action === 'check-out' ? 'Could not check out' : 'Could not check in', err.message); }
  });
}

// On Today, only while reminders are still off. On Me, always.
async function showReminderPrompt(el) {
  const s = await reminderState().catch(() => null);
  if (!s || s.state !== 'off' || !$('[data-remind-slot]', el)) return;
  const box = document.createElement('section'); box.className = 'm-card m-remind';
  box.innerHTML = String(html`<div><strong>Turn on reminders</strong><br><span class="muted small">${s.text}</span></div><button class="btn btn--primary" type="button">Turn on</button>`);
  $('[data-remind-slot]', el).replaceWith(box);
  $('button', box).addEventListener('click', async (e) => {
    try { await busy(e.currentTarget, 'Turning on…', turnOn); toast('Reminders are on.'); box.remove(); } catch (err) { toast(err.message, 'error'); }
  });
}

async function showReminderSettings(box) {
  const s = await reminderState().catch(() => ({ state: 'unsupported', text: 'Could not check reminders. Try again later.' }));
  const ACTIONS = { on: ['Turn off', 'Turning off…', turnOff], off: ['Turn on', 'Turning on…', turnOn] };
  const a = ACTIONS[s.state];
  box.innerHTML = String(html`<div><strong>Reminders</strong><br><span class="muted small">${s.text}</span></div>
    ${a ? html`<div class="btn-row">${s.state === 'on' ? html`<button class="btn" type="button" data-test>Send a test</button>` : ''}<button class="btn ${s.state === 'off' ? 'btn--primary' : ''}" type="button" data-switch>${a[0]}</button></div>` : ''}`);
  $('[data-switch]', box)?.addEventListener('click', async (e) => {
    try { await busy(e.currentTarget, a[1], a[2]); } catch (err) { toast(err.message, 'error'); }
    showReminderSettings(box);
  });
  $('[data-test]', box)?.addEventListener('click', async (e) => {
    try { await busy(e.currentTarget, 'Sending…', () => api.post('/push/test')); toast('Test sent. It should appear in a few seconds.'); } catch (err) { toast(err.message, 'error'); }
  });
}

function resultSheet(ok, title, text) {
  const m = modal({ title, body: html`<div class="m-result m-result--${ok ? 'ok' : 'bad'}"><span class="m-result__icon" aria-hidden="true">${ok ? '✓' : '!'}</span><p>${text}</p></div>` });
  m.el.classList.add('m-sheet');
  const close = m.el.querySelector('.modal__foot [data-close]');
  if (close) { close.textContent = 'Done'; close.classList.add('btn--primary'); }
  if (ok && navigator.vibrate) navigator.vibrate(60);
}

// ---------- History ----------
async function pageHistory(el, q) {
  const today = todayOrg();
  const month = /^\d{4}-\d{2}$/.test(q.month || '') ? q.month : today.slice(0, 7);
  const [y, mo] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const data = await api.get(`/attendance${qs({ from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}`, employee_id: app.me.user.employee.id })}`);
  const rows = data.rows.sort((a, b) => b.date.localeCompare(a.date));
  const s = { present: 0, half_day: 0, absent: 0, on_leave: 0, on_event: 0, late: 0, worked: 0 };
  rows.forEach((r) => { if (s[r.status] !== undefined) s[r.status] += 1; if (r.late_minutes > 0) s.late += 1; s.worked += r.worked_minutes; });
  const base = s.present + s.on_event + s.half_day + s.absent;
  const pct = base ? Math.round(((s.present + s.on_event + s.half_day / 2) / base) * 1000) / 10 : null; // event duty counts as present
  const shift = (d) => { const dt = new Date(Date.UTC(y, mo - 1 + d, 1)); return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`; };
  const filter = q.status || '';
  const shown = rows.filter((r) => !filter || (filter === 'late' ? r.late_minutes > 0 : r.status === filter));
  const chip = (key, label, n) => html`<a class="m-chip ${filter === key ? 'is-active' : ''}" href="#history?${new URLSearchParams({ month, ...(filter === key ? {} : { status: key }) })}">${label} <strong>${n}</strong></a>`;
  el.innerHTML = String(html`
    <header class="m-head"><h1>History</h1>
      <nav class="m-month" aria-label="Month"><a class="btn btn--sm" href="#history?month=${shift(-1)}" aria-label="Previous month">‹</a><strong>${fmtMonth(month)}</strong>
      ${month < today.slice(0, 7) ? html`<a class="btn btn--sm" href="#history?month=${shift(1)}" aria-label="Next month">›</a>` : html`<span class="btn btn--sm is-disabled" aria-hidden="true">›</span>`}</nav></header>
    <section class="m-card m-summary"><div><span class="m-big">${fmtPct(pct)}</span><span class="muted small">attendance</span></div><div><span class="m-big">${fmtMinutes(s.worked)}</span><span class="muted small">worked</span></div></section>
    <div class="m-chips" role="group" aria-label="Filter days">${chip('present', 'Present', s.present)}${chip('half_day', 'Half', s.half_day)}${chip('absent', 'Absent', s.absent)}${chip('late', 'Late', s.late)}${chip('on_leave', 'Leave', s.on_leave)}${chip('on_event', 'Event', s.on_event)}</div>
    <p class="count-line" role="status">${filter ? `Showing ${shown.length} of ${rows.length} days` : `${rows.length} days`}</p>
    ${shown.length ? html`<ul class="m-days">${shown.map((r) => html`<li class="m-day m-day--${r.status}">
      <div class="m-day__date"><strong>${r.date.slice(8)}</strong><span>${new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${r.date}T00:00:00Z`))}</span></div>
      <div class="m-day__body"><div>${badge(r.status)}${r.corrected ? html` <span class="tag">corrected by admin</span>` : ''}${r.late_minutes ? html` <span class="tag tag--amber">${fmtMinutes(r.late_minutes)} late</span>` : ''}${r.event_name ? html` <span class="tag">${r.event_name}</span>` : ''}</div>
        ${r.check_in_at ? html`<p>${fmtTime(r.check_in_at)} – ${r.open ? 'now' : fmtTime(r.check_out_at)} · ${fmtMinutes(r.worked_minutes)}</p>` : ''}
        ${(r.sessions || []).length > 1 ? r.sessions.filter((x) => x.state !== 'next' && x.state !== 'now').map((x) => html`<p class="small ${x.state === 'missed' ? 'text-red' : 'muted'}">${x.location_name || 'Extra session'}: ${x.state === 'missed' ? `missed ${x.start_time} to ${x.end_time}` : `${fmtTime(x.check_in_at)} – ${x.check_out_at ? fmtTime(x.check_out_at) : 'now'}`}</p>`) : r.check_in_location_name ? html`<p class="muted small">${r.check_in_location_name}${r.check_in_distance_m != null ? ` · ${fmtDist(r.check_in_distance_m)}` : ''}</p>` : ''}</div></li>`)}</ul>`
      : emptyState(filter ? 'No matching days' : 'No attendance this month', filter ? 'Tap the filter again to clear it.' : '')}`);
}

// ---------- Leave ----------
async function pageLeave(el) {
  const [me, types] = await Promise.all([api.get('/leave/me'), api.get('/leave-types')]);
  el.innerHTML = String(html`
    <header class="m-head"><h1>Leave</h1><button class="btn btn--primary" data-apply>Apply</button></header>
    <div class="m-balances">${me.balances.map((b) => html`<div class="m-card m-balance"><span class="muted small">${b.name}</span><span class="m-big">${b.paid ? b.available : '—'}</span>
      <span class="muted small">${b.paid ? `${b.used} used · ${b.pending} pending` : 'Unpaid · no limit'}</span></div>`)}</div>
    <h2 class="m-section">My requests</h2>
    ${me.requests.length ? html`<ul class="m-list m-card">${me.requests.map((r) => html`<li><div><strong>${r.leave_type}</strong> ${badge(r.status)}<br>
      <span class="small">${fmtDate(r.from_date)}${r.to_date !== r.from_date ? ` – ${fmtDate(r.to_date)}` : ''} · ${r.days} day${r.days === 1 ? '' : 's'}</span><br>
      <span class="muted small">${r.reason}</span>${r.decision_note ? html`<br><em class="small">${r.decided_by_name}: ${r.decision_note}</em>` : ''}</div>
      ${r.status === 'pending' ? html`<button class="btn btn--sm btn--ghost" data-cancel="${r.id}">Cancel</button>` : ''}</li>`)}</ul>`
      : emptyState('No leave requests yet', 'Tap Apply to request leave.')}`);
  $('[data-apply]', el).addEventListener('click', () => {
    const today = todayOrg();
    const m = modal({
      title: 'Apply for leave', submitLabel: 'Submit', busyLabel: 'Submitting…',
      body: html`${field({ name: 'leave_type_id', label: 'Leave type', type: 'select', required: true, options: types.filter((t) => t.active).map((t) => {
          const b = me.balances.find((x) => x.leave_type_id === t.id);
          return { value: t.id, label: t.paid ? `${t.name} (${b ? b.available : t.annual_quota} left)` : `${t.name} (unpaid)` };
        }) })}
        ${field({ name: 'from_date', label: 'From', type: 'date', required: true, value: today, min: '2000-01-01', max: '2100-12-31' })}
        ${field({ name: 'to_date', label: 'To', type: 'date', required: true, value: today, min: '2000-01-01', max: '2100-12-31' })}
        <p class="muted small" data-days></p>
        ${field({ name: 'reason', label: 'Reason', type: 'textarea', required: true, maxLength: 500 })}`,
      onSubmit: async (form) => { const r = await api.post('/leave', formValues(form)); toast(`Request sent for ${r.days} working day${r.days === 1 ? '' : 's'}.`); route(); },
    });
    m.el.classList.add('m-sheet');
    const wd = app.me.org.working_days;
    const count = () => {
      const f = m.form.from_date.value; const to = m.form.to_date.value; const out = $('[data-days]', m.el);
      if (!f || !to || to < f) { out.textContent = ''; return; }
      let n = 0; for (let d = new Date(`${f}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`) && n < 400; d.setUTCDate(d.getUTCDate() + 1)) if (wd.includes(d.getUTCDay() || 7)) n += 1;
      out.textContent = `${n} working day${n === 1 ? '' : 's'} will be counted.`;
    };
    m.form.from_date.addEventListener('change', () => { if (m.form.to_date.value < m.form.from_date.value) m.form.to_date.value = m.form.from_date.value; count(); });
    m.form.to_date.addEventListener('change', count); count();
  });
  el.addEventListener('click', (e) => {
    const c = e.target.closest('[data-cancel]');
    if (c) confirmDialog({ title: 'Cancel request?', message: 'This pending leave request will be cancelled.', confirmLabel: 'Cancel request', busyLabel: 'Cancelling…', danger: true,
      onConfirm: async () => { await api.post(`/leave/${c.dataset.cancel}/cancel`); toast('Request cancelled.'); route(); } }).el.classList.add('m-sheet');
  });
}

// ---------- Me ----------
// The middle square of a picture, 400 px wide. Also drops the hidden location a phone camera stores.
async function squareJpeg(file) {
  let img;
  try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Error('This picture could not be opened. Choose a JPG or PNG photo.'); }
  const side = Math.min(img.width, img.height); const c = document.createElement('canvas'); c.width = 400; c.height = 400;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 400);
  g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 400, 400);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
  if (!blob) throw new Error('This picture could not be prepared. Try another one.');
  return blob;
}

async function pageMe(el) {
  const u = app.me.user;
  const e = await api.get(`/employees/${u.employee.id}`);
  el.innerHTML = String(html`
    <header class="m-head"><h1>Me</h1></header>
    <section class="m-card m-me">${avatar(e, 'profile__avatar')}
      <div class="m-me__text"><strong>${e.full_name}</strong><br><span class="muted small">${e.designation} · ${e.department_name || ''}</span>
        <div class="btn-row"><label class="btn btn--sm m-file"><span data-photo-label>${e.photo_at ? 'Change photo' : 'Add photo'}</span><input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" data-photo></label>${e.photo_at ? html`<button class="btn btn--sm btn--ghost" type="button" data-photo-del>Remove</button>` : ''}</div></div></section>
    <section class="m-card"><dl class="m-dl">
      <div><dt>Coach ID</dt><dd>${e.code}</dd></div><div><dt>Username</dt><dd>${u.username}</dd></div>
      <div><dt>Location${e.location_names.length > 1 ? 's' : ''}</dt><dd>${e.location_names.join(' and ') || 'Any location'}</dd></div><div><dt>Shift</dt><dd>${e.week.length ? 'Follows the timetable' : e.shift_name || 'Organization default'}</dd></div>
      <div><dt>Email</dt><dd>${e.email}</dd></div><div><dt>Phone</dt><dd>${e.phone}</dd></div><div><dt>Joined</dt><dd>${fmtDate(e.joining_date)}</dd></div>
    </dl></section>
    <ul class="m-card m-list"><li><a href="#duties"><strong>My responsibilities</strong><br><span class="muted small">Jobs given to you, with their dates</span></a><a class="btn btn--sm" href="#duties">Open</a></li></ul>
    ${app.me.permissions.includes('pay.own') ? html`<ul class="m-card m-list"><li><a href="#pay"><strong>My pay</strong><br><span class="muted small">Your hours, rate and pay for each month</span></a><a class="btn btn--sm" href="#pay">Open</a></li></ul>` : ''}
    ${app.me.permissions.includes('observations.own') ? html`<ul class="m-card m-list"><li><a href="#observations"><strong>My observations</strong><br><span class="muted small">What admins wrote about your sessions, and your comments</span></a><a class="btn btn--sm" href="#observations">Open</a></li></ul>` : ''}
    <section class="m-card"><h2 class="m-card__title">Install on your phone</h2><p class="small muted">Android (Chrome): menu ⋮ → <strong>Add to Home screen</strong>. iPhone (Safari): Share → <strong>Add to Home Screen</strong>. It then opens like an app.</p></section>
    <section class="m-card m-remind" data-reminders></section>
    <section class="m-card m-theme-row"><div><strong>Appearance</strong><br><span class="muted small">Dark or light, remembered on this phone.</span></div>${themeToggleButton()}</section>
    <div class="m-actions"><button class="btn btn--block" data-pw>Change password</button>
      <button class="btn btn--block btn--ghost" data-logout>Sign out</button></div>
    `);
  $('[data-photo]', el).addEventListener('change', async (ev) => {
    const input = ev.currentTarget; const file = input.files[0]; const label = $('[data-photo-label]', el);
    if (!file) return;
    const was = label.textContent; label.textContent = 'Saving…'; input.disabled = true;
    try { await api.putPhoto('/me/photo', await squareJpeg(file)); toast('Photo saved.'); route(); } catch (err) { toast(err.message, 'error'); label.textContent = was; input.disabled = false; input.value = ''; }
  });
  $('[data-photo-del]', el)?.addEventListener('click', () => confirmDialog({ title: 'Remove photo?', message: 'Your initials will be shown instead.', confirmLabel: 'Remove', busyLabel: 'Removing…', danger: true,
    onConfirm: async () => { await api.del('/me/photo'); toast('Photo removed.'); route(); } }).el.classList.add('m-sheet'));
  showReminderSettings($('[data-reminders]', el));
  wireThemeToggles(el);
  $('[data-logout]', el).addEventListener('click', logout);
  $('[data-pw]', el).addEventListener('click', () => {
    modal({ title: 'Change password', submitLabel: 'Save', busyLabel: 'Saving…',
      body: html`${field({ name: 'current_password', label: 'Current password', type: 'password', required: true, maxLength: 128, autocomplete: 'current-password' })}
        ${field({ name: 'new_password', label: 'New password', type: 'password', required: true, maxLength: 128, hint: 'At least 8 characters, with letters and numbers.', autocomplete: 'new-password' })}`,
      onSubmit: async (f) => { await api.post('/auth/password', formValues(f)); toast('Password changed.'); } }).el.classList.add('m-sheet');
  });
}

boot();
