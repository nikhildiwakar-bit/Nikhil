import { html, $, clearErrors, showErrors, busy, toast } from '../ui.js';
import { passwordForm, submitPassword } from './change-password.js';

export async function render(el, c) {
  const u = c.me.user;
  el.innerHTML = String(html`
    <section class="card profile">
      <div class="profile__avatar" aria-hidden="true">${u.display_name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</div>
      <div class="profile__main"><h2>${u.display_name}</h2><p class="muted">${u.role_label} · signed in as <span class="mono">${u.username}</span></p></div>
      ${u.employee ? html`<a class="btn" href="#/employees/${u.employee.id}">View my employee profile</a>` : html`<p class="muted small">Not linked to an employee record.</p>`}
    </section>
    <form class="card form-card narrow" novalidate><h2 class="card__title">Change password</h2>${passwordForm()}
      <p class="form-error" role="alert" hidden></p><div class="form-actions"><button class="btn btn--primary" type="submit">Change password</button></div>
      <p class="muted small">Changing your password signs you out on every other device.</p></form>`);
  const form = $('form', el);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); clearErrors(form);
    try { await busy($('button[type=submit]', form), 'Saving…', () => submitPassword(form)); form.reset(); toast('Password changed.'); } catch (err) { showErrors(form, err); }
  });
}
