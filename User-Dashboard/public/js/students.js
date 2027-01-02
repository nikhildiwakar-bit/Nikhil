// Student forms and the Google Sheets copy, shared by the phone app and the admin website.
import { api } from './api.js';
import { parseStudents } from './parse-students.js';
import { cropPhoto } from '/m/crop.js';
import { STAGES, LEVELS, STRENGTHS } from './skills.js';
import { html, raw, $, $$, clearErrors, field, formValues, modal, confirmDialog, toast, fmtDate, fmtMonth, fmtPct, initials, todayOrg } from './ui.js';

export const GENDERS = [{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }];
export const genderLabel = (g) => (g === 'male' ? 'Male' : 'Female');
export const counts = (list) => ({ total: list.length, male: list.filter((s) => s.gender === 'male').length, female: list.filter((s) => s.gender === 'female').length });
const coachField = (coaches, value) => (coaches ? field({ name: 'employee_id', label: 'Coach', type: 'select', required: true, value, options: coaches.map((c) => ({ value: c.id, label: c.full_name })) }) : '');

// Paste a whole list, check how it was read, save everything at once.
// coaches: only on the admin website, where a coach has to be chosen.
export function pasteStudents({ coaches, coachId, students, onSaved }) {
  let rows = [];
  const m = modal({
    title: 'Paste a list', wide: true, submitLabel: 'Save students', busyLabel: 'Saving…',
    body: html`<div class="stack">${coachField(coaches, coachId)}
      ${field({ name: 'list', label: 'Student list', type: 'textarea', maxLength: 60000, placeholder: 'Name    Gender    Birth date    School    Father mobile    Mother mobile', hint: 'Copy the rows from Google Sheets, Excel or WhatsApp and paste them here. Only names is also fine, one on each line.' })}
      <div data-preview></div></div>`,
    onSubmit: async (form) => {
      const v = formValues(form);
      const fail = (fields) => { throw Object.assign(new Error('Please fix the highlighted fields.'), { fields }); };
      if (coaches && !v.employee_id) fail({ employee_id: 'Choose a coach.' });
      const list = rows.filter((r) => !r.skip);
      if (!list.length) fail({ list: 'There is nobody new to save.' });
      if (list.length > 200) fail({ list: 'Paste at most 200 students at a time.' });
      const none = list.filter((r) => !r.gender).length;
      if (none) fail({ list: `Choose M or F for ${none} student${none === 1 ? '' : 's'} below.` });
      const r = await api.post('/students/import', { ...(coaches ? { employee_id: Number(v.employee_id) } : {}), students: list.map(({ notes, skip, ...x }) => x) });
      toast(`${r.added} student${r.added === 1 ? '' : 's'} saved.`);
      await onSaved();
    },
  });
  const area = m.form.elements.list; const box = $('[data-preview]', m.el); const save = $('button[type=submit]', m.form);
  area.rows = 6; save.disabled = true;
  const who = () => (coaches ? Number(m.form.elements.employee_id.value) : null);
  const draw = () => {
    const list = rows.filter((r) => !r.skip); const none = list.filter((r) => !r.gender).length; const skipped = rows.length - list.length;
    save.disabled = !list.length; save.textContent = list.length ? `Save ${list.length} student${list.length === 1 ? '' : 's'}` : 'Save students';
    box.innerHTML = rows.length ? String(html`<div class="paste-head"><strong>${list.length} to save</strong>${skipped ? html` <span class="muted">${skipped} left out</span>` : ''}
        ${none ? html`<span class="btn-row"><span class="text-amber">${none} need M or F.</span><button type="button" class="btn btn--sm" data-all="male">All male</button><button type="button" class="btn btn--sm" data-all="female">All female</button></span>` : ''}</div>
      <ul class="paste-list">${rows.map((r, i) => html`<li class="${r.skip ? 'is-skipped' : ''}"><div><strong>${r.full_name || '(no name)'}</strong>
        <span class="muted small">${r.skip || [r.birth_date && fmtDate(r.birth_date), r.school, r.father_phone && `Father ${fmtPhone(r.father_phone)}`, r.mother_phone && `Mother ${fmtPhone(r.mother_phone)}`].filter(Boolean).join(' · ') || 'Name only'}</span>
        ${r.notes.map((n) => html`<span class="text-amber small">${n}</span>`)}</div>
        ${r.skip ? '' : html`<span class="pa" role="group" aria-label="Gender of ${r.full_name}"><button type="button" data-g="male" data-i="${i}" aria-label="Male" aria-pressed="${r.gender === 'male'}">M</button><button type="button" data-g="female" data-i="${i}" aria-label="Female" aria-pressed="${r.gender === 'female'}">F</button></span>`}</li>`)}</ul>`) : '';
  };
  const read = () => {
    clearErrors(m.form);
    rows = parseStudents(area.value, { today: todayOrg(), existing: students.filter((s) => !coaches || s.employee_id === who()).map((s) => s.full_name) });
    area.rows = rows.length ? 3 : 6; draw();
  };
  area.addEventListener('input', read);
  m.form.elements.employee_id?.addEventListener('change', read);
  box.addEventListener('click', (e) => {
    const g = e.target.closest('[data-g]'); const all = e.target.closest('[data-all]');
    if (g) { rows[Number(g.dataset.i)].gender = g.dataset.g; draw(); $(`[data-i="${g.dataset.i}"][data-g="${g.dataset.g}"]`, box)?.focus(); }
    if (all) { rows.forEach((r) => { if (!r.skip && !r.gender) r.gender = all.dataset.all; }); draw(); }
  });
  return m;
}

