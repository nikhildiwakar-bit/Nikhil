// Student forms and the Google Sheets copy, shared by the phone app and the admin website.
import { api } from './api.js';
import { html, $, field, formValues, modal, confirmDialog, toast, fmtDate, fmtPct } from './ui.js';

export const GENDERS = [{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }];
export const genderLabel = (g) => (g === 'male' ? 'Male' : 'Female');
export const counts = (list) => ({ total: list.length, male: list.filter((s) => s.gender === 'male').length, female: list.filter((s) => s.gender === 'female').length });
const coachField = (coaches, value) => (coaches ? field({ name: 'employee_id', label: 'Coach', type: 'select', required: true, value, options: coaches.map((c) => ({ value: c.id, label: c.full_name })) }) : '');

// coaches: only on the admin website, where a coach has to be chosen.
export function addStudents({ coaches, coachId, onSaved }) {
  const m = modal({
    title: 'Add students', submitLabel: 'Add', busyLabel: 'Adding…',
    body: html`<div class="stack">${coachField(coaches, coachId)}
      ${field({ name: 'gender', label: 'Gender', type: 'radio', required: true, options: GENDERS })}
      ${field({ name: 'names', label: 'Names', type: 'textarea', required: true, maxLength: 5000, hint: 'One name on each line, up to 60 at a time. Add boys and girls separately.' })}</div>`,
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

export function editStudent({ student, coaches, onSaved }) {
  const m = modal({
    title: 'Edit student', submitLabel: 'Save changes',
    body: html`<div class="stack">${field({ name: 'full_name', label: 'Name', required: true, value: student.full_name, maxLength: 80 })}
      ${field({ name: 'gender', label: 'Gender', type: 'radio', required: true, value: student.gender, options: GENDERS })}
      ${coachField(coaches, student.employee_id)}</div>`,
    onSubmit: async (form) => { await api.put(`/students/${student.id}`, formValues(form)); toast('Student saved.'); await onSaved(); },
  });
  const del = document.createElement('button'); del.type = 'button'; del.className = 'btn btn--ghost push-left'; del.textContent = 'Delete';
  $('.modal__foot', m.el).prepend(del);
  del.addEventListener('click', () => { const sheet = m.el.classList.contains('m-sheet'); m.close(true); const d = deleteStudent({ student, onSaved }); if (sheet) d.el.classList.add('m-sheet'); });
  return m;
}

export const deleteStudent = ({ student, onSaved }) => confirmDialog({
  title: 'Delete student?', message: `${student.full_name} will be removed from the list. Days already marked stay in past reports.`, confirmLabel: 'Delete', busyLabel: 'Deleting…', danger: true,
  onConfirm: async () => { await api.del(`/students/${student.id}`); toast('Student deleted.'); await onSaved(); },
});

// Tab-separated text pastes into Google Sheets as proper rows and columns.
function sheetText(r) {
  const cell = (v) => { const s = String(v ?? '').replace(/[\t\r\n]+/g, ' '); return /^[=+@-]/.test(s) ? `'${s}` : s; };
  const rows = [
    ['Student', 'Gender', 'Coach', 'Present', 'Absent', 'Attendance', ...r.dates.map(fmtDate)],
    ...r.students.map((s) => [s.full_name + (s.removed ? ' (removed)' : ''), genderLabel(s.gender), s.coach_name, s.present, s.absent, s.pct == null ? '' : fmtPct(s.pct), ...r.dates.map((d) => s.marks[d] || '')]),
    [], ['Date', 'Coach', 'Present', 'Absent', 'Total marked'],
    ...r.days.map((d) => [fmtDate(d.date), d.coach_name, d.present, d.absent, d.present + d.absent]),
  ];
  return rows.map((x) => x.map(cell).join('\t')).join('\n');
}

export async function copyForSheets(report) {
  try { await navigator.clipboard.writeText(sheetText(report)); } catch { throw new Error('Could not copy here. Use Download Excel, then open the file in Google Sheets.'); }
  return modal({ title: 'Copied', body: html`<p>Open a new Google Sheet, select the first cell and paste.</p><p><a class="btn btn--primary" href="https://sheets.new" target="_blank" rel="noopener noreferrer">Open Google Sheets</a></p>` });
}
