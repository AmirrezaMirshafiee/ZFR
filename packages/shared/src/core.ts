import { z } from 'zod';
import jalaali from 'jalaali-js';

export const TIME_ZONE = 'Asia/Tehran';
export function latinDigits(value: string) {
  return value
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632));
}
export function normalizeMobile(value: string) {
  return latinDigits(value)
    .replace(/[\s()-]/g, '')
    .replace(/^(?:\+98|0098)/, '0');
}
export const mobileSchema = z
  .string()
  .max(40)
  .transform(normalizeMobile)
  .pipe(z.string().regex(/^09\d{9}$/, 'شماره موبایل معتبر وارد کنید.'));
export const passwordSchema = z
  .string()
  .min(12, 'رمز باید حداقل ۱۲ نویسه باشد.')
  .max(128, 'رمز بیش از حد طولانی است.');
export const loginSchema = z.object({ mobile: mobileSchema, password: z.string().min(1).max(128) });
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});
export const otpRequestSchema = z.object({ mobile: mobileSchema });
export const otpVerifySchema = z.object({
  mobile: mobileSchema,
  code: z
    .string()
    .transform(latinDigits)
    .pipe(z.string().regex(/^\d{4,8}$/)),
  newPassword: passwordSchema,
});
export const roles = ['coach', 'assistant', 'student'] as const;
export type Role = (typeof roles)[number];
export type AuthUser = {
  id: string;
  name: string;
  mobile: string;
  role: Role;
  permissions: string[];
  mustChangePassword: boolean;
};
export type AuthResponse = { user: AuthUser; csrfToken: string };
export type ApiErrorBody = {
  error: { code: string; message: string; fields?: Record<string, string[]> };
};

export function tomanToRial(toman: number): number {
  if (!Number.isSafeInteger(toman) || toman < 0 || !Number.isSafeInteger(toman * 10))
    throw new RangeError('Invalid toman amount');
  return toman * 10;
}
const tomanFormatter = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 1 });
const persianFormatter = new Intl.DateTimeFormat('fa-IR', {
  timeZone: TIME_ZONE,
  dateStyle: 'long',
});
const tehranFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
export function formatToman(rial: number): string {
  if (!Number.isSafeInteger(rial) || rial < 0) throw new RangeError('Invalid rial amount');
  return `${tomanFormatter.format(rial / 10)} تومان`;
}
export function tehranDate(instant = new Date()): string {
  return tehranFormatter.format(instant);
}
function parseDate(date: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new RangeError('Invalid date');
  const parsed = new Date(`${date}T12:00:00Z`);
  if (!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== date)
    throw new RangeError('Invalid date');
  return parsed;
}
export function addDays(date: string, days: number) {
  if (!Number.isInteger(days)) throw new RangeError('Invalid day count');
  const parsed = parseDate(date);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}
export function formatPersianDate(date: string) {
  return persianFormatter.format(parseDate(date));
}
export function addJalaliMonths(date: string, months: number): string {
  if (!Number.isInteger(months)) throw new RangeError('Invalid month count');
  const d = parseDate(date);
  const j = jalaali.toJalaali(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  const monthIndex = j.jy * 12 + j.jm - 1 + months;
  const jy = Math.floor(monthIndex / 12),
    jm = (((monthIndex % 12) + 12) % 12) + 1;
  const g = jalaali.toGregorian(jy, jm, Math.min(j.jd, jalaali.jalaaliMonthLength(jy, jm)));
  return `${g.gy}-${String(g.gm).padStart(2, '0')}-${String(g.gd).padStart(2, '0')}`;
}
