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
    const sample = {
      name: 'sample.png',
      mimeType: 'image/png',
      buffer: await sharp({
        create: { width: 320, height: 140, channels: 3, background: '#dde4eb' },
      })
        .png()
        .toBuffer(),
    };
    await form.locator('input[type=file]').setInputFiles(sample);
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
    await d.getByLabel('نتیجه بررسی').selectOption('reject');
    const reason = d.getByLabel('دلیل رد رسید');
    const reject = d.getByRole('button', { name: 'ثبت رد رسید' });
    await reject.click();
    await expect(reason).toHaveAttribute('aria-invalid', 'true');
    await reason.fill('لطفاً تصویر خوانای رسید را بفرستید.');
    await reject.click();
    await expect(d).toHaveCount(0);
    await student.reload();
    await expect(student.locator('.locked-plan')).toContainText('رسید رد شد');
    await expect(student.locator('.archive-entry')).toHaveCount(0);
    await student.getByRole('link', { name: 'بررسی دلیل رد' }).click();
    await expect(student.getByText('لطفاً تصویر خوانای رسید را بفرستید.')).toBeVisible();
    const decision = student.locator('.receipt-decision');
    await expect(decision).toContainText('پیش از واریز مجدد');
    await expect(student.locator('.transfer-card')).toBeVisible();
    expect(
      await decision.evaluate(
        (el) =>
          el.getBoundingClientRect().bottom <=
          document.querySelector('.transfer-card')!.getBoundingClientRect().top,
      ),
    ).toBe(true);
    const history = student.getByRole('search', { name: 'فیلتر پرداخت‌ها' });
    await history.getByRole('searchbox').fill('000000000');
    await history.getByRole('button', { name: 'اعمال فیلتر' }).click();
    await expect(student.getByText('پرداختی پیدا نشد')).toBeVisible();
    await expect(decision).toContainText('لطفاً تصویر خوانای رسید را بفرستید.');
    await student.getByRole('button', { name: /ارسال رسید/ }).click();
    await form.locator('input[type=file]').setInputFiles({ ...sample, name: 'corrected.png' });
    await form.getByLabel('کد پیگیری').fill(mode === 'desktop' ? '۱۲۳۴۵۶' : '۶۵۴۳۲۱');
    await submit.click();
    await expect(form).toHaveCount(0);
    await expect(student.locator('.term-info')).toContainText('رسید در صف بررسی');
    await expect(decision).toHaveCount(0);
    await expect(student.getByRole('button', { name: /ارسال رسید/ })).toHaveCount(0);
    await page.reload();
    await page.getByRole('button', { name: 'بررسی رسید', exact: true }).click();
    await expect(d.getByText(/این کد پیگیری روی رسید دیگری/)).toBeVisible();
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
    await student.goto('/student');
    await expect(student.locator('.recent-notices')).toContainText('اکنون در دسترس است');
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

