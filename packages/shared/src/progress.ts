import { z } from 'zod';
import { tehranDate, latinDigits } from './core';
import { dateOnlySchema, normalizeSearch } from './students';
import type { Workout } from './workouts';

export const bodyMetrics = {
  weightKg: { label: 'وزن', unit: 'کیلوگرم', min: 10, max: 400 },
  waistCm: { label: 'دور کمر', unit: 'سانتی‌متر', min: 20, max: 300 },
  abdomenCm: { label: 'دور شکم', unit: 'سانتی‌متر', min: 20, max: 300 },
  chestCm: { label: 'دور سینه', unit: 'سانتی‌متر', min: 20, max: 300 },
  hipCm: { label: 'دور باسن', unit: 'سانتی‌متر', min: 20, max: 300 },
  shoulderCm: { label: 'دور شانه', unit: 'سانتی‌متر', min: 20, max: 300 },
  armCm: { label: 'دور بازو', unit: 'سانتی‌متر', min: 5, max: 100 },
  thighCm: { label: 'دور ران', unit: 'سانتی‌متر', min: 10, max: 160 },
  calfCm: { label: 'دور ساق', unit: 'سانتی‌متر', min: 5, max: 100 },
  neckCm: { label: 'دور گردن', unit: 'سانتی‌متر', min: 10, max: 100 },
  fatPercent: { label: 'چربی بدن', unit: 'درصد', min: 0, max: 100 },
} as const;
export type Metric = keyof typeof bodyMetrics;
export const metricKeys = Object.keys(bodyMetrics) as Metric[];
export const photoAngles = { front: 'روبرو', side: 'نیم‌رخ', back: 'پشت' } as const;
export type PhotoAngle = keyof typeof photoAngles;
export const progressDateSchema = dateOnlySchema.refine(
  (v) => v >= '1900-01-01' && v <= tehranDate(),
  'تاریخ ثبت نمی‌تواند در آینده باشد.',
);
const measure = (key: Metric) => {
  const { label, min, max } = bodyMetrics[key];
  const msg =
    label +
    ' باید بین ' +
    min.toLocaleString('fa-IR') +
    ' و ' +
    max.toLocaleString('fa-IR') +
    ' با حداکثر دو رقم اعشار باشد.';
  return z
    .number()
    .min(min, msg)
    .max(max, msg)
    .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-7, msg);
};
export function parseMeasurement(raw: string, key: Metric) {
  const cleaned = latinDigits(raw.trim()).replace('٫', '.');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(cleaned))
    throw new Error('عدد معتبر برای ' + bodyMetrics[key].label + ' وارد کنید.');
  const result = measure(key).safeParse(Number(cleaned));
  if (!result.success) throw new Error(result.error.issues[0]!.message);
  return result.data;
}
export const measurementValuesSchema = z
  .strictObject(
    Object.fromEntries(metricKeys.map((k) => [k, measure(k).optional()])) as Record<
      Metric,
      z.ZodOptional<z.ZodNumber>
    >,
  )
  .refine((v) => metricKeys.some((k) => v[k] !== undefined), 'حداقل یک اندازه وارد کنید.');
const revision = z.int().nonnegative();
export const measurementSchema = z.strictObject({
  date: progressDateSchema,
  values: measurementValuesSchema,
  note: z.string().trim().max(800).default(''),
});
export const editMeasurementSchema = measurementSchema.extend({ revision });
export const reviewMeasurementSchema = z.strictObject({
  revision,
  feedback: z.string().trim().min(1).max(800),
});
export const photoSchema = z.strictObject({
  date: progressDateSchema,
  angle: z.enum(['front', 'side', 'back']),
  shared: z
    .enum(['true', 'false'])
    .default('false')
    .transform((s) => s === 'true'),
});
export const sharePhotoSchema = z.strictObject({ revision, shared: z.boolean() });
export const removeProgressSchema = z.strictObject({ revision });
export type MeasurementInput = z.infer<typeof measurementSchema>;
export type Measurement = MeasurementInput & {
  id: string;
  revision: number;
  author: 'coach' | 'student';
  editable: boolean;
  feedback: string;
};
export type ProgressPhoto = {
  id: string;
  date: string;
  angle: PhotoAngle;
  shared: boolean;
  revision: number;
};
export type BodyProgress = { items: Measurement[]; photos: ProgressPhoto[] };
export type BestMark = { value: number; date: string };
export type ExerciseRecord = {
  id: string;
  name: string;
  unit: string;
  weight: BestMark | null;
  count: BestMark | null;
  volume: BestMark | null;
  history: { date: string; weight: number; count: number; volume: number }[];
};
export type Performance = {
  sessions: number;
  sets: number;
  volume: number;
  records: ExerciseRecord[];
};
export function performanceSummary() {
  const map = new Map<string, ExerciseRecord>();
  let sessions = 0,
    sets = 0,
    volume = 0;
  const best = (prev: BestMark | null, value: number, date: string) =>
    value > 0 && (!prev || value > prev.value || (value === prev.value && date < prev.date))
      ? { value, date }
      : prev;
  const round = (v: number) => Math.round(v * 100) / 100;
  return {
    add(date: string, workout: Pick<Workout, 'movements' | 'progress'>) {
      sessions++;
      const perSession = new Map<string, ExerciseRecord['history'][number]>();
      workout.movements.forEach((m, i) => {
        const unit = m.unit ?? 'تکرار';
        const id = JSON.stringify([m.exerciseId || normalizeSearch(m.name), unit]);
        for (const set of workout.progress.sets[i] ?? []) {
          if (!set.done) continue;
          sets++;
          const kg = Number(set.kg),
            count = Number(set.reps);
          if (!kg && !count) continue;
          let record = map.get(id);
          if (!record) {
            record = {
              id,
              name: m.name,
              unit,
              weight: null,
              count: null,
              volume: null,
              history: [],
            };
            map.set(id, record);
          }
          let entry = perSession.get(id);
          if (!entry) {
            entry = { date, weight: 0, count: 0, volume: 0 };
            perSession.set(id, entry);
            record.history.push(entry);
          }
          entry.weight = Math.max(entry.weight, kg);
          entry.count = Math.max(entry.count, count);
          if (unit === 'تکرار') {
            entry.volume = round(entry.volume + kg * count);
            volume = round(volume + kg * count);
          }
          record.weight = best(record.weight, kg, date);
          record.count = best(record.count, count, date);
          record.volume = best(record.volume, entry.volume, date);
        }
      });
    },
    result(): Performance {
      return {
        sessions,
        sets,
        volume,
        records: [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'fa')),
      };
    },
  };
}
