import { describe, expect, it } from 'vitest';
import { isPeriodKey, latestKey, periodOf, periodProgress, shiftKey, weekdayCounts, weekStreak } from './review';
import type { Session } from './strength';

const session = (date: string, weightKg: number, reps = 8): Session => ({
  workoutId: date,
  date,
  position: 1,
  sets: [{ kind: 'work', weightKg, reps }],
});
const march = { from: '2026-03-01', to: '2026-03-31' };

describe('periods', () => {
  it('covers a whole past month and the one before', () => {
    expect(periodOf('month', '2026-02', '2026-06-10')).toMatchObject({ from: '2026-02-01', to: '2026-02-28', previous: { from: '2026-01-01', to: '2026-01-31' }, running: false });
  });

  it('holds a running period against the same stretch before', () => {
    expect(periodOf('month', '2026-06', '2026-06-10')).toMatchObject({ to: '2026-06-10', previous: { from: '2026-05-01', to: '2026-05-10' }, running: true });
    expect(periodOf('year', '2026', '2026-02-01')).toMatchObject({ previous: { from: '2025-01-01', to: '2025-02-01' }, running: true });
  });

  it('never runs past the period before', () => {
    expect(periodOf('month', '2026-03', '2026-03-30').previous.to).toBe('2026-02-28');
  });

  it('moves across years and reads keys', () => {
    expect(shiftKey('month', '2026-01', -1)).toBe('2025-12');
    expect(shiftKey('year', '2026', 1)).toBe('2027');
    expect(isPeriodKey('month', '2026-13')).toBe(false);
    expect(isPeriodKey('year', '2026')).toBe(true);
  });
});

describe('latestKey', () => {
  it('keeps this year back until mid December', () => {
    expect(latestKey('year', '2026-12-14')).toBe('2025');
    expect(latestKey('year', '2026-12-15')).toBe('2026');
    expect(latestKey('year', '2027-01-02')).toBe('2026');
    expect(latestKey('month', '2026-12-01')).toBe('2026-12');
  });
});

describe('periodProgress', () => {
  it('compares the best in the period with the best before it', () => {
    const result = periodProgress([session('2026-02-01', 50), session('2026-03-02', 55), session('2026-04-01', 80)], 'weight', 0, march);
    expect(result.sessions).toBe(1);
    expect(result.grown?.gain).toBeCloseTo(0.1);
    expect(result.grown?.after.weightKg).toBe(55);
  });

  it('calls an exercise still only when done often with history before', () => {
    const flat = ['2026-03-02', '2026-03-09', '2026-03-16'].map((d) => session(d, 50));
    expect(periodProgress([session('2026-02-01', 50), ...flat], 'weight', 0, march).still).toBe(true);
    expect(periodProgress(flat, 'weight', 0, march).still).toBe(false);
    expect(periodProgress([session('2026-02-01', 50), flat[0]], 'weight', 0, march).still).toBe(false);
  });
});

describe('what the days show', () => {
  // 2026-03-02 is a Monday.
  const dates = ['2026-03-02', '2026-03-04', '2026-03-09', '2026-03-23'];

  it('counts weekdays from Monday', () => {
    expect(weekdayCounts(dates)).toEqual([3, 0, 1, 0, 0, 0, 0]);
  });

  it('finds the longest run of weeks', () => {
    expect(weekStreak(dates)).toBe(2);
    expect(weekStreak([])).toBe(0);
  });
});
