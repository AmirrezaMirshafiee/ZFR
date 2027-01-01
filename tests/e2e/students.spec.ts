import { test, expect, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
async function login(page: Page, mobile: string, password: string) {
  await page.goto('/login');
  await expect(page.getByLabel('شماره موبایل')).toBeEnabled();
  await page.getByLabel('شماره موبایل').fill(mobile);
  await page.getByLabel('رمز عبور', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'ورود به حساب' }).click();
}
async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}
async function capture(page: Page, path: string) {
  // Sonner pauses dismissal while the pointer is over the notification stack.
  await page.mouse.move(2, 2);
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo(0, 0);
  });
  await page.screenshot({ path, fullPage: true, scale: 'css' });
}
test('coach creates and manages a student; student edits own profile without seeing notes', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(120000);
  const mobile = testInfo.project.name === 'desktop' ? '09121110001' : '09121110002';
  const name = testInfo.project.name === 'desktop' ? 'سارا کریمی' : 'علی کریمی';
  await login(page, '09120000001', 'E2e-test-password-42');
  await expect(page).toHaveURL(/\/coach$/);
  await page.getByRole('link', { name: 'مشاهده شاگردان' }).click();
  await expect(page.getByRole('heading', { name: 'شاگردان.' })).toBeVisible();
  await page.getByRole('link', { name: 'شاگرد جدید', exact: true }).click();
  await page.getByLabel('نام و نام خانوادگی').fill(name);
  await page.getByLabel('شماره موبایل').fill(mobile);
  const collaboration = page.getByLabel('نوع همکاری');
  await collaboration.click();
  const options = page.locator('.choice-menu:popover-open');
  await expect(options.getByRole('option')).not.toHaveCount(0);
  await options.getByRole('option', { name: 'آنلاین', exact: true }).click();
  await expect(collaboration).toHaveValue('online');
  await collaboration.focus();
  await page.keyboard.press('Enter');
  await expect(options).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(options).toHaveCount(0);
  await page.getByRole('button', { name: 'تاریخ تولد (شمسی)', exact: true }).click();
  const calendar = page.getByRole('dialog').filter({ has: page.locator('.rdp-root') });
  const years = calendar.getByLabel('سال', { exact: true });
  if (testInfo.project.name === 'mobile') await years.tap();
  else await years.click();
  await expect(options).toBeVisible();
  await noOverflow(page);
  await page.screenshot({
    path: 'output/previews/birth-year-' + testInfo.project.name + '.png',
    scale: 'css',
  });
  await options.getByRole('searchbox').fill('۱۳۸۰');
  await expect(options.getByRole('option')).toHaveCount(1);
  await options.getByRole('option').click();
  await expect(years).toHaveValue('1380');
  await calendar.getByLabel('ماه', { exact: true }).click();
  await expect(options.getByRole('option', { name: 'فروردین', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(calendar).toBeVisible();
  await expect(options).toHaveCount(0);
  await calendar.getByLabel('ماه', { exact: true }).click();
  await options.getByRole('option', { name: 'فروردین', exact: true }).click();
  await page.screenshot({
    path: 'output/previews/birth-calendar-' + testInfo.project.name + '.png',
    scale: 'css',
  });
  await page.getByRole('button', { name: '15 فروردین 1380', exact: true }).click();
  await expect(page.locator('input[name=birthDate]')).toHaveValue('1380/01/15');
  await page.getByLabel('هدف تمرین').fill('افزایش قدرت');
  const fee = page.getByLabel('شهریه اختصاصی (تومان)');
  await fee.fill('۱۲٬۴۵');
  await fee.blur();
  await expect(fee).toHaveAttribute('aria-invalid', 'true');
  await fee.fill('۱٬۸۰۰٬۰۰۰');
  await expect(fee).toHaveAttribute('aria-invalid', 'false');
  await page.getByLabel('مدت پیش‌فرض (ماه شمسی)').fill('۳');
  await page.getByLabel('قد (سانتی‌متر)').fill('۱۷۵');
  await page.getByLabel('وزن (کیلوگرم)').fill('۷۵');
  await noOverflow(page);
  await page.getByRole('button', { name: 'ثبت و ساخت رمز' }).click();
  const secret = page.getByTestId('temporary-password');
  await expect(secret).toBeVisible();
  const temporaryPassword = (await secret.textContent())!;
  expect(temporaryPassword.length).toBe(16);
  await page.getByRole('link', { name: 'رفتن به پروفایل' }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  const profileURL = page.url();
  await expect(page.getByRole('tabpanel')).toContainText('۱٬۸۰۰٬۰۰۰ تومان');
  await expect(page.getByRole('tabpanel')).toContainText('۱۳۸۰');
  await page.getByRole('button', { name: 'ویرایش اطلاعات' }).click();
  await page.getByRole('dialog').getByLabel('هدف تمرین').fill('افزایش قدرت و تعادل');
  await page.getByRole('button', { name: 'ذخیره تغییرات' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('tabpanel')).toContainText('افزایش قدرت و تعادل');
  await page.getByRole('tab', { name: 'یادداشت خصوصی' }).click();
  await page.getByLabel('یادداشت تازه').fill('نکته محرمانه برای جلسه بعد');
  await page.getByRole('button', { name: 'ذخیره یادداشت' }).click();
  await expect(page.locator('.coach-note')).toContainText('نکته محرمانه برای جلسه بعد');
  await noOverflow(page);
  await mkdir('output/previews', { recursive: true });
  await capture(page, `output/previews/student-notes-${testInfo.project.name}.png`);
  await page.getByRole('tab', { name: 'اطلاعات', exact: true }).click();
  await capture(page, `output/previews/student-profile-${testInfo.project.name}.png`);

  const context = await browser.newContext({ viewport: page.viewportSize()! });
  const own = await context.newPage();
  try {
    await login(own, mobile, temporaryPassword);
    await expect(own).toHaveURL(/\/change-password$/);
    await own.getByLabel('رمز موقت', { exact: true }).fill(temporaryPassword);
    await own.getByLabel('رمز جدید', { exact: true }).fill('My-private-password-43');
    await own.getByLabel('تکرار رمز جدید', { exact: true }).fill('My-private-password-43');
    await own.getByRole('button', { name: 'ذخیره و ورود' }).click();
    await expect(own).toHaveURL(/\/student$/);
    await own
      .getByRole('navigation', { name: 'منوی شاگرد' })
      .getByRole('link', { name: 'من', exact: true })
      .click();
    await expect(own.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
    await expect(own.getByRole('tab', { name: 'یادداشت خصوصی' })).toHaveCount(0);
    await expect(own.getByText('نکته محرمانه برای جلسه بعد')).toHaveCount(0);
    await own.getByRole('button', { name: 'ویرایش اطلاعات' }).click();
    await expect(own.getByRole('dialog').getByLabel('شماره موبایل')).toHaveCount(0);
    await expect(own.getByRole('dialog').getByLabel('شهریه اختصاصی (تومان)')).toHaveCount(0);
    await own.getByRole('dialog').getByLabel('وزن (کیلوگرم)').fill('۷۴');
    await own.getByRole('button', { name: 'ذخیره تغییرات' }).click();
    await expect(own.getByRole('dialog')).toHaveCount(0);
    await expect(own.getByRole('tabpanel')).toContainText('۷۴ کیلوگرم');
    await noOverflow(own);
    await capture(own, `output/previews/own-profile-${testInfo.project.name}.png`);
    await page.reload();
    await expect(page.getByRole('tabpanel')).toContainText('۷۴ کیلوگرم');
    await page.getByRole('button', { name: 'غیرفعال‌سازی', exact: true }).click();
    await page.getByRole('button', { name: 'تأیید و ادامه' }).click();
    await expect(page.locator('.identity-meta')).toContainText('غیرفعال');
    await own.reload();
    await expect(own).toHaveURL(/\/login$/);
  } finally {
    await context.close();
  }

  await page.getByRole('button', { name: 'فعال‌سازی', exact: true }).click();
  await page.getByRole('button', { name: 'تأیید و ادامه' }).click();
  await expect(page.getByRole('button', { name: 'غیرفعال‌سازی', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'بازنشانی رمز', exact: true }).click();
  await page.getByRole('button', { name: 'تأیید و ادامه' }).click();
  await expect(page.getByTestId('temporary-password')).toBeVisible();
  expect(await page.getByTestId('temporary-password').textContent()).not.toBe(temporaryPassword);
  await page.getByRole('button', { name: 'متوجه شدم' }).click();
  await page.getByRole('button', { name: 'آرشیو شاگرد', exact: true }).click();
  await page.getByRole('button', { name: 'تأیید و ادامه' }).click();
  await expect(page.locator('.identity-meta')).toContainText('آرشیوشده');
  await expect(page.getByRole('button', { name: 'ویرایش اطلاعات' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'یادداشت خصوصی' }).click();
  await expect(page.locator('.coach-note')).toContainText('نکته محرمانه برای جلسه بعد');
  await expect(page.getByLabel('یادداشت تازه')).toHaveCount(0);
  await page.getByRole('link', { name: 'بازگشت به شاگردان' }).click();
  const filters = page.getByRole('search', { name: 'فیلتر شاگردان' });
  await filters.getByRole('searchbox').fill(mobile);
  await filters.getByRole('button', { name: 'اعمال فیلتر' }).click();
  await expect(page.getByRole('heading', { name: 'شاگردی با این مشخصات پیدا نشد' })).toBeVisible();
  await expect(filters.getByRole('searchbox')).toHaveValue(mobile);
  await filters.getByLabel('وضعیت حساب').selectOption('archived');
  await filters.getByRole('button', { name: 'اعمال فیلتر' }).click();
  await expect(page.getByRole('link', { name: `پروفایل ${name}` })).toHaveAttribute(
    'href',
    new URL(profileURL).pathname,
  );
  await noOverflow(page);
  await capture(page, `output/previews/students-list-${testInfo.project.name}.png`);
});
