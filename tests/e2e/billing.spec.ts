import { test, expect, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import sharp from 'sharp';

async function login(page: Page, mobile: string) {
  await page.goto('/login');
  await page.getByLabel('شماره موبایل').fill(mobile);
  await page.getByLabel('رمز عبور', { exact: true }).fill('E2e-test-password-42');
  await page.getByRole('button', { name: 'ورود به حساب' }).click();
  await expect(page).toHaveURL(/\/(student|coach)$/);
}
test('payment receipt unlocks a published PDF only after coach approval', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(210000);
  const mode = info.project.name;
  const errors: string[] = [];
  const ctx = await browser.newContext({
    viewport: page.viewportSize()!,
    baseURL: 'http://localhost:3001',
  });
  const student = await ctx.newPage();
  for (const p of [page, student]) p.on('pageerror', (e) => errors.push(e.message));
  const shot = async (p: Page, name: string) => {
    await expect(p.locator('[data-sonner-toast]')).toHaveCount(0);
    await p.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        document
          .getAnimations()
          .filter(
            (a) => a.playState !== 'finished' && a.effect?.getTiming().iterations !== Infinity,
          )
          .map((a) => a.finished.catch(() => {})),
      );
    });
    await mkdir('output/previews', { recursive: true });
    expect(
      await p.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll('.dialog-body,.list-controls')].every(
            (e) => e.scrollWidth <= e.clientWidth + 1,
          ),
      ),
    ).toBe(true);
    await p.screenshot({
      path: 'output/previews/' + name + '-' + mode + '.png',
      scale: 'css',
      fullPage: name === 'billing-history',
    });
  };
  try {
    await login(page, '09120000001');
    await page.goto('/coach/payments');
    await page.getByRole('button', { name: 'کارت و شهریه', exact: true }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel('شهریه پیش‌فرض دوره (تومان)').fill('۱٬۸۰۰٬۰۰۰');
    const number = d.getByLabel('شماره کارت مقصد');
    await number.fill('۱۱۱۱');
    await number.blur();
    await expect(number).toHaveAttribute('aria-invalid', 'true');
    await number.fill('4111 1111 1111 1111');
    await d.getByLabel('نام صاحب کارت').fill('مربی آزمایشی');
    await d.getByLabel('نام بانک').fill('بانک آزمایشی');
    await d.getByRole('button', { name: 'ذخیره تنظیمات' }).click();
    await expect(d).toHaveCount(0);
    await login(student, mode === 'desktop' ? '09120000006' : '09120000007');
    await student
      .getByRole('navigation', { name: 'منوی شاگرد' })
      .getByRole('link', { name: 'پرداخت', exact: true })
      .click();
    await expect(student.locator('.renewal-price')).toContainText('۱٬۸۰۰٬۰۰۰');
    await shot(student, 'renewal');
    await student.getByRole('button', { name: /ارسال رسید/ }).click();
    const form = student.getByRole('dialog');
    const submit = form.getByRole('button', { name: 'ارسال برای مربی' });
    await expect(submit).toBeDisabled();
    await form.locator('input[type=file]').setInputFiles({
      name: 'sample.png',
      mimeType: 'image/png',
      buffer: await sharp({
        create: { width: 320, height: 140, channels: 3, background: '#dde4eb' },
      })
        .png()
        .toBuffer(),
    });
    await form.getByLabel('کد پیگیری').fill(mode === 'desktop' ? '۱۲۳۴۵۶' : '۶۵۴۳۲۱');
    await form.getByRole('button', { name: 'تاریخ واریز', exact: true }).click();
    await expect(student.getByRole('grid')).toBeVisible();
    await student.keyboard.press('Escape');
    await shot(student, 'receipt-form');
    await submit.click();
    await expect(form).toHaveCount(0);
    await expect(student.locator('.term-info')).toContainText('رسید در صف بررسی');
    await student.goto('/student/programs');
    await expect(student.getByText('هنوز برنامه‌ای در دسترس نیست')).toBeVisible();
    await expect(student.getByRole('heading', { name: 'برنامه جدید قفل است' })).toBeVisible();
    await expect(student.getByRole('link', { name: 'پیگیری رسید' })).toHaveAttribute(
      'href',
      '/student/payments',
    );
    await expect(student.getByText('برنامه آزمایشی عضویت')).toHaveCount(0);
    await page.reload();
    await page.getByRole('button', { name: 'بررسی رسید', exact: true }).click();
    await expect(d.getByAltText('تصویر رسید واریز')).toBeVisible();
    const approve = d.getByRole('button', { name: 'تأیید و تمدید عضویت' });
    await expect(approve).toBeDisabled();
    await d.getByRole('checkbox').check();
    await shot(page, 'receipt-review');
    await approve.click();
    await expect(d).toHaveCount(0);
    await expect(page.getByText('رسیدی در صف نیست')).toBeVisible();
    await page.getByRole('button', { name: 'تاریخچه پرداخت' }).click();
    await expect(page.locator('.payment-row').first()).toContainText('تأییدشده');
    await page.getByRole('button', { name: 'فعال کردن تم تیره' }).click();
    await shot(page, 'billing-history');
    const nav = student.getByRole('navigation', { name: 'منوی شاگرد' });
    await nav.getByRole('link', { name: 'پرداخت', exact: true }).click();
    await expect(student.locator('.term-info .active')).toBeVisible();
    await nav.getByRole('link', { name: 'برنامه', exact: true }).click();
    await student.getByRole('link', { name: /برنامه آزمایشی عضویت/ }).click();
    const download = student.waitForEvent('download');
    await student.getByRole('button', { name: 'دریافت PDF' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/\.pdf$/);
    expect(await file.failure()).toBeNull();
    await page.getByRole('button', { name: 'ثبت دستی', exact: true }).click();
    await d.getByLabel('شاگرد', { exact: true }).selectOption({
      label:
        mode === 'desktop'
          ? 'شاگرد پرداخت دسکتاپ — 09120000006'
          : 'شاگرد پرداخت موبایل — 09120000007',
    });
    await d.getByLabel('نوع ثبت').selectOption('free');
    await d.getByLabel('دلیل', { exact: true }).fill('هدیه تیم');
    await d.getByRole('button', { name: 'ثبت دوره رایگان' }).click();
    await expect(d).toHaveCount(0);
    await expect(page.locator('.payment-row').first()).toContainText('رایگان');
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
