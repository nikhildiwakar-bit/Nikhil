'use strict';
// Coach reports and salary processing. Everything here shows pay, so it needs pay.manage (Super Admin only, never grantable).
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const { tx } = require('../db');
const { validate, HttpError } = require('../validate');
const { toLocal, minToHhmm } = require('../time');
const { periodOf, build, observers, monthLabel } = require('../services/coachreport');

const day = (d) => (d ? `${d.slice(8, 10)}-${monthLabel(d.slice(0, 7))}` : '');
const hours = (m) => Math.round(((m || 0) / 60) * 100) / 100;
const rs = (p) => (p == null ? '' : p / 100);
const SALARY = { processed: 'Processed', pending: 'Pending', running: 'Month running', norate: 'No rate set', none: 'No pay' };
const RESULT = { held: 'Took place', cancelled: 'Did not take place', upcoming: 'Upcoming', unsaid: 'Not confirmed' };
const STATUS = { present: 'Present', half_day: 'Half day', absent: 'Absent', on_leave: 'On leave', on_event: 'At an event' };
const KIND = { regular: 'Regular', external: 'External', extra: 'Extra session' };

// Tables used by both files. type: text, int, dec, money.
const T = (title, cols, rows) => ({ title, cols, rows });
function teamTables(list) {
  return [T('All coaches', [['Coach', 'text', 3], ['Sessions', 'int'], ['Hours', 'dec'], ['Days present', 'int'], ['Days absent', 'int'], ['Children trained', 'int'], ['Children a day', 'dec'], ['Hosted', 'int'], ['In charge', 'int'], ['Observed', 'int', 1.1], ['Pay (Rs)', 'money', 1.4], ['Average pay a month (Rs)', 'money', 1.4], ['Pay a session (Rs)', 'money', 1.2], ['Salary', 'text', 1.6]],
    list.map((c) => [c.full_name, c.sessions, hours(c.minutes), c.came, c.absent, c.children, c.children_per_day ?? '', c.hosted, c.in_charge, c.observed, rs(c.amount_paise), rs(c.average.amount_paise), rs(c.session_paise), c.pending ? `Pending (${c.pending})` : SALARY[c.salary]])),
  T('Salary by month', [['Coach', 'text', 3], ['Month', 'text', 1.3], ['Sessions', 'int'], ['Hours', 'dec'], ['Pay (Rs)', 'money', 1.4], ['Salary', 'text', 1.5], ['Processed on', 'text', 1.6], ['Processed by', 'text', 2]], list.flatMap((c) => c.months.map((m) => [c.full_name, ...monthRow(m)])))];
}
const monthRow = (m) => [monthLabel(m.month), m.sessions, hours(m.minutes), rs(m.amount_paise), SALARY[m.state], day(m.processed_at?.slice(0, 10)), m.processed_by || ''];
function coachTables(c, tz) {
  const time = (iso) => (iso ? minToHhmm(toLocal(Date.parse(iso), tz).minutes) : ''); const a = c.average;
  return [T('Summary', [['', 'text', 3], ['In this period', 'text', 2], [`Average a month (${a.months} month${a.months === 1 ? '' : 's'})`, 'text', 2]], [
    ['Pay', `Rs ${rs(c.amount_paise).toLocaleString('en-IN')}`, a.amount_paise == null ? '' : `Rs ${rs(a.amount_paise).toLocaleString('en-IN')}`], ['Average pay for one session', c.session_paise == null ? '' : `Rs ${rs(c.session_paise).toLocaleString('en-IN')}`, ''], ['Rate per hour now', c.rate_paise == null ? 'Not set' : `Rs ${rs(c.rate_paise)}`, ''],
    ['Sessions', c.sessions, a.sessions ?? ''], ['Hours coached', hours(c.minutes), hours(a.minutes)], ['Days present', c.came, a.came ?? ''], ['Days absent', c.absent, a.absent ?? ''], ['Days at events', c.on_event, ''], ['Attendance', c.attendance_pct == null ? '' : `${c.attendance_pct}%`, ''],
    ['Different children trained', c.children, ''], ['Children present on a day', c.children_per_day ?? '', ''], ['Tournaments and camps hosted', c.hosted, ''], ['In charge of', c.in_charge, ''], ['Confirmed as held', c.held, ''], ['Travelled to', c.travelled, ''], ['Observations received', c.observed, ''], ['Salary months processed', c.processed, ''], ['Salary months pending', c.pending, '']]),
  T('Month by month', [['Month', 'text', 1.3], ['Sessions', 'int'], ['Hours', 'dec'], ['Pay (Rs)', 'money', 1.4], ['Salary', 'text', 1.5], ['Processed on', 'text', 1.5], ['Processed by', 'text', 2], ['Days present', 'int'], ['Days absent', 'int']], c.months.map((m) => [...monthRow(m), m.came, m.absent])),
  T('Days', [['Date', 'text', 1.4], ['Status', 'text', 1.4], ['Place', 'text', 3], ['Check-in', 'text', 1.2], ['Check-out', 'text', 1.3], ['Children present', 'int', 1.3]], c.days.map((d) => [day(d.date), STATUS[d.status] || d.status, d.place, time(d.check_in_at), time(d.check_out_at), d.children.length])),
  T('Places', [['Place', 'text', 3], ['Sessions', 'int'], ['Days', 'int'], ['Children present on those days', 'int', 1.6]], c.places.map((p) => [p.place, p.sessions, p.days, p.children])),
  T('Tournaments', [['Event', 'text', 3], ['From', 'text', 1.4], ['To', 'text', 1.4], ['Hosted by us', 'text', 1.2], ['In charge', 'text', 2.2], ['Result', 'text', 1.8]], c.events.map((e) => [e.name, day(e.start_date), day(e.end_date), e.hosted ? 'Yes' : 'No', e.lead_name || '', RESULT[e.state]])),
  T('Observations', [['Date', 'text'], ['Ground', 'text', 2], ['Observer', 'text', 2]], c.observations.map((o) => [day(o.obs_date), o.place, o.observer_name || 'Removed user'])),
  T('Responsibilities', [['Responsibility', 'text', 3], ['Event', 'text', 2], ['Due', 'text', 1.3], ['Status', 'text', 1.6]], c.duties.map((d) => [d.title, d.event_name || '', day(d.due_date), d.done_at ? `Done ${day(d.done_at.slice(0, 10))}` : 'Open'])),
  T('Sessions', [['Date', 'text', 1.4], ['Type', 'text', 1.2], ['Place', 'text', 3], ['Check-in', 'text', 1.2], ['Check-out', 'text', 1.4], ['Minutes', 'int'], ['Pay (Rs)', 'money', 1.2]], c.lines.map((l) => [day(l.date), KIND[l.kind], l.place, time(l.check_in_at), l.open ? 'Not checked out' : time(l.check_out_at), l.minutes, rs(l.amount_paise)]))];
}

