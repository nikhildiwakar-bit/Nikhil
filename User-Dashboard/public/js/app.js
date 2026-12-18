import { api, setUnauthorizedHandler } from './api.js';
import { html, $, $$, state, errorState, loading, toast, busy } from './ui.js';
import { discMark, themeToggleButton, wireThemeToggles } from './theme.js';

const ICONS = {
  dashboard: 'M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z',
  employees: 'M16 11a4 4 0 1 0-4-4 4 4 0 0 0 4 4zM8 11a3 3 0 1 0-3-3 3 3 0 0 0 3 3zM8 13c-2.7 0-8 1.3-8 4v3h8v-3c0-1.1.5-2.2 1.5-3A10 10 0 0 0 8 13zm8 0c-2.7 0-8 1.3-8 4v3h16v-3c0-2.7-5.3-4-8-4z',
  attendance: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
  clock: 'M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm1 11h-5v-2h3V6h2z',
  leave: 'M19 4h-1V2h-2v2H8V2H6v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 16H5V9h14z',
  approvals: 'M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z',
  reports: 'M5 9h3v10H5zm5.5-5h3v15h-3zM16 13h3v6h-3z',
  shifts: 'M12 8v5l4 2M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9z',
  settings: 'M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3h-4l-.4 2.9a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.4 7.4 0 0 0 1.7 1L11 21h4l.4-2.9a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.5zM13 15a3 3 0 1 1 3-3 3 3 0 0 1-3 3z',
  audit: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM13 9V3.5L18.5 9zM8 13h8v2H8zm0 4h8v2H8z',
  event: 'M19 5h-2V3H7v2H5a2 2 0 0 0-2 2v1c0 2.6 1.9 4.6 4.4 4.9A5 5 0 0 0 11 15.9V19H7v2h10v-2h-4v-3.1a5 5 0 0 0 3.6-3C19.1 12.6 21 10.6 21 8V7a2 2 0 0 0-2-2zM5 8V7h2v3.8A3 3 0 0 1 5 8zm14 0a3 3 0 0 1-2 2.8V7h2z',
  location: 'M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 14.5 9 2.5 2.5 0 0 1 12 11.5z',
  phone: 'M16 1H8a2 2 0 0 0-2 2v18a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V3a2 2 0 0 0-2-2zm-4 21a1.5 1.5 0 1 1 1.5-1.5A1.5 1.5 0 0 1 12 22zm4-4H8V4h8z',
  profile: 'M12 12a5 5 0 1 0-5-5 5 5 0 0 0 5 5zm0 2c-3.3 0-10 1.7-10 5v3h20v-3c0-3.3-6.7-5-10-5z',
};
const icon = (name) => html`<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" class="nav-icon"><path d="${ICONS[name]}"></path></svg>`;

// Route table: pattern, page module, permission(s) (any of), sidebar entry.
const ROUTES = [
  { path: '/dashboard', page: 'dashboard', title: 'Dashboard', nav: 'dashboard', perms: ['dashboard.org'] },
  { path: '/employees', page: 'employees', title: 'Employees', nav: 'employees', perms: ['employees.view'], group: 'Manage' },
  { path: '/employees/:id', page: 'employee-profile', title: 'Employee profile', perms: null },
  { path: '/attendance', page: 'attendance', title: 'Attendance', nav: 'attendance', perms: ['attendance.view_all'], group: 'Manage' },
  { path: '/leave/requests', page: 'leave-requests', title: 'Leave requests', nav: 'approvals', perms: ['leave.approve'], group: 'Manage' },
  { path: '/events', page: 'events', title: 'Events', nav: 'event', perms: ['events.manage'], group: 'Manage' },
  { path: '/locations', page: 'locations', title: 'Locations', nav: 'location', perms: ['locations.manage'], group: 'Manage' },
  { path: '/shifts', page: 'shifts', title: 'Shifts', nav: 'shifts', perms: ['shifts.manage'], group: 'Manage' },
  { path: '/reports', page: 'reports', title: 'Reports', nav: 'reports', perms: ['reports.view'], group: 'Manage' },
  { path: '/settings', page: 'settings', title: 'Settings', nav: 'settings', perms: ['settings.manage', 'users.manage', 'leave_types.manage'], group: 'Administration' },
  { path: '/audit', page: 'audit', title: 'Audit log', nav: 'audit', perms: ['audit.view'], group: 'Administration' },
  { path: '/profile', page: 'profile', title: 'My profile', perms: null },
];

