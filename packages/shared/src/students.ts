import { z } from 'zod';
import jalaali from 'jalaali-js';
import { latinDigits, mobileSchema, tehranDate } from './core';

export const normalizeSearch = (text: string) =>
  latinDigits(text)
    .normalize('NFKC')
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u200c\u200d\s]+/g, ' ')
    .trim()
    .toLowerCase();
export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'شناسه معتبر نیست.');
export const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'تاریخ معتبر نیست.')
  .refine((value) => {
    const date = new Date(`${value}T12:00:00Z`);
    return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
  }, 'تاریخ معتبر نیست.');
const birthDateSchema = dateOnlySchema
  .refine(
    (value) => value >= '1900-01-01' && value <= tehranDate(),
    'تاریخ تولد باید بین سال ۱۹۰۰ و امروز باشد.',
  )
  .nullable();
const profileFields = {
  name: z.string().trim().min(2, 'نام را کامل وارد کنید.').max(100),
  birthDate: birthDateSchema,
  goal: z.string().trim().max(500),
  limitations: z.string().trim().max(2000),
  heightCm: z.number().min(50).max(250).nullable(),
  weightKg: z.number().min(10).max(400).nullable(),
};
const coachFields = {
  ...profileFields,
  mobile: mobileSchema,
  type: z.enum(['in_person', 'online']),
  level: z.enum(['beginner', 'intermediate', 'advanced']),
  feeOverride: z.number().int().min(0).max(1_000_000_000).nullable(),
  defaultDuration: z.number().int().min(1).max(24),
};
export const createStudentSchema = z
  .object({
    ...coachFields,
    birthDate: birthDateSchema.default(null),
    goal: profileFields.goal.default(''),
    limitations: profileFields.limitations.default(''),
    heightCm: profileFields.heightCm.default(null),
    weightKg: profileFields.weightKg.default(null),
    type: coachFields.type.default('in_person'),
    level: coachFields.level.default('beginner'),
    feeOverride: coachFields.feeOverride.default(null),
    defaultDuration: coachFields.defaultDuration.default(1),
  })
  .strict();
export const updateStudentSchema = z
  .object({ ...coachFields, avatarFileId: objectIdSchema.nullable() })
  .partial()
  .extend({ revision: z.number().int().min(0) })
  .strict();
export const updateSelfProfileSchema = z
  .object({ ...profileFields, avatarFileId: objectIdSchema.nullable() })
  .partial()
  .extend({ revision: z.number().int().min(0) })
  .strict();
export const studentListSchema = z
  .object({
    q: z
      .string()
      .trim()
      .max(80)
      .refine((v) => !v.includes(String.fromCharCode(0)))
      .default(''),
    type: z.enum(['all', 'in_person', 'online']).default('all'),
    status: z.enum(['all', 'active', 'inactive', 'archived']).default('all'),
    sort: z.enum(['newest', 'oldest', 'name']).default('newest'),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export const noteSchema = z
  .object({ text: z.string().trim().min(1, 'متن یادداشت خالی است.').max(5000) })
  .strict();
export type StudentInput = z.infer<typeof createStudentSchema>;
export type Student = StudentInput & {
  id: string;
  status: 'active' | 'inactive' | 'archived';
  avatarFileId: string | null;
  revision: number;
  archivedAt: string | null;
  createdAt: string;
};
export type StudentList = {
  items: Student[];
  total: number;
  page: number;
  limit: number;
  pages: number;
};
export type CoachNote = { id: string; text: string; authorName: string; createdAt: string };
export type NotesPage = { items: CoachNote[]; total: number; page: number; pages: number };
export type StudentCredentials = { student: Student; temporaryPassword: string };
export const studentTypeLabels = { in_person: 'حضوری', online: 'آنلاین' } as const;
export const studentStatusLabels = {
  active: 'فعال',
  inactive: 'غیرفعال',
  archived: 'آرشیوشده',
} as const;
export const studentLevelLabels = {
  beginner: 'مبتدی',
  intermediate: 'متوسط',
  advanced: 'پیشرفته',
} as const;
export function toJalaliInput(date: string | null): string {
  if (!date) return '';
  dateOnlySchema.parse(date);
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const j = jalaali.toJalaali(y, m, d);
  return `${j.jy}/${String(j.jm).padStart(2, '0')}/${String(j.jd).padStart(2, '0')}`;
}
export function fromJalaliInput(value: string): string | null {
  if (!value.trim()) return null;
  const normalized = latinDigits(value.trim());
  if (!/^\d{4}\/\d{1,2}\/\d{1,2}$/.test(normalized))
    throw new Error('تاریخ شمسی را به صورت ۱۳۸۰/۰۱/۱۵ وارد کنید.');
  const [jy, jm, jd] = normalized.split('/').map(Number) as [number, number, number];
  if (!jalaali.isValidJalaaliDate(jy, jm, jd)) throw new Error('تاریخ شمسی معتبر نیست.');
  const g = jalaali.toGregorian(jy, jm, jd);
  return `${g.gy}-${String(g.gm).padStart(2, '0')}-${String(g.gd).padStart(2, '0')}`;
}

export const jalaliMonths = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];
export function jalaliMonthGrid(year: number, month: number) {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !jalaali.isValidJalaaliDate(year, month, 1)
  )
    throw new RangeError('Invalid Jalali month');
  const first = fromJalaliInput(`${year}/${month}/1`)!;
  return {
    offset: (new Date(`${first}T12:00:00Z`).getUTCDay() + 1) % 7,
    days: Array.from({ length: jalaali.jalaaliMonthLength(year, month) }, (_, index) => ({
      day: index + 1,
      date: fromJalaliInput(`${year}/${month}/${index + 1}`)!,
    })),
  };
}
