import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
test('coach builds, sorts, autosaves and publishes two immutable program versions', async ({
  page,
}, info) => {
  test.setTimeout(240000);
  await page.goto('/login');
  await expect(page.getByLabel('شماره موبایل')).toBeEnabled();
  await page.getByLabel('شماره موبایل').fill('09120000001');
  await page.getByLabel('رمز عبور', { exact: true }).fill('E2e-test-password-42');
  await page.getByRole('button', { name: 'ورود به حساب' }).click();
  await expect(page).toHaveURL(/\/coach$/);
  await page.goto('/coach/exercises');
  await page.getByRole('button', { name: 'حرکت تازه', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'ذخیره حرکت' }).click();
  await expect(dialog.getByLabel('نام فارسی حرکت')).toHaveAttribute('aria-invalid', 'true');
  await dialog.getByLabel('نام فارسی حرکت').fill(`پرس آزمایشی ${info.project.name}`);
  await dialog.getByLabel('عضله هدف', { exact: true }).fill('سینه');
  await dialog.getByLabel('روش اجرا').fill('توضیح آزمایشی برای بررسی نسخه ثابت.');
  await dialog.getByRole('button', { name: 'ذخیره حرکت' }).click();
  await expect(dialog).not.toBeVisible();
  await page.goto('/coach/programs');
  await page.getByRole('button', { name: 'برنامه تازه', exact: true }).click();
  await page.getByLabel('عنوان برنامه', { exact: true }).fill(`برنامه قدرت ${info.project.name}`);
  await expect(page.getByRole('option', { name: 'شاگرد آزمایشی — 09120000002' })).toBeAttached();
  await page
    .getByLabel('شاگرد', { exact: true })
    .selectOption({ label: 'شاگرد آزمایشی — 09120000002' });
  await page.getByRole('button', { name: 'ساخت پیش‌نویس' }).click();
  await expect(page).toHaveURL(/\/coach\/programs\/[a-f0-9]+$/);
  const url = page.url();
  const start = page.getByRole('button', { name: 'شروع دوره', exact: true });
  await start.click();
  await expect(page.getByRole('dialog').getByRole('grid')).toBeVisible();
  await expect(page.locator('input[name=startDate]')).toHaveAttribute('type', 'hidden');
  await page.getByRole('dialog').getByRole('button', { name: 'بستن' }).click();
  await page.getByRole('button', { name: `پرس آزمایشی ${info.project.name}` }).click();
  await page.getByRole('button', { name: `پرس آزمایشی ${info.project.name}` }).click();
  await expect(page.locator('.training-item')).toHaveCount(2);
  await page.locator('.training-item').first().getByLabel('تکرار', { exact: true }).fill('8');
  await page
    .locator('.training-item')
    .first()
    .getByRole('button', { name: 'انتقال به پایین' })
    .click();
  await expect(
    page.locator('.training-item').nth(1).getByLabel('تکرار', { exact: true }),
  ).toHaveValue('8');
  for (const format of ['amrap', 'emom', 'tabata']) {
    await page.getByLabel('قالب بخش تازه').selectOption(format);
    await page.getByRole('button', { name: 'افزودن بخش WOD', exact: true }).click();
    const block = page.locator('.wod-editor .wod-block').last();
    await expect(
      block.getByRole('option', { name: `پرس آزمایشی ${info.project.name}`, exact: true }),
    ).toBeAttached();
    await block
      .getByLabel('حرکت WOD', { exact: true })
      .selectOption({ label: `پرس آزمایشی ${info.project.name}` });
    await block.getByRole('button', { name: 'افزودن حرکت به WOD', exact: true }).click();
    await block.getByLabel('تکرار / مسافت / کالری').fill('۲۰۰ متر');
  }
  const tabata = page.locator('.wod-editor .wod-block').last();
  await tabata.getByLabel('زمان استراحت (ثانیه)').fill('');
  await expect(page.getByRole('button', { name: 'آماده انتشار', exact: true })).toBeDisabled();
  await expect(tabata.getByLabel('زمان استراحت (ثانیه)')).toHaveValue('');
  await tabata.getByLabel('زمان استراحت (ثانیه)').fill('10');
  const emom = page.locator('.wod-editor .wod-block').nth(1);
  await emom.getByLabel('مدت کل (ثانیه)').fill('601');
  await expect(
    page.getByText('مدت EMOM باید مضرب فاصله شروع باشد.', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'آماده انتشار', exact: true })).toBeDisabled();
  await emom.getByLabel('مدت کل (ثانیه)').fill('600');
  await expect(page.getByRole('status').filter({ hasText: 'همه تغییرات ذخیره شد' })).toBeVisible();
  await page.getByRole('button', { name: 'آماده انتشار', exact: true }).click();
  await expect(page.getByRole('button', { name: 'انتشار نسخه', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'انتشار نسخه', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'منتشرشده' })).toBeVisible();
  await page.getByRole('button', { name: 'ذخیره الگو', exact: true }).click();
  await expect(page.getByText('الگو ذخیره شد.', { exact: true })).toBeVisible();
  await page
    .getByLabel('عنوان برنامه', { exact: true })
    .fill(`برنامه قدرت و تعادل ${info.project.name}`);
  await expect(page.getByRole('status').filter({ hasText: 'همه تغییرات ذخیره شد' })).toBeVisible();
  await page.getByRole('button', { name: 'آماده انتشار', exact: true }).click();
  await expect(page.getByRole('button', { name: 'انتشار نسخه', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'انتشار نسخه', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'منتشرشده' })).toBeVisible();
  await page.getByRole('button', { name: 'تاریخچه نسخه‌ها', exact: true }).click();
  await expect(page.locator('.version-row')).toHaveCount(2);
  await page.locator('.version-row').nth(1).getByRole('button', { name: 'مشاهده نسخه' }).click();
  await expect(
    page
      .getByRole('dialog')
      .getByRole('heading', { name: `برنامه قدرت ${info.project.name}`, exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('dialog').locator('.wod-block')).toHaveCount(3);
  await page.getByRole('dialog').getByRole('button', { name: 'بستن' }).click();
  await page.goto(url);
  await expect(page.getByLabel('عنوان برنامه', { exact: true })).toHaveValue(
    `برنامه قدرت و تعادل ${info.project.name}`,
  );
  await expect(page.locator('.training-item')).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await mkdir('output/previews', { recursive: true });
  await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo(0, 0);
  });
  await page.screenshot({
    path: `output/previews/training-${info.project.name}.png`,
    fullPage: true,
    scale: 'css',
  });
});