test('expired member stays locked until coach confirms one exception for a partial payment', async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(150000);
  const student = await browser.newPage({ baseURL, viewport: page.viewportSize()! });
  try {
    await login(student, '09120000016');
    await expect(student.locator('.term-ring')).toContainText('منقضی');
    await expect(student.locator('.locked-plan')).toContainText('رسید تسویه بدهی را بفرستید');
    await student.goto('/student/programs');
    await expect(student.locator('.locked-plan')).toBeVisible();
    await expect(student.locator('.archive-entry')).toHaveCount(0);
    await login(page, '09120000001');
    await page.goto('/coach/payments');
    await page.getByRole('button', { name: 'تاریخچه پرداخت' }).click();
    const row = page.locator('.payment-row').filter({ hasText: 'شاگرد تمدید استثنایی' });
    await expect(row).toContainText('پرداخت ناقص');
    await row.getByRole('button', { name: 'جزئیات' }).click();
    const dialog = page.getByRole('dialog');
    const approve = dialog.getByRole('button', { name: 'تأیید و تمدید عضویت' });
    await expect(approve).toBeDisabled();
    await dialog.getByLabel('دلیل تمدید استثنایی').fill('توافق برای تسویه در دو مرحله');
    await dialog.getByRole('checkbox').check();
    await approve.click();
    await expect(dialog).toHaveCount(0);
    await expect(row).toContainText('تمدید استثنایی');
    await row.getByRole('button', { name: 'جزئیات' }).click();
    await expect(dialog).toContainText('توافق برای تسویه در دو مرحله');
    await expect(approve).toHaveCount(0);
    await student.reload();
    await expect(student.locator('.archive-entry')).toContainText('برنامه آزمایشی عضویت');
    await expect(student.locator('.locked-plan')).toHaveCount(0);
    await student.goto('/student/payments');
    await expect(student.locator('.term-info .active')).toBeVisible();
    await expect(student.locator('.payment-row')).toContainText('تمدید استثنایی');
    await expect(student.getByText('پرداخت اخیر ناقص است')).toHaveCount(0);
    const through = await student.locator('.term-info p').innerText();
    await page.keyboard.press('Escape');
    await row.getByRole('button', { name: 'تسویه بدهی' }).click();
    const amount = dialog.getByLabel('مبلغ واریزی (تومان)');
    await expect(amount).toHaveValue('1000000');
    await amount.fill('۱۰۰۰۰۰۱');
    await dialog.getByRole('checkbox').check();
    await dialog.getByRole('button', { name: 'ثبت پرداخت بدهی' }).click();
    await expect(dialog.getByRole('alert')).toContainText('بیشتر');
    await amount.fill('۴۰۰۰۰۰');
    await dialog.getByRole('button', { name: 'ثبت پرداخت بدهی' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      row.filter({ has: page.getByRole('button', { name: 'تسویه بدهی' }) }),
    ).toContainText('۶۰۰٬۰۰۰');
    const config = await (await page.request.get('/api/v1/settings')).json();
    if (!config.card) {
      const { csrfToken } = await (await page.request.get('/api/v1/auth/me')).json();
      const saved = await page.request.put('/api/v1/settings', {
        headers: { 'X-ZFR-CSRF': csrfToken, Origin: new URL(page.url()).origin },
        data: {
          revision: config.revision,
          defaultFee: 18000000,
          card: { number: '4111111111111111', holder: 'مربی آزمایشی', bank: 'بانک تست' },
        },
      });
      expect(saved.ok()).toBe(true);
    }
    await student.reload();
    await expect(student.locator('.debt-line')).toContainText('۶۰۰٬۰۰۰');
    await student.getByRole('button', { name: 'تسویه بدهی' }).click();
    const supplement = student.getByRole('dialog');
    await expect(supplement.getByLabel('مبلغ واریزی (تومان)')).toHaveValue('600000');
    await supplement.locator('input[type=file]').setInputFiles({
      name: 'debt.png',
      mimeType: 'image/png',
      buffer: await sharp({
        create: { width: 260, height: 130, channels: 3, background: '#dde4eb' },
      })
        .png()
        .toBuffer(),
    });
    await supplement.getByRole('button', { name: 'ارسال برای مربی' }).click();
    await expect(supplement).toHaveCount(0);
    await expect(student.getByRole('button', { name: 'تسویه بدهی' })).toBeDisabled();
    await page.goto('/coach/payments');
    await page.getByRole('button', { name: 'بررسی رسید', exact: true }).click();
    await expect(dialog).toContainText('بابت بدهی');
    await dialog.getByRole('checkbox').check();
    await dialog.getByRole('button', { name: 'تأیید پرداخت بدهی' }).click();
    await expect(dialog).toHaveCount(0);
    await student.reload();
    await expect(student.locator('.term-info p')).toHaveText(through);
    await expect(student.locator('.payment-row').filter({ hasText: 'تسویه‌شده' })).toHaveCount(1);
    await expect(student.locator('.debt-line')).toHaveCount(0);
  } finally {
    await student.close();
  }
});
