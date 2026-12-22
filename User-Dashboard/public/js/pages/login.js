import { api } from '../api.js';
import { fullLogo, themeToggleButton, wireThemeToggles } from '../theme.js';
import { html, $, field, formValues, clearErrors, showErrors, busy } from '../ui.js';

export async function render(root, { onDone }) {
  root.innerHTML = String(html`
    <div class="auth-theme">${themeToggleButton()}</div>
    <div class="login">
      <div class="login__art" aria-hidden="true"><div class="hex"></div></div>
      <div class="login__side"><div class="login__form">
      ${fullLogo()}
      <h1>Sign in</h1>
      <form novalidate>
        ${field({ name: 'username', label: 'Username or email', required: true, maxLength: 254, autocomplete: 'username' })}
        ${field({ name: 'password', label: 'Password', type: 'password', required: true, maxLength: 128, autocomplete: 'current-password' })}
        <p class="form-error" role="alert" hidden></p>
        <button class="btn btn--primary btn--block" type="submit">Sign in</button>
        <p class="muted small">Forgot your password? Another admin can reset it in Settings.</p>
      </form>
      </div></div>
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
