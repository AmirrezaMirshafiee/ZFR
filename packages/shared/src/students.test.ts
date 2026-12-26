import { describe, it, expect } from 'vitest';
import {
  createStudentSchema,
  updateSelfProfileSchema,
  studentListSchema,
  normalizeSearch,
  fromJalaliInput,
  toJalaliInput,
  jalaliMonthGrid,
} from './index';

describe('student contracts', () => {
  it('places Saturday first and handles leap Esfand in the date picker', () => {
    expect(jalaliMonthGrid(1403, 1).offset).toBe(4);
    expect(jalaliMonthGrid(1403, 12).days).toHaveLength(30);
    expect(jalaliMonthGrid(1404, 12).days).toHaveLength(29);
    expect(() => jalaliMonthGrid(1403, 13)).toThrow();
  });
  it('normalizes Persian search and Jalali birth dates', () => {
    expect(normalizeSearch('  علي كريمي‌ ۱۲ ')).toBe('علی کریمی 12');
    expect(fromJalaliInput('۱۳۸۰/۰۱/۱۵')).toBe('2001-04-04');
    expect(toJalaliInput('2001-04-04')).toBe('1380/01/15');
    expect(fromJalaliInput('')).toBeNull();
  });
  it.each(['1400/12/30', '1405/13/01', '1405/00/10', '1405/01/32', '2001-04-04'])(
    'rejects invalid Jalali date %s',
    (date) => {
      expect(() => fromJalaliInput(date)).toThrow();
    },
  );
  it('rejects impossible/future birth dates and invalid money/durations', () => {
    const body = { name: 'شاگرد نمونه', mobile: '۰۹۱۲۳۴۵۶۷۸۹' };
    expect(createStudentSchema.parse(body)).toMatchObject({
      mobile: '09123456789',
      feeOverride: null,
      defaultDuration: 1,
    });
    for (const extra of [
      { birthDate: '2001-02-29' },
      { birthDate: '2999-01-01' },
      { feeOverride: -10 },
      { feeOverride: 0.1 },
      { defaultDuration: 0 },
      { defaultDuration: 25 },
      { role: 'coach' },
    ]) {
      expect(createStudentSchema.safeParse({ ...body, ...extra }).success).toBe(false);
    }
    expect(createStudentSchema.parse({ ...body, feeOverride: 0 }).feeOverride).toBe(0);
  });
  it('restricts self edits and bounds pagination', () => {
    expect(updateSelfProfileSchema.safeParse({ revision: 0, name: 'نام تازه' }).success).toBe(true);
    for (const field of [
      'role',
      'mobile',
      'feeOverride',
      'status',
      'type',
      'defaultDuration',
      'userId',
    ]) {
      expect(updateSelfProfileSchema.safeParse({ revision: 0, [field]: 'x' }).success).toBe(false);
    }
    for (const query of [
      { page: '0' },
      { limit: '1001' },
      { status: 'deleted' },
      { q: { $ne: '' } },
    ])
      expect(studentListSchema.safeParse(query).success).toBe(false);
  });
});
