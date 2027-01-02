// Coach phone app: Home is only check-in and check-out; Students, Calendar and Me hold the rest.
import { pagePay } from './pay.js';
import { pageObservations } from './observations.js';
import { pageDuties } from './duties.js';
import { pageEvent } from './event.js';
import { cropPhoto } from './crop.js';
import { takeSelfie } from './selfie.js';
import { api, setUnauthorizedHandler } from '/js/api.js';
import { html, $, $$, state, field, formValues, clearErrors, showErrors, busy, toast, modal, confirmDialog,
  fmtDate, fmtDateTime, fmtTime, fmtMinutes, fmtMonth, loading, errorState, emptyState, STATUS_LABEL, avatar, applyWidths } from '/js/ui.js';
import { pageCalendar } from '/m/calendar.js';
import { pageStudents, pageStudentReport } from '/m/students.js';
import { icon } from '/js/icons.js';
import { reminderState, keepOn, stopAsking, turnOff } from '/m/push.js';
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
  await busy(e.currentTarget, 'Signing out…', async () => { stopAsking(); await turnOff().catch(() => {}); await api.post('/auth/logout').catch(() => {}); });
  app.me = null; showLogin();
}

// ---------- Shell with bottom tabs ----------
const TABS = [
  ['today', 'Home', 'today'],
  ['students', 'Students', 'students'],
  ['calendar', 'Calendar', 'calendar'],
  ['me', 'Me', 'profile'],
];

function renderShell() {
  root.className = 'm-shell';
  root.innerHTML = String(html`<main id="m-main" tabindex="-1"></main>
    <nav class="m-tabs" aria-label="Main">${TABS.map(([k, l, d]) => html`<a href="#${k}" data-tab="${k}">${icon(d, 22)}<span>${l}</span>${k === 'me' ? html`<b class="m-count" data-count hidden></b>` : k === 'students' ? html`<b class="m-count" data-left hidden></b>` : ''}</a>`)}</nav>`);
  keepOn(); route();
}

const PAGES = { today: pageToday, students: (el, q) => pageStudents(el, q, route), 'students-report': pageStudentReport, calendar: (el, q) => pageCalendar(el, q, app.me.user.employee.id), events: pageEvents, timetable: pageTimetable, pay: pagePay, observations: pageObservations, event: pageEvent, duties: pageDuties, notices: pageNotices, me: pageMe };
// How many things wait for this coach. They are listed under Me, so Home stays only check-in and check-out.
const waitingFor = (t) => ({ events: new Set([...t.events_to_fill, ...(t.trip ? [] : t.events_to_start)].map((x) => x.id)).size, duties: t.duties.length, observations: t.new_observations.length, pay: t.new_lock ? 1 : 0 });
function setCount(t) { const n = Object.values(waitingFor(t)).reduce((a, b) => a + b, 0); const b = $('[data-count]'); if (b) { b.textContent = n; b.hidden = !n; b.setAttribute('aria-label', `${n} new`); }
  const s = $('[data-left]'); const left = t.students?.left || 0; if (s) { s.textContent = left; s.hidden = !left; s.setAttribute('aria-label', `${left} not marked`); } }
// Checked in: the students come first, the check-out button after them.
const marksBox = (s) => (!s?.needed ? '' : !s.total ? html`<a class="t-marks" href="#students">${icon('students', 24)}<span><strong>Add your students</strong><small>Then mark who came, at every session.</small></span><i aria-hidden="true">›</i></a>`
  : s.left ? html`<a class="t-marks is-todo" href="#students?date=${s.date}">${icon('students', 24)}<span><strong>Mark student attendance</strong><small>${s.left} of ${s.total} left${s.must ? '. Needed before you check out.' : s.more ? '. The rest can wait for your next session.' : '.'}</small></span><i aria-hidden="true">›</i></a>`
  : html`<a class="t-marks is-done" href="#students?date=${s.date}">${icon('duty', 24)}<span><strong>Student attendance done</strong><small>All ${s.total} marked</small></span><i aria-hidden="true">›</i></a>`);
