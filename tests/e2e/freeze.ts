import { expect, type Page } from '@playwright/test';
import { addDays, formatPersianDate } from '@zfr/shared';

export async function checkFreeze(
  coach: Page,
  member: Page,
  other: Page,
  versionId: string,
  device: string,
) {
  const user = (await (await member.request.get('/api/v1/auth/me')).json()).user;
  const profile = '/coach/students/' + user.id;
  const membership = async () => await (await member.request.get('/api/v1/me/membership')).json();
  const initial = await membership();
  const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
  const panel = (p: Page) => p.locator('#membership-freeze');
  const request = async () => {
    await button(member, 'درخواست فریز').click();
    await expect(button(member, 'ارسال درخواست')).toBeDisabled();
    await member.getByLabel('دلیل فریز').fill('سفر یک هفته‌ای');
    await expect(member.getByRole('dialog')).toContainText(
      formatPersianDate(addDays(initial.through, 7)),
    );
    await button(member, 'ارسال درخواست').click();
    await expect(panel(member)).toContainText('در انتظار تأیید');
  };
  await member.goto('/student/payments');
  await request();
  await button(member, 'لغو درخواست').click();
  await button(member, 'تأیید لغو درخواست').click();
  await request();
  await coach.goto(profile);
  await button(coach, 'رد درخواست').click();
  await expect(button(coach, 'ثبت دلیل و رد درخواست')).toBeDisabled();
  await coach.getByLabel('دلیل رد', { exact: true }).fill('زمان دیگری انتخاب شود');
  await button(coach, 'ثبت دلیل و رد درخواست').click();
  await expect(button(coach, 'فریز عضویت')).toBeVisible();
  await member.reload();
  await panel(member).locator('summary').click();
  await expect(panel(member)).toContainText('زمان دیگری انتخاب شود');
  await request();
  await coach.goto('/coach/reports?kind=students&filter=freezeRequested');
  const person = coach.locator('.report-line').filter({ hasText: user.name });
  await expect(person).toContainText('درخواست فریز');
  await person.click();
  await button(coach, 'تأیید فریز').click();
  await button(coach, 'تأیید و شروع فریز').click();
  await expect(panel(coach)).toContainText('عضویت فریز شده');
  await expect(panel(coach)).toContainText('۷ روز');
  expect(await coach.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect((await membership()).through).toBe(addDays(initial.through, 7));
  expect((await (await other.request.get('/api/v1/me/membership')).json()).freezes).toEqual([]);
  await member.goto('/student');
  await expect(member.locator('.freeze-banner')).toBeVisible();
  await expect(member.locator('.run-resume')).toHaveCount(0);
  await member.goto('/student/programs/' + versionId);
  await expect(member.getByText(/عضویت فریز است. ثبت تمرین/)).toBeVisible();
  await expect(button(member, 'ادامه تمرین')).toHaveCount(0);
  await member.goto('/student/account');
  await expect(panel(member)).toContainText('عضویت فریز شده');
  await panel(member).evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await member.screenshot({ path: 'output/previews/freeze-' + device + '.png', scale: 'css' });
  expect(await member.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
    true,
  );
  await button(member, 'بازگشت زودتر').click();
  await expect(member.getByRole('dialog')).toContainText(formatPersianDate(initial.through));
  await button(member, 'پایان فریز و بازگشت').click();
  await expect(button(member, 'درخواست فریز')).toBeVisible();
  expect((await membership()).through).toBe(initial.through);
  await coach.goto(profile);
  await button(coach, 'فریز عضویت').click();
  await coach.getByLabel('دلیل فریز').fill('توقف به درخواست شاگرد');
  await button(coach, 'شروع فریز').click();
  await button(coach, 'بازگشت زودتر').click();
  await button(coach, 'پایان فریز و بازگشت').click();
  await expect(button(coach, 'فریز عضویت')).toBeVisible();
  await member.goto('/student');
  await expect(member.locator('.run-resume')).toBeVisible();
  expect((await membership()).through).toBe(initial.through);
}
