// Student forms and the Google Sheets copy, shared by the phone app and the admin website.
import { api } from './api.js';
import { html, $, field, formValues, modal, confirmDialog, toast, fmtDate, fmtPct, todayOrg } from './ui.js';

export const GENDERS = [{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }];
export const genderLabel = (g) => (g === 'male' ? 'Male' : 'Female');
export const counts = (list) => ({ total: list.length, male: list.filter((s) => s.gender === 'male').length, female: list.filter((s) => s.gender === 'female').length });
const coachField = (coaches, value) => (coaches ? field({ name: 'employee_id', label: 'Coach', type: 'select', required: true, value, options: coaches.map((c) => ({ value: c.id, label: c.full_name })) }) : '');

// coaches: only on the admin website, where a coach has to be chosen.
export function addStudents({ coaches, coachId, onSaved }) {
  const m = modal({
    title: 'Add many names', submitLabel: 'Add', busyLabel: 'Adding…',
    body: html`<div class="stack">${coachField(coaches, coachId)}
      ${field({ name: 'gender', label: 'Gender', type: 'radio', required: true, options: GENDERS })}
      ${field({ name: 'names', label: 'Names', type: 'textarea', required: true, maxLength: 5000, hint: 'One name on each line, up to 60 at a time. Add boys and girls separately. Fill in school, birth date and mobiles later with Edit.' })}</div>`,
    onSubmit: async (form) => {
      const v = formValues(form);
      const fields = {};
      if (coaches && !v.employee_id) fields.employee_id = 'Choose a coach.';
      if (!v.gender) fields.gender = 'Choose male or female.';
      if (!v.names.trim()) fields.names = 'Enter at least one name.';
      if (Object.keys(fields).length) throw Object.assign(new Error('Please fix the highlighted fields.'), { fields });
      const r = await api.post('/students', { gender: v.gender, names: v.names.split('\n'), ...(coaches ? { employee_id: Number(v.employee_id) } : {}) });
      toast(`${r.added} student${r.added === 1 ? '' : 's'} added.`);
      await onSaved();
    },
  });
  $('textarea', m.el).rows = 7;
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
  footButton(m, 'Add many names').addEventListener('click', () => swap(m, () => addStudents({ coaches, coachId, onSaved })));
  return m;
}

export function editStudent({ student, coaches, students, onSaved }) {
  const m = modal({ title: 'Edit student', submitLabel: 'Save changes', body: studentFields(student, coaches),
    onSubmit: async (form) => { await api.put(`/students/${student.id}`, formValues(form)); toast('Student saved.'); await onSaved(); } });
  suggestSchools(m, students);
  footButton(m, 'Delete').addEventListener('click', () => swap(m, () => deleteStudent({ student, onSaved })));
  return m;
}

export function viewStudent(opts) {
  const s = opts.student;
  const none = html`<span class="muted">Not added</span>`;
  const phone = (p) => (p ? html`<a href="tel:+91${p}">${fmtPhone(p)}</a>` : none);
  const m = modal({ title: s.full_name, body: html`<dl class="s-details">
    <div><dt>Gender</dt><dd>${genderLabel(s.gender)}</dd></div>
    <div><dt>Birth date</dt><dd>${s.birth_date ? html`${fmtDate(s.birth_date)} <span class="muted">(${ageOf(s.birth_date)} years)</span>` : none}</dd></div>
    <div><dt>School</dt><dd>${s.school || none}</dd></div>
    <div><dt>Father’s mobile</dt><dd>${phone(s.father_phone)}</dd></div><div><dt>Mother’s mobile</dt><dd>${phone(s.mother_phone)}</dd></div>
    ${s.coach_name ? html`<div><dt>Coach</dt><dd>${s.coach_name}</dd></div>` : ''}</dl>` });
  footButton(m, 'Edit').addEventListener('click', () => swap(m, () => editStudent(opts)));
  return m;
}

export const deleteStudent = ({ student, onSaved }) => confirmDialog({
  title: 'Delete student?', message: `${student.full_name} will be removed from the list. Birth date and parents’ mobiles are erased. Days already marked stay in past reports.`, confirmLabel: 'Delete', busyLabel: 'Deleting…', danger: true,
  onConfirm: async () => { await api.del(`/students/${student.id}`); toast('Student deleted.'); await onSaved(); },
});

// Tab-separated text pastes into Google Sheets as proper rows and columns.
function sheetText(r) {
  const cell = (v) => { const s = String(v ?? '').replace(/[\t\r\n]+/g, ' '); return /^[=+@-]/.test(s) ? `'${s}` : s; };
  const rows = [
    ['Student', 'Gender', 'School', 'Coach', 'Present', 'Absent', 'Attendance', ...r.dates.map(fmtDate)],
    ...r.students.map((s) => [s.full_name + (s.removed ? ' (removed)' : ''), genderLabel(s.gender), s.school || '', s.coach_name, s.present, s.absent, s.pct == null ? '' : fmtPct(s.pct), ...r.dates.map((d) => s.marks[d] || '')]),
    [], ['Date', 'Coach', 'Present', 'Absent', 'Total marked'],
    ...r.days.map((d) => [fmtDate(d.date), d.coach_name, d.present, d.absent, d.present + d.absent]),
  ];
  return rows.map((x) => x.map(cell).join('\t')).join('\n');
}

export async function copyForSheets(report) {
  try { await navigator.clipboard.writeText(sheetText(report)); } catch { throw new Error('Could not copy here. Use Download Excel, then open the file in Google Sheets.'); }
  return modal({ title: 'Copied', body: html`<p>Open a new Google Sheet, select the first cell and paste.</p><p><a class="btn btn--primary" href="https://sheets.new" target="_blank" rel="noopener noreferrer">Open Google Sheets</a></p>` });
}