async function excel(title, tables, creator) {
  const wb = new ExcelJS.Workbook(); wb.creator = creator;
  for (const t of tables) {
    const ws = wb.addWorksheet(t.title, { views: [{ state: 'frozen', ySplit: 2 }] }); ws.addRow([title]).font = { bold: true };
    const h = ws.addRow(t.cols.map((c) => c[0])); h.font = { bold: true, color: { argb: 'FFFFFFFF' } }; h.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2F4C97' } }; });
    t.rows.forEach((r) => ws.addRow(r));
    t.cols.forEach(([label, type, w = 1], i) => { const col = ws.getColumn(i + 1); col.width = Math.max(12, Math.min(34, label.length + 3), w * 10); if (type === 'money') col.numFmt = '#,##0.00'; });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function pdf(title, sub, tables, landscape) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: landscape ? 'landscape' : 'portrait', margin: 36, bufferPages: true }); const chunks = [];
    doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    const text = (v) => String(v ?? '').replace(/₹/g, 'Rs ').replace(/[‘’]/g, "'").replace(/[^\x20-\xff]/g, '?'); // what the built-in font can print
    const width = doc.page.width - 72; const bottom = () => doc.page.height - 48;
    doc.font('Helvetica-Bold').fontSize(16).fillColor('#1b2340').text(text(title)); doc.font('Helvetica').fontSize(9).fillColor('#555').text(text(sub)); doc.y += 10;
    for (const t of tables) {
      const total = t.cols.reduce((n, c) => n + (c[2] || 1), 0); const w = t.cols.map((c) => ((c[2] || 1) / total) * width); const x = w.map((_, i) => 36 + w.slice(0, i).reduce((a, b) => a + b, 0)); const right = (c) => ['int', 'dec', 'money'].includes(c[1]);
      const cells = (row, bold) => { doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8); return Math.max(...row.map((v, i) => doc.heightOfString(text(v) || ' ', { width: w[i] - 8 }))); };
      const line = (row, h, y) => row.forEach((v, i) => doc.text(text(v), x[i] + 4, y + 4, { width: w[i] - 8, align: right(t.cols[i]) ? 'right' : 'left' }));
      const head = () => { const h = cells(t.cols.map((c) => c[0]), true) + 8; const y = doc.y; doc.rect(36, y, width, h).fill('#2F4C97'); doc.fillColor('#fff'); line(t.cols.map((c) => c[0]), h, y); doc.fillColor('#111').y = y + h; };
      if (doc.y + 70 > bottom()) doc.addPage();
      doc.font('Helvetica-Bold').fontSize(11).fillColor('#1b2340').text(t.title, 36, doc.y); doc.y += 4;
      if (!t.rows.length) { doc.font('Helvetica').fontSize(9).fillColor('#555').text('Nothing in this period.', 36, doc.y); doc.y += 12; continue; }
      head();
      for (const r of t.rows) {
        const row = r.map((v, i) => (t.cols[i][1] === 'money' && v !== '' ? Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 }) : v)); const h = cells(row) + 8;
        if (doc.y + h > bottom()) { doc.addPage(); head(); }
        doc.font('Helvetica').fontSize(8).fillColor('#111'); const y = doc.y; line(row, h, y); doc.moveTo(36, y + h).lineTo(36 + width, y + h).lineWidth(0.5).strokeColor('#d5d9e6').stroke(); doc.y = y + h;
      }
      doc.y += 14;
    }
    const n = doc.bufferedPageRange().count;
    for (let i = 0; i < n; i += 1) { doc.switchToPage(i); doc.page.margins.bottom = 0; doc.font('Helvetica').fontSize(8).fillColor('#777').text(`Page ${i + 1} of ${n}`, 36, doc.page.height - 28, { width, align: 'right', lineBreak: false }); }
    doc.end();
  });
}

