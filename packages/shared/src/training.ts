import { z } from 'zod';
import { dateOnlySchema, objectIdSchema } from './students';
const trainingDate = dateOnlySchema.refine(
  (value) => value >= '1900-01-01' && value <= '2100-12-31',
  'تاریخ خارج از محدوده تقویم است.',
);
const text = (max: number) => z.string().trim().max(max);
export const stageLabels = { warmup: 'گرم‌کردن', main: 'تمرین اصلی', cooldown: 'سردکردن' } as const;
export type Stage = keyof typeof stageLabels;
export const stageKeys = ['warmup', 'main', 'cooldown'] as const;
export const stageField = { warmup: 'warmup', main: 'items', cooldown: 'cooldown' } as const;
export const stageLimit = { warmup: 20, main: 40, cooldown: 20 } as const;
export const exerciseSchema = z
  .object({
    nameFa: text(120).min(2),
    nameEn: text(120).default(''),
    purpose: z.enum(stageKeys).default('main'),
    primaryMuscle: text(80).min(1),
    equipment: text(120).default(''),
    difficulty: z.enum(['beginner', 'intermediate', 'advanced']).default('beginner'),
    instructions: text(4000).default(''),
    mistakes: text(2000).default(''),
    mediaIds: z.array(objectIdSchema).max(5).default([]),
    videoUrl: z
      .union([
        z.literal(''),
        z
          .url()
          .max(2000)
          .refine((v) => v.startsWith('https://'), 'لینک باید HTTPS باشد.'),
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
const blockBase = {
  id: z.string().min(1).max(80),
  title: text(120).min(1),
  note: text(1000).default(''),
  items: z.array(itemSchema).max(20),
};
const seconds = z.number().int().min(1).max(7200);
export const wodBlockSchema = z
  .discriminatedUnion('format', [
    z.object({ ...blockBase, format: z.literal('amrap'), durationSec: seconds }).strict(),
    z
      .object({
        ...blockBase,
        format: z.literal('emom'),
        durationSec: seconds,
        intervalSec: z.number().int().min(10).max(600),
      })
      .strict(),
    z
      .object({
        ...blockBase,
        format: z.literal('tabata'),
        rounds: z.number().int().min(1).max(100),
        workSec: z.number().int().min(5).max(600),
        restSec: z.number().int().min(0).max(600),
      })
      .strict(),
    z
      .object({
        ...blockBase,
        format: z.literal('for_time'),
        rounds: z.number().int().min(1).max(100),
        timeCapSec: seconds.nullable(),
      })
      .strict(),
    z
      .object({
        ...blockBase,
        format: z.literal('rounds'),
        rounds: z.number().int().min(1).max(100),
        restBetweenRoundsSec: z.number().int().min(0).max(1800),
      })
      .strict(),
  ])
  .superRefine((block, ctx) => {
    if (block.format === 'emom' && block.durationSec % block.intervalSec !== 0)
      ctx.addIssue({
        code: 'custom',
        path: ['durationSec'],
        message: 'مدت EMOM باید مضرب فاصله شروع باشد.',
      });
    if (block.format === 'tabata' && block.rounds * (block.workSec + block.restSec) > 7200)
      ctx.addIssue({
        code: 'custom',
        path: ['rounds'],
        message: 'مدت بخش TABATA حداکثر دو ساعت است.',
      });
  });
export type WodBlock = z.infer<typeof wodBlockSchema>;
export const wodLabels: Record<WodBlock['format'], string> = {
  amrap: 'AMRAP',
  emom: 'EMOM',
  tabata: 'TABATA',
  for_time: 'FOR TIME',
  rounds: 'راندی',
};
export function wodSummary(block: WodBlock): string {
  const n = (v: number) => v.toLocaleString('fa-IR');
  const duration = (s: number) =>
    [s >= 60 ? `${n(Math.floor(s / 60))} دقیقه` : '', s % 60 ? `${n(s % 60)} ثانیه` : '']
      .filter(Boolean)
      .join(' و ');
  switch (block.format) {
    case 'amrap':
      return `بیشترین راند یا تکرار در ${duration(block.durationSec)}`;
    case 'emom':
      return `${duration(block.durationSec)}؛ شروع هر ${n(block.intervalSec)} ثانیه؛ ${n(block.durationSec / block.intervalSec)} نوبت`;
    case 'tabata':
      return `${n(block.rounds)} دور؛ ${n(block.workSec)} ثانیه کار / ${n(block.restSec)} ثانیه استراحت`;
    case 'for_time':
      return `${n(block.rounds)} راند برای زمان${block.timeCapSec ? `؛ سقف ${duration(block.timeCapSec)}` : ''}`;
    case 'rounds':
      return `${n(block.rounds)} راند؛ ${n(block.restBetweenRoundsSec)} ثانیه استراحت بین راندها`;
  }
}
export const daySchema = z
  .object({
    id: z.string().min(1).max(80),
    title: text(120).min(1),
    isRest: z.boolean().default(false),
    date: trainingDate.nullable().default(null),
    note: text(2000).default(''),
    warmup: z.array(itemSchema).max(stageLimit.warmup).default([]),
    items: z.array(itemSchema).max(stageLimit.main),
    cooldown: z.array(itemSchema).max(stageLimit.cooldown).default([]),
    blocks: z.array(wodBlockSchema).max(12).default([]),
  })
  .strict()
  .refine(
    (d) =>
      !d.isRest || (!d.warmup.length && !d.items.length && !d.blocks.length && !d.cooldown.length),
    'روز استراحت نباید حرکت داشته باشد.',
  );
export const daysSchema = z
  .array(daySchema)
  .min(1)
  .max(31)
  .superRefine((days, ctx) => {
    const ids = days.flatMap((d) => [
      d.id,
      ...trainingItems(d).map((i) => i.id),
      ...d.blocks.map((b) => b.id),
    ]);
    if (days.reduce((n, d) => n + trainingItems(d).length, 0) > 300)
      ctx.addIssue({ code: 'custom', message: 'هر برنامه حداکثر ۳۰۰ حرکت دارد.' });
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({ code: 'custom', message: 'شناسه روز و حرکت تکراری است.' });
  });
export const programSchema = z
  .object({
    studentId: objectIdSchema,
    title: text(150).min(2),
    goal: text(1000).default(''),
    startDate: trainingDate,
    endDate: trainingDate,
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
  guides?: Record<string, import('./portal').Guide>;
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

// Published snapshots from before session stages and WODs may omit these fields.
type Session = Pick<TrainingDay, 'items'> &
  Partial<Pick<TrainingDay, 'warmup' | 'cooldown' | 'blocks'>>;
export function sessionParts(day: Session) {
  const parts: { key: string; title: string; items: TrainingDay['items']; block?: WodBlock }[] = [];
  for (const stage of stageKeys) {
    const items = day[stageField[stage]];
    if (items?.length) parts.push({ key: stage, title: stageLabels[stage], items });
    if (stage === 'main') {
      for (const block of day.blocks ?? [])
        parts.push({ key: 'wod-' + block.id, title: block.title, items: block.items, block });
    }
  }
  return parts;
}
export function trainingItems(day: Session) {
  return sessionParts(day).flatMap((part) => part.items);
}
export function canPublishDays(days: TrainingDay[]) {
  return (
    days.some((day) => !day.isRest && trainingItems(day).length > 0) &&
    days.every((day) => day.blocks.every((block) => block.items.length > 0))
  );
}
export function cloneTrainingDays(days: TrainingDay[], newId: () => string): TrainingDay[] {
  return days.map((d) => ({
    ...d,
    id: newId(),
    warmup: (d.warmup ?? []).map((i) => ({ ...i, id: newId() })),
    items: d.items.map((i) => ({ ...i, id: newId() })),
    cooldown: (d.cooldown ?? []).map((i) => ({ ...i, id: newId() })),
    blocks: (d.blocks ?? []).map((b) => ({
      ...b,
      id: newId(),
      items: b.items.map((i) => ({ ...i, id: newId() })),
    })),
  }));
}
