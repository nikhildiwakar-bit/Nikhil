import { api } from '../api.js';
import { html, $, field, formValues, clearErrors, showErrors, busy } from '../ui.js';

// Shown standalone (forced change after an admin set a temporary password) and inside My profile.
export function passwordForm() {
  return html`
    ${field({ name: 'current_password', label: 'Current password', type: 'password', required: true, maxLength: 128, autocomplete: 'current-password' })}
    ${field({ name: 'new_password', label: 'New password', type: 'password', required: true, maxLength: 128, hint: 'At least 8 characters, with letters and numbers.', autocomplete: 'new-password' })}
    ${field({ name: 'confirm', label: 'Confirm new password', type: 'password', required: true, maxLength: 128, autocomplete: 'new-password' })}`;
}

export async function submitPassword(form) {
  const v = formValues(form);
  if (v.new_password !== v.confirm) {
    const e = new Error('Please fix the highlighted fields.'); e.fields = { confirm: 'Passwords do not match.' }; throw e;
  }
  await api.post('/auth/password', { current_password: v.current_password, new_password: v.new_password });
}

export async function render(root, { onDone }) {
  root.innerHTML = String(html`
    <div class="auth-card">
      <div class="brand brand--center"><span class="brand__mark" aria-hidden="true">A</span><span><strong>Set a new password</strong><small>Your administrator gave you a temporary password. Choose your own to continue.</small></span></div>
      <form novalidate>${passwordForm()}<p class="form-error" role="alert" hidden></p>
        <button class="btn btn--primary btn--block" type="submit">Save password</button></form>
    </div>`);
  const form = $('form', root);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); clearErrors(form);
    try { await busy($('button[type=submit]', form), 'Saving…', () => submitPassword(form)); await onDone(); } catch (err) { showErrors(form, err); }
  });
}