module.exports = function coachReportRoutes(api, ctx) {
  const { db, can } = ctx; const manage = can('pay.manage');
  const coachId = (req) => { const e = db.prepare('SELECT id FROM employees WHERE id = ?').get(Number(req.params.id) || 0); if (!e) throw new HttpError(404, 'Coach not found.'); return e.id; };
  const about = (p) => ({ period: p.value, label: p.label, options: p.options, start: p.start, from: p.from, to: p.to, now: p.now });

  api.get('/coach-reports', manage, (req, res) => {
    const p = periodOf(ctx, req.query.period);
    const list = build(ctx, p); const past = [...new Map(list.flatMap((c) => c.events).filter((e) => e.hosted && ['held', 'unsaid'].includes(e.state)).map((e) => [e.id, e])).values()];
    res.json({ ...about(p), events: { hosted: past.length, unsaid: past.filter((e) => e.state === 'unsaid').length }, observers: observers(ctx, p), coaches: list.map(({ lines, days, events, observations, duties, places, ...c }) => c) });
  });
  api.get('/coach-reports/:id(\\d+)', manage, (req, res) => { const p = periodOf(ctx, req.query.period); res.json({ ...about(p), coach: build(ctx, p, coachId(req))[0] }); });

  async function send(req, res, next) {
    try {
      const format = req.query.format; if (!['xlsx', 'pdf', 'rows'].includes(format)) throw new HttpError(400, 'Format must be xlsx, pdf or rows.');
      const p = periodOf(ctx, req.query.period); const id = req.params.id ? coachId(req) : null; const list = build(ctx, p, id); const org = ctx.org();
      const title = `${org.name} - ${id ? list[0].full_name : 'Coach report'} - ${p.label}`; const tables = id ? coachTables(list[0], org.timezone) : teamTables(list); if (!id) tables.push(T('Observations written', [['Name', 'text', 3], ['Observations', 'int']], observers(ctx, p).map((o) => [o.name, o.count])));
      const sub = `${day(p.from > p.start ? p.from : p.start)} to ${day(p.to < p.today ? p.to : p.today)}. Made on ${day(p.today)}.`;
      if (format === 'rows') { ctx.audit(req, 'export', 'pay', id, null, { report: id ? 'coach' : 'all coaches', period: p.value, format: 'copy' }); return res.json({ title, tables: tables.map((t) => ({ title: t.title, cols: t.cols.map((c) => c[0]), rows: t.rows })) }); }
      const buf = format === 'xlsx' ? await excel(title, tables, org.name) : await pdf(title, sub, tables, !id);
      ctx.audit(req, 'export', 'pay', id, null, { report: id ? 'coach' : 'all coaches', period: p.value, format });
      const name = `${id ? list[0].full_name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() : 'coaches'}-${p.value}.${format}`;
      res.setHeader('Content-Type', format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('Content-Disposition', `attachment; filename="${name}"`); res.send(buf);
    } catch (e) { next(e); }
  }
  api.get('/coach-reports/export', manage, send); api.get('/coach-reports/:id(\\d+)/export', manage, send);

  // ---------- Salary processed or pending ----------
  const MONTH = { month: { type: 'string', required: true, pattern: /^20\d{2}-(0[1-9]|1[0-2])$/, patternMessage: 'Choose a month.', label: 'Month' } };
  api.post('/pay/:id(\\d+)/processed', manage, (req, res) => {
    const id = coachId(req); const { month } = validate(req.body, MONTH); const c = build(ctx, periodOf(ctx, month), id)[0]; const m = c.months[0];
    if (m?.state === 'processed') throw new HttpError(409, 'This salary is already marked as processed.');
    if (m?.state === 'running') throw new HttpError(409, 'This month is not over. Process the salary after it ends, or lock the month first.');
    if (m?.state === 'norate') throw new HttpError(409, 'Set the hourly rate first, under Pay.');
    if (!m || m.state === 'none') throw new HttpError(409, 'There is no pay in this month.');
    tx(db, () => {
      db.prepare('INSERT INTO pay_processed (employee_id, month, amount_paise, processed_by, processed_at) VALUES (?, ?, ?, ?, ?)').run(id, month, m.amount_paise, req.user.id, new Date(ctx.now()).toISOString());
      ctx.audit(req, 'salary_processed', 'pay', id, null, { coach: c.full_name, month, amount_paise: m.amount_paise });
    });
    res.status(201).json({ ok: true, amount_paise: m.amount_paise });
  });
  api.delete('/pay/:id(\\d+)/processed/:month', manage, (req, res) => {
    const id = coachId(req); const r = db.prepare('SELECT * FROM pay_processed WHERE employee_id = ? AND month = ?').get(id, req.params.month);
    if (!r) throw new HttpError(404, 'This salary is not marked as processed.');
    tx(db, () => { db.prepare('DELETE FROM pay_processed WHERE employee_id = ? AND month = ?').run(id, r.month); ctx.audit(req, 'salary_pending', 'pay', id, { month: r.month, amount_paise: r.amount_paise }, null); });
    res.json({ ok: true });
  });
};
