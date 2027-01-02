import { api, qs, downloadFile } from '../api.js';
import { html, raw, $, avatar, dataTable, stat, busy, toast, fmtMonth, fmtPct } from '../ui.js';
import { addStudent, pasteStudents, viewStudent, editStudent, editSkills, missing, deleteStudent, copyForSheets, counts, genderLabel, GENDERS, STAGE_OPTIONS, LEVEL_OPTIONS, STRENGTH_OPTIONS, stageLabel, levelLabel } from '../students.js';

const mark = (m) => (m === 'P' ? html`<span class="badge badge--green">Present</span>` : m === 'A' ? html`<span class="badge badge--red">Absent</span>` : html`<span class="muted">Not marked</span>`);
const lastDay = (ym) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10);
function monthsBack(ym, n) {
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 - i, 1)).toISOString().slice(0, 7));
}

export async function render(el, c) {
  let data = await api.get('/students');
  const coach = data.coaches.find((x) => String(x.id) === c.query.coach) || null;
  const view = c.query.view === 'report' ? 'report' : c.query.view === 'coaches' && !coach ? 'coaches' : 'students';
  const link = (extra) => `#/students${qs({ coach: coach?.id, ...extra })}`;
  el.innerHTML = String(html`<div class="page-head"><p class="muted">${coach ? html`<a class="link" href="#/students">← All coaches</a>` : 'Every coach’s students. Open a coach to see only theirs.'}</p>
      <div class="page-actions"><button class="btn" data-paste>Paste a list</button><button class="btn btn--primary" data-add>Add student</button></div></div>
    ${coach ? html`<h2 class="section-title">${coach.full_name}</h2>` : ''}
    <nav class="tabs" aria-label="Students">${[['students', 'Students'], ...(coach ? [] : [['coaches', 'By coach']]), ['report', 'Report']].map(([k, l]) => html`<a class="tab ${k === view ? 'is-active' : ''}" href="${link({ view: k === 'students' ? undefined : k })}" ${k === view ? raw('aria-current="page"') : ''}>${l}</a>`)}</nav>
    ${view === 'students' ? html`<div class="stats" data-stats></div><section class="card" data-table></section><p class="muted small">Present, Absent and % are for ${fmtMonth(data.month)}.</p>` : ''}
    ${view === 'coaches' ? html`<div class="coach-grid" data-coaches></div>` : ''}
    ${view === 'report' ? html`<section class="card"><div class="report-bar"><label class="filter"><span class="sr-only">Month</span><select data-month aria-label="Month">${monthsBack(data.month, 12).map((m) => html`<option value="${m}">${fmtMonth(m)}</option>`)}</select></label>
      <button class="btn" data-copy disabled>Copy for Google Sheets</button><button class="btn" data-xlsx>Download Excel</button></div><div data-days></div></section>` : ''}`);

  const rows = () => (coach ? data.students.filter((s) => s.employee_id === coach.id) : data.students);
  const draw = () => {
    const list = rows(); const n = counts(list);
    if (view === 'students') $('[data-stats]', el).innerHTML = String(html`
      ${stat({ label: 'Students', value: n.total, href: link({}) })}${stat({ label: 'Male', value: n.male, href: link({ gender: 'male' }) })}${stat({ label: 'Female', value: n.female, href: link({ gender: 'female' }) })}
      ${stat({ label: 'Present today', value: list.filter((s) => s.today === 'P').length, tone: 'green', href: link({ today: 'P' }) })}${stat({ label: 'Absent today', value: list.filter((s) => s.today === 'A').length, tone: 'red', href: link({ today: 'A' }) })}
      ${stat({ label: 'Not marked today', value: list.filter((s) => !s.today).length, href: link({ today: 'none' }) })}`);
    const grid = $('[data-coaches]', el);
    if (grid) grid.innerHTML = String(html`${data.coaches.map((x) => { const k = counts(data.students.filter((s) => s.employee_id === x.id)); return html`<a class="card coach-card" href="#/students?coach=${x.id}">
      ${avatar(x)}<span class="coach-card__main"><strong>${x.full_name}</strong><span class="muted">${k.male} male · ${k.female} female</span></span><span class="coach-card__n">${k.total}<small>student${k.total === 1 ? '' : 's'}</small></span></a>`; })}`);
  };
  draw();
  const table = view !== 'students' ? null : dataTable($('[data-table]', el), {
    rows: rows(), noun: 'student', searchKeys: ['full_name', 'coach_name', 'school', 'father_phone', 'mother_phone'], searchPlaceholder: 'Search name, school or mobile', initialSort: { key: 'full_name', dir: 'asc' },
    filters: [
      { key: 'skill', label: 'Level', options: [...STAGE_OPTIONS, { value: 'none', label: 'Not set' }], match: (r, v) => (r.skill || 'none') === v },
      { key: 'school', label: 'School', options: [...new Set(rows().map((s) => s.school).filter(Boolean))].sort().map((v) => ({ value: v, label: v })) },
      { key: 'gender', label: 'Gender', options: GENDERS, value: c.query.gender || '' },
      { key: 'level', label: 'Can play up to', options: [...LEVEL_OPTIONS, { value: 'none', label: 'Not set' }], match: (r, v) => (r.level || 'none') === v },
      { key: 'strength', label: 'Strength', options: STRENGTH_OPTIONS, match: (r, v) => r.strengths.includes(v) },
      { key: 'details', label: 'Details', options: [{ value: 'missing', label: 'Something missing' }, { value: 'full', label: 'Complete' }], match: (r, v) => (missing(r).length ? 'missing' : 'full') === v },
      { key: 'today', label: 'Today', value: c.query.today || '', options: [{ value: 'P', label: 'Present' }, { value: 'A', label: 'Absent' }, { value: 'none', label: 'Not marked' }], match: (r, v) => (r.today || 'none') === v },
    ],
    emptyTitle: 'No students yet', emptyText: 'Add them here, or the coach can add them in the phone app.',
    columns: [
      { key: 'full_name', label: 'Name', render: (r) => html`<button type="button" class="linkish" data-view="${r.id}">${r.full_name}</button><br><span class="muted small">${r.school || 'School not added'}</span>` },
      { key: 'gender', label: 'Gender', render: (r) => genderLabel(r.gender) },
      ...(coach ? [] : [{ key: 'coach_name', label: 'Coach', render: (r) => html`<a href="#/students?coach=${r.employee_id}">${r.coach_name}</a>` }]),
      { key: 'skill', label: 'Level', render: (r) => (r.skill || r.level ? html`${stageLabel(r)}${r.level ? html`${r.skill ? html`<br>` : ''}<span class="muted small">up to ${levelLabel(r)}</span>` : ''}` : html`<button type="button" class="linkish" data-level="${r.id}">Set</button>`) },
      { key: 'today', label: 'Today', render: (r) => mark(r.today) },
      { key: 'present', label: 'Present', className: 'num' }, { key: 'absent', label: 'Absent', className: 'num' },
      { key: 'pct', label: '%', className: 'num', render: (r) => fmtPct(r.pct) },
      { key: '_a', label: 'Actions', sortable: false, render: (r) => html`<span class="btn-row"><button class="btn btn--sm" data-edit="${r.id}">Edit</button><button class="btn btn--sm btn--ghost" data-del="${r.id}">Delete</button></span>` },
    ],
  });

  // Report: how many came and how many did not, day by day.
  const monthSel = $('[data-month]', el); const copyBtn = $('[data-copy]', el);
  const period = () => { const m = monthSel.value; const end = lastDay(m); return { scope: 'all', employee_id: coach?.id, from: `${m}-01`, to: end > data.today ? data.today : end }; };
  let report = null; let turn = 0;
  const days = view !== 'report' ? null : dataTable($('[data-days]', el), {
    rows: [], noun: 'day', initialSort: { key: 'date', dir: 'desc' }, emptyTitle: 'Nothing marked in this month',
    columns: [
      { key: 'date', label: 'Date', render: (r) => html`<span class="nowrap">${r.date.slice(8)}-${fmtMonth(r.date)}</span>` },
      ...(coach ? [] : [{ key: 'coach_name', label: 'Coach' }]),
      { key: 'present', label: 'Present', className: 'num' }, { key: 'absent', label: 'Absent', className: 'num' },
      { key: 'marked', label: 'Marked', className: 'num' },
    ],
  });
  const loadReport = async () => {
    if (!days) return;
    const t = ++turn; copyBtn.disabled = true;
    const r = await api.get(`/students/report${qs(period())}`);
    if (t !== turn) return;
    report = r; days.setRows(r.days.map((d) => ({ ...d, marked: d.present + d.absent }))); copyBtn.disabled = false;
  };
  await loadReport();
  monthSel?.addEventListener('change', () => loadReport().catch((e) => toast(e.message, 'error')));

  const onSaved = async () => { data = await api.get('/students'); table?.setRows(rows()); draw(); await loadReport(); };
  const pick = (id) => data.students.find((s) => String(s.id) === id);
  el.addEventListener('click', async (e) => {
    const b = (k) => e.target.closest(`[data-${k}]`);
    try {
      const opts = { coaches: data.coaches, coachId: coach?.id, students: data.students, onSaved };
      if (b('add')) addStudent(opts);
      if (b('paste')) pasteStudents(opts);
      if (b('view')) viewStudent({ ...opts, student: pick(b('view').dataset.view) });
      if (b('level')) editSkills({ student: pick(b('level').dataset.level), onSaved });
      if (b('edit')) editStudent({ ...opts, student: pick(b('edit').dataset.edit) });
      if (b('del')) deleteStudent({ student: pick(b('del').dataset.del), onSaved });
      if (b('copy')) await copyForSheets(report);
      if (b('xlsx')) await busy(b('xlsx'), 'Preparing…', () => downloadFile(`/students/report/export${qs(period())}`, 'students.xlsx'));
    } catch (err) { toast(err.message, 'error'); }
  });
}
