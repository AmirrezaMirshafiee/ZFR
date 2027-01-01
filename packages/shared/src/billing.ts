import { z } from 'zod';
import { addDays, addJalaliMonths, latinDigits, tehranDate, tomanToRial } from './core';
import { dateOnlySchema, objectIdSchema } from './students';

export const paymentLabels = {
  pending: 'در انتظار بررسی',
  approved: 'تأییدشده',
  rejected: 'ردشده',
  partial: 'پرداخت ناقص',
} as const;
export const membershipLabels = {
  frozen: 'فریز شده',
  none: 'بدون عضویت',
  active: 'فعال',
  expiring: 'نزدیک پایان',
  expired: 'منقضی',
} as const;
export const methodLabels = {
  card: 'کارت‌به‌کارت',
  cash: 'نقدی',
  pos: 'کارت‌خوان',
  transfer: 'واریز دستی',
  free: 'معاف از شهریه',
} as const;
export const rialSchema = z.number().int().min(0).max(1_000_000_000);
export function parseToman(value: string) {
  const n = latinDigits(value.trim());
  if (!/^(?:\d+|\d{1,3}(?:[,٬]\d{3})+)$/.test(n))
    throw new Error('مبلغ را به تومان و بدون اعشار وارد کنید.');
  const amount = Number(n.replace(/[,٬]/g, ''));
  if (amount > 100_000_000) throw new Error('حداکثر مبلغ ۱۰۰ میلیون تومان است.');
  return tomanToRial(amount);
}
export const cardNumberSchema = z
  .string()
  .max(30)
  .transform((v) => latinDigits(v).replace(/[\s-]/g, ''))
  .pipe(
    z
      .string()
      .regex(/^\d{16}$/, 'شماره کارت باید ۱۶ رقم باشد.')
      .refine((v) => {
        if (/^(\d)\1+$/.test(v)) return false;
        return (
          [...v].reduce((sum, d, i) => {
            const n = Number(d) * (i % 2 === 0 ? 2 : 1);
            return sum + (n > 9 ? n - 9 : n);
          }, 0) %
            10 ===
          0
        );
      }, 'شماره کارت معتبر نیست.'),
  );
const cardSchema = z.strictObject({
  number: cardNumberSchema,
  holder: z.string().trim().min(2).max(90),
  bank: z.string().trim().min(2).max(60),
  note: z.string().trim().max(300).default(''),
});
export const billingSettingsSchema = z.strictObject({
  card: cardSchema.nullable(),
  defaultFee: rialSchema.positive().nullable(),
  revision: z.number().int().nonnegative(),
});
export type BillingSettings = z.infer<typeof billingSettingsSchema>;
const paidAt = dateOnlySchema.refine(
  (v) => v >= '1900-01-01' && v <= tehranDate(),
  'تاریخ واریز معتبر نیست.',
);
const trackingNo = z
  .string()
  .trim()
  .max(40)
  .transform((v) => latinDigits(v).replace(/\s/g, ''))
  .pipe(z.string().regex(/^(?:[0-9]{3,32})?$/, 'کد پیگیری باید ۳ تا ۳۲ رقم باشد.'))
  .default('');
const cardLast4 = z
  .string()
  .trim()
  .transform(latinDigits)
  .pipe(z.string().regex(/^(?:\d{4})?$/, 'چهار رقم آخر کارت را بررسی کنید.'))
  .default('');
const reason = z.string().trim().min(3, 'دلیل را بنویسید.').max(500);
const months = z.number().int().min(1).max(24);
const quote = { expectedFee: rialSchema, months, settingsRevision: z.number().int().nonnegative() };
export const receiptSchema = z.strictObject({
  ...quote,
  receiptFileId: objectIdSchema,
  debtId: objectIdSchema.optional(),
  amount: rialSchema.positive(),
  paidAt,
  trackingNo,
  cardLast4,
});
export const approveSchema = z
  .strictObject({ discount: rialSchema.default(0), reason: reason.optional() })
  .refine((v) => !v.discount || !!v.reason, 'برای تخفیف دلیل بنویسید.');
export const rejectSchema = z.strictObject({ reason });
export const partialSchema = z.strictObject({ reason, exception: z.boolean().default(false) });
export const manualSchema = z
  .strictObject({
    ...quote,
    studentId: objectIdSchema,
    requestId: z.uuid(),
    method: z.enum(['cash', 'pos', 'transfer']),
    amount: rialSchema.positive(),
    paidAt,
    trackingNo,
    discount: rialSchema.default(0),
    reason: reason.optional(),
    exception: z.boolean().default(false),
  })
  .refine((v) => !(v.discount || v.exception) || !!v.reason, 'برای تخفیف یا استثنا دلیل بنویسید.');
export const settlementSchema = z.strictObject({
  requestId: z.uuid(),
  method: z.enum(['cash', 'pos', 'transfer']),
  amount: rialSchema.positive(),
  expectedBalance: rialSchema.positive(),
  paidAt,
  trackingNo,
});
export type Debt = {
  id: string;
  balance: number;
  paidAt: string;
  months: number;
  extended: boolean;
};
export function debtBalance(p: {
  amountDueSnapshot: number;
  discount?: number;
  amount: number;
  settledAmount?: number;
}) {
  return Math.max(0, p.amountDueSnapshot - (p.discount ?? 0) - p.amount - (p.settledAmount ?? 0));
}
export const periodSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('free'), requestId: z.uuid(), months, reason }),
  z.strictObject({ kind: z.literal('exception'), paymentId: objectIdSchema, reason }),
]);

export function nextPeriod(today: string, through: string | null, months: number) {
  const startDate = through && through >= today ? addDays(through, 1) : today;
  return { startDate, endDate: addDays(addJalaliMonths(startDate, months), -1) };
}
export function membershipState(today: string, through: string | null) {
  if (!through) return 'none';
  if (through < today) return 'expired';
  return through <= addDays(today, 3) ? 'expiring' : 'active';
}
export type PaymentStatus = keyof typeof paymentLabels;
export type Term = { startDate: string; endDate: string; kind: 'paid' | 'free' | 'exception' };
export type Payment = {
  id: string;
  studentId: string;
  studentName: string;
  amount: number;
  amountDueSnapshot: number;
  months: number;
  paidAt: string;
  createdAt: string;
  trackingNo: string;
  cardLast4?: string;
  receiptFileId?: string;
  receiptMime?: string;
  method: keyof typeof methodLabels;
  status: PaymentStatus;
  reviewedAt?: string;
  reason?: string;
  discount: number;
  debtId?: string;
  debtDate?: string;
  settledAmount?: number;
  settledAt?: string;
  duplicateTracking?: boolean;
  period?: Term;
};
export type Membership = {
  freezes: import('./freeze').Freeze[];
  canFreeze: boolean;
  status: keyof typeof membershipLabels;
  through: string | null;
  next: { startDate: string; endDate: string };
  fee: number | null;
  months: number;
  settingsRevision: number;
  card: BillingSettings['card'];
  pending: boolean;
  debts?: Debt[];
};