let token = 0;
async function route() {
  if (!$('#m-main')) return;
  stopWatch(); clearTimers();
  const [name, q = ''] = (location.hash.slice(1) || 'today').split('?');
  const key = PAGES[name] ? name : 'today';
  $$('[data-tab]').forEach((a) => { const on = a.dataset.tab === (['pay', 'observations', 'event', 'events', 'duties', 'timetable'].includes(key) ? 'me' : key === 'notices' ? 'today' : key.split('-')[0]); a.classList.toggle('is-active', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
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
navigator.serviceWorker?.addEventListener('message', (e) => { const h = String(e.data?.open || '').split('#')[1]; if (h) location.hash = h;
  // Something was deleted or given while the app is open: show the page as it is now, unless the coach is typing.
  else if (e.data?.refresh && !document.querySelector('.modal-backdrop') && !document.activeElement?.matches('input:not([type=checkbox]):not([type=radio]), textarea')) route(); });
document.addEventListener('click', (e) => { const a = e.target.closest('a[href^="#"]'); if (a && a.getAttribute('href') === location.hash) { e.preventDefault(); route(); } });

// ---------- Notifications: what is new, and what an admin deleted ----------
async function pageNotices(el) {
  const t = await api.get('/attendance/me/today'); const fresh = (t.news || []).filter((n) => n.kind !== 'notice'); // the deleted ones are listed below
  const rows = await api.get('/notices/mine');
  el.innerHTML = String(html`<header class="m-head"><h1>Notifications</h1><a class="btn btn--sm" href="#today">Back</a></header>
    ${fresh.length ? html`<h2 class="m-section">New</h2><ul class="t-news">${fresh.map(newsRow)}</ul>` : ''}
    ${rows.length ? html`<h2 class="m-section">Deleted by admins</h2><ul class="m-card m-list">${rows.map((n) => html`<li class="m-notice ${n.seen_at ? '' : 'is-new'}"><strong>${n.title}</strong><span>${n.body}</span><small class="muted">${fmtDateTime(n.created_at)}</small></li>`)}</ul><p class="muted small">Ask your admin if something is missing by mistake.</p>` : fresh.length ? '' : emptyState('No notifications', 'New observations, responsibilities and events show here.')}`);
}

// ---------- Today ----------
// What an admin gave this coach and is not opened yet. It goes away once it has been opened.
const NEWS_ICON = { observation: 'observe', duty: 'duty', event: 'event', lock: 'lock', notice: 'trash' };
const bell = (n) => html`<a class="bell ${n ? 'has-new' : ''}" href="#notices" data-bell aria-label="${n ? `Notifications, ${n} new` : 'Notifications'}">${icon('bell', 22)}${n ? html`<b>${n > 99 ? '99+' : n}</b>` : ''}</a>`;
const newsRow = (n) => html`<li><a href="#${n.url}">${icon(NEWS_ICON[n.kind], 20)}<span><strong>${n.title}</strong><small>${n.text}</small></span><i aria-hidden="true">›</i></a></li>`;
const newsList = (l) => (l.length ? html`<ul class="t-news">${l.slice(0, 3).map(newsRow)}${l.length > 3 ? html`<li><a class="t-news__more" href="#notices">See all ${l.length}</a></li>` : ''}</ul>` : '');

async function pageToday(el, q = {}) {
  const t = await api.get(`/attendance/me/today${q.next === '1' ? '?next=1' : ''}`); setCount(t);
  const r = t.record;
  const u = app.me.user;
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: state.tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const trip = t.trip;
  const done = r && r.check_out_at;
  // With a timetable the server says whether a session can be started now; there can be several a day.
  const ses = t.sessions || null; const next = ses?.find((s) => s.state === 'now' || s.state === 'next');
  const action = (t.month_locked && !t.open) || t.absence ? null : trip ? null : t.open ? 'check-out' : ses ? (t.can_check_in ? 'check-in' : null) : done || r ? null : 'check-in';
  const ext = !t.month_locked && !t.absence && t.external.can && t.allow_self_checkin; const awayNow = t.external.now; // external duty: any place
  const locNames = t.locations.map((l) => l.name).join(', ');

  const statusText = trip ? html`<strong>On event duty</strong><span>${trip.event_name}${trip.venue ? `, ${trip.venue}` : ''} · since ${fmtDate(trip.start_date)}</span>`
    : t.month_locked && !t.open ? html`<strong>${fmtMonth(t.today.slice(0, 7))} is locked</strong><span>Check-in opens again next month.</span>`
    : t.open ? html`<strong>Checked in at ${fmtTime(r.check_in_at)}</strong><span>${awayNow ? `External: ${awayNow} · ` : ''}<span data-elapsed></span> so far${r.late_minutes ? ` · ${fmtMinutes(r.late_minutes)} late` : ''}</span>`
    : t.absence ? html`<strong>Not coming today</strong><span>${t.absence}</span>`
    : ses && next && !(r && r.corrected && !t.can_check_in && !t.opens_at) ? html`<strong>${next.state === 'now' ? 'Session has started' : `Next session at ${next.start_time}`}</strong><span>${next.location_name}${next.state === 'now' ? `, since ${next.start_time}` : ''}${t.opens_at ? `. Check-in opens at ${t.opens_at}.` : ''}</span>`
    : ses && !ses.length && !r ? html`<strong>No session today</strong><span>Teaching an extra one? You can still check in at your ground.</span>`
    : ses && !r ? html`<strong>No check-in today</strong><span>Your sessions are over. Ask your admin if this is wrong.</span>`
    : done ? html`<strong>Day complete</strong><span>${fmtTime(r.check_in_at)} to ${fmtTime(r.check_out_at)} · worked ${fmtMinutes(r.worked_minutes)}${r.late_minutes ? ` · ${fmtMinutes(r.late_minutes)} late` : ''}${r.early_minutes ? ` · left ${fmtMinutes(r.early_minutes)} early` : ''}</span>`
    : r ? html`<strong>${STATUS_LABEL[r.status]}</strong><span>Recorded by an admin.</span>`
    : html`<strong>Not checked in yet</strong><span>${t.shift ? `Your shift is ${t.shift.start_time} to ${t.shift.end_time}.` : 'No shift is set for you.'}</span>`;
  el.innerHTML = String(html`
    <div class="t-logo">${fullLogo()}<div class="t-tools">${bell(t.news.length)}${themeToggleButton()}</div></div>
    <header class="t-top"><div><p>${greet}</p><h1>${u.employee.full_name}</h1></div><a href="#me" aria-label="My profile">${avatar(u.employee, 't-face')}</a></header>
    <section class="t-board">
      <div class="t-board__row"><p class="t-date"><strong>${new Intl.DateTimeFormat('en-GB', { timeZone: state.tz, weekday: 'long' }).format(new Date())}</strong>${fmtDate(t.today)}</p><p class="t-clock" data-clock aria-live="off"></p></div>
      <div class="m-status t-status">${statusText}</div>
      ${t.open && !trip ? marksBox(t.students) : ''}
      ${trip ? html`<button class="t-punch" data-trip-end type="button">Check out</button><p class="t-note">Check out on the day you return.</p>` : ''}
      ${ext ? html`<fieldset class="t-mode"><legend class="sr-only">Type of attendance</legend>
        <label><input type="radio" name="att-mode" value="regular" checked><span>Regular</span></label><label><input type="radio" name="att-mode" value="external"><span>External</span></label></fieldset>
        <div class="t-place" data-place hidden><label for="ext-place">Tournament or place</label><input id="ext-place" type="text" maxlength="80" value="${t.external.last}" placeholder="Mumbai tournament" autocomplete="off" aria-describedby="ext-err"><p id="ext-err" role="alert" data-place-err></p></div>` : ''}
      ${action || ext ? t.allow_self_checkin ? html`<button class="t-punch t-punch--${action || 'check-in'} ${action === 'check-out' && t.students?.must ? 'is-waiting' : ''}" data-punch type="button" ${action ? '' : 'hidden'}>${action === 'check-out' ? 'Check out' : 'Check in'}</button>` : html`<p class="t-note">Self check-in is turned off. An admin records attendance.</p>` : ''}
      ${action || ext ? html`<div class="t-geo" data-geo ${action ? '' : 'hidden'}><i aria-hidden="true"></i><div><strong data-geo-title>Finding your location…</strong><span data-geo-sub>${t.require_location ? `You must be at ${locNames || 'your ground'}.` : 'Location is recorded but not required.'}</span></div>
        <button data-refresh type="button">Refresh</button></div>` : ''}
    </section>
    ${t.forgot?.next ? html`<a class="t-away" href="#today?next=1">${icon('history', 22)}<span><strong>I forgot to check out</strong><small>Go to check-in for your next session</small></span><i aria-hidden="true">›</i></a>` : ''}
    ${t.forgot && !t.open ? html`<p class="t-forgot" role="status"><strong>No check-out on ${fmtDate(t.forgot.date)}</strong>Ask your admin to add the time. You can still check in for your next session.</p>` : ''}
    ${t.absence && !t.open && !trip ? html`<button class="t-away" data-can type="button">${icon('history', 22)}<span><strong>I can come after all</strong><small>Takes back what you told the admins</small></span><i aria-hidden="true">›</i></button>`
      : t.can_say_absent && !t.absence ? html`<button class="t-away" data-cannot type="button">${icon('absent', 22)}<span><strong>I cannot come today</strong><small>Tell your admins and give the reason</small></span><i aria-hidden="true">›</i></button>` : ''}
    <div data-news aria-live="polite">${newsList(t.news)}</div>`);

  // Live clock and elapsed time.
  const clock = $('[data-clock]', el);
  const tick = () => {
    clock.textContent = new Intl.DateTimeFormat('en-GB', { timeZone: state.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
    const ela = $('[data-elapsed]', el);
    if (ela && r) { const m = Math.max(0, Math.floor((Date.now() - Date.parse(r.check_in_at)) / 60000)); ela.textContent = fmtMinutes(m); }
  };
  tick(); app.timers.push(setInterval(tick, 1000));
  // Something new can arrive while Home is open: look every minute, and as soon as the app is opened again.
  let shown = JSON.stringify(t.news);
  const look = async () => {
    if (document.hidden || !el.isConnected) return;
    try { const now = await api.get('/attendance/me/today'); const s = JSON.stringify(now.news); if (s !== shown && el.isConnected) { shown = s; $('[data-news]', el).innerHTML = String(newsList(now.news)); $('[data-bell]', el).outerHTML = String(bell(now.news.length)); } if (el.isConnected) setCount(now); } catch { /* the next look is a minute away */ }
  };
  app.timers.push(setInterval(look, 60000));
  const back = () => (el.isConnected ? look() : document.removeEventListener('visibilitychange', back)); document.addEventListener('visibilitychange', back);
  // Between sessions: show the button as soon as check-in opens.
  const external = () => !!awayNow || $('[name=att-mode]:checked', el)?.value === 'external';
  if (t.opens_at) app.timers.push(setInterval(() => { if (clock.textContent >= t.opens_at && !external() && !document.querySelector('.modal-backdrop')) route(); }, 15000));
  el.addEventListener('click', async (e) => {
    const en = e.target.closest('[data-trip-end]'); const can = e.target.closest('[data-can]');
    if (e.target.closest('[data-cannot]')) return cannotCome();
    try {
      if (can) { await busy(can, 'Saving…', () => api.del('/attendance/absence')); toast('You are coming today.'); route(); }
      if (en) { const selfie = await takeSelfie('check out'); if (!selfie) return; await busy(en, 'Saving…', () => api.post('/trips/end', { selfie })); toast('Checked out. Event duty ended.'); route(); }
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
    if (action === 'check-out' && t.students?.must) return studentsFirst(t.students);
    const selfie = await takeSelfie(action === 'check-out' ? 'check out' : 'check in'); if (!selfie) return;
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
        return api.post(`/attendance/${action || 'check-in'}`, away && !awayNow ? { ...body, selfie, mode: 'external', place } : { ...body, selfie });
      });
      const at = (id) => t.locations.find((l) => l.id === id)?.name || '';
      if (action === 'check-out') noteSheet(punchCard({ selfie, time: fmtTime(res.check_out_at), place: res.external || at(res.check_out_location_id), tag: `Worked ${fmtMinutes(res.worked_minutes)}`, note: res.early_minutes ? `Left ${fmtMinutes(res.early_minutes)} early` : '' }));
      else resultSheet(true, 'Checked in', punchCard({ selfie, time: fmtTime(res.check_in_at), place: res.external || at(res.check_in_location_id), tag: res.external ? 'External' : res.late_minutes ? `${fmtMinutes(res.late_minutes)} late` : 'On time', late: !!res.late_minutes }));
      if (location.hash.includes('next=1')) history.replaceState(null, '', '#today');
      route();
    } catch (err) { resultSheet(false, action === 'check-out' ? 'Could not check out' : 'Could not check in', err.message); }
  });
}

// Notifications have no switch: they are always on. Only a phone that stops them gets a line saying what to do.
async function showBlocked(box) {
  const s = await reminderState().catch(() => null);
  if (!s || !['blocked', 'unsupported'].includes(s.state)) return;
  box.hidden = false; box.innerHTML = String(html`<div><strong>Notifications are not reaching this phone</strong><br><span class="muted small">${s.text}</span></div>`);
}

// Proof of the check-in or check-out: the selfie just taken, the time and the place.
const punchCard = ({ selfie, time, place, tag, late, note }) => html`<div class="punch"><div class="punch__pic"><img src="data:image/jpeg;base64,${selfie}" alt="Your selfie"><span aria-hidden="true">✓</span></div>
  <strong class="punch__time">${time}</strong>${place ? html`<p class="punch__place">${place}</p>` : ''}<p class="punch__tags"><span class="${late ? 'is-late' : ''}">${tag}</span>${note ? html`<span class="is-late">${note}</span>` : ''}</p></div>`;

function resultSheet(ok, title, text) {
  const m = modal({ title, body: ok ? text : html`<div class="m-result m-result--bad"><span class="m-result__icon" aria-hidden="true">!</span><p>${text}</p></div>` });
  m.el.classList.add('m-sheet');
  const close = m.el.querySelector('.modal__foot [data-close]');
  if (close) { close.textContent = 'Done'; close.classList.add('btn--primary'); }
  if (ok && navigator.vibrate) navigator.vibrate(60);
}

// Checked out: the result, and one optional line about the session.
function noteSheet(card) {
  const m = modal({ title: 'Checked out', submitLabel: 'Save', closeLabel: 'Skip', busyLabel: 'Saving…', body: html`${card}
      ${field({ name: 'note', label: 'What did you teach today?', maxLength: 200, placeholder: 'Forehand throws and a short match' })}`,
    onSubmit: async (form) => { const { note } = formValues(form); if (!note.trim()) throw Object.assign(new Error('Write one line, or tap Skip.'), { fields: { note: 'Write one line, or tap Skip.' } }); await api.put('/attendance/session-note', { note }); toast('Saved.'); } });
  m.el.classList.add('m-sheet');
  if (navigator.vibrate) navigator.vibrate(60);
}

// Check-out waits for the students' P or A. The server refuses it too.
function studentsFirst(s) {
  const m = modal({ title: 'Mark your students first', closeLabel: 'Cancel', body: html`<p>${s.more ? 'No student is marked for this session yet.' : `${s.left} student${s.left === 1 ? ' has' : 's have'} no P or A for today.`} You can check out as soon as it is done.</p><div class="m-actions"><a class="btn btn--primary btn--block btn--xl" href="#students?date=${s.date}" data-mark-now>Mark students now</a></div>` });
  m.el.classList.add('m-sheet');
  $('[data-mark-now]', m.el).addEventListener('click', () => m.close(true));
}

function cannotCome() {
  const m = modal({ title: 'I cannot come today', submitLabel: 'Tell the admins', busyLabel: 'Sending…', body: field({ name: 'reason', label: 'Reason', required: true, maxLength: 200, placeholder: 'I have a fever' }),
    onSubmit: async (form) => { const r = await api.post('/attendance/absence', formValues(form)); toast(r.told ? 'Your admins were notified.' : 'Saved. Your admins will see it on their dashboard.'); route(); } });
  m.el.classList.add('m-sheet');
}

// ---------- My events, my timetable (opened from Me) ----------
const eventDates = (ev) => `${ev.venue ? `${ev.venue} · ` : ''}${fmtDate(ev.start_date)}${ev.end_date === ev.start_date ? '' : ` to ${fmtDate(ev.end_date)}`}`;
async function pageEvents(el) {
  const t = await api.get('/attendance/me/today'); setCount(t);
  const all = new Map([...t.events_to_start, ...t.events_to_fill, ...t.events_upcoming].map((ev) => [ev.id, ev]));
  const has = (list, ev) => list.some((x) => x.id === ev.id);
  el.innerHTML = String(html`<header class="m-head"><h1>My events</h1><a class="btn btn--sm" href="#me">Back</a></header>
    ${t.trip ? html`<p class="muted">You are at ${t.trip.event_name}. Check out on Home when you return.</p>` : ''}
    ${all.size ? html`<ul class="m-card m-list">${[...all.values()].sort((a, b) => a.start_date.localeCompare(b.start_date)).map((ev) => html`<li><div><a href="#event?id=${ev.id}"><strong>${ev.name}</strong></a><br><span class="muted small">${eventDates(ev)}</span>${has(t.events_to_fill, ev) ? html`<br><a class="small" href="#event?id=${ev.id}">Fill your checklist</a>` : ''}</div>
      ${!t.trip && !t.open && has(t.events_to_start, ev) ? html`<button class="btn btn--primary btn--sm" data-trip-start="${ev.id}" type="button">Check in</button>` : html`<a class="btn btn--sm" href="#event?id=${ev.id}">Open</a>`}</li>`)}</ul>
      ${t.events_to_start.length && !t.trip ? html`<p class="muted small">Check in on the day you leave and check out on the day you return. No daily check-in is needed in between.</p>` : ''}` : emptyState('No events coming up', 'When an admin adds you to one, you see it here.')}`);
  el.addEventListener('click', async (e) => { const b = e.target.closest('[data-trip-start]'); if (!b) return;
    try { const selfie = await takeSelfie('check in'); if (!selfie) return; await busy(b, 'Saving…', () => api.post(`/events/${b.dataset.tripStart}/start`, { selfie })); toast('Checked in for the event. Safe travels!'); location.hash = 'today'; } catch (err) { toast(err.message, 'error'); } });
}

async function pageTimetable(el) {
  const t = await api.get('/attendance/me/today'); const map = (l, text) => html`<a href="https://www.google.com/maps?q=${l.latitude},${l.longitude}" target="_blank" rel="noopener">${text}</a>`;
  el.innerHTML = String(html`<header class="m-head"><h1>My timetable</h1><a class="btn btn--sm" href="#me">Back</a></header>
    ${t.week?.length ? html`<section class="t-block"><ul class="t-plan">${[1, 2, 3, 4, 5, 6, 7].map((d) => [d, t.week.filter((s) => s.weekday === d)]).filter(([, l]) => l.length).map(([d, l]) => html`<li><b>${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][d - 1]}</b><div>${l.map((s) => html`<p><strong>${s.start_time} to ${s.end_time}</strong>${map(s, s.location_name)}</p>`)}</div></li>`)}</ul></section>`
      : html`${t.shift ? html`<section class="m-card"><strong>${t.shift.start_time} to ${t.shift.end_time}</strong><br><span class="muted small">${t.shift.name}</span></section>` : ''}
        ${t.locations.length ? html`<ul class="m-card m-list">${t.locations.map((l) => html`<li><strong>${l.name}</strong>${map(l, 'Map')}</li>`)}</ul>` : emptyState('No timetable yet', 'Your admin adds it.')}`}`);
}

// ---------- Me ----------
// The middle square of a picture, 400 px wide. Also drops the hidden location a phone camera stores.
async function pageMe(el) {
  const u = app.me.user;
  const [e, t] = await Promise.all([api.get(`/employees/${u.employee.id}`), api.get('/attendance/me/today')]); setCount(t); const wait = waitingFor(t);
  const link = (page, title, text, n = 0) => html`<li><a href="#${page}"><strong>${title}</strong>${n ? html` <b class="m-count">${n}<span class="sr-only"> new</span></b>` : ''}<br><span class="muted small">${text}</span></a><span class="muted" aria-hidden="true">›</span></li>`;
  el.innerHTML = String(html`
    <header class="m-head"><h1>Me</h1></header>
    <section class="m-card m-me">${avatar(e, 'profile__avatar')}
      <div class="m-me__text"><strong>${e.full_name}</strong><br><span class="muted small">${e.designation} · ${e.department_name || ''}</span>
        <div class="btn-row"><label class="btn btn--sm m-file"><span>${e.photo_at ? 'Change photo' : 'Add photo'}</span><input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" data-photo></label>${e.photo_at ? html`<button class="btn btn--sm btn--ghost" type="button" data-photo-del>Remove</button>` : ''}</div></div></section>
    <ul class="m-card m-list m-menu">
      ${link('events', 'My events', 'Tournaments, travel and your checklist', wait.events)}
      ${link('duties', 'My responsibilities', 'Jobs given to you, with their dates', wait.duties)}
      ${link('timetable', 'My timetable', 'Where and when you teach')}
      ${app.me.permissions.includes('observations.own') ? link('observations', 'My observations', 'What admins wrote about your sessions', wait.observations) : ''}
      ${app.me.permissions.includes('pay.own') ? link('pay', 'My pay', t.new_lock ? `${fmtMonth(t.new_lock)} is locked and final` : 'Your hours, rate and pay for each month', wait.pay) : ''}</ul>
    <section class="m-card m-remind" data-reminders hidden></section>
    <section class="m-card"><dl class="m-dl"><div><dt>Coach ID</dt><dd>${e.code}</dd></div><div><dt>Username</dt><dd>${u.username}</dd></div><div><dt>Email</dt><dd>${e.email}</dd></div><div><dt>Phone</dt><dd>${e.phone}</dd></div><div><dt>Joined</dt><dd>${fmtDate(e.joining_date)}</dd></div></dl></section>
    <section class="m-card"><h2 class="m-card__title">Install on your phone</h2><p class="small muted">Android (Chrome): menu ⋮ → <strong>Add to Home screen</strong>. iPhone (Safari): Share → <strong>Add to Home Screen</strong>. It then opens like an app.</p></section>
    <div class="m-actions"><button class="btn btn--block" data-pw>Change password</button>
      <button class="btn btn--block btn--ghost" data-logout>Sign out</button></div>
    `);
  $('[data-photo]', el).addEventListener('change', async (ev) => {
    const input = ev.currentTarget; const file = input.files[0]; input.value = ''; // the same picture can be chosen again
    if (!file) return;
    try { await cropPhoto(file, async (blob) => { u.employee.photo_at = (await api.putPhoto('/me/photo', blob)).photo_at; toast('Photo saved.'); route(); }); } catch (err) { toast(err.message, 'error'); }
  });
  $('[data-photo-del]', el)?.addEventListener('click', () => confirmDialog({ title: 'Remove photo?', message: 'Your initials will be shown instead.', confirmLabel: 'Remove', busyLabel: 'Removing…', danger: true,
    onConfirm: async () => { await api.del('/me/photo'); u.employee.photo_at = null; toast('Photo removed.'); route(); } }).el.classList.add('m-sheet'));
  showBlocked($('[data-reminders]', el));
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
