import { test, expect } from '@playwright/test';

test('theme works without public JavaScript and survives hydration, refresh and logout', async ({
  page,
  request,
}, info) => {
  test.setTimeout(150000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const html = page.locator('html');
  const fit = async () =>
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll('.dialog-body,.list-controls')].every(
            (e) => e.scrollWidth <= e.clientWidth + 1,
          ),
      ),
    ).toBe(true);
  const shot = async (name: string) => {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: 'output/previews/' + name + '-' + info.project.name + '.png',
      scale: 'css',
    });
  };
  expect(
    (
      await request.post('/theme?mode=dark', { headers: { Origin: 'https://example.org' } })
    ).status(),
  ).toBe(403);
  await page.goto('/');
  await expect(page.getByAltText('لوگوی تیم ظفر')).toHaveAttribute('src', '/icon.svg');
  await page.getByRole('button', { name: 'فعال کردن تم تیره' }).click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await fit();
  await shot('home-dark');
  await page.goto('/login');
  await expect(page.getByLabel('شماره موبایل')).toBeEnabled();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'فعال کردن تم روشن' }).click();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect
    .poll(async () => (await page.context().cookies()).find((c) => c.name === 'zfr_theme')?.value)
    .toBe('light');
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await page.getByLabel('شماره موبایل').fill('09120000001');
  await page.getByLabel('رمز عبور', { exact: true }).fill('E2e-test-password-42');
  await page.getByRole('button', { name: 'ورود به حساب' }).click();
  await expect(page).toHaveURL(/\/coach$/);
  await page.goto('/coach/students');
  const bar = page.getByRole('search', { name: 'فیلتر شاگردان' });
  const apply = bar.getByRole('button', { name: 'اعمال فیلتر' });
  await expect(apply).toBeEnabled();
  await fit();
  await shot('filters-light');
  await bar.getByRole('searchbox').fill('تستی بدون نتیجه');
  await bar.getByLabel('مرتب‌سازی').selectOption('name');
  await apply.click();
  await expect(page.getByRole('heading', { name: 'شاگردی با این مشخصات پیدا نشد' })).toBeVisible();
  await bar.getByRole('button', { name: 'پاک کردن فیلترها' }).click();
  await expect(bar.getByRole('searchbox')).toHaveValue('');
  await expect(bar.getByLabel('مرتب‌سازی')).toHaveValue('newest');
  await expect(page.locator('.student-name').first()).toBeVisible();
  await page.getByRole('button', { name: 'فعال کردن تم تیره' }).click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await shot('filters-dark');
  await page.goto('/coach/exercises');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  const add = page.getByRole('button', { name: 'حرکت تازه', exact: true });
  await add.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('سطح', { exact: true }).selectOption('advanced');
  await expect(dialog.getByLabel('سطح', { exact: true })).toHaveValue('advanced');
  await fit();
  await shot('exercise-modal');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(add).toBeFocused();
  await page.goto('/coach/programs');
  await page.getByRole('button', { name: 'برنامه تازه', exact: true }).click();
  const start = dialog.getByRole('button', { name: 'شروع دوره', exact: true });
  await start.click();
  await expect(page.locator('[role=dialog]')).toHaveCount(2);
  await expect(page.getByRole('grid')).toBeVisible();
  await fit();
  await shot('calendar-modal');
  await page.keyboard.press('Escape');
  await expect(page.locator('[role=dialog]')).toHaveCount(1);
  await expect(start).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  for (const path of ['/coach/calendar', '/coach/notifications']) {
    await page.goto(path);
    if (path.endsWith('/notifications')) {
      await expect(page.getByText(/پیام خوانده‌نشده/)).toBeVisible();
      await page.reload();
      await expect(page.getByText(/پیام خوانده‌نشده/)).toBeVisible();
    }
    await expect(page.getByRole('search')).toBeVisible();
    await expect(page.getByRole('button', { name: 'اعمال فیلتر' })).toBeEnabled();
    await fit();
  }
  const otherTab = await page.context().newPage();
  await otherTab.goto('/coach/students');
  await expect(otherTab.locator('.student-name').first()).toBeVisible();
  await page.goto('/coach/account');
  await page.getByRole('main').getByRole('button', { name: 'خروج از حساب' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(otherTab).toHaveURL(/\/login$/);
  await expect(otherTab.locator('.student-name')).toHaveCount(0);
  await otherTab.close();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(
    '09120000001',
  );
  expect(errors).toEqual([]);
});
