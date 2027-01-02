import { api, setUnauthorizedHandler } from './api.js';
import { html, raw, $, $$, avatar, state, errorState, loading, toast, busy } from './ui.js';
import { icon } from './icons.js';
import { discMark, themeToggleButton, wireThemeToggles } from './theme.js';


// Route table: pattern, page module, permission(s) (any of), sidebar entry.
const ROUTES = [
  { path: '/dashboard', page: 'dashboard', title: 'Dashboard', nav: 'dashboard', perms: ['dashboard.org'] },
  { path: '/employees', page: 'employees', title: 'All coaches', nav: 'employees', perms: ['employees.view'], group: 'Coaches' },
  { path: '/employees/:id', page: 'employee-profile', title: 'Coach profile', perms: null },
  { path: '/students', page: 'students', title: 'Students', nav: 'students', perms: ['students.manage'], group: 'Coaches' },
  { path: '/timetable', page: 'timetable', title: 'Timetable', nav: 'shifts', perms: ['shifts.manage'], group: 'Coaches' },
  { path: '/attendance', page: 'attendance', title: 'Attendance', nav: 'attendance', perms: ['attendance.view_all'], group: 'Coaches' },
  { path: '/observations', page: 'observations', title: 'Observations', nav: 'observe', perms: ['observations.manage'], group: 'Coaches' },
  { path: '/coach-reports', page: 'coach-reports', title: 'Coach reports', nav: 'reports', perms: ['pay.manage'], group: 'Coaches' },
  { path: '/coach-reports/:id', page: 'coach-report', title: 'Coach report', perms: ['pay.manage'] },
  { path: '/pay', page: 'pay', title: 'Pay', nav: 'pay', perms: ['pay.manage'], group: 'Coaches' },
  { path: '/months', page: 'months', title: 'Month lock', nav: 'lock', under: '/pay', perms: ['pay.manage'], group: 'Coaches' },
  { path: '/calendar', page: 'calendar', title: 'Calendar', nav: 'calendar', perms: ['events.manage', 'students.manage', 'social.manage'], group: 'Programme' },
  { path: '/events', page: 'events', title: 'Events', nav: 'event', perms: ['events.manage'], group: 'Programme' },
  { path: '/events/:id', page: 'event', title: 'Event', perms: ['events.manage'] },
  { path: '/duties', page: 'duties', title: 'Responsibilities', nav: 'duty', perms: ['events.manage'], group: 'Programme' },
  { path: '/social', page: 'social', title: 'Social media', nav: 'social', perms: ['social.manage'], group: 'Programme' },
  { path: '/locations', page: 'locations', title: 'Locations', nav: 'location', perms: ['locations.manage'], group: 'Set-up' },
  { path: '/shifts', page: 'shifts', title: 'Shifts', nav: 'shifts', under: '/timetable', perms: ['shifts.manage'], group: 'Coaches' },
  { path: '/reports', page: 'reports', title: 'Attendance reports', nav: 'attendance', under: '/attendance', perms: ['reports.view'], group: 'Coaches' },
  { path: '/settings', page: 'settings', title: 'Settings', nav: 'settings', perms: ['settings.manage', 'users.manage'], group: 'Set-up' },
  { path: '/audit', page: 'audit', title: 'Audit log', nav: 'audit', perms: ['audit.view'], group: 'Set-up' },
  { path: '/notifications', page: 'notifications', title: 'Notifications', perms: null },
  { path: '/profile', page: 'profile', title: 'My profile', perms: null },
];

const app = { me: null, perms: new Set() };
const can = (...p) => p.some((x) => app.perms.has(x));
const allowed = (r) => !r.perms || r.perms.some((p) => app.perms.has(p));
// A page that belongs to another one (under) is a tab on that page, not a menu item of its own.
const parentOf = (r) => ROUTES.find((x) => x.path === r.under && allowed(x));
const inNav = (r) => r.nav && allowed(r) && !parentOf(r);
const sectionOf = (r) => { const top = parentOf(r) || r; const l = [top, ...ROUTES.filter((x) => x.under === top.path && allowed(x))]; return l.length > 1 && l.includes(r) ? l : []; };
// The website is for administrators. Anyone without an admin permission uses the phone app at /m/.
const ADMIN_PERMS = ['dashboard.org', 'employees.view', 'attendance.view_all', 'reports.view', 'settings.manage', 'users.manage', 'shifts.manage', 'locations.manage', 'events.manage', 'social.manage', 'students.manage', 'audit.view'];
const isAdmin = () => ADMIN_PERMS.some((p) => app.perms.has(p));

