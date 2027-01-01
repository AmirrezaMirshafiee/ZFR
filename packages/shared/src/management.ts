import { z } from 'zod';
import { latinDigits, tehranDate } from './core';
import { fromJalaliInput, toJalaliInput } from './students';

export const reportKinds = ['income', 'debtors', 'students', 'renewals', 'programs'] as const;
export type ReportKind = (typeof reportKinds)[number];
export const reportLabels = {
  income: 'درآمد',
  debtors: 'بدهکاران',
  students: 'شاگردان',
  renewals: 'تمدیدها',
  programs: 'برنامه‌ها',
};
export const reportFilters: Record<ReportKind, Record<string, string>> = {
  income: { approved: 'تأییدشده', partial: 'ناقص با مجوز' },
  debtors: { exception: 'با مجوز', partial: 'بدون مجوز' },
  students: {
    frozen: 'عضویت فریز شده',
    freezeRequested: 'درخواست فریز',
    active: 'عضویت فعال',
    expired: 'منقضی',
    expiring: 'نزدیک انقضا',
    none: 'بدون عضویت',
    missing: 'بدون برنامه جاری',
    online: 'آنلاین',
    in_person: 'حضوری',
  },
  renewals: { paid: 'پرداخت‌شده', free: 'رایگان', exception: 'استثنا' },
  programs: { draft: 'پیش‌نویس', ready: 'آماده انتشار', published: 'منتشرشده', failed: 'خطای PDF' },
};
export function monthStart(today = tehranDate()) {
  return fromJalaliInput(toJalaliInput(today).slice(0, 8) + '01')!;
}
export type ReportRow = {
  id: string;
  name: string;
  date: string;
  label: string;
  detail: string;
  amount: number | null;
  href: string;
};
export type ReportPage = {
  items: ReportRow[];
  amount: number | null;
  total: number;
  page: number;
  pages: number;
};
export type Dashboard = {
  today: string;
  daily: number;
  monthly: number;
  receipts: number;
  counts: Record<
    | 'total'
    | 'active'
    | 'expired'
    | 'online'
    | 'in_person'
    | 'frozen'
    | 'freezeRequested'
    | 'expiring'
    | 'missing'
    | 'pending'
    | 'ready'
    | 'failed',
    number
  >;
  activity: { id: string; message: string; createdAt: string }[];
  trend: { date: string; amount: number }[];
};

export const messageLabels = {
  'program.published': 'انتشار برنامه',
  'payment.approved': 'تأیید پرداخت',
  'payment.partial': 'پرداخت ناقص',
  'payment.rejected': 'رد رسید',
  'membership.reminder': 'یادآوری عضویت',
};
export const defaultPanelMessages = {
  'program.published':
    '{name} عزیز، {message} برای دیدن تمرین‌ها و دریافت فایل برنامه، بخش «برنامه‌های من» را باز کنید.',
  'payment.approved':
    '{name} عزیز، پرداخت شما تأیید و عضویتتان تمدید شد. تاریخ شروع و پایان دوره را در بخش «پرداخت» ببینید.',
  'payment.partial':
    '{name} عزیز، مبلغ پرداختی کمتر از شهریهٔ دوره است و عضویتتان هنوز تمدید نشده است. برای بررسی مبلغ باقی‌مانده با مربی تماس بگیرید.',
  'payment.rejected':
    '{name} عزیز، رسید شما تأیید نشد. پیش از هر واریز مجدد، دلیل را در بخش «پرداخت» بخوانید و در صورت نیاز رسید اصلاح‌شده را بفرستید.',
  'membership.reminder':
    '{name} عزیز، {message} برای تمدید دوره و ادامهٔ تمرین با تیم ظفر، به بخش «پرداخت» بروید.',
} satisfies Record<keyof typeof messageLabels, string>;
export const smsSenderSchema = z
  .string()
  .trim()
  .max(20)
  .transform(latinDigits)
  .pipe(z.string().regex(/^(?:[0-9]{4,20})?$/, 'شماره خط ارسال را با ۴ تا ۲۰ رقم وارد کنید.'));
export const studioSchema = z.strictObject({
  smsSender: smsSenderSchema.optional(),
  revision: z.number().int().min(0),
  defaultDuration: z.number().int().min(1, 'حداقل یک ماه').max(24, 'حداکثر ۲۴ ماه'),
  reminderDays: z
    .array(z.union([z.literal(3), z.literal(1), z.literal(0)]))
    .max(3)
    .refine((a) => new Set(a).size === a.length),
  messages: z
    .partialRecord(
      z.enum(
        Object.keys(messageLabels) as [
          keyof typeof messageLabels,
          ...(keyof typeof messageLabels)[],
        ],
      ),
      z
        .string()
        .trim()
        .max(200)
        .regex(/^[^<>]*$/, 'کاراکتر غیرمجاز است.'),
    )
    .transform((messages) => ({ ...defaultPanelMessages, ...messages })),
  pdfTheme: z.enum(['classic', 'mono', 'ocean']),
  pdfFooter: z.string().trim().max(100),
  logo: z
    .string()
    .max(180000)
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/, 'تصویر معتبر نیست.')
    .nullable(),
});
export type StudioSettings = z.infer<typeof studioSchema>;
export const studioDefaults: StudioSettings = {
  revision: 0,
  defaultDuration: 1,
  reminderDays: [3, 1, 0],
  messages: defaultPanelMessages,
  pdfTheme: 'classic',
  pdfFooter: '',
  logo: null,
};
export type SmsInfo = {
  connected: boolean;
  credit: number | null;
  smsCount: number | null;
  rates: { operator: string; rial: number }[];
  patternCount: number | null;
  sender: boolean;
  configured: string[];
};

export type Operations = {
  localOnly: boolean;
  freezeActive: boolean;
  lastFreezeCheck: string | null;
  deferred: number;
  workerActive: boolean;
  queued: number;
  failed: number;
  backupEnabled: boolean;
  lastBackup: string | null;
  smsAccepted: number;
  smsFailed: number;
  lastDispatch: string | null;
};
