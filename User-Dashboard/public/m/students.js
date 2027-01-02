// Phone app: a coach's own students. Mark P / A for a day, edit the list, and see the month's report.
import { api, qs, downloadFile } from '/js/api.js';
import { html, $, $$, busy, toast, fmtDate, fmtMonth, fmtPct, todayOrg, emptyState } from '/js/ui.js';
import { addStudent, pasteStudents, viewStudent, missing, copyForSheets, counts, genderLabel, stageLabel, levelLabel } from '/js/students.js';

const moveDay = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const weekday = (iso) => new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));

export async function pageStudents(el, q, reload) {
  const today = todayOrg();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(q.date || '') && q.date <= today ? q.date : today;
  const { students } = await api.get(`/students/mine${qs({ date })}`);
  const n = counts(students);
  let show = 'all'; let find = '';
  el.innerHTML = String(html`
    <header class="m-head"><h1>Students</h1><button class="btn btn--primary" data-add>Add student</button></header>
    <div class="m-two"><button class="btn" type="button" data-paste>Paste a list</button><a class="btn" href="#students-report">Report</a></div>
    ${students.length ? html`
    <h2 class="m-section">Mark attendance</h2><p class="muted small">Tap P for present, A for absent. Every tap is saved. Tap a name to set level and strengths.</p>
    <section class="m-card m-daybar"><a class="btn btn--sm" href="#students?date=${moveDay(date, -1)}" aria-label="Previous day">‹</a>
      <div><strong>${date === today ? 'Today' : weekday(date)}</strong><span class="muted small">${fmtDate(date)}</span></div>
      ${date < today ? html`<a class="btn btn--sm" href="#students?date=${moveDay(date, 1)}" aria-label="Next day">›</a>` : html`<span class="btn btn--sm is-disabled" aria-hidden="true">›</span>`}</section>
    <section class="m-card m-summary m-summary--3" role="status"><div><span class="m-big text-green" data-p></span><span class="muted small">present</span></div><div><span class="m-big text-red" data-a></span><span class="muted small">absent</span></div><div><span class="m-big" data-n></span><span class="muted small">not marked</span></div></section>
    <button class="btn btn--block" data-rest type="button">Mark the rest present</button>
    <a class="btn btn--primary btn--block" href="#today" data-alldone hidden>All marked. Back to Home</a>
    <div class="m-chips" role="group" aria-label="Show">${[['all', 'All', n.total], ['male', 'Male', n.male], ['female', 'Female', n.female]].map(([k, l, c]) => html`<button type="button" class="m-chip ${k === 'all' ? 'is-active' : ''}" data-show="${k}" aria-pressed="${k === 'all'}">${l} <strong>${c}</strong></button>`)}</div>
    <label><span class="sr-only">Search by name</span><input type="search" data-find placeholder="Search by name" maxlength="80"></label>
    <ul class="m-card m-list m-students">${students.map((s) => html`<li data-id="${s.id}"><button type="button" class="linkish" data-view="${s.id}">${s.full_name}<span class="muted small">${genderLabel(s.gender)}${s.skill ? ` · ${stageLabel(s)}` : ''}${s.level ? ` · up to ${levelLabel(s)}` : ''}${s.school ? ` · ${s.school}` : ''}${missing(s).length ? ' · details missing' : ''}</span></button>
      <span class="pa" role="group" aria-label="${s.full_name}"><button type="button" data-mark="P" aria-label="Present">P</button><button type="button" data-mark="A" aria-label="Absent">A</button></span></li>`)}</ul>
    <p class="muted small center" data-none hidden>No student matches.</p>` : emptyState('Add your students to mark attendance', 'You do this once. Then every name shows here with a P (present) and an A (absent) button for each day. Have a list in Google Sheets, Excel or WhatsApp? Copy it and tap Paste a list.')}`);

  const paint = () => {
    const c = { P: 0, A: 0, none: 0 }; let seen = 0;
    for (const s of students) {
      c[s.mark || 'none'] += 1;
      const li = $(`li[data-id="${s.id}"]`, el);
      li.hidden = !((show === 'all' || s.gender === show) && s.full_name.toLowerCase().includes(find));
      if (!li.hidden) seen += 1;
      $$('[data-mark]', li).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mark === s.mark)));
    }
    $('[data-p]', el).textContent = c.P; $('[data-a]', el).textContent = c.A; $('[data-n]', el).textContent = c.none;
    $('[data-rest]', el).hidden = !c.none; $('[data-alldone]', el).hidden = !!c.none;
    const tab = $('[data-left]'); if (tab && !tab.hidden) { tab.textContent = c.none; tab.hidden = !c.none; } // checked in: the count on the tab follows $('[data-none]', el).hidden = seen > 0;
  };
  if (students.length) paint();

  // Every tap is saved at once, one after the other. If a save fails the mark goes back to what the server has.
  let queue = Promise.resolve();
  const save = (changes) => {
    const old = changes.map(({ s }) => [s, s.mark]);
    changes.forEach(({ s, status }) => { s.mark = status; }); paint();
    queue = queue.then(() => api.put('/students/marks', { date, marks: changes.map(({ s, status }) => ({ student_id: s.id, status })) }))
      .catch((err) => { old.forEach(([s, m], i) => { if (s.mark === changes[i].status) s.mark = m; }); paint(); toast(`Not saved. ${err.message}`, 'error'); });
    return queue;
  };
  // The month's count with the mark on screen, which may have been tapped just now.
  const card = (s) => ({ ...s, month: date.slice(0, 7), present: s.other_present + (s.mark === 'P'), absent: s.other_absent + (s.mark === 'A') });
  const sheet = (m) => m.el.classList.add('m-sheet');
  el.addEventListener('input', (e) => { if (e.target.matches('[data-find]')) { find = e.target.value.trim().toLowerCase(); paint(); } });
  el.addEventListener('click', async (e) => {
    const b = (k) => e.target.closest(`[data-${k}]`);
    if (b('add')) sheet(addStudent({ students, onSaved: reload }));
    if (b('paste')) sheet(pasteStudents({ students, onSaved: reload }));
    if (b('view')) { const s = students.find((x) => String(x.id) === b('view').dataset.view); sheet(viewStudent({ student: card(s), students, onSaved: reload, onPhoto: (at) => { s.photo_at = at; } })); }
    if (b('mark')) { const s = students.find((x) => String(x.id) === b('mark').closest('li').dataset.id); const v = b('mark').dataset.mark; save([{ s, status: s.mark === v ? null : v }]); }
    if (b('rest')) await busy(b('rest'), 'Saving…', () => save(students.filter((s) => !s.mark).map((s) => ({ s, status: 'P' }))));
    if (b('show')) { show = b('show').dataset.show; $$('[data-show]', el).forEach((x) => { const on = x === b('show'); x.classList.toggle('is-active', on); x.setAttribute('aria-pressed', String(on)); }); paint(); }
  });
}

