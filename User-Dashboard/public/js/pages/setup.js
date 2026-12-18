import { api } from '../api.js';
import { discMark, themeToggleButton, wireThemeToggles } from '../theme.js';
import { html, $, field, formValues, clearErrors, showErrors, busy } from '../ui.js';

export async function render(root, { onDone }) {
  const guess = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  const listed = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['UTC'];
  const zones = [...new Set([guess, 'Asia/Kolkata', ...listed])].sort(); // the guess may be an alias not in the list
  root.innerHTML = String(html`
    <div class="auth-theme">${themeToggleButton()}</div>
    <div class="auth-card auth-card--wide">
      <div class="brand brand--center"><span class="brand__mark" aria-hidden="true">${discMark()}</span><span><strong>Welcome</strong><small>First-time setup: create your organization and the Super Admin account</small></span></div>
      <form novalidate class="grid-2">
        ${field({ name: 'org_name', label: 'Organization name', required: true, maxLength: 100, full: true })}
        ${field({ name: 'timezone', label: 'Timezone', type: 'select', required: true, value: guess, placeholder: false, options: zones.map((z) => ({ value: z, label: z })), hint: 'All times are shown and calculated in this timezone.', full: true })}
        ${field({ name: 'display_name', label: 'Your name', required: true, maxLength: 100 })}
        ${field({ name: 'username', label: 'Username', required: true, maxLength: 32, hint: 'Letters, digits, dot, underscore, hyphen. 3–32 characters.', autocomplete: 'username' })}
        ${field({ name: 'password', label: 'Password', type: 'password', required: true, maxLength: 128, hint: 'At least 8 characters, with letters and numbers.', autocomplete: 'new-password' })}
        ${field({ name: 'confirm', label: 'Confirm password', type: 'password', required: true, maxLength: 128, autocomplete: 'new-password' })}
        <p class="form-error field--full" role="alert" hidden></p>
        <p class="muted small field--full">This also creates a "General" shift (09:00–18:00, 60 min break, 10 min grace) and three leave types. You can change them later.</p>
        <button class="btn btn--primary btn--block field--full" type="submit">Create organization</button>
      </form>
    </div>`);
  wireThemeToggles(root);
  const form = $('form', root);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); clearErrors(form);
    const v = formValues(form);
    if (v.password !== v.confirm) return showErrors(form, { message: 'Please fix the highlighted fields.', fields: { confirm: 'Passwords do not match.' } });
    try {
      await busy($('button[type=submit]', form), 'Creating…', async () => {
        await api.post('/setup', v);
        await api.post('/auth/login', { username: v.username, password: v.password });
      });
      await onDone();
    } catch (err) { showErrors(form, err); }
  });
}
