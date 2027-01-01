import { expect, type Page } from '@playwright/test';
import { addDays, tehranDate } from '@zfr/shared';
import sharp from 'sharp';

export async function checkProgress(coach: Page, member: Page, other: Page, device: string) {
  const { user, csrfToken } = await (await member.request.get('/api/v1/auth/me')).json();
  const mine = '/api/v1/me/progress',
    path = '/coach/students/' + user.id + '?tab=progress';
  const headers = { Origin: new URL(member.url()).origin, 'X-ZFR-CSRF': csrfToken };
  const earlier = addDays(tehranDate(), -24);
  const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
  const fits = async (p: Page) =>
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const dialog = member.getByRole('dialog');
  const seeded = await member.request.post(mine, {
    headers,
    data: { date: earlier, values: { weightKg: 75, waistCm: 83 } },
  });
  expect(seeded.status()).toBe(201);
  await member.getByRole('tab', { name: 'پیشرفت' }).click();
  await button(member, 'ثبت اندازه‌ها').click();
  await expect(button(member, 'ذخیره اندازه‌ها')).toBeDisabled();
  await dialog.getByLabel('وزن (کیلوگرم)').fill('۷۲٫۵');
  await dialog.getByLabel('دور کمر (سانتی‌متر)').fill('۳');
  await button(member, 'ذخیره اندازه‌ها').click();
  await expect(dialog.getByRole('alert')).toContainText('دور کمر');
  await dialog.getByLabel('دور کمر (سانتی‌متر)').fill('۸۰');
  await dialog.getByLabel('یادداشت (اختیاری)').fill('ثبت صبح');
  await button(member, 'ذخیره اندازه‌ها').click();
  await expect(dialog).toHaveCount(0);
  await expect(member.getByRole('img', { name: /نمودار وزن/ })).toBeVisible();
  await member.locator('.pg-compare summary').click();
  await expect(member.locator('.pg-compare table')).toContainText('۲٫۵');
  await member.getByLabel('شاخص نمودار').selectOption('waistCm');
  await expect(member.locator('.pg-trend')).toContainText('۸۰');
  await fits(member);
  await member.screenshot({
    path: 'output/previews/progress-' + device + '.png',
    fullPage: true,
    scale: 'css',
  });
  await coach.goto(path);
  await expect(coach.getByText('ثبت صبح', { exact: true })).toBeVisible();
  await button(coach, 'ثبت بازخورد').first().click();
  await coach.getByLabel('متن بازخورد').fill('هفته آینده تکرار شود');
  await button(coach, 'ذخیره بازخورد').click();
  await expect(coach.locator('.pg-feedback')).toContainText('هفته آینده');
  await button(member, 'تازه‌سازی پیشرفت').click();
  await expect(member.locator('.pg-feedback')).toContainText('هفته آینده');
  await member
    .locator('article.pg-box')
    .filter({ hasText: 'ثبت صبح' })
    .getByRole('button', { name: 'ویرایش', exact: true })
    .click();
  await expect(dialog).toContainText('بازخورد قبلی');
  await dialog.getByLabel('وزن (کیلوگرم)').fill('۷۲');
  await button(member, 'ذخیره اندازه‌ها').click();
  await expect(member.locator('.pg-feedback')).toHaveCount(0);
  for (const p of [member, coach]) {
    await button(p, 'رکوردها').click();
    await expect(p.locator('.pg-stats')).not.toHaveCount(0);
    await expect(p.locator('.pg-trend')).toContainText('۲۲٫۵');
    await p.getByRole('button', { name: /بیشترین مقدار در یک ست/ }).click();
    await expect(p.locator('.pg-trend')).toContainText('ثانیه');
    await fits(p);
    await button(p, 'عکس‌ها').click();
    await expect(p.getByText('عکسی برای نمایش وجود ندارد')).toBeVisible();
  }
  const bytes = await sharp({
    create: { width: 40, height: 60, channels: 3, background: '#344455' },
  })
    .png()
    .toBuffer();
  await button(member, 'افزودن عکس').click();
  await expect(dialog.getByRole('checkbox')).not.toBeChecked();
  await expect(button(member, 'ذخیره عکس')).toBeDisabled();
  await dialog
    .locator('input[type=file]')
    .setInputFiles({ name: 'one.png', mimeType: 'image/png', buffer: bytes });
  await button(member, 'ذخیره عکس').click();
  await expect(member.locator('.pg-image img')).toBeVisible();
  const src = (await member.locator('.pg-image img').getAttribute('src'))!;
  expect((await other.request.get(src)).status()).toBe(404);
  const coachImage = src.replace('/me/', '/students/' + user.id + '/');
  expect((await coach.request.get(coachImage)).status()).toBe(404);
  await button(member, 'اشتراک با مربی').click();
  await button(member, 'تأیید').click();
  await expect(button(member, 'لغو دسترسی مربی')).toBeVisible();
  await button(coach, 'تازه‌سازی پیشرفت').click();
  await expect(coach.locator('.pg-image img')).toBeVisible();
  await button(member, 'لغو دسترسی مربی').click();
  await button(member, 'تأیید').click();
  await expect(button(member, 'اشتراک با مربی')).toBeVisible();
  expect((await coach.request.get(coachImage)).status()).toBe(404);
  await button(coach, 'تازه‌سازی پیشرفت').click();
  await expect(coach.locator('.pg-image img')).toHaveCount(0);
  const old = await member.request.post(mine + '/photos', {
    headers,
    multipart: {
      angle: 'front',
      date: earlier,
      file: { name: 'two.png', mimeType: 'image/png', buffer: bytes },
    },
  });
  expect(old.status()).toBe(201);
  await button(member, 'تازه‌سازی پیشرفت').click();
  await expect(member.locator('.pg-image img:visible')).toHaveCount(2);
  await fits(member);
  await button(member, 'حذف عکس').first().click();
  await button(member, 'تأیید حذف').click();
  await expect(member.locator('.pg-image img')).toHaveCount(1);
  await button(member, 'اندازه‌ها').click();
  await member
    .locator('.pg-box')
    .filter({ hasText: 'ثبت صبح' })
    .getByRole('button', { name: 'حذف', exact: true })
    .click();
  await button(member, 'تأیید حذف').click();
  await expect(member.getByText('ثبت صبح', { exact: true })).toHaveCount(0);
  expect(await (await other.request.get(mine)).json()).toEqual({ items: [], photos: [] });
}
