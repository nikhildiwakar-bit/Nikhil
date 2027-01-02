'use strict';
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const { buildReport, REPORT_TYPES } = require('../services/reports');
const { toLocal, minToHhmm } = require('../time');
const { HttpError } = require('../validate');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const STATUS = { present: 'Present', half_day: 'Half day', absent: 'Absent', on_leave: 'On leave', on_event: 'On event duty', waiting: 'Not in yet', no_session: 'No session' };

const fmtDate = (iso) => (iso ? `${iso.slice(8, 10)}-${MONTHS[Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}` : '');
const fmtMinutes = (m) => (m ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : '0h 00m');

function formatCell(col, v, tz) {
  if (v === null || v === undefined || v === '') return '';
  switch (col.type) {
    case 'date': return fmtDate(v);
    case 'time': return minToHhmm(toLocal(Date.parse(v), tz).minutes);
    case 'minutes': return fmtMinutes(v);
    case 'pct': return `${v}%`;
    case 'status': return STATUS[v] || v;
    default: return String(v);
  }
}

module.exports = function reportRoutes(api, ctx) {
  const { can } = ctx;

  api.get('/reports', can('reports.view'), (req, res) => res.json(REPORT_TYPES));

  api.get('/reports/:type', can('reports.view'), (req, res) => {
    res.json(buildReport(ctx, req.params.type, req.query));
  });

  api.get('/reports/:type/export', can('reports.export'), async (req, res, next) => {
    try {
      const format = req.query.format;
      if (!['xlsx', 'pdf'].includes(format)) throw new HttpError(400, 'Format must be xlsx or pdf.');
      const r = buildReport(ctx, req.params.type, req.query);
      const org = ctx.org();
      const tz = org.timezone;
      const period = r.from === r.to ? fmtDate(r.from) : `${fmtDate(r.from)} to ${fmtDate(r.to)}`;
      const filename = `${r.type}-report-${r.from}${r.from === r.to ? '' : '_' + r.to}.${format}`;
      ctx.audit(req, 'export', 'report', null, null, { type: r.type, format, from: r.from, to: r.to, rows: r.rows.length });

      if (format === 'xlsx') {
        const wb = new ExcelJS.Workbook();
        wb.creator = org.name;
        const ws = wb.addWorksheet(r.title.slice(0, 31));
        ws.addRow([`${org.name} — ${r.title}`]).font = { bold: true, size: 14 };
        ws.addRow([`Period: ${period}`, '', `Generated: ${fmtDate(r.generated_for_today)} (${tz})`]);
        ws.addRow([]);
        const header = ws.addRow(r.columns.map((c) => c.label));
        header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        header.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } }; });
        for (const row of r.rows) {
          ws.addRow(r.columns.map((c) => (c.type === 'int' ? row[c.key] ?? 0
            : c.type === 'pct' ? (row[c.key] == null ? '' : row[c.key] / 100) : formatCell(c, row[c.key], tz))));
        }
        r.columns.forEach((c, i) => {
          const col = ws.getColumn(i + 1);
          col.width = Math.max(12, c.label.length + 4, c.key === 'full_name' ? 26 : 0);
          if (c.type === 'pct') col.numFmt = '0.0%';
        });
        ws.views = [{ state: 'frozen', ySplit: 4 }];
        ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: r.columns.length } };
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        await wb.xlsx.write(res);
        return res.end();
      }

      // PDF
      const doc = new PDFDocument({ size: 'A4', layout: r.columns.length > 7 ? 'landscape' : 'portrait', margin: 36 });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      doc.pipe(res);
      doc.font('Helvetica-Bold').fontSize(15).text(`${org.name} — ${r.title}`);
      doc.font('Helvetica').fontSize(9).fillColor('#555').text(`Period: ${period}    Generated: ${fmtDate(r.generated_for_today)} (${tz})    Rows: ${r.rows.length}`);
      doc.moveDown(0.8).fillColor('#000');
      const width = doc.page.width - 72;
      const colW = width / r.columns.length;
      const drawHeader = () => {
        const y = doc.y;
        doc.rect(36, y - 2, width, 16).fill('#4F46E5').fillColor('#fff').font('Helvetica-Bold').fontSize(8);
        r.columns.forEach((c, i) => doc.text(c.label, 38 + i * colW, y + 2, { width: colW - 4, lineBreak: false, ellipsis: true }));
        doc.fillColor('#000').font('Helvetica').y = y + 18;
      };
      drawHeader();
      r.rows.forEach((row, n) => {
        if (doc.y > doc.page.height - 50) { doc.addPage(); drawHeader(); }
        const y = doc.y;
        if (n % 2) doc.rect(36, y - 2, width, 14).fill('#F3F4F6').fillColor('#000');
        doc.fontSize(8);
        r.columns.forEach((c, i) => doc.text(formatCell(c, row[c.key], tz), 38 + i * colW, y, { width: colW - 4, lineBreak: false, ellipsis: true }));
        doc.y = y + 14;
      });
      if (!r.rows.length) doc.fontSize(10).text('No records for this period.', 36, doc.y + 6);
      doc.end();
    } catch (e) { next(e); }
  });
};

module.exports.formatCell = formatCell;
