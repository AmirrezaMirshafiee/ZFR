import { test, expect } from '@playwright/test';

test('public SEO and response protections do not expose private routes', async ({
  page,
  request,
}) => {
  const response = await page.goto('/');
  const csp = response!.headers()['content-security-policy']!;
  expect(csp).toContain("'strict-dynamic'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
  const nonce = csp.match(/'nonce-([^']+)'/)![1];
  expect(
    await page
      .locator('script[type="application/ld+json"]')
      .evaluate((el) => (el as HTMLScriptElement).nonce),
  ).toBe(nonce);
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'index, follow');
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
    'href',
    /^http:\/\/localhost:3000\/?$/,
  );
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await expect(page.locator('script:not([type="application/ld+json"])')).toHaveCount(0);
  await page.getByText('چطور وارد پنل تمرین شوم؟').click();
  await expect(page.locator('details[open] p')).toContainText('ورود با رمز');
  const robots = await request.get('/robots.txt');
  expect(await robots.text()).toContain('Disallow: /coach');
  const sitemap = await request.get('/sitemap.xml');
  expect(await sitemap.text()).not.toContain('/coach');
  const privateResponse = await page.goto('/login');
  expect(privateResponse!.headers()['x-robots-tag']).toContain('noindex');
  expect(privateResponse!.headers()['content-security-policy']).not.toContain(`'nonce-${nonce}'`);
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'noindex, nofollow');
  await expect(page.getByLabel('شماره موبایل')).toBeEnabled();
});

test('invalid forms stay local and pending submissions lock once then recover on failure', async ({
  page,
}, info) => {
  test.setTimeout(120000);
  await page.goto('/login');
  await page.getByLabel('شماره موبایل').fill('09120000001');
  await page.getByLabel('رمز عبور', { exact: true }).fill('E2e-test-password-42');
  await page.getByRole('button', { name: 'ورود به حساب' }).click();
  await expect(page).toHaveURL(/\/coach$/);
  await page.goto('/coach/exercises');
  await page.getByRole('button', { name: 'حرکت تازه', exact: true }).click();
  const dialog = page.getByRole('dialog'),
    submit = dialog.getByRole('button', { name: 'ذخیره حرکت' });
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/exercises', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    calls++;
    await gate;
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'TEST', message: 'خطای آزمایشی؛ دوباره تلاش کنید.' } }),
    });
  });
  try {
    await submit.click();
    expect(calls).toBe(0);
    await expect(dialog.getByLabel('نام فارسی حرکت')).toHaveAttribute('aria-invalid', 'true');
    await dialog.getByLabel('نام فارسی حرکت').fill('حرکت اعتبارسنجی');
    await dialog.getByLabel('عضله هدف', { exact: true }).fill('پا');
    await dialog.getByLabel('لینک ویدئو (HTTPS)').fill('javascript:alert(1)');
    await submit.click();
    expect(calls).toBe(0);
    await expect(dialog.getByLabel('لینک ویدئو (HTTPS)')).toHaveAttribute('aria-invalid', 'true');
    await dialog.getByLabel('لینک ویدئو (HTTPS)').fill('');
    await submit.click();
    await expect(submit).toBeDisabled();
    await expect(submit).toHaveAttribute('aria-busy', 'true');
    await dialog.locator('form').evaluate((form) => {
      (form as HTMLFormElement).requestSubmit();
      (form as HTMLFormElement).requestSubmit();
    });
    await expect.poll(() => calls).toBe(1);
    release();
    await expect(dialog.getByRole('alert')).toContainText('خطای آزمایشی');
    await expect(submit).toBeEnabled();
    await page.unroute('**/api/v1/exercises');
    const payload = `<img src=x onerror=window.__xss=1> ${info.project.name}`;
    await dialog.getByLabel('نام فارسی حرکت').fill(payload);
    await submit.click();
    await expect(dialog).not.toBeVisible();
    await expect(page.getByRole('heading', { name: payload, exact: true })).toBeVisible();
    await expect(page.locator('.exercise-card img[src=x]')).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as Window & { __xss?: number }).__xss),
    ).toBeUndefined();
  } finally {
    release();
  }
});
