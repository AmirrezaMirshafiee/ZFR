import { z } from 'zod';
import { addDays, tehranDate } from './core';
import { dateOnlySchema, objectIdSchema } from './students';

export const freezeLabels = {
  pending: 'در انتظار تأیید',
  frozen: 'فریز فعال',
  withdrawn: 'لغو درخواست',
  rejected: 'رد درخواست',
  expired: 'مهلت گذشته',
  resumed: 'بازگشت زودتر',
  completed: 'پایان فریز',
} as const;
export type Freeze = {
  id: string;
  status: keyof typeof freezeLabels;
  requestedOn: string;
  requestedBy: 'coach' | 'student';
  resumeDate: string;
  startedOn: string | null;
  closedOn: string | null;
  days: number;
  reason: string;
  response: string;
};
export const freezeDays = (start: string, resume: string) =>
  Math.max(0, (Date.parse(resume) - Date.parse(start)) / 86400000);
export const freezeDate = z
  .string()
  .pipe(dateOnlySchema)
  .refine(
    (date) => date > tehranDate() && date <= addDays(tehranDate(), 365),
    'تاریخ بازگشت باید بین فردا و یک سال آینده باشد.',
  );
export const freezeSchema = z.strictObject({
  resumeDate: freezeDate,
  reason: z.string().trim().min(2).max(400),
});
export const freezeDecision = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('reject'),
    id: objectIdSchema,
    response: z.string().trim().min(2).max(400),
  }),
  z.strictObject({ action: z.enum(['approve', 'resume', 'withdraw']), id: objectIdSchema }),
]);