export async function pageStudentReport(el, q) {
  const today = todayOrg();
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.month || '') && q.month <= today.slice(0, 7) ? q.month : today.slice(0, 7);
  const [y, mo] = month.split('-').map(Number);
  const other = (d) => new Date(Date.UTC(y, mo - 1 + d, 1)).toISOString().slice(0, 7);
  const end = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
  const period = qs({ from: `${month}-01`, to: end > today ? today : end });
  const r = await api.get(`/students/report${period}`);
  el.innerHTML = String(html`
    <header class="m-head"><h1>Report</h1><nav class="m-month" aria-label="Month"><a class="btn btn--sm" href="#students-report?month=${other(-1)}" aria-label="Previous month">‹</a><strong>${fmtMonth(month)}</strong>
      ${month < today.slice(0, 7) ? html`<a class="btn btn--sm" href="#students-report?month=${other(1)}" aria-label="Next month">›</a>` : html`<span class="btn btn--sm is-disabled" aria-hidden="true">›</span>`}</nav></header>
    <p><a href="#students">← Students</a></p>
    ${r.students.length ? html`<div class="m-actions"><button class="btn btn--primary btn--block" data-copy>Copy for Google Sheets</button><button class="btn btn--block" data-xlsx>Download Excel</button></div>` : ''}
    <h2 class="m-section">Day by day</h2>
    ${r.days.length ? html`<ul class="m-card m-list">${r.days.map((d) => html`<li><a href="#students?date=${d.date}"><strong>${fmtDate(d.date)}</strong><br><span class="muted small">${weekday(d.date)}</span></a><span class="nowrap"><strong class="text-green">${d.present} present</strong> · <strong class="text-red">${d.absent} absent</strong></span></li>`)}</ul>` : emptyState('Nothing marked in this month', 'Mark P or A on the Students page.')}
    ${r.students.length ? html`<h2 class="m-section">By student</h2><ul class="m-card m-list">${r.students.map((s) => html`<li><div><strong>${s.full_name}</strong>${s.removed ? html` <span class="tag">removed</span>` : ''}<br><span class="muted small">${s.present} present · ${s.absent} absent</span></div><strong>${fmtPct(s.pct)}</strong></li>`)}</ul>` : ''}`);
  $('[data-copy]', el)?.addEventListener('click', async () => { try { (await copyForSheets(r)).el.classList.add('m-sheet'); } catch (e) { toast(e.message, 'error'); } });
  $('[data-xlsx]', el)?.addEventListener('click', async (e) => { try { await busy(e.currentTarget, 'Preparing…', () => downloadFile(`/students/report/export${period}`, 'students.xlsx')); } catch (err) { toast(err.message, 'error'); } });
}