const DETAIL_LABELS = { school: 'School', birth_date: 'Birth date', father_phone: 'Father’s mobile', mother_phone: 'Mother’s mobile' };
export const missing = (s) => Object.keys(DETAIL_LABELS).filter((k) => !s[k]);
export const fmtPhone = (p) => (p ? `${p.slice(0, 5)} ${p.slice(5)}` : '');
function ageOf(birth) {
  const t = todayOrg();
  return Number(t.slice(0, 4)) - Number(birth.slice(0, 4)) - (t.slice(5) < birth.slice(5) ? 1 : 0);
}

const studentFields = (s, coaches) => html`<div class="grid-2">
  ${field({ name: 'full_name', label: 'Name', required: true, value: s.full_name, maxLength: 80, full: true })}
  ${field({ name: 'gender', label: 'Gender', type: 'radio', required: true, value: s.gender, options: GENDERS })}
  ${field({ name: 'birth_date', label: 'Birth date', type: 'date', value: s.birth_date, min: '1940-01-01', max: todayOrg() })}
  ${field({ name: 'school', label: 'School', value: s.school, maxLength: 120, full: true })}
  ${field({ name: 'father_phone', label: 'Father’s mobile', type: 'tel', value: fmtPhone(s.father_phone), maxLength: 16, placeholder: '98765 43210' })}
  ${field({ name: 'mother_phone', label: 'Mother’s mobile', type: 'tel', value: fmtPhone(s.mother_phone), maxLength: 16, placeholder: '98765 43210' })}
  ${coachField(coaches, s.employee_id)}</div>`;

// Schools already typed are offered while typing, so one school is not spelled three ways.
function suggestSchools(m, students) {
  const list = document.createElement('datalist'); list.id = 'schools';
  for (const name of [...new Set(students.map((s) => s.school).filter(Boolean))].sort()) { const o = document.createElement('option'); o.value = name; list.append(o); }
  m.form.append(list); m.form.elements.school.setAttribute('list', 'schools');
}
const footButton = (m, text) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn--ghost push-left'; b.textContent = text; $('.modal__foot', m.el).prepend(b); return b; };
// Opens the next dialog in place of this one, keeping the phone's bottom-sheet look.
function swap(m, open) { const sheet = m.el.classList.contains('m-sheet'); m.close(true); const n = open(); if (sheet) n.el.classList.add('m-sheet'); }

export function addStudent({ coaches, coachId, students, onSaved }) {
  const m = modal({ title: 'Add student', submitLabel: 'Add', busyLabel: 'Adding…', body: studentFields({ employee_id: coachId }, coaches),
    onSubmit: async (form) => {
      const v = formValues(form);
      const fields = {};
      if (!v.full_name.trim()) fields.full_name = 'Name is required.';
      if (!v.gender) fields.gender = 'Choose male or female.';
      if (coaches && !v.employee_id) fields.employee_id = 'Choose a coach.';
      if (Object.keys(fields).length) throw Object.assign(new Error('Please fix the highlighted fields.'), { fields });
      await api.post('/students', v); toast('Student added.'); await onSaved();
    } });
  suggestSchools(m, students);
  footButton(m, 'Paste a list').addEventListener('click', () => swap(m, () => pasteStudents({ coaches, coachId, students, onSaved })));
  return m;
}