function match(pathname) {
  for (const r of ROUTES) {
    const keys = []; const re = new RegExp(`^${r.path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; })}$`);
    const m = pathname.match(re);
    if (m) return { route: r, params: Object.fromEntries(keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
  }
  return null;
}

function parseHash() {
  const h = location.hash.replace(/^#/, '') || '/dashboard';
  const [p, q = ''] = h.split('?');
  return { path: p, query: Object.fromEntries(new URLSearchParams(q)) };
}
export const navigate = (to) => { location.hash = to; };

async function loadMe() {
  try {
    const me = await api.get('/auth/me');
    app.me = me; app.perms = new Set(me.permissions); state.tz = me.org?.timezone || 'UTC';
    return true;
  } catch { app.me = null; app.perms = new Set(); return false; }
}

setUnauthorizedHandler(() => { app.me = null; navigate('/login'); });

// ---------- Public screens ----------
async function renderPublic(name) {
  const root = $('#app');
  root.className = 'public';
  const mod = await import(`./pages/${name}.js`);
  root.innerHTML = '';
  await mod.render(root, { onDone: async () => { await loadMe(); navigate('/dashboard'); route(); } });
}

// ---------- Shell ----------
function shell() {
  const groups = [];
  for (const r of ROUTES.filter(inNav)) {
    const g = r.group || '';
    let grp = groups.find((x) => x.name === g);
    if (!grp) { grp = { name: g, items: [] }; groups.push(grp); }
    grp.items.push(r);
  }
  const u = app.me.user;
  return html`
    <a class="skip" href="#main" data-skip>Skip to content</a>
    <aside class="sidebar" id="sidebar" aria-label="Main navigation">
      <div class="brand"><span class="brand__mark" aria-hidden="true">${discMark()}</span><span><strong>${app.me.org?.name || 'Attendance'}</strong></span></div>
      <nav>${groups.map((g) => html`${g.name ? html`<p class="nav-group">${g.name}</p>` : ''}<ul>${g.items.map((r) => html`
        <li><a href="#${r.path}" data-nav="${r.path}">${icon(r.nav)}<span>${r.title}</span></a></li>`)}</ul>`)}</nav>
    </aside>
    <div class="backdrop" data-close-drawer hidden></div>
    <div class="main-col">
      <header class="topbar">
        <button class="icon-btn menu-btn" data-open-drawer aria-label="Open menu" aria-controls="sidebar" aria-expanded="false">${icon('menu', 20)}</button>
        <h1 class="topbar__title" data-title></h1>
        <span class="topbar__clock" data-clock title="Organization time (${state.tz})"></span>
        <a class="bell" href="#/notifications" data-bell aria-label="Notifications" title="Notifications">${icon('bell', 20)}<span class="bell__text" aria-hidden="true">Notifications</span><b hidden></b></a>
        ${themeToggleButton()}
        <div class="usermenu">
          <button class="usermenu__btn" data-usermenu aria-haspopup="true" aria-expanded="false">${avatar({ ...u.employee, full_name: u.display_name })}<span class="usermenu__name">${u.display_name}<small>${u.role_label}</small></span></button>
          <div class="usermenu__panel" role="menu" hidden>
            <a role="menuitem" href="#/profile">${icon('profile')} My profile</a>
            ${u.employee ? html`<a role="menuitem" href="/m/">${icon('phone')} My check-in (phone app)</a>` : ''}
            <button role="menuitem" data-logout>Sign out</button>
          </div>
        </div>
      </header>
      <main id="main" tabindex="-1"></main>
    </div>`;
}

// The number on the bell: how many notifications are new.
function setBell(n) {
  const a = $('[data-bell]'); if (!a) return; const b = $('b', a);
  a.classList.toggle('has-new', n > 0); b.hidden = !n; b.textContent = n > 99 ? '99+' : n; a.setAttribute('aria-label', n ? `Notifications, ${n} new` : 'Notifications');
}
const checkBell = () => { if (app.me && $('[data-bell]')) api.get('/notifications?state=new&limit=1').then((r) => setBell(r.unread)).catch(() => {}); };
window.addEventListener('notices', (e) => setBell(e.detail));

function wireShell() {
  checkBell();
  wireThemeToggles();
  const sidebar = $('#sidebar'); const backdrop = $('[data-close-drawer]'); const openBtn = $('[data-open-drawer]');
  const setDrawer = (open) => { sidebar.classList.toggle('is-open', open); backdrop.hidden = !open; openBtn.setAttribute('aria-expanded', String(open)); };
  openBtn.addEventListener('click', () => setDrawer(true));
  backdrop.addEventListener('click', () => setDrawer(false));
  sidebar.addEventListener('click', (e) => { if (e.target.closest('a')) setDrawer(false); });
  $('[data-skip]').addEventListener('click', (e) => { e.preventDefault(); $('#main').focus(); });
  const um = $('[data-usermenu]'); const panel = $('.usermenu__panel');
  um.addEventListener('click', () => { const o = panel.hidden; panel.hidden = !o; um.setAttribute('aria-expanded', String(o)); });
  document.addEventListener('click', (e) => { if (!e.target.closest('.usermenu')) { panel.hidden = true; um.setAttribute('aria-expanded', 'false'); } });
  $('[data-logout]').addEventListener('click', async (e) => {
    await busy(e.currentTarget, 'Signing out…', async () => { await (await import('/m/push.js')).turnOff().catch(() => {}); await api.post('/auth/logout').catch(() => {}); });
    app.me = null; navigate('/login');
  });
  const clock = $('[data-clock]');
  const tick = () => { clock.textContent = new Intl.DateTimeFormat('en-GB', { timeZone: state.tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()); };
  tick(); clearInterval(app.clockTimer); app.clockTimer = setInterval(tick, 15000);
}

let renderToken = 0;
async function route(e, quiet = false) { // quiet: new data in place, without the loading screen
  document.querySelectorAll('.modal-backdrop').forEach((m) => (m.closeNow ? m.closeNow() : m.remove())); // a dialog never outlives its page
  const { path, query } = parseHash();
  const root = $('#app');
  if (path === '/setup' || path === '/login') {
    const s = await api.get('/setup/status').catch(() => ({ needsSetup: false }));
    if (s.needsSetup && path !== '/setup') return navigate('/setup');
    if (!s.needsSetup && path === '/setup') return navigate('/login');
    if (!s.needsSetup && app.me) return navigate('/dashboard');
    return renderPublic(path.slice(1));
  }
  if (!app.me && !(await loadMe())) {
    const s = await api.get('/setup/status').catch(() => ({ needsSetup: false }));
    return navigate(s.needsSetup ? '/setup' : '/login');
  }
  if (app.me.user.must_change_password) return renderPublic('change-password');
  if (!isAdmin()) { location.replace('/m/'); return; }

  if (!$('.main-col')) { root.className = 'shell'; root.innerHTML = String(shell()); wireShell(); }
  const m = match(path);
  const main = $('#main');
  $$('[data-nav]').forEach((a) => {
    const on = path === a.dataset.nav || path.startsWith(`${a.dataset.nav}/`) || (m && parentOf(m.route)?.path === a.dataset.nav);
    a.classList.toggle('is-active', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  if (!m) { $('[data-title]').textContent = 'Not found'; main.innerHTML = String(html`<div class="state state--empty"><strong>Page not found</strong><p><a href="#/dashboard">Go to the dashboard</a></p></div>`); return; }
  if (!allowed(m.route) && path === '/dashboard') { const first = ROUTES.find(inNav); if (first) return navigate(first.path); }
  if (!allowed(m.route)) { $('[data-title]').textContent = m.route.title; main.innerHTML = String(html`<div class="state state--error"><strong>You do not have access to this page.</strong><p>Ask a Super Admin if you need it.</p></div>`); return; }
  $('[data-title]').textContent = m.route.title;
  document.title = `${m.route.title} · Ultimate Sports`;
  const token = ++renderToken;
  if (!quiet) main.innerHTML = String(loading());
  try {
    const mod = await import(`./pages/${m.route.page}.js`);
    if (token !== renderToken) return;
    const el = document.createElement('div'); el.className = quiet ? 'page' : 'page page--in';
    await mod.render(el, { me: app.me, can, params: m.params, query, navigate, reload: route });
    if (token !== renderToken) return;
    const tabs = sectionOf(m.route);
    if (tabs.length) el.insertAdjacentHTML('afterbegin', String(html`<nav class="section-nav" aria-label="${tabs[0].title}">${tabs.map((r) => html`<a href="#${r.path}" class="${r === m.route ? 'is-active' : ''}" ${r === m.route ? raw('aria-current="page"') : ''}>${r.title}</a>`)}</nav>`));
    main.replaceChildren(el);
  } catch (err) {
    if (token !== renderToken || quiet) return; // keep what is on screen; the next try is a minute away
    console.error(err);
    main.innerHTML = String(errorState(err.message || 'Unexpected error.'));
    $('[data-retry]', main)?.addEventListener('click', () => route());
  }
}

window.addEventListener('hashchange', route);
// A tapped notification says which page to show.
navigator.serviceWorker?.addEventListener('message', (e) => { const h = String(e.data?.open || '').split('#')[1]; if (h) navigate(h); else if (e.data?.refresh) refresh(); });
// The open dashboard and timetable stay current: every minute, and as soon as the tab is looked at again.
const refresh = () => { if (!document.hidden) checkBell(); if (!document.hidden && app.me && ['/dashboard', '/timetable'].includes(parseHash().path) && !document.querySelector('.modal-backdrop') && !document.activeElement?.closest('#main select, #main input')) route(null, true); };
setInterval(refresh, 60000); document.addEventListener('visibilitychange', refresh);
// Clicking a link to the page you are already on reloads its data (hashchange would not fire).
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#/"]');
  if (a && a.getAttribute('href') === location.hash && !e.ctrlKey && !e.metaKey) { e.preventDefault(); route(); }
});
window.addEventListener('unhandledrejection', (e) => { toast(e.reason?.message || 'Something went wrong.', 'error'); });
route();
