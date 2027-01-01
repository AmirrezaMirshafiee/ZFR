import { z } from 'zod';
import { objectIdSchema } from './students';
import { latinDigits } from './core';
import { trainingItems, type TrainingDay, type WodBlock } from './training';

const numberText = (limit: number, decimal = false) =>
  z
    .string()
    .max(8)
    .transform((v) => latinDigits(v.trim()).replace('٫', '.'))
    .refine(
      (v) => !v || ((decimal ? /^\d{1,4}(\.\d{1,2})?$/ : /^\d+$/).test(v) && Number(v) <= limit),
      'عدد معتبر وارد کنید.',
    );
export function setUnit(prescription: string) {
  return prescription.match(/ثانیه|دقیقه|کیلومتر|متر|کالری|تکرار/)?.[0] ?? 'تکرار';
}
const weight = numberText(2000, true);
const performedSet = z.object({ done: z.boolean(), reps: numberText(10000), kg: weight }).strict();
const score = z
  .object({
    mode: z.enum(['rx', 'scaled']),
    rounds: numberText(1000),
    reps: numberText(100000),
    seconds: numberText(86400),
    kg: weight,
  })
  .strict();
const timer = z
  .object({
    kind: z.enum(['rest', 'block']),
    index: z.int().min(0).max(299),
    startMs: z.int().nonnegative(),
  })
  .strict();
export const workoutProgressSchema = z
  .object({
    sets: z.array(z.array(performedSet).max(30)).max(300),
    scores: z.array(score).max(12),
    timer: timer.nullable(),
    effort: z.int().min(1).max(10).nullable(),
    note: z.string().max(1500),
  })
  .strict();
export const startWorkoutSchema = z
  .object({ versionId: objectIdSchema, dayId: z.string().min(1).max(80) })
  .strict();
export const editWorkoutSchema = z
  .object({
    revision: z.int().nonnegative(),
    action: z.enum(['save', 'pause', 'resume', 'finish']),
    progress: workoutProgressSchema,
  })
  .strict();
export type Progress = z.infer<typeof workoutProgressSchema>;
export type WorkoutEdit = z.infer<typeof editWorkoutSchema>;
export type Score = Progress['scores'][number];
export type Workout = {
  id: string;
  versionId: string;
  dayId: string;
  title: string;
  dayTitle: string;
  revision: number;
  running: boolean;
  elapsedMs: number;
  progress: Progress;
  startedAt: string;
  finishedAt: string | null;
  movements: { name: string; unit?: string; exerciseId: string | null; stage: string }[];
  blocks: { title: string; format: WodBlock['format'] }[];
};
export type WorkoutState = {
  resumeDate?: string | null;
  open: Workout | null;
  previous: Workout | null;
  available: boolean;
};
export const hasScore = (s: Score) =>
  [s.rounds, s.reps, s.seconds, s.kg].some((v) => Number(v) > 0);
export const hasResult = (v: Progress) =>
  v.sets.some((row) => row.some((s) => s.done)) || v.scores.some(hasScore);
export function emptyProgress(day: TrainingDay): Progress {
  return {
    sets: trainingItems(day).map((i) =>
      Array.from({ length: i.sets }, () => ({ done: false, reps: '', kg: '' })),
    ),
    scores: (day.blocks ?? []).map(() => ({
      mode: 'rx',
      rounds: '',
      reps: '',
      kg: '',
      seconds: '',
    })),
    timer: null,
    effort: null,
    note: '',
  };
}
export function fitsWorkout(p: Progress, day: TrainingDay, elapsedMs: number) {
  const items = trainingItems(day),
    blocks = day.blocks ?? [];
  const t = p.timer;
  return (
    p.sets.length === items.length &&
    items.every((i, n) => p.sets[n]?.length === i.sets) &&
    p.scores.length === blocks.length &&
    (!t ||
      (t.startMs <= elapsedMs + 2000 &&
        (t.kind === 'block' ? !!blocks[t.index] : !!items[t.index]?.restSec)))
  );
}
export function clockText(seconds: number) {
  const n = Math.max(0, Math.floor(seconds));
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]
    .slice(n >= 3600 ? 0 : 1)
    .map((x) => String(x).padStart(2, '0'))
    .join(':');
}
// Derive every interval from active training time. Background tabs can skip ticks.
export function blockClock(b: WodBlock, elapsed: number) {
  const t = Math.max(0, Math.floor(elapsed));
  const cap =
    b.format === 'tabata'
      ? b.rounds * (b.workSec + b.restSec)
      : b.format === 'emom' || b.format === 'amrap'
        ? b.durationSec
        : b.format === 'for_time'
          ? b.timeCapSec
          : null;
  if (cap !== null && t >= cap) return { seconds: 0, round: 0, phase: 'پایان', finished: true };
  if (b.format === 'emom')
    return {
      seconds: b.intervalSec - (t % b.intervalSec),
      round: Math.floor(t / b.intervalSec) + 1,
      phase: 'اجرا',
      finished: false,
    };
  if (b.format === 'tabata') {
    const length = b.workSec + b.restSec,
      offset = t % length,
      work = offset < b.workSec;
    return {
      seconds: (work ? b.workSec : length) - offset,
      round: Math.floor(t / length) + 1,
      phase: work ? 'کار' : 'استراحت',
      finished: false,
    };
  }
  return {
    seconds: cap === null ? t : cap - t,
    round: 0,
    phase: cap === null ? 'زمان سپری‌شده' : 'زمان باقی‌مانده',
    finished: false,
  };
}
