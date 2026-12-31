import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

test('student session, saved workout, notification preferences and logout at 360px', async ({
  page,
  context,
}, info) => {
  test.setTimeout(120000);
  const mobile = info.project.name === 'mobile';
  if (mobile) await page.setViewportSize({ width: 360, height: 800 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = async (name: string) => {
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        [...document.images].filter((el) => el.getClientRects().length).map((el) => el.decode()),
      );
    });
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll('.dialog-body,.list-controls')].every(
            (e) => e.scrollWidth <= e.clientWidth + 1,
          ),
      ),
    ).toBe(true);
    await mkdir('output/previews', { recursive: true });
    const viewport = page.viewportSize()!;
    const expand = mobile && ['archive', 'portal', 'workout'].includes(name);
    if (expand)
      await page.setViewportSize({
        width: 360,
        height: await page.evaluate(() => document.documentElement.scrollHeight),
      });
    await page.screenshot({
      path: 'output/previews/' + name + '-' + info.project.name + '.png',
      scale: 'css',
      animations: 'disabled',
      fullPage: !name.includes('guide'),
    });
    if (expand) await page.setViewportSize(viewport);
  };
  await page.goto('/login');
  await page.getByLabel('شماره موبایل').fill(mobile ? '09120000009' : '09120000008');
  await page.getByLabel('رمز عبور', { exact: true }).fill('E2e-test-password-42');
  await page.getByRole('button', { name: 'ورود به حساب' }).click();
  await expect(page).toHaveURL(/\/student$/);
  await expect(page.getByText('نسخه دوم برنامه تمرینی شما منتشر شد.')).toBeVisible();
  await expect(page.getByText('پایین‌تنه و هوازی')).toBeVisible();
  await shot('portal');
  await page.getByRole('link', { name: 'مشاهده جلسه امروز' }).click();
  await expect(page.getByText('AMRAP')).toBeVisible();
  await page.getByRole('button', { name: 'قبلی', exact: true }).click();
  await expect(page.getByText('بازیابی فعال')).toBeVisible();
  await page.getByRole('button', { name: 'تقویم', exact: true }).click();
  await expect(page.getByRole('grid')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'بعدی', exact: true }).click();
  await page.getByRole('button', { name: /اسکوات با هالتر/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('بلند شدن پاشنه')).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'ویدئوی حرکت' })).toHaveAttribute(
    'href',
    'https://example.test/guide',
  );
  await shot('guide');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'فعال کردن تم تیره' }).click();
  await shot('workout');
  await page.evaluate(async () => {
    if (!(await navigator.serviceWorker.getRegistration()))
      await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.getByRole('button', { name: 'ذخیره آفلاین' }).click();
  await expect(page.getByRole('button', { name: 'حذف نسخه آفلاین' })).toBeVisible();
  const saved = await page.evaluate(() => localStorage.getItem('zfr-workout-v1'));
  expect(saved).toContain('اسکوات با هالتر');
  expect(saved).not.toMatch(/آرمان|csrf|pdfFileId|studentId|https:|0912/);
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#sessions details[open]')).toContainText('برپی');
  await expect
    .poll(() => page.locator('header img').evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await shot('offline');
  await context.setOffline(false);
  await page.goto('/student/programs');
  await expect(page.locator('.archive-entry')).toContainText('قدرت و استقامت');
  await shot('archive');
  // Use only simulated browser permission and registration, never contact a push provider.
  await page.addInitScript(() => {
    Object.defineProperty(Notification, 'requestPermission', { value: async () => 'granted' });
    Object.defineProperty(PushManager.prototype, 'getSubscription', { value: async () => null });
    Object.defineProperty(PushManager.prototype, 'subscribe', {
      value: async (options: PushSubscriptionOptionsInit) => {
        if (
          !(options.applicationServerKey instanceof Uint8Array) ||
          options.applicationServerKey.length !== 65
        )
          throw new Error('Invalid public key');
        return {
          endpoint: 'https://fcm.googleapis.com/fcm/send/zfr-test-' + crypto.randomUUID(),
          toJSON: () => ({ keys: { auth: 'a'.repeat(22), p256dh: 'B'.repeat(87) } }),
        };
      },
    });
  });
  await page.goto('/student/account');
  const device = page.getByRole('switch', { name: 'اعلان روی این دستگاه' });
  await expect(device).toHaveAttribute('aria-checked', 'false');
  await device.click();
  await expect(device).toHaveAttribute('aria-checked', 'true');
  await device.click();
  await expect(device).toHaveAttribute('aria-checked', 'false');

  const sms = page.getByRole('switch', { name: /پیامک برنامه/ });
  await expect(sms).toHaveAttribute('aria-checked', 'true');
  await sms.click();
  await expect(sms).toHaveAttribute('aria-checked', 'false');
  await page.reload();
  await expect(sms).toHaveAttribute('aria-checked', 'false');
  await page.getByRole('button', { name: 'خروج از حساب', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => localStorage.getItem('zfr-workout-v1'))).toBeNull();
  expect(errors).toEqual([]);
});
