import { describe, expect, it } from 'vitest';
import {
  sessionParts,
  programSchema,
  wodBlockSchema,
  cloneTrainingDays,
  trainingItems,
} from './training';
const item = {
  id: 'move',
  exerciseId: null,
  nameSnapshot: 'حرکت نمونه',
  sets: 1,
  reps: '۲۰۰ متر',
  weight: '',
  restSec: 0,
  tempo: '',
  note: '',
  mediaIds: [],
};
const base = { id: 'block', title: 'بخش تمرین', note: '', items: [item] };
const formats = [
  { format: 'amrap', durationSec: 600 },
  { format: 'emom', durationSec: 600, intervalSec: 60 },
  { format: 'tabata', rounds: 8, workSec: 20, restSec: 10 },
  { format: 'for_time', rounds: 3, timeCapSec: null },
  { format: 'rounds', rounds: 4, restBetweenRoundsSec: 60 },
];
const program = {
  studentId: '000000000000000000000001',
  title: 'برنامه ترکیبی',
  goal: '',
  startDate: '2026-01-01',
  endDate: '2026-12-31',
  days: [{ id: 'day', title: 'روز تمرین', date: null, isRest: false, note: '', items: [] }],
};
describe('mixed WOD validation', () => {
  it.each(formats)('accepts $format with explicit parameters', (format) => {
    expect(wodBlockSchema.safeParse({ ...base, ...format }).success).toBe(true);
  });
  it.each([
    { format: 'amrap', durationSec: 0 },
    { format: 'amrap', durationSec: 7201 },
    { format: 'emom', durationSec: 601, intervalSec: 60 },
    { format: 'emom', durationSec: 600, intervalSec: 0 },
    { format: 'tabata', rounds: 1.5, workSec: 20, restSec: 10 },
    { format: 'tabata', rounds: 100, workSec: 600, restSec: 600 },
    { format: 'for_time', rounds: 2, timeCapSec: -1 },
    { format: 'rounds', rounds: 0, restBetweenRoundsSec: 0 },
    { format: 'amrap', durationSec: 600, admin: true },
  ])('rejects invalid parameters %#', (format) => {
    expect(wodBlockSchema.safeParse({ ...base, ...format }).success).toBe(false);
  });
  it('reads legacy days, clones nested IDs independently and rejects duplicates and rest-day workouts', () => {
    expect(programSchema.parse(program).days[0]!.blocks).toEqual([]);
    const mixed = programSchema.parse({
      ...program,
      days: [
        {
          ...program.days[0],
          blocks: formats.map((f, i) => ({
            ...base,
            ...f,
            id: `block${i}`,
            items: [{ ...item, id: `move${i}` }],
          })),
        },
      ],
    });
    let index = 0;
    const copy = cloneTrainingDays(mixed.days, () => `copy${index++}`);
    expect(trainingItems(copy[0]!)).toHaveLength(5);
    expect(
      new Set([copy[0]!.id, ...copy[0]!.blocks.flatMap((b) => [b.id, ...b.items.map((i) => i.id)])])
        .size,
    ).toBe(11);
    expect(copy[0]!.blocks[0]!.items[0]!.id).not.toBe(mixed.days[0]!.blocks[0]!.items[0]!.id);
    expect(
      programSchema.safeParse({ ...mixed, days: [{ ...mixed.days[0], isRest: true }] }).success,
    ).toBe(false);
    expect(
      programSchema.safeParse({
        ...mixed,
        days: [{ ...mixed.days[0], blocks: [mixed.days[0]!.blocks[0], mixed.days[0]!.blocks[0]] }],
      }).success,
    ).toBe(false);
  });
});

it('rejects program dates outside the supported Jalali picker range', () => {
  expect(programSchema.safeParse({ ...program, startDate: '0001-01-01' }).success).toBe(false);
  expect(programSchema.safeParse({ ...program, endDate: '9999-12-31' }).success).toBe(false);
});

describe('optional session stages', () => {
  const day = {
    ...program.days[0],
    warmup: [{ ...item, id: 'warm' }],
    items: [{ ...item, id: 'main' }],
    blocks: [{ ...base, ...formats[0] }],
    cooldown: [{ ...item, id: 'cool' }],
  };
  const parse = (d: object) => programSchema.safeParse({ ...program, days: [d] }).success;
  it('orders the WOD before stretching, and gives cloned items fresh IDs', () => {
    const parsed = programSchema.parse({ ...program, days: [day] }).days[0]!;
    expect(sessionParts(parsed).map((x) => x.title)).toEqual([
      'گرم‌کردن',
      'تمرین اصلی',
      'بخش تمرین',
      'سردکردن',
    ]);
    expect(trainingItems(parsed).map((x) => x.id)).toEqual(['warm', 'main', 'move', 'cool']);
    let id = 0;
    const copy = cloneTrainingDays([parsed], () => String(++id))[0]!;
    expect(trainingItems(copy).every((x) => /^\d+$/.test(x.id))).toBe(true);
    expect(sessionParts({ items: day.items }).map((p) => p.key)).toEqual(['main']);
    expect(programSchema.parse(program).days[0]).toMatchObject({ warmup: [], cooldown: [] });
  });
  it.each(['warmup', 'cooldown'])(
    'checks %s on rest days, across IDs and at size limits',
    (key) => {
      expect(parse({ ...program.days[0], isRest: true, [key]: [item] })).toBe(false);
      expect(parse({ ...day, [key]: [item] })).toBe(false);
      expect(parse({ ...day, [key]: [{ ...item, id: 'aux', reps: ' ' }] })).toBe(false);
      expect(
        parse({
          ...day,
          [key]: Array.from({ length: 21 }, (_, i) => ({ ...item, id: 'aux' + i })),
        }),
      ).toBe(false);
    },
  );
  it('counts all session stages against the 300 movement limit', () => {
    const days = Array.from({ length: 16 }, (_, i) => ({
      ...program.days[0],
      id: 'day' + i,
      warmup: Array.from({ length: 20 }, (_, j) => ({ ...item, id: i + '-' + j })),
    }));
    expect(programSchema.safeParse({ ...program, days: days.slice(0, 15) }).success).toBe(true);
    expect(programSchema.safeParse({ ...program, days }).success).toBe(false);
  });
});
