import { checkFreeze } from './freeze';
import { checkProgress } from './progress';
import { test, expect, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

async function signIn(page: Page, mobile: string, role: 'coach' | 'student') {
  await page.goto('/login');
  await page.getByLabel('شماره موبایل').fill(mobile);
  await page.getByLabel('رمز عبور', { exact: true }).fill('E2e-test-password-42');
  await page.getByRole('button', { name: 'ورود به حساب' }).click();
  await expect(page).toHaveURL(new RegExp('/' + role + '$'));
}

test('coach assigns a staged session and only the intended member can open its guides', async ({
  page,
  browser,
  baseURL,
}, info) => {
  test.setTimeout(300000);
  const mobile = info.project.name === 'mobile';
  const student = mobile ? '09120000014' : '09120000013';
  const title = 'جلسه کامل ' + info.project.name;
  await mkdir('output/previews', { recursive: true });
  await signIn(page, '09120000001', 'coach');
  await page.goto('/coach/exercises');
  const filter = page.getByRole('search', { name: 'فیلتر حرکات' });
  await filter.getByLabel('بخش تمرین').selectOption('main');
  await filter.getByLabel('وسیله', { exact: true }).fill('دمبل');
  await filter.getByLabel('عضله هدف', { exact: true }).fill('سینه');
  await filter.getByRole('button', { name: 'اعمال فیلتر' }).click();
  await expect(
    page.getByRole('link', { name: 'ویدئوی پرس سینه دمبل', exact: true }),
  ).toHaveAttribute('href', 'https://weighttraining.guide/exercises/dumbbell-bench-press/');
  await expect(page.getByRole('heading', { name: 'پرس سینه هالتر', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({
    path: 'output/previews/bank-' + info.project.name + '.png',
    scale: 'css',
  });
  await page.goto('/coach/programs');
  await page.getByRole('button', { name: 'برنامه تازه', exact: true }).click();
  await page.getByLabel('عنوان برنامه', { exact: true }).fill(title);
  await page.getByLabel('شاگرد', { exact: true }).selectOption({
    label: (mobile ? 'شاگرد مرحله موبایل' : 'شاگرد مرحله دسکتاپ') + ' — ' + student,
  });
  await page.getByRole('button', { name: 'ساخت پیش‌نویس' }).click();
  await expect(page).toHaveURL(/\/coach\/programs\/[a-f0-9]+$/);
  const picker = page.locator('#exercise-picker');
  await picker.getByRole('button', { name: 'بعد', exact: true }).click();
  await expect(picker.locator('.pagination')).toContainText('صفحه ۲');
  const names = ['راه رفتن درجا', 'پرس سینه دمبل', 'کشش پروانه داخل ران'];
  const stages = ['گرم‌کردن', 'تمرین اصلی', 'سردکردن'];
  for (const [index, stage] of stages.entries()) {
    await page.getByRole('button', { name: 'افزودن حرکت به ' + stage, exact: true }).click();
    await picker.getByLabel('جست‌وجو در بانک').fill(names[index]!);
    await picker
      .locator('.exercise-choice')
      .filter({ has: page.getByText(names[index]!, { exact: true }) })
      .click();
    await expect(page.locator('.day-stage').nth(index).locator('.training-item')).toHaveCount(1);
  }
  await page.getByRole('button', { name: 'افزودن بخش WOD', exact: true }).click();
  const wod = page.locator('.wod-editor');
  await wod.getByLabel('جست‌وجوی حرکت WOD').fill('برپی');
  await wod.getByLabel('حرکت WOD', { exact: true }).selectOption({ label: 'برپی' });
  await wod.getByRole('button', { name: 'افزودن حرکت به WOD', exact: true }).click();
  await expect(page.getByRole('button', { name: 'آماده انتشار', exact: true })).toBeEnabled();
  await page.reload();
  await expect(page.locator('.training-item')).toHaveCount(3);
  await page.getByRole('button', { name: 'پیش‌نمایش', exact: true }).click();
  await expect(page.locator('.preview-day h4')).toHaveText([
    stages[0]!,
    stages[1]!,
    /AMRAP/,
    stages[2]!,
  ]);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'آماده انتشار', exact: true }).click();
  const publication = page.waitForResponse((r) => r.url().endsWith('/publish') && r.ok());
  await page.getByRole('button', { name: 'انتشار نسخه', exact: true }).click();
  const { version } = await (await publication).json();
  const options = { baseURL, viewport: page.viewportSize()! };
  const member = await browser.newPage(options);
  const other = await browser.newPage(options);
  try {
    await signIn(member, student, 'student');
    await member.goto('/student/programs/' + version.id);
    await expect(member.locator('.session-body h3')).toHaveText([
      stages[0]!,
      stages[1]!,
      'AMRAP',
      stages[2]!,
    ]);
    await expect(member.locator('.exercise-step strong')).toHaveText([
      names[0]!,
      names[1]!,
      'برپی',
      names[2]!,
    ]);
    expect(await member.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await member.screenshot({
      path: 'output/previews/stages-' + info.project.name + '.png',
      scale: 'css',
      fullPage: true,
    });
    for (const [i, publisher] of [
      'www.physitrack.com',
      'weighttraining.guide',
      'www.crossfit.com',
      'www.physitrack.com',
    ].entries()) {
      await member.locator('.exercise-step').nth(i).click();
      const dialog = member.getByRole('dialog');
      const href = await dialog.getByRole('link', { name: 'ویدئوی حرکت' }).getAttribute('href');
      expect(new URL(href!).hostname).toBe(publisher);
      await expect(dialog.getByText('اشتباهات رایج')).toBeVisible();
      await member.keyboard.press('Escape');
    }
    await member.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await member.getByRole('button', { name: 'ذخیره آفلاین' }).click();
    await expect(member.getByRole('button', { name: 'حذف نسخه آفلاین' })).toBeVisible();
    const saved = await member.evaluate(() =>
      JSON.parse(localStorage.getItem('zfr-workout-v1')!).days[0].lines.join(' '),
    );
    expect(saved).toMatch(
      /گرم‌کردن.*راه رفتن درجا.*تمرین اصلی.*پرس سینه دمبل.*AMRAP.*برپی.*سردکردن.*کشش پروانه داخل ران/,
    );
    expect(saved).not.toContain('https://');
    await signIn(other, '09120000015', 'student');
    expect((await other.request.get('/api/v1/me/versions/' + version.id)).status()).toBe(404);
    const published = async () =>
      (await member.request.get('/api/v1/me/versions/' + version.id)).json();
    await expect.poll(async () => (await published()).pdfStatus, { timeout: 45000 }).toBe('ready');
    const file = '/api/v1/files/' + (await published()).pdfFileId + '/content';
    const pdf = await member.request.get(file);
    expect(pdf.status()).toBe(200);
    expect((await pdf.body()).subarray(0, 4).toString()).toBe('%PDF');
    expect((await other.request.get(file)).status()).toBe(404);
    expect((await (await other.request.get('/api/v1/me/programs')).json()).total).toBe(0);
    expect((await other.request.get('/api/v1/exercises')).status()).toBe(403);
    await member.getByRole('button', { name: 'شروع تمرین', exact: true }).click();
    const run = member.locator('.run');
    await expect(run.getByRole('button', { name: 'پایان تمرین', exact: true })).toBeDisabled();
    const first = run.locator('.run-set').first();
    await first.getByLabel('ثانیه').fill('۱۲');
    await first.getByLabel('وزنه (کیلو)').fill('۲۲٫۵');
    await first.getByRole('button').click();
    await run
      .getByRole('button', { name: /استراحت .* ثانیه/ })
      .first()
      .click();
    await expect(run.locator('.run-timer')).toContainText('استراحت');
    await run.getByRole('button', { name: 'توقف موقت' }).click();
    await expect(run.getByRole('button', { name: 'ادامه تمرین' })).toBeVisible();
    await member.reload();
    await expect(first.getByLabel('ثانیه')).toHaveValue('12');
    await expect(first.getByLabel('وزنه (کیلو)')).toHaveValue('22.5');
    await expect(first.getByRole('button')).toBeDisabled();
    await run.getByRole('button', { name: 'ادامه تمرین' }).click();
    await run.getByRole('button', { name: 'بستن تایمر' }).click();
    await run.getByRole('button', { name: 'شروع تایمر WOD' }).click();
    await expect(run.locator('.run-timer')).toContainText('زمان باقی‌مانده');
    await run.getByRole('button', { name: 'ثبت زمان' }).click();
    await run.getByLabel('نوع اجرا').selectOption('scaled');
    await run.getByLabel('راند کامل').fill('۴');
    await run.getByLabel('تکرار اضافه').fill('۹');
    await run.getByLabel('سختی تمرین از ۱۰').selectOption('7');
    await run.getByLabel('یادداشت برای مربی').fill('تمرین بدون درد انجام شد');
    await expect(run.locator('.run-head')).toContainText('ذخیره شد');
    expect(await member.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await member.screenshot({
      path: 'output/previews/run-' + info.project.name + '.png',
      scale: 'css',
      fullPage: true,
    });
    await run.getByRole('button', { name: 'پایان تمرین', exact: true }).click();
    await member.getByRole('button', { name: 'ثبت و ارسال گزارش' }).click();
    await expect(member.locator('.run-report')).toContainText('تمرین بدون درد انجام شد');
    await page.goto('/coach/notifications');
    await page.getByRole('link', { name: 'مشاهده گزارش تمرین' }).first().click();
    const report = page.locator('#workout-history .run-report').first();
    await report.locator('summary').click();
    await expect(report).toContainText('تمرین بدون درد انجام شد');
    await expect(report).toContainText('۲۲٫۵ کیلو');
    await expect(report).toContainText('۱۲ ثانیه');
    await expect(report).toContainText('Scaled');
    await expect(report).toContainText('۴ راند');
    await member.getByRole('button', { name: 'شروع تمرین', exact: true }).click();
    await expect(run.locator('.run-prior').first()).toContainText('۲۲٫۵ کیلو');
    await run.getByRole('button', { name: 'توقف موقت' }).click();
    await expect(run.getByRole('button', { name: 'ادامه تمرین' })).toBeVisible();
    await member.goto('/student');
    await member.locator('.run-resume').click();
    await expect(run.getByRole('button', { name: 'ادامه تمرین' })).toBeVisible();
    await member.goto('/student/account');
    await expect(member.locator('#workout-history .run-report')).toHaveCount(1);
    expect((await (await other.request.get('/api/v1/me/workouts')).json()).total).toBe(0);
    await checkProgress(page, member, other, info.project.name);
    await checkFreeze(page, member, other, version.id, info.project.name);
  } finally {
    await member.close();
    await other.close();
  }
});