export function editStudent({ student, coaches, students, onSaved }) {
  const m = modal({ title: 'Edit student', submitLabel: 'Save changes', body: studentFields(student, coaches),
    onSubmit: async (form) => { await api.put(`/students/${student.id}`, formValues(form)); toast('Student saved.'); await onSaved(); } });
  suggestSchools(m, students);
  footButton(m, 'Delete').addEventListener('click', () => swap(m, () => deleteStudent({ student, onSaved })));
  return m;
}

export const STAGE_OPTIONS = Object.entries(STAGES).map(([value, label]) => ({ value, label }));
export const stageLabel = (s) => (s.skill ? STAGES[s.skill] : '');
export const LEVEL_OPTIONS = Object.entries(LEVELS).map(([value, label]) => ({ value, label }));
export const STRENGTH_OPTIONS = Object.entries(STRENGTHS).map(([value, label]) => ({ value, label }));
export const levelLabel = (s) => (s.level ? LEVELS[s.level] : '');

// How far this player can go now, what they are good at, and what to work on.
export function editSkills({ student: s, onSaved }) {
  const m = modal({ title: `Level and strengths · ${s.full_name}`, body: html`<div class="stack">
      ${field({ name: 'skill', label: 'Level', type: 'radio', value: s.skill || '', options: [{ value: '', label: 'Not decided' }, ...STAGE_OPTIONS] })}
      ${field({ name: 'level', label: 'Can play up to', type: 'radio', value: s.level || '', options: [{ value: '', label: 'Not decided' }, ...LEVEL_OPTIONS] })}
      <fieldset class="skills"><legend>Strengths</legend>${STRENGTH_OPTIONS.map((o) => html`<label class="check"><input type="checkbox" data-strength value="${o.value}" ${s.strengths.includes(o.value) ? raw('checked') : ''}> ${o.label}</label>`)}</fieldset>
      ${field({ name: 'improve', label: 'Work on next', type: 'textarea', maxLength: 300, value: s.improve || '', placeholder: 'Forehand against the wind' })}</div>`,
    onSubmit: async (form) => {
      const { skill, level, improve } = formValues(form);
      await api.put(`/students/${s.id}/skills`, { skill: skill || null, level: level || null, improve, strengths: $$('[data-strength]:checked', form).map((x) => x.value) });
      toast('Level and strengths saved.'); await onSaved();
    } });
  return m;
}

const face = (s) => (s.photo_at ? html`<img class="pcard__face" src="/api/students/${s.id}/photo?v=${encodeURIComponent(s.photo_at)}" alt="Photo of ${s.full_name}">` : html`<span class="pcard__face" aria-hidden="true">${initials(s.full_name)}</span>`);
const photoButtons = (s) => html`<label class="btn m-file"><span>${s.photo_at ? 'Change photo' : 'Add photo'}</span><input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" data-photo></label>${s.photo_at ? html`<button class="btn btn--ghost" type="button" data-photo-del>Remove photo</button>` : ''}`;
// onPhoto: the list behind the card remembers the new photo too.
function wirePhoto(m, s, onPhoto) {
  const show = (at) => { s.photo_at = at; onPhoto?.(at); $('[data-face]', m.el).innerHTML = String(face(s)); $('[data-photos]', m.el).innerHTML = String(photoButtons(s)); };
  const box = $('[data-photos]', m.el);
  box.addEventListener('change', async (e) => {
    const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; // the same picture can be chosen again
    try { await cropPhoto(file, async (blob) => { show((await api.putPhoto(`/students/${s.id}/photo`, blob)).photo_at); toast('Photo saved.'); }, 'Drag the photo so the student’s face is inside the circle.'); } catch (err) { toast(err.message, 'error'); }
  });
  box.addEventListener('click', (e) => { if (!e.target.closest('[data-photo-del]')) return;
    const d = confirmDialog({ title: 'Remove photo?', message: `The initials of ${s.full_name} will be shown instead.`, confirmLabel: 'Remove', busyLabel: 'Removing…', danger: true, onConfirm: async () => { await api.del(`/students/${s.id}/photo`); show(null); toast('Photo removed.'); } });
    if (document.body.classList.contains('mobile')) d?.el.classList.add('m-sheet'); });
}

