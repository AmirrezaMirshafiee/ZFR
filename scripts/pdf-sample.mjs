import { chromium } from '@playwright/test';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const font = (await readFile('apps/web/public/fonts/estedad.ttf')).toString('base64');
const logo = (await readFile('apps/web/public/images/logo-black.png')).toString('base64');
const html = `<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><title>نمونه آزمایشی PDF فارسی تیم ظفر</title>
<style>@font-face{font-family:Estedad;src:url(data:font/ttf;base64,${font}) format('truetype');font-weight:100 900}*{box-sizing:border-box}body{font-family:Estedad,Tahoma,sans-serif;color:#0d1217;margin:0;font-size:12px;line-height:1.9}header{display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid #0d1217;padding-bottom:18px}header img{width:85px;height:60px;object-fit:contain}.kicker{color:#a83f08;font-size:11px;font-weight:700}h1{font-size:32px;line-height:1.7;margin:26px 0 6px}h2{font-size:20px;margin:26px 0 12px}.lead{color:#5f616c}.meta{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:25px 0}.meta div{background:#f3f3f5;border-radius:12px;padding:12px 16px}.meta small{display:block;color:#5f616c}.label{background:#ffeadf;border:1px solid #ff7e39;border-radius:12px;padding:14px 18px;font-size:11px}table{width:100%;border-collapse:collapse;font-size:11px}th{text-align:right;background:#0d1217;color:white;padding:13px 10px}td{padding:16px 10px;border-bottom:1px solid #e3e3e8}tr{break-inside:avoid}tbody tr:nth-child(even){background:#f3f3f5}.note{margin-top:24px;padding-right:14px;border-right:4px solid #ff7e39;color:#5f616c}.footer{margin-top:45px;padding-top:14px;border-top:1px solid #e3e3e8;display:flex;justify-content:space-between;color:#5f616c;font-size:10px}.ltr{direction:ltr;unicode-bidi:isolate;display:inline-block}@page{size:A4;margin:18mm}</style>
<header><img src="data:image/png;base64,${logo}" alt="ZFR"><div><b>تیم ظفر</b><div class="kicker">نمونه فنی چاپ فارسی</div></div></header>
<h1>برنامه تمرینی نمونه</h1><p class="lead">آزمایش حروف پیوسته فارسی، ارقام، جهت متن و جدول راست‌چین</p>
<div class="meta"><div><small>شاگرد</small><b>شاگرد آزمایشی</b></div><div><small>مربی</small><b>ارسلان ظفر</b></div><div><small>تاریخ نمونه</small><b>۳ دی ۱۴۰۵</b></div><div><small>شماره نسخه</small><b>نسخه ۱ / آزمایشی</b></div></div>
<div class="label">این فایل صرفاً نمونه آزمایش صفحه‌آرایی است؛ برنامه تمرینی شخصی یا نسخه منتشرشده برای شاگرد نیست.</div>
<h2>روز اول / تمرین نمونه</h2><table><thead><tr><th>حرکت</th><th>ست</th><th>تکرار</th><th>استراحت</th><th>توضیح</th></tr></thead><tbody>
<tr><td>اسکوات با هالتر<br><span class="ltr">Barbell Squat</span></td><td>۳</td><td>۱۲</td><td>۹۰ ثانیه</td><td>ردیف نمایشی برای تست فارسی</td></tr>
<tr><td>پرس سینه با دمبل</td><td>۳</td><td>۱۰</td><td>۶۰ ثانیه</td><td>نمایش صحیح نیم‌فاصله و ارقام</td></tr>
<tr><td>زیربغل سیم‌کش</td><td>۳</td><td>۱۲</td><td>۶۰ ثانیه</td><td>ترکیب متن فارسی و <span class="ltr">PDF</span></td></tr></tbody></table>
<div class="note"><b>بررسی متن فارسی</b><p>پیوستگی حروف در «برنامه‌ریزی»، «می‌توانید» و «آماده‌سازی»؛ ارقام ۱۲۳۴۵۶۷۸۹۰؛ نمایش تاریخ <span class="ltr">۱۴۰۵/۱۰/۰۳</span> و عبارت <span class="ltr">ZFR - Version 1</span>.</p></div>
<footer class="footer"><span>هر روز، یک قدم قوی‌تر</span><span>نسخه آزمایشی • صفحه ۱ از ۱</span></footer></html>`;
await mkdir('output/pdf', { recursive: true });
await mkdir('tmp/pdfs', { recursive: true });
await writeFile('tmp/pdfs/persian-sample.html', html);
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
try {
  const page = await browser.newPage();
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({
    path: 'output/pdf/persian-sample.pdf',
    format: 'A4',
    printBackground: true,
    preferCSSPageSize: true,
  });
} finally {
  await browser.close();
}
console.info(resolve('output/pdf/persian-sample.pdf'));
