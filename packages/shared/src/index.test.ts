import { describe, it, expect } from 'vitest';
import {
  normalizeMobile,
  mobileSchema,
  tehranDate,
  addDays,
  addJalaliMonths,
  tomanToRial,
  formatToman,
  formatPersianDate,
} from './index';
describe('shared contracts', () => {
  it.each(['۰۹۱۲۳۴۵۶۷۸۹', '٠٩١٢٣٤٥٦٧٨٩', '+98 912 345 6789', '00989123456789'])(
    'normalizes %s',
    (mobile) => expect(mobileSchema.parse(mobile)).toBe('09123456789'),
  );
  it('rejects malformed or non-Iranian numbers', () => {
    expect(mobileSchema.safeParse('0912<script>').success).toBe(false);
    expect(mobileSchema.safeParse('+1 202 555 0101').success).toBe(false);
    expect(normalizeMobile('0912 345 6789')).toBe('09123456789');
  });
  it('uses the Tehran day at a UTC day boundary', () => {
    expect(tehranDate(new Date('2026-12-24T20:29:59Z'))).toBe('2026-12-24');
    expect(tehranDate(new Date('2026-12-24T20:30:00Z'))).toBe('2026-12-25');
  });
  it('handles year and leap-day boundaries', () => {
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('rejects impossible dates', () => {
    expect(() => addDays('2026-02-30', 1)).toThrow();
    expect(() => addDays('2026-12-24garbage', 1)).toThrow();
  });
  it('clamps a Persian month to its actual length', () => {
    expect(addJalaliMonths('2024-09-21', 1)).toBe('2024-10-21');
    expect(addJalaliMonths('2025-02-18', 1)).toBe('2025-03-20');
  });
  it('converts whole toman to safe integer rial', () => {
    expect(tomanToRial(1800000)).toBe(18000000);
    expect(formatToman(18000000)).toBe('۱٬۸۰۰٬۰۰۰ تومان');
    expect(formatToman(15)).toBe('۱٫۵ تومان');
  });
  it.each([-1, 1.1, NaN, Infinity, Number.MAX_SAFE_INTEGER])('rejects unsafe amount %s', (n) =>
    expect(() => tomanToRial(n)).toThrow(),
  );
  it('formats Persian dates', () => expect(formatPersianDate('2026-12-24')).toContain('۱۴۰۵'));
});