export function viewStudent(opts) {
  const s = opts.student;
  const none = html`<span class="muted">Not added</span>`;
  const phone = (p) => (p ? html`<a href="tel:+91${p}">${fmtPhone(p)}</a>` : none);
  const reach = Object.keys(LEVELS).indexOf(s.level);
  const m = modal({ title: 'Player card', body: html`<section class="pcard">
      <header><span data-face>${face(s)}</span><div><h3>${s.full_name}</h3><p>${[s.school, s.coach_name && `Coach ${s.coach_name}`].filter(Boolean).join(' · ') || genderLabel(s.gender)}</p></div>${s.skill ? html`<b class="pcard__stage">${stageLabel(s)}</b>` : ''}</header>
      <div class="pcard__nums"><p><strong>${s.present + s.absent ? fmtPct(Math.round((s.present / (s.present + s.absent)) * 100)) : '—'}</strong>attendance</p><p><strong>${s.present}</strong>present</p><p><strong>${s.absent}</strong>absent</p></div>
      <p class="pcard__when">${s.month ? fmtMonth(s.month) : 'This month'}</p>
      ${reach >= 0 ? html`<div class="pcard__reach"><p>Can play up to <b>${levelLabel(s)}</b></p><span aria-hidden="true">${Object.keys(LEVELS).map((k, n) => html`<i class="${n <= reach ? 'is-on' : ''}"></i>`)}</span></div>` : ''}
      ${s.strengths.length ? html`<ul class="pcard__good" aria-label="Strengths">${s.strengths.map((k) => html`<li>${STRENGTHS[k]}</li>`)}</ul>` : ''}</section>
    <section class="s-next"><div class="s-photo" data-photos>${photoButtons(s)}</div>${s.improve ? html`<p><span class="muted small">Work on next</span><br>${s.improve}</p>` : ''}${s.skills_at ? html`<p class="muted small">Level updated ${fmtDate(s.skills_at.slice(0, 10))}${s.skills_by ? ` by ${s.skills_by}` : ''}</p>` : ''}
      <button type="button" class="btn btn--block" data-skills>${s.skills_at ? 'Change level and strengths' : 'Set level and strengths'}</button></section>
    <dl class="s-details">
    <div><dt>Gender</dt><dd>${genderLabel(s.gender)}</dd></div>
    <div><dt>Birth date</dt><dd>${s.birth_date ? html`${fmtDate(s.birth_date)} <span class="muted">(${ageOf(s.birth_date)} years)</span>` : none}</dd></div>
    ${s.school ? '' : html`<div><dt>School</dt><dd>${none}</dd></div>`}
    <div><dt>Father’s mobile</dt><dd>${phone(s.father_phone)}</dd></div><div><dt>Mother’s mobile</dt><dd>${phone(s.mother_phone)}</dd></div></dl>` });
  wirePhoto(m, s, opts.onPhoto);
  $('[data-skills]', m.el).addEventListener('click', () => swap(m, () => editSkills(opts)));
  footButton(m, 'Edit').addEventListener('click', () => swap(m, () => editStudent(opts)));
  return m;
}

export const deleteStudent = ({ student, onSaved }) => confirmDialog({
  title: 'Delete student?', message: `${student.full_name} will be removed from the list. Birth date, parents’ mobiles and photo are erased. Days already marked stay in past reports.${student.coach_name ? ` ${student.coach_name} gets a notification.` : ''}`, confirmLabel: 'Delete', busyLabel: 'Deleting…', danger: true,
  onConfirm: async () => { await api.del(`/students/${student.id}`); toast('Student deleted.'); await onSaved(); },
});

// Tab-separated text pastes into Google Sheets as proper rows and columns.
export async function copyRows(rows) {
  const cell = (v) => { const s = String(v ?? '').replace(/[\t\r\n]+/g, ' '); return /^[=+@-]/.test(s) ? `'${s}` : s; };
  try { await navigator.clipboard.writeText(rows.map((x) => x.map(cell).join('\t')).join('\n')); } catch { throw new Error('Could not copy here. Use Download Excel, then open the file in Google Sheets.'); }
  return modal({ title: 'Copied', body: html`<p>Open a new Google Sheet, select the first cell and paste.</p><p><a class="btn btn--primary" href="https://sheets.new" target="_blank" rel="noopener noreferrer">Open Google Sheets</a></p>` });
}
export const copyForSheets = (r) => copyRows([
    ['Student', 'Gender', 'School', 'Coach', 'Present', 'Absent', 'Attendance', ...r.dates.map(fmtDate)],
    ...r.students.map((s) => [s.full_name + (s.removed ? ' (removed)' : ''), genderLabel(s.gender), s.school || '', s.coach_name, s.present, s.absent, s.pct == null ? '' : fmtPct(s.pct), ...r.dates.map((d) => s.marks[d] || '')]),
    [], ['Date', 'Coach', 'Present', 'Absent', 'Total marked'],
    ...r.days.map((d) => [fmtDate(d.date), d.coach_name, d.present, d.absent, d.present + d.absent]),
]);
