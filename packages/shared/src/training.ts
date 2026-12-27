import { z } from 'zod';
import { dateOnlySchema, objectIdSchema } from './students';
const text = (max: number) => z.string().trim().max(max);
export const exerciseSchema = z
  .object({
    nameFa: text(120).min(2),
    nameEn: text(120).default(''),
    primaryMuscle: text(80).min(1),
    equipment: text(120).default(''),
    difficulty: z.enum(['beginner', 'intermediate', 'advanced']).default('beginner'),
    instructions: text(4000).default(''),
    mistakes: text(2000).default(''),
    mediaIds: z.array(objectIdSchema).max(5).default([]),
    videoUrl: z
      .union([
        z.literal(''),
        z.url().refine((v) => v.startsWith('https://'), 'لینک باید HTTPS باشد.'),
      ])
      .default(''),
  })
  .strict();
export const itemSchema = z
  .object({
    id: z.string().min(1).max(80),
    exerciseId: objectIdSchema.nullable().default(null),
    nameSnapshot: text(120).min(1),
    sets: z.number().int().min(1).max(30),
    reps: text(80).min(1),
    weight: text(80).default(''),
    restSec: z.number().int().min(0).max(1800).default(60),
    tempo: text(40).default(''),
    note: text(1000).default(''),
    mediaIds: z.array(objectIdSchema).max(5).default([]),
  })
  .strict();
export const daySchema = z
  .object({
    id: z.string().min(1).max(80),
    title: text(120).min(1),
    isRest: z.boolean().default(false),
    date: dateOnlySchema.nullable().default(null),
    note: text(2000).default(''),
    items: z.array(itemSchema).max(40),
  })
  .strict()
  .refine((d) => !d.isRest || d.items.length === 0, 'روز استراحت نباید حرکت داشته باشد.');
export const daysSchema = z
  .array(daySchema)
  .min(1)
  .max(31)
  .superRefine((days, ctx) => {
    const ids = days.flatMap((d) => [d.id, ...d.items.map((i) => i.id)]);
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({ code: 'custom', message: 'شناسه روز و حرکت تکراری است.' });
  });
export const programSchema = z
  .object({
    studentId: objectIdSchema,
    title: text(150).min(2),
    goal: text(1000).default(''),
    startDate: dateOnlySchema,
    endDate: dateOnlySchema,
    days: daysSchema,
  })
  .strict()
  .superRefine((p, ctx) => {
    if (p.endDate < p.startDate)
      ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'پایان باید پس از شروع باشد.' });
    for (const day of p.days)
      if (day.date && (day.date < p.startDate || day.date > p.endDate))
        ctx.addIssue({ code: 'custom', path: ['days'], message: 'تاریخ جلسه خارج از دوره است.' });
  });
export const templateSchema = z.object({ title: text(150).min(2), days: daysSchema }).strict();
export type TrainingDay = z.infer<typeof daySchema>;
export type ExerciseInput = z.infer<typeof exerciseSchema>;
export type Exercise = ExerciseInput & { id: string; revision: number; archivedAt: string | null };
export type ProgramInput = z.infer<typeof programSchema>;
export type Program = ProgramInput & {
  id: string;
  revision: number;
  state: 'draft' | 'ready' | 'published';
  currentVersionId: string | null;
};
export type ProgramVersion = {
  id: string;
  number: number;
  snapshot: ProgramInput;
  studentName: string;
  coachName: string;
  publishedAt: string;
  pdfStatus: 'queued' | 'ready' | 'failed';
  pdfFileId: string | null;
  status: string;
};
