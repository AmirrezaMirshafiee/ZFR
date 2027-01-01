import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

test('coach reports reconcile, download and update unread messages across tabs', async ({
  page,
}, info) => {
  test.setTimeout(100000);
  const mode = info.project.name;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (mode === 'mobile') await page.setViewportSize({ width: 360, height: 800 });
  await mkdir('output/previews', { recursive: true });
  async function check(name: string) {
    await page.evaluate(() => document.fonts.ready);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({
      path: 'output/previews/' + name + '-' + mode + '.png',
      fullPage: true,
    });
  }
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/reports/dashboard', async (route) => {
    await waiting;
    await route.continue();
  });
  await page.goto('/login');
  await page.getByLabel('شماره موبایل').fill('09120000001');
  await page.getByLabel('رمز عبور', { exact: true }).fill('E2e-test-password-42');
  const connected = page.waitForResponse(
    (r) => r.url().endsWith('/notifications/stream') && r.status() === 200,
  );
  await page.getByRole('button', { name: 'ورود به حساب' }).click();
  try {
    await expect(page.locator('.zfr-loader.loading-dashboard')).toBeVisible();
    await check('loading');
  } finally {
    release();
  }
  await expect(page.getByRole('heading', { name: 'مرکز هشدار' })).toBeVisible();
  expect((await connected).headers()['content-type']).toContain('text/event-stream');
  const monthly = await page.locator('.revenue-panel > strong').innerText();
  await check('dashboard');
  await page.getByRole('link', { name: 'انتخاب بازه' }).click();
  await expect(page.locator('.report-total strong')).toHaveText(monthly);
  const search = page.getByRole('search', { name: 'فیلتر گزارش' });
  await search.getByRole('button', { name: 'از تاریخ', exact: true }).click();
  await expect(page.getByRole('grid')).toBeVisible();
  await page.keyboard.press('Escape');
  await search.getByRole('searchbox').fill('آرمان');
  await search.getByRole('button', { name: 'اعمال فیلتر' }).click();
  await expect(page.locator('.report-total strong')).toHaveText('۴۵۰٬۰۰۰ تومان');
  await check('income');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'خروجی اکسل' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('zfr-income.xlsx');
  expect(await file.failure()).toBeNull();
  await page
    .getByRole('navigation', { name: 'انتخاب گزارش' })
    .getByRole('link', { name: 'شاگردان' })
    .click();
  // The old income table stays mounted while Next navigates. Wait for the requested report.
  await expect(page.locator('.report-total h2')).toContainText('شاگردان');
  await expect(page.locator('.report-line').first()).toBeVisible();
  await page
    .getByRole('navigation', { name: 'انتخاب گزارش' })
    .getByRole('link', { name: 'درآمد' })
    .click();
  await expect(page.locator('.report-total h2')).toContainText('درآمد');
  await expect(search.getByRole('searchbox')).toHaveValue('');
  await expect(page.locator('.report-total strong')).toHaveText(monthly);
  await page.goto('/coach/settings');
  await expect(page.getByRole('heading', { name: 'وضعیت سرویس‌ها' })).toBeVisible();
  const service = page.locator('.operations');
  await expect(service.getByText('اجرای محلی', { exact: true })).toBeVisible();
  await expect(service.getByText('بازگشت خودکار از فریز')).toBeVisible();
  await expect(service.getByText('فعال', { exact: true })).toHaveCount(2);
  await expect(service.getByText('توقف در اجرای محلی')).toBeVisible();
  await service.getByRole('button', { name: 'بررسی دوباره' }).click();
  await expect(service.getByRole('button', { name: 'بررسی دوباره' })).toBeEnabled();
  await service.screenshot({ path: 'output/previews/local-tasks-' + mode + '.png', scale: 'css' });
  await expect(page.getByText('اتصال لیمو روی این محیط تنظیم نشده است.')).toBeVisible();
  for (const label of [
    'انتشار برنامه',
    'تأیید پرداخت',
    'پرداخت ناقص',
    'رد رسید',
    'یادآوری عضویت',
  ]) {
    await expect(page.getByLabel(label, { exact: true })).toHaveValue(/\{name\}/);
  }
  const sender = page.getByLabel('شماره فرستنده لیمو');
  await sender.fill('test');
  await sender.blur();
  await expect(sender).toHaveAttribute('aria-invalid', 'true');
  await sender.fill('۳۰۰۰۱۲۳۴');
  await page.getByRole('button', { name: 'استعلام وضعیت لیمو' }).click();
  await expect(page.getByText('اتصال لیمو روی این محیط تنظیم نشده است.')).toBeVisible();
  await page.getByRole('button', { name: 'ویرایش اطلاعات پرداخت' }).click();
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'ذخیره تنظیمات' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const duration = page.getByLabel('مدت دوره پیش‌فرض (ماه)');
  await duration.fill('۱۲۰');
  await expect(duration).toHaveValue('۱۲۰');
  await duration.blur();
  await expect(duration).toHaveAttribute('aria-invalid', 'true');
  await duration.fill('۲۵');
  await expect(duration).toHaveValue('۲۵');
  await page.getByRole('button', { name: 'ذخیره تنظیمات تیم' }).click();
  await expect(duration).toHaveAttribute('aria-invalid', 'true');
  await duration.fill('۱');
  await page.getByLabel('متن پایین صفحه').fill('تیم ظفر ' + mode);
  await page.getByRole('button', { name: 'ذخیره تنظیمات تیم' }).click();
  await expect(page.getByText('تنظیمات تیم ذخیره شد.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('متن پایین صفحه')).toHaveValue('تیم ظفر ' + mode);
  await expect(sender).toHaveValue('30001234');
  await page.getByRole('button', { name: 'فعال کردن تم تیره' }).click();
  await check('studio');
  const badge = page.locator('.live-bell b');
  await expect(badge).toBeVisible();
  const other = await page.context().newPage();
  await other.goto('/coach/notifications');
  await expect(other.getByText('اعلان آزمایشی گزارش')).toBeVisible();
  await other.getByText('ارسال‌های ناموفق', { exact: false }).first().click();
  const failures = other.getByRole('search', { name: 'فیلتر ارسال‌های ناموفق' });
  await failures.getByLabel('روش ارسال').selectOption('sms');
  await failures.getByRole('button', { name: 'اعمال فیلتر' }).click();
  await expect(other.getByText('ارسال ناموفق ثبت نشده است.')).toBeVisible();
  await other.getByRole('button', { name: 'خواندن همه' }).click();
  await expect(other.getByRole('button', { name: 'خواندن همه' })).toBeDisabled();
  await expect(badge).toHaveCount(0, { timeout: 16000 });
  await other.close();
  expect(errors).toEqual([]);
});
