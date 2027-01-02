'use strict';
// Pay. pay.manage (Super Admin only, never grantable) sees and sets everything. A coach has only /pay/mine:
// it takes the coach from the session and accepts no coach id, so there is no way to ask for someone else's.
const { showDate } = require('../services/eventplan');
const { tell } = require('../services/notices');
const ExcelJS = require('exceljs');
const { tx, nowIso } = require('../db');
const { validate, HttpError } = require('../validate');
const { toLocal, minToHhmm, addDays } = require('../time');
const { monthPay, isLocked, monthName, assertOpen } = require('../services/locks');

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = (d) => `${d.slice(8)}-${MON[Number(d.slice(5, 7)) - 1]}-${d.slice(0, 4)}`;
const KIND = { regular: 'Regular', external: 'External', extra: 'Extra session' };
const STATUS = { present: 'Present', half_day: 'Half day', absent: 'Too short' };
const { markRead } = require('../services/news');

module.exports = function payRoutes(api, ctx) {
  const { db, can } = ctx;
  const manage = can('pay.manage'); const own = can('pay.own');
  const today = () => toLocal(ctx.now(), ctx.tz()).date;
  const monthOf = (req) => {
    const m = req.query.month === undefined ? today().slice(0, 7) : String(req.query.month);
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(m)) throw new HttpError(400, 'Choose a month.');
    if (m > today().slice(0, 7)) throw new HttpError(400, 'This month has not started yet.');
    return m;
  };
  const me = (req) => { if (!req.user.employee_id) throw new HttpError(409, 'Your account is not linked to a coach record.'); return req.user.employee_id; };
  const coach = (id) => { const e = db.prepare('SELECT id, full_name, joining_date FROM employees WHERE id = ?').get(Number(id)); if (!e) throw new HttpError(404, 'Coach not found.'); return e; };

  async function sendExcel(req, res, month, people, name) {
    const org = ctx.org(); const tz = ctx.tz(); const wb = new ExcelJS.Workbook(); wb.creator = org.name;
    const title = `${org.name} · Pay · ${people.length === 1 ? `${people[0].full_name} · ` : ''}${MON[Number(month.slice(5)) - 1]}-${month.slice(0, 4)}`;
    const time = (iso) => (iso ? minToHhmm(toLocal(Date.parse(iso), tz).minutes) : '');
    const sheet = (label, header, rows, widths, money, hours) => {
      const ws = wb.addWorksheet(label, { views: [{ state: 'frozen', ySplit: 2, xSplit: 1 }] });
      ws.addRow([title]).font = { bold: true };
      const h = ws.addRow(header); h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      h.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2F4C97' } }; });
      rows.forEach((r) => ws.addRow(r));
      header.forEach((_, i) => { ws.getColumn(i + 1).width = widths[i] || 14; });
      money.forEach((i) => { ws.getColumn(i).numFmt = '#,##0.00'; }); hours.forEach((i) => { ws.getColumn(i).numFmt = '0.00'; });
      return ws;
    };
    const rs = (p) => (p == null ? '' : p / 100); const h = (m) => Math.round((m / 60) * 100) / 100;
    const sum = (k) => people.reduce((n, p) => n + p[k], 0);
    const total = ['Total', '', h(sum('regular_minutes')), h(sum('external_minutes')), h(sum('extra_minutes')), h(sum('minutes')), rs(sum('amount_paise'))];
    const s = sheet('Pay', ['Coach', 'Rate per hour (₹)', 'Regular hours', 'External hours', 'Extra hours', 'Total hours', 'Pay (₹)'],
      [...people.map((p) => [p.full_name, rs(p.rate_paise), h(p.regular_minutes), h(p.external_minutes), h(p.extra_minutes), h(p.minutes), rs(p.amount_paise)]), ...(people.length > 1 ? [total] : [])], [26, 18], [2, 7], [3, 4, 5, 6]);
    if (people.length > 1) s.lastRow.font = { bold: true };
    sheet('Day by day', ['Coach', 'Date', 'Type', 'Place', 'Session', 'Check-in', 'Check-out', 'Status', 'Minutes', 'Rate per hour (₹)', 'Pay (₹)'],
      people.flatMap((p) => p.lines.map((l) => [p.full_name, fmtDate(l.date), KIND[l.kind], l.place, l.planned || '', time(l.check_in_at), l.open ? 'Not checked out' : time(l.check_out_at), l.open ? '' : STATUS[l.status], l.minutes, rs(l.rate_paise), rs(l.amount_paise)])),
      [26, 14, 14, 34, 22, 9, 16, 12, 10, 18], [10, 11], []);
    const buf = await wb.xlsx.writeBuffer();
    ctx.audit(req, 'export', 'pay', people.length === 1 ? people[0].employee_id : null, null, { month, coaches: people.length });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${name}-${month}.xlsx"`);
    res.send(Buffer.from(buf));
  }

  // ---------- A coach's own pay ----------
  api.get('/pay/mine', own, (req, res) => { const month = monthOf(req); const p = monthPay(ctx, { month, employeeId: me(req) }); if (p.locked_at) markRead(ctx, me(req), 'lock', [month]); res.json({ month, locked_at: p.locked_at, ...p.coaches[0] }); });
  api.get('/pay/mine/export', own, async (req, res, next) => {
    try { const month = monthOf(req); await sendExcel(req, res, month, monthPay(ctx, { month, employeeId: me(req) }).coaches, 'my-pay'); } catch (e) { next(e); }
  });

  // ---------- Super Admin ----------
  api.get('/pay', manage, (req, res) => { const month = monthOf(req); res.json({ month, today: today(), ...monthPay(ctx, { month }) }); });
  api.get('/pay/export', manage, async (req, res, next) => {
    try {
      const month = monthOf(req); const id = req.query.employee_id ? coach(req.query.employee_id).id : null;
      await sendExcel(req, res, month, monthPay(ctx, { month, employeeId: id }).coaches, 'pay');
    } catch (e) { next(e); }
  });

  // A rate counts from its date until the next one starts, so past months keep the rate they had.
  api.put('/pay/:id/rate', manage, (req, res) => {
    const e = coach(req.params.id);
    const v = validate({ ...req.body, rate: req.body?.rate == null ? null : String(req.body.rate) }, {
      rate: { type: 'string', required: true, max: 9, pattern: /^\d{1,6}(\.\d{1,2})?$/, patternMessage: 'Rate must be an amount in rupees, e.g. 300.', label: 'Rate per hour' },
      valid_from: { type: 'date', required: true, label: 'From date' },
    });
    const paise = Math.round(Number(v.rate) * 100);
    if (paise < 100 || paise > 10000000) throw new HttpError(400, 'Please fix the highlighted fields.', { rate: 'Rate must be between ₹1 and ₹1,00,000 per hour.' });
    if (v.valid_from < '2020-01-01' || v.valid_from > addDays(today(), 366)) throw new HttpError(400, 'Please fix the highlighted fields.', { valid_from: 'Choose a date from 2020 up to one year ahead.' });
    if (isLocked(db, v.valid_from)) throw new HttpError(400, 'Please fix the highlighted fields.', { valid_from: `${monthName(v.valid_from.slice(0, 7))} is locked. Choose a date after it, or unlock the month first.` });
    tx(db, () => {
      const before = db.prepare('SELECT rate_paise, valid_from FROM pay_rates WHERE employee_id = ? AND valid_from = ?').get(e.id, v.valid_from) || null;
      db.prepare(`INSERT INTO pay_rates (employee_id, valid_from, rate_paise, set_by, set_at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (employee_id, valid_from) DO UPDATE SET rate_paise = excluded.rate_paise, set_by = excluded.set_by, set_at = excluded.set_at`).run(e.id, v.valid_from, paise, req.user.id, nowIso());
      ctx.audit(req, 'set_rate', 'pay', e.id, before, { coach: e.full_name, rate_paise: paise, valid_from: v.valid_from });
    });
    res.json({ ok: true });
  });
  api.delete('/pay/:id/rate/:from', manage, (req, res) => {
    const e = coach(req.params.id);
    tx(db, () => {
      const before = db.prepare('SELECT rate_paise, valid_from FROM pay_rates WHERE employee_id = ? AND valid_from = ?').get(e.id, req.params.from);
      if (!before) throw new HttpError(404, 'This rate was not found.');
      assertOpen(db, before.valid_from);
      db.prepare('DELETE FROM pay_rates WHERE employee_id = ? AND valid_from = ?').run(e.id, req.params.from);
      ctx.audit(req, 'delete_rate', 'pay', e.id, { coach: e.full_name, ...before }, null);
      tell(ctx, req, e.id, { title: 'A pay rate was deleted', body: `₹${before.rate_paise / 100} per hour, from ${showDate(before.valid_from)}.` });
    });
    res.json({ ok: true });
  });
};
