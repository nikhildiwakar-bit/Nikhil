// Dark / light switch, remembered on this device.
import { html, raw } from '/js/ui.js';

const META = { dark: '#11141d', light: '#2f4c97' };
export const getTheme = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
function apply(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('ams-theme', t); } catch { /* storage blocked */ }
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = META[t];
}
export const toggleTheme = () => apply(getTheme() === 'dark' ? 'light' : 'dark');

// A round button (works anywhere it is inserted).
export const themeToggleButton = () => html`<button type="button" class="theme-toggle" data-theme-toggle aria-label="Switch between dark and light theme" title="Dark / light">${raw(
  '<svg class="i-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>' +
  '<svg class="i-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>')}<span class="theme-toggle__text" aria-hidden="true"><span class="i-moon">Dark</span><span class="i-sun">Light</span></span></button>`;
// One delegated listener: any [data-theme-toggle] button, now or later, switches the theme.
document.addEventListener('click', (e) => { if (e.target.closest('[data-theme-toggle]')) toggleTheme(); });
export const wireThemeToggles = () => {};

// Ultimate Sports and Education Trust emblem (small) and full logo (for sign-in screens).
export const discMark = () => raw('<img src="/img/emblem.png" alt="" width="36" height="38">');
export const fullLogo = () => raw('<span class="logo-plate"><img class="logo-light" src="/img/logo.png" alt="Ultimate Sports and Education Trust" width="300"><img class="logo-dark" src="/img/logo-dark.png" alt="Ultimate Sports and Education Trust" width="300"></span>');