const app = { me: null, perms: new Set() };
const can = (...p) => p.some((x) => app.perms.has(x));
const allowed = (r) => !r.perms || r.perms.some((p) => app.perms.has(p));
const inNav = (r) => r.nav && allowed(r);
// The website is for administrators. Anyone without an admin permission uses the phone app at /m/.
const ADMIN_PERMS = ['dashboard.org', 'employees.view', 'attendance.view_all', 'leave.approve', 'reports.view', 'settings.manage', 'users.manage', 'shifts.manage', 'locations.manage', 'events.manage', 'audit.view', 'leave_types.manage'];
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
  const initials = u.display_name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return html`
    <a class="skip" href="#main" data-skip>Skip to content</a>
    <aside class="sidebar" id="sidebar" aria-label="Main navigation">
      <div class="brand"><span class="brand__mark" aria-hidden="true">${discMark()}</span><span><strong>${app.me.org?.name || 'Attendance'}</strong><small>Coaches attendance</small></span></div>
      <nav>${groups.map((g) => html`${g.name ? html`<p class="nav-group">${g.name}</p>` : ''}<ul>${g.items.map((r) => html`
        <li><a href="#${r.path}" data-nav="${r.path}">${icon(r.nav)}<span>${r.title}</span>${r.path === '/leave/requests' ? html`<span class="nav-count" data-pending hidden></span>` : ''}</a></li>`)}</ul>`)}</nav>
    </aside>
    <div class="backdrop" data-close-drawer hidden></div>
    <div class="main-col">
      <header class="topbar">
        <button class="icon-btn menu-btn" data-open-drawer aria-label="Open menu" aria-controls="sidebar" aria-expanded="false">☰</button>
        <h1 class="topbar__title" data-title></h1>
        <span class="topbar__clock" data-clock title="Organization time (${state.tz})"></span>
        ${themeToggleButton()}
        <div class="usermenu">
          <button class="usermenu__btn" data-usermenu aria-haspopup="true" aria-expanded="false"><span class="avatar" aria-hidden="true">${initials}</span><span class="usermenu__name">${u.display_name}<small>${u.role_label}</small></span></button>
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

function wireShell() {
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
    await busy(e.currentTarget, 'Signing out…', () => api.post('/auth/logout').catch(() => {}));
    app.me = null; navigate('/login');
  });
  const clock = $('[data-clock]');
  const tick = () => { clock.textContent = new Intl.DateTimeFormat('en-GB', { timeZone: state.tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()); };
  tick(); clearInterval(app.clockTimer); app.clockTimer = setInterval(tick, 15000);
}

export async function refreshPendingCount() {
  const el = $('[data-pending]');
  if (!el || !can('leave.approve')) return;
  try {
    const rows = await api.get('/leave/requests?status=pending');
    el.textContent = rows.length; el.hidden = !rows.length; el.setAttribute('aria-label', `${rows.length} pending`);
  } catch { /* badge is optional */ }
}

let renderToken = 0;
async function route() {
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

  if (!$('.main-col')) { root.className = 'shell'; root.innerHTML = String(shell()); wireShell(); refreshPendingCount(); }
  const m = match(path);
  const main = $('#main');
  $$('[data-nav]').forEach((a) => {
    const on = path === a.dataset.nav || (a.dataset.nav !== '/leave' && path.startsWith(`${a.dataset.nav}/`));
    a.classList.toggle('is-active', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  if (!m) { $('[data-title]').textContent = 'Not found'; main.innerHTML = String(html`<div class="state state--empty"><strong>Page not found</strong><p><a href="#/dashboard">Go to the dashboard</a></p></div>`); return; }
  if (!allowed(m.route) && path === '/dashboard') { const first = ROUTES.find(inNav); if (first) return navigate(first.path); }
  if (!allowed(m.route)) { $('[data-title]').textContent = m.route.title; main.innerHTML = String(html`<div class="state state--error"><strong>You do not have access to this page.</strong><p>Ask a Super Admin if you need it.</p></div>`); return; }
  $('[data-title]').textContent = m.route.title;
  document.title = `${m.route.title} · Attendance`;
  const token = ++renderToken;
  main.innerHTML = String(loading());
  try {
    const mod = await import(`./pages/${m.route.page}.js`);
    if (token !== renderToken) return;
    const el = document.createElement('div'); el.className = 'page';
    await mod.render(el, { me: app.me, can, params: m.params, query, navigate, reload: route, refreshPendingCount });
    if (token !== renderToken) return;
    main.replaceChildren(el);
  } catch (err) {
    if (token !== renderToken) return;
    console.error(err);
    main.innerHTML = String(errorState(err.message || 'Unexpected error.'));
    $('[data-retry]', main)?.addEventListener('click', () => route());
  }
}

window.addEventListener('hashchange', route);
// Clicking a link to the page you are already on reloads its data (hashchange would not fire).
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#/"]');
  if (a && a.getAttribute('href') === location.hash && !e.ctrlKey && !e.metaKey) { e.preventDefault(); route(); }
});
window.addEventListener('unhandledrejection', (e) => { toast(e.reason?.message || 'Something went wrong.', 'error'); });
route();
