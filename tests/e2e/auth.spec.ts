import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
test('protected routes, Persian login, coach shell, account, logout', async ({
  page,
}, testInfo) => {
  await page.goto('/coach');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'برگرد سر تمرین' })).toBeVisible();
  await expect(page.getByLabel('شماره موبایل')).toBeEnabled();
  await page.evaluate(() => document.fonts.ready);
  await mkdir('output/previews', { recursive: true });
  await page.screenshot({
    path: `output/previews/login-${testInfo.project.name}.png`,
    fullPage: true,
  });
  await page.getByLabel('شماره موبایل').fill('۰۹۱۲۰۰۰۰۰۰۱');
  await page.getByLabel('رمز عبور', { exact: true }).fill('E2e-test-password-42');
  await page.getByRole('button', { name: 'ورود به حساب' }).click();
  await expect(page).toHaveURL(/\/coach$/);
  await expect(page.getByRole('heading', { name: /سلام، مربی آزمایشی/ })).toBeVisible();
  await page.screenshot({
    path: `output/previews/coach-${testInfo.project.name}.png`,
    fullPage: true,
  });
  await page.getByRole('main').getByRole('link', { name: 'حساب من' }).click();
  await expect(page.getByRole('heading', { name: 'امنیت حساب' })).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: 'خروج از حساب' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/coach');
  await expect(page).toHaveURL(/\/login$/);
});
test('student cannot open coach panel and mobile layout does not overflow', async ({
  page,
}, testInfo) => {
  await page.goto('/login');
  await page.getByLabel('شماره موبایل').fill('09120000010');
  await page.getByLabel('رمز عبور', { exact: true }).fill('E2e-test-password-42');
  await page.getByRole('button', { name: 'ورود به حساب' }).click();
  await expect(page).toHaveURL(/\/student$/);
  await expect(page.getByRole('navigation', { name: 'منوی شاگرد' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'منتظر شروع تمرین' })).toBeVisible();
  await page.screenshot({
    path: `output/previews/student-${testInfo.project.name}.png`,
    fullPage: true,
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.goto('/coach');
  await expect(page).toHaveURL(/\/student$/);
});
test('recovery shows an honest unavailable state and invalid login remains accessible', async ({
  page,
}) => {
  await page.goto('/login');
  await page.getByLabel('شماره موبایل').fill('09120000002');
  await page.getByLabel('رمز عبور', { exact: true }).fill('incorrect');
  await page.getByRole('button', { name: 'ورود به حساب' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('درست نیست');
  await page.getByRole('link', { name: 'رمز را فراموش کرده‌ام' }).click();
  await expect(page.getByRole('heading', { name: 'دوباره برگرد به مسیر' })).toBeVisible();
  await page.getByLabel('شماره موبایل').fill('09120000002');
  await page.getByRole('button', { name: 'دریافت کد تأیید' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('هنوز فعال نیست');
});
test('credentials cannot be submitted as a GET before JavaScript is ready', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/login');
  await expect(page.locator('form')).toHaveAttribute('method', 'post');
  await expect(page.getByLabel('شماره موبایل')).toBeDisabled();
  // Next's streamed SSR content is initially hidden until its reveal script runs.
  // Inspect the actual submit control even when JavaScript (including reveal) is disabled.
  await expect(page.locator('form button[type="submit"]')).toBeDisabled();
  await context.close();
});
test('temporary passwords must be changed before opening the student panel', async ({
  page,
}, testInfo) => {
  await page.goto('/login');
  await page
    .getByLabel('شماره موبایل')
    .fill(testInfo.project.name === 'desktop' ? '09120000003' : '09120000004');
  await page.getByLabel('رمز عبور', { exact: true }).fill('E2e-test-password-42');
  await page.getByRole('button', { name: 'ورود به حساب' }).click();
  await expect(page.getByRole('heading', { name: 'رمز خودتان را بسازید' })).toBeVisible();
  await page.goto('/student');
  await expect(page).toHaveURL(/\/change-password$/);
  await page.getByLabel('رمز موقت', { exact: true }).fill('E2e-test-password-42');
  await page.getByLabel('رمز جدید', { exact: true }).fill('E2e-new-password-84');
  await page.getByLabel('تکرار رمز جدید', { exact: true }).fill('E2e-new-password-84');
  await page.getByRole('button', { name: 'ذخیره و ورود' }).click();
  await expect(page).toHaveURL(/\/student$/);
  await expect(page.getByRole('heading', { name: 'منتظر شروع تمرین' })).toBeVisible();
});

test('SMS login validates mobile and shows provider unavailability without losing the form', async ({
  page,
}, info) => {
  await page.goto('/login/otp');
  await expect(page.getByLabel('شماره موبایل')).toBeEnabled();
  await page.getByLabel('شماره موبایل').fill('0912');
  await page.getByRole('button', { name: 'دریافت کد ورود' }).click();
  await expect(page.getByLabel('شماره موبایل')).toHaveAttribute('aria-invalid', 'true');
  await page
    .getByLabel('شماره موبایل')
    .fill(info.project.name === 'desktop' ? '09120000991' : '09120000992');
  await page.getByRole('button', { name: 'دریافت کد ورود' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('هنوز فعال نیست');
  await expect(page.getByRole('button', { name: 'دریافت کد ورود' })).toBeEnabled();
});

test('a verified unregistered student sees a private explanation and can correct the number', async ({
  page,
}, info) => {
  await page.route('**/api/v1/auth/otp/request', (route) =>
    route.fulfill({ status: 202, json: { expiresIn: 120 } }),
  );
  await page.route('**/api/v1/auth/otp/verify', (route) =>
    route.fulfill({
      status: 403,
      json: {
        error: {
          code: 'NOT_ENROLLED',
          message:
            'شما با این شماره ثبت نشده‌اید یا حسابتان فعال نیست. برای ثبت‌نام یا فعال‌سازی با مربی تماس بگیرید.',
        },
      },
    }),
  );
  await page.goto('/login/otp');
  await page.getByLabel('شماره موبایل').fill('09120000000');
  await page.getByRole('button', { name: 'دریافت کد ورود' }).click();
  await page.getByLabel('کد پیامکی').fill('۱۲۳۴۵');
  await page.getByRole('button', { name: 'تأیید و ورود' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('ثبت نشده‌اید');
  await expect(page.locator('.zfr-toast')).toContainText('ثبت نشده‌اید');
  await expect(page.getByLabel('شماره موبایل')).toBeEnabled();
  const notice = page.locator('.zfr-toast');
  await expect(notice).toHaveAttribute('data-mounted', 'true');
  await notice.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished.catch(() => {})));
  });
  const button = page.getByRole('button', { name: 'بستن پیام' });
  const closeRect = (await button.boundingBox())!;
  const toastRect = (await notice.boundingBox())!;
  expect(closeRect.x).toBeGreaterThan(toastRect.x);
  expect(closeRect.x + closeRect.width).toBeLessThan(toastRect.x + toastRect.width / 2);
  expect(closeRect.y).toBeGreaterThan(toastRect.y);
  await page.screenshot({ path: 'output/previews/toast-' + info.project.name + '.png' });
  await page.getByRole('button', { name: 'بستن پیام' }).click();
  await expect(page.locator('.zfr-toast')).toHaveCount(0);
});
