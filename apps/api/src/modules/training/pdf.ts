import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  sessionParts,
  programSchema,
  wodLabels,
  wodSummary,
  formatPersianDate,
  tehranDate,
  type ProgramInput,
  type ProgramVersion,
  type StudioSettings,
} from '@zfr/shared';
import { Version } from './models.js';
import { PrivateFile, User } from '../../core/models.js';
import type { FileStorage } from '../files/routes.js';
export const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
export type PdfData = {
  snapshot: ProgramInput;
  guides?: ProgramVersion['guides'];
  number: number;
  publishedAt: Date | string;
  studentName: string;
  coachName: string;
  style?: Pick<StudioSettings, 'logo' | 'pdfTheme' | 'pdfFooter'>;
};
export async function renderProgramPdf(data: PdfData): Promise<Buffer> {
  const base =
    process.env.PDF_ASSETS_DIR ||
    resolve(
      process.cwd(),
      process.cwd().endsWith('/apps/api') ? '../web/public' : 'apps/web/public',
    );
  const [font, logo] = await Promise.all([
    readFile(resolve(base, 'fonts/estedad.ttf')),
    data.style?.logo ? null : readFile(resolve(base, 'images/logo-black.png')),
  ]);
  const e = escapeHtml,
    p = data.snapshot;
  // The URL comes from this version, never from a later edit to the exercise bank.
  const movement = (item: ProgramInput['days'][number]['items'][number]) => {
    const link = item.exerciseId && data.guides?.[item.exerciseId]?.videoUrl;
    return (
      e(item.nameSnapshot) +
      (link?.startsWith('https://')
        ? `<br><a href="${e(link)}" rel="noopener noreferrer">ویدئوی اجرا</a>`
        : '')
    );
  };
  const accent = { classic: '#ff7e39', mono: '#242424', ocean: '#00766d' }[
    data.style?.pdfTheme ?? 'classic'
  ];
  const source = data.style?.logo || 'data:image/png;base64,' + logo!.toString('base64');
  const html = `<!doctype html><html dir="rtl" lang="fa"><meta charset="utf-8"><title>${e(p.title)}</title><style>
  @font-face{font-family:Estedad;src:url(data:font/ttf;base64,${font.toString('base64')})}*{box-sizing:border-box}body{font-family:Estedad,sans-serif;color:#18202a;font-size:11px;line-height:1.75;margin:0}header{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid ${accent};padding-bottom:12px}header img{width:92px;max-height:70px;object-fit:contain}h1{font-size:25px}.wod{break-inside:avoid}.wod .note{break-after:avoid}h3{break-after:avoid;font-size:15px}h3{break-after:avoid;margin:12px 0 5px}a{color:#006557}h2{font-size:18px;break-after:avoid;margin:25px 0 10px}.meta{display:flex;justify-content:space-between;background:#f3f4f6;padding:14px;border-radius:10px}p,td{white-space:pre-wrap;overflow-wrap:anywhere}table{width:100%;border-collapse:collapse;table-layout:fixed}th{background:#18202a;color:white;text-align:right}th,td{padding:8px 6px;border-bottom:1px solid #ddd}th:first-child{width:29%}tr{break-inside:avoid}thead{display:table-header-group}.note{break-after:avoid;border-right:3px solid ${accent};padding-right:10px}.rest{padding:18px;background:#f3f4f6}footer{margin-top:22px;border-top:1px solid #ddd;padding-top:10px;color:#666}@page{size:A4;margin:16mm 13mm 19mm}</style>
  <header><img src="${e(source)}" alt="تیم ظفر"><div><b>تیم ظفر</b><br>مربی: ${e(data.coachName)}</div></header><h1>${e(p.title)}</h1><div class="meta"><span>شاگرد: ${e(data.studentName)}</span><span>نسخه ${data.number.toLocaleString('fa-IR')}</span><span>${e(formatPersianDate(p.startDate))} تا ${e(formatPersianDate(p.endDate))}</span></div><p>${e(p.goal)}</p><p>تاریخ انتشار: ${e(formatPersianDate(tehranDate(new Date(data.publishedAt))))}</p>
  ${p.days
    .map(
      (d) =>
        `<h2>${e(d.title)} ${d.date ? `· ${e(formatPersianDate(d.date))}` : ''}</h2><p class="note">${e(d.note)}</p>${
          d.isRest
            ? '<div class="rest">روز استراحت</div>'
            : `${sessionParts(d)
                .map(({ title, items, block: b }) =>
                  b
                    ? `<section class="wod"><h3>${b.title === wodLabels[b.format] ? '' : e(b.title) + ' · '}${e(wodLabels[b.format])}</h3><p class="note">${e(wodSummary(b))}<br>${e(b.note)}</p><table><thead><tr><th>حرکت</th><th>تکرار / مسافت / کالری</th><th>وزنه / مقیاس</th><th>توضیحات</th></tr></thead><tbody>${b.items.map((i) => `<tr><td>${movement(i)}</td><td>${e(i.reps)}</td><td>${e(i.weight || '—')}</td><td>${e(i.note)}</td></tr>`).join('')}</tbody></table></section>`
                    : `<section><h3>${e(title)}</h3><table><thead><tr><th>حرکت</th><th>ست × تکرار</th><th>وزنه / تمپو</th><th>استراحت</th><th>توضیحات</th></tr></thead><tbody>${items.map((i) => `<tr><td>${movement(i)}</td><td>${i.sets} × ${e(i.reps)}</td><td>${e(i.weight || '—')}<br>${e(i.tempo)}</td><td>${i.restSec} ثانیه</td><td>${e(i.note)}</td></tr>`).join('')}</tbody></table></section>`,
                )
                .join('')}`
        }`,
    )
    .join('')}
  <footer>${e(data.style?.pdfFooter || 'هر روز، یک قدم قوی‌تر')} · تیم ظفر · این فایل مربوط به نسخه ${data.number.toLocaleString('fa-IR')} است.</footer></html>`;
  const browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  });
  try {
    const page = await browser.newPage();
    await page.route('**/*', (route) => route.abort());
    await page.setContent(html, { timeout: 15000 });
    await page.evaluate('document.fonts.ready');
    return await page.pdf({
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate:
        '<div style="font-size:9px;text-align:center;width:100%;color:#888"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    });
  } finally {
    await browser.close();
  }
}
export async function generateVersionPdf(
  versionId: string,
  storage: FileStorage,
  render = renderProgramPdf,
) {
  const v = await Version.findById(versionId).select('+pdfStyle');
  if (!v) throw new Error('VERSION_NOT_FOUND');
  if (v.pdfFileId && v.pdfStatus === 'ready') return;
  const key = `pdf/${v._id}.pdf`;
  let file = await PrivateFile.findOne({ key });
  if (!file) {
    const snapshot = programSchema.parse(v.snapshot);
    const body = await render({
      snapshot,
      guides: v.guides,
      number: v.number!,
      publishedAt: v.publishedAt,
      studentName: v.studentName!,
      coachName: v.coachName!,
      style: v.pdfStyle,
    });
    const coach = await User.findOne({ role: 'coach' });
    if (!coach) throw new Error('COACH_NOT_FOUND');
    await storage.put(key, body, 'application/pdf');
    file = await PrivateFile.findOneAndUpdate(
      { key },
      {
        $setOnInsert: {
          key,
          kind: 'pdf',
          mime: 'application/pdf',
          size: body.length,
          ownerStudentId: v.studentId,
          uploadedBy: coach._id,
        },
      },
      { upsert: true, returnDocument: 'after' },
    );
  }
  await Version.updateOne(
    { _id: v._id, pdfFileId: null },
    { $set: { pdfFileId: file!._id, pdfStatus: 'ready' } },
  );
}
