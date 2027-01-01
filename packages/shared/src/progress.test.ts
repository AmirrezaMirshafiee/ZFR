import { describe, it, expect } from 'vitest';
import {
  measurementSchema,
  metricKeys,
  bodyMetrics,
  parseMeasurement,
  performanceSummary,
  photoSchema,
} from './progress';
import { tehranDate, addDays } from './core';
const date = tehranDate();
describe('body progress', () => {
  it('accepts Persian decimal inputs, checks ranges and refuses ambiguous values', () => {
    expect(parseMeasurement(' ۸۴٫۰۵ ', 'weightKg')).toBe(84.05);
    expect(parseMeasurement('٧٣.٥', 'waistCm')).toBe(73.5);
    for (const key of metricKeys) {
      const { min, max } = bodyMetrics[key];
      expect(parseMeasurement(String(min), key)).toBe(min);
      expect(parseMeasurement(String(max), key)).toBe(max);
      for (const value of [min - 1, max + 1, min + 0.001, '', '1e2', 'NaN', '0x40', '۳۶٫۲۳۴'])
        expect(() => parseMeasurement(String(value), key)).toThrow();
    }
  });
  it('requires at least one valid measurement, a real past or present date and explicit sharing', () => {
    const valid = { date, values: { fatPercent: 0 } };
    expect(measurementSchema.parse(valid)).toMatchObject(valid);
    for (const patch of [
      { date: '2025-02-29' },
      { date: addDays(date, 1) },
      { values: {} },
      { values: { weightKg: 80.001 } },
      { values: { weightKg: 72, other: 2 } },
      { note: 'x'.repeat(801) },
      { author: 'coach' },
    ])
      expect(measurementSchema.safeParse({ ...valid, ...patch }).success).toBe(false);
    expect(photoSchema.parse({ date, angle: 'side' }).shared).toBe(false);
    expect(photoSchema.safeParse({ date, angle: 'front', shared: 'yes' }).success).toBe(false);
  });
  it('counts completed sets only, groups by movement and unit and compares whole sessions', () => {
    const agg = performanceSummary(),
      prev = addDays(date, -30);
    const squat = { name: 'اسکوات', exerciseId: 's', stage: 'main', unit: 'تکرار' };
    const done = (kg: string, reps: string) => ({ kg, reps, done: true });
    const base = { note: '', timer: null, effort: null, scores: [] };
    agg.add(prev, {
      movements: [squat, squat, { ...squat, unit: 'ثانیه' }],
      progress: {
        ...base,
        sets: [
          [done('20.5', '10'), { ...done('200', '70'), done: false }],
          [done('20', '6')],
          [done('10', '45')],
        ],
      },
    });
    agg.add(date, {
      movements: [{ ...squat, name: 'اسکوات جدید' }],
      progress: { ...base, sets: [[done('30', '10')]] },
    });
    const report = agg.result();
    expect(report).toMatchObject({ sessions: 2, sets: 4, volume: 625 });
    expect(report.records).toHaveLength(2);
    expect(report.records.find((r) => r.unit === 'تکرار')).toMatchObject({
      weight: { value: 30, date },
      count: { value: 10, date: prev },
      volume: { value: 325, date: prev },
      history: [{ volume: 325 }, { volume: 300 }],
    });
    expect(report.records.find((r) => r.unit === 'ثانیه')).toMatchObject({
      volume: null,
      count: { value: 45 },
    });
  });
});
