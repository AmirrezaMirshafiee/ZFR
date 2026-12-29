import { Router } from 'express';
import ExcelJS from 'exceljs';
import { reportLabels, toJalaliInput } from '@zfr/shared';
import { Audit } from '../../core/models.js';
import { requireRole, limitIp, principal } from '../../core/security.js';
import { pageResult } from '../../core/list.js';
import { reportKind, reportQuery, report, dashboard } from './service.js';

export function reportsRouter() {
  const r = Router();
  r.use(requireRole('coach'));
  r.get('/dashboard', async (req, res) => {
    res.json(await dashboard(principal(req).user.id));
  });
  r.get('/export', limitIp('report-export', 12, 60000), async (req, res) => {
    const { kind, ...q } = reportQuery.extend({ kind: reportKind }).parse(req.query);
    const { items, amount } = await report(kind, q);
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet(reportLabels[kind], {
      views: [{ rightToLeft: true, state: 'frozen', ySplit: 2 }],
    });
    const financial = amount !== null;
    const title = sheet.addRow([
      'تیم ظفر · ' + reportLabels[kind],
      items.length,
      'جمع',
      financial ? 'تومان' : 'تعداد',
      amount === null ? items.length : amount / 10,
    ]);
    const header = sheet.addRow([
      'شاگرد',
      kind === 'students' ? 'تاریخ ثبت' : financial ? 'تاریخ پرداخت' : 'تاریخ شروع',
      'وضعیت',
      'شرح',
      financial ? 'مبلغ (تومان)' : '',
    ]);
    [35, 19, 23, 55, 24].forEach((width, i) => (sheet.getColumn(i + 1).width = width));
    sheet.getColumn(5).numFmt = '#,##0.0';
    for (const row of [title, header]) {
      row.height = 26;
      row.alignment = { vertical: 'middle', horizontal: 'right' };
      row.eachCell((c) => {
        c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        c.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: row === title ? 'FF18202A' : 'FF25635B' },
        };
      });
    }
    for (const item of items)
      sheet.addRow([
        item.name,
        toJalaliInput(item.date),
        item.label,
        item.detail,
        item.amount === null ? null : item.amount / 10,
      ]);
    sheet.autoFilter = 'A2:' + (financial ? 'E' : 'D') + (2 + items.length);
    const file = await book.xlsx.writeBuffer();
    await Audit.create({ actorId: principal(req).user.id, action: 'report.export', target: kind });
    res.attachment('zfr-' + kind + '.xlsx').send(Buffer.from(file));
  });
  r.get('/:kind', async (req, res) => {
    const kind = reportKind.parse(req.params.kind),
      q = reportQuery.parse(req.query);
    const { items, amount } = await report(kind, q);
    res.json({
      ...pageResult(items.slice((q.page - 1) * 30, q.page * 30), items.length, q.page),
      amount,
    });
  });
  return r;
}
