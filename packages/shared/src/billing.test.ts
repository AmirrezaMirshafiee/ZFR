import { describe, it, expect } from 'vitest';
import {
  membershipState,
  nextPeriod,
  parseToman,
  cardNumberSchema,
  fromJalaliInput,
  toJalaliInput,
} from './index';
describe('billing calendar and amounts', () => {
  it.each([
    ['۱۴۰۳/۱۲/۰۱', '1403/12/30'],
    ['۱۴۰۴/۱۲/۰۱', '1404/12/29'],
    ['۱۴۰۵/۰۱/۰۱', '1405/01/31'],
    ['۱۴۰۵/۰۷/۰۱', '1405/07/30'],
  ])('includes the last day of the Persian month starting %s', (start, end) => {
    const today = fromJalaliInput(start)!;
    expect(toJalaliInput(nextPeriod(today, null, 1).endDate)).toBe(end);
  });
  it('counts today and rolls an early renewal into the next Persian year', () => {
    const today = fromJalaliInput('1403/12/30')!;
    expect(membershipState(today, today)).toBe('expiring');
    expect(toJalaliInput(nextPeriod(today, today, 1).startDate)).toBe('1404/01/01');
    expect(nextPeriod(today, '2020-01-01', 1).startDate).toBe(today);
    expect(membershipState(today, '2020-01-01')).toBe('expired');
  });
  it('normalizes grouped toman and checks the card number', () => {
    expect(parseToman('۱٬۸۰۰٬۰۰۰')).toBe(18000000);
    for (const n of ['-1', '1.2', '1e5', '12,34', '100000001'])
      expect(() => parseToman(n)).toThrow();
    expect(cardNumberSchema.parse('۴۱۱۱ ۱۱۱۱ ۱۱۱۱ ۱۱۱۱')).toBe('4111111111111111');
    expect(cardNumberSchema.safeParse('4111111111111112').success).toBe(false);
  });
});
