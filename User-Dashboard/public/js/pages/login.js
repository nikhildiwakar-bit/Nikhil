import { api } from '../api.js';
import { discMark, themeToggleButton, wireThemeToggles } from '../theme.js';
import { html, $, field, formValues, clearErrors, showErrors, busy } from '../ui.js';

export async function render(root, { onDone }) {
  root.innerHTML = String(html`
    <div class="auth-theme">${themeToggleButton()}</div>
    <div class="auth-card">
      <div class="brand brand--center"><span class="brand__mark" aria-hidden="true">${discMark()}</span><span><strong>Coaches Attendance</strong><small>Ultimate Frisbee · sign in to continue</small></span></div>
      <form novalidate>
        ${field({ name: 'username', label: 'Username or email', required: true, maxLength: 254, autocomplete: 'username' })}
        ${field({ name: 'password', label: 'Password', type: 'password', required: true, maxLength: 128, autocomplete: 'current-password' })}
        <p class="form-error" role="alert" hidden></p>
        <button class="btn btn--primary btn--block" type="submit">Sign in</button>
        <p class="muted small">Forgot your password? Ask your administrator to reset it.</p>
      </form>
    </div>`);
  wireThemeToggles(root);
  const form = $('form', root);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); clearErrors(form);
    try {
      await busy($('button[type=submit]', form), 'Signing in…', () => api.post('/auth/login', formValues(form)));
      await onDone();
    } catch (err) { showErrors(form, err); }
  });
  $('#f-username', root).focus();
}
