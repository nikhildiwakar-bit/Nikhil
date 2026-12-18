// Dark / light switch, remembered on this device.
import { html, raw } from '/js/ui.js';

const META = { dark: '#080d1b', light: '#0f766e' };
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
  '<svg class="i-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>')}</button>`;
// One delegated listener: any [data-theme-toggle] button, now or later, switches the theme.
document.addEventListener('click', (e) => { if (e.target.closest('[data-theme-toggle]')) toggleTheme(); });
export const wireThemeToggles = () => {};

// Frisbee disc logo (inline so it follows the theme colour).
export const discMark = () => raw('<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22" fill="currentColor"/><circle cx="24" cy="24" r="15" fill="none" stroke="#0a1204" stroke-opacity=".55" stroke-width="2"/><circle cx="24" cy="24" r="8" fill="none" stroke="#0a1204" stroke-opacity=".55" stroke-width="2"/><path d="M6 30c9 5 27 5 36-4" fill="none" stroke="#0a1204" stroke-opacity=".35" stroke-width="2" stroke-linecap="round"/></svg>');
