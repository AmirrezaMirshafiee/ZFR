import { describe, expect, it } from 'vitest';
import { setUnit, blockClock, clockText, workoutProgressSchema } from './workouts';
import { type WodBlock } from './training';
describe('workout timers', () => {
  it('distinguishes timed, distance, calorie and repetition targets', () => {
    expect(
      ['۳۰ ثانیه', 'یک دقیقه', '۵ کیلومتر', '200 متر', '۱۰ کالری', '8-12'].map(setUnit),
    ).toEqual(['ثانیه', 'دقیقه', 'کیلومتر', 'متر', 'کالری', 'تکرار']);
  });
  const base = { id: 'wod', items: [], note: '', title: 'تمرین' };
  it('tracks AMRAP, EMOM and TABATA across skipped timer ticks', () => {
    const emom: WodBlock = { ...base, format: 'emom', intervalSec: 60, durationSec: 300 };
    expect(blockClock(emom, 60)).toMatchObject({ round: 2, seconds: 60 });
    expect(blockClock(emom, 299)).toMatchObject({ round: 5, seconds: 1 });
    expect(blockClock(emom, 301).finished).toBe(true);
    expect(blockClock({ ...base, format: 'amrap', durationSec: 300 }, 182).seconds).toBe(118);
    const tabata: WodBlock = { ...base, format: 'tabata', rounds: 8, workSec: 20, restSec: 10 };
    expect(blockClock(tabata, 19)).toMatchObject({ phase: 'کار', seconds: 1, round: 1 });
    expect(blockClock(tabata, 20)).toMatchObject({ phase: 'استراحت', seconds: 10 });
    expect(blockClock(tabata, 30)).toMatchObject({ phase: 'کار', seconds: 20, round: 2 });
    expect(blockClock(tabata, 240).finished).toBe(true);
  });
  it('uses stopwatch mode for uncapped workouts and supports capped FOR TIME', () => {
    const block: WodBlock = { ...base, format: 'for_time', rounds: 4, timeCapSec: null };
    expect(clockText(blockClock(block, 3661).seconds)).toBe('01:01:01');
    expect(blockClock({ ...block, timeCapSec: 100 }, 101).finished).toBe(true);
    expect(
      blockClock({ ...base, format: 'rounds', rounds: 3, restBetweenRoundsSec: 45 }, 123).seconds,
    ).toBe(123);
  });
  it('normalizes local digits and rejects invalid workout results', () => {
    const shape = workoutProgressSchema.shape.scores;
    const score = { mode: 'scaled', rounds: '٣', reps: '۴', seconds: '۹۷', kg: '۲۳٫۵' };
    expect(shape.parse([score])[0]).toMatchObject({
      rounds: '3',
      reps: '4',
      seconds: '97',
      kg: '23.5',
    });
    for (const bad of [
      { kg: '3e4' },
      { kg: '-5' },
      { mode: 'other' },
      { seconds: '86401' },
      { rounds: '1.5' },
    ])
      expect(shape.safeParse([{ ...score, ...bad }]).success).toBe(false);
  });
});
