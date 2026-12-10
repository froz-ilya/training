import { describe, expect, it } from 'vitest';
import { isApplied } from './applied';

const work = (weightKg: number, done = false) => ({ kind: 'work' as const, weightKg, reps: 8, done });
const warmup: { kind: 'warmup' | 'work'; weightKg: number; reps: number; done: boolean } = { kind: 'warmup', weightKg: 20, reps: 8, done: false };
const suggested = [warmup, work(50), work(50)];

describe('isApplied', () => {
  it('is true when the open sets are the suggestion', () => {
    expect(isApplied([warmup, work(50), work(50)], suggested)).toBe(true);
    expect(isApplied([{ ...warmup, done: true }, work(45, true), work(50)], suggested)).toBe(true);
  });

  it('is false with other numbers, a missing set or one too many', () => {
    expect(isApplied([warmup, work(50), work(45)], suggested)).toBe(false);
    expect(isApplied([work(50), work(50)], suggested)).toBe(false);
    expect(isApplied([warmup, work(50), work(50), work(50)], suggested)).toBe(false);
  });

  it('leaves Focus’s set more out', () => {
    expect(isApplied([warmup, work(50), work(50), { ...work(50), extra: true }], suggested)).toBe(true);
  });
});
