import { describe, expect, it } from 'vitest';
import type { BodyWeight, ProteinEntry } from '../types';
import { CLOSE_SHARE, dayProtein, targetGrams, targetOn, targetReason, weekProtein } from './protein';

let next = 0;
const entry = (date: string, grams: number): ProteinEntry => ({ id: `e${next++}`, date, grams });
const perKg = (gPerKg: number) => ({ kind: 'perKg' as const, gPerKg });

describe('targetGrams', () => {
  it('rounds a per-kg target to 5 g', () => {
    expect(targetGrams(perKg(1.6), 81)).toBe(130); // 129.6
    expect(targetGrams(perKg(1.6), 70)).toBe(110); // 112 → 110
    expect(targetGrams(perKg(1.6), 73)).toBe(115); // 116.8 → 115
    expect(targetGrams(perKg(2), 63.8)).toBe(130); // 127.6 → 130
  });

  it('rounds an exact half up despite float noise in the product', () => {
    expect(targetGrams(perKg(1.4), 87.5)).toBe(125); // 122.5
    expect(targetGrams(perKg(1.4), 162.5)).toBe(230); // 227.5
    expect(targetGrams(perKg(1.7), 72.5)).toBe(125); // 123.25
  });

  it('gives null on a per-kg target with no weigh-in', () => {
    expect(targetGrams(perKg(1.6), 0)).toBeNull();
    expect(targetGrams(perKg(1.6), undefined)).toBeNull();
    expect(targetGrams(perKg(1.6), null)).toBeNull();
    expect(targetGrams(perKg(1.6), Number.NaN)).toBeNull();
  });

  it('keeps a fixed target as the user set it, weight or not', () => {
    expect(targetGrams({ kind: 'fixed', grams: 132 }, 0)).toBe(132);
    expect(targetGrams({ kind: 'fixed', grams: 120 }, 95)).toBe(120);
  });
});

describe('targetReason', () => {
  it('names the factor, the weight and the weigh-in', () => {
    expect(targetReason(perKg(1.6), 81, '2026-11-12')).toEqual({
      kind: 'perKg',
      gPerKg: 1.6,
      bodyKg: 81,
      weighIn: '2026-11-12',
      aboveUsual: false,
    });
  });

  it('marks more than the usual range', () => {
    expect(targetReason(perKg(2.5), 70)).toMatchObject({ kind: 'perKg', aboveUsual: true });
    expect(targetReason(perKg(2.2), 70)).toMatchObject({ aboveUsual: false });
  });

  it('asks for a weigh-in without one, and says a fixed target is the user\'s own', () => {
    expect(targetReason(perKg(1.6), 0)).toEqual({ kind: 'noWeight', gPerKg: 1.6 });
    expect(targetReason({ kind: 'fixed', grams: 140 }, 0)).toEqual({ kind: 'fixed', grams: 140 });
  });
});

describe('dayProtein', () => {
  it('reads a day with no entries as none, never 0 g eaten', () => {
    expect(dayProtein([entry('2026-03-03', 50)], '2026-03-04', 120)).toEqual({ date: '2026-03-04', grams: 0, state: 'none' });
  });

  it('sums the day and reads it against the target', () => {
    const entries = [entry('2026-03-04', 60), entry('2026-03-04', 40), entry('2026-03-05', 300)];
    expect(dayProtein(entries, '2026-03-04', 100)).toMatchObject({ grams: 100, state: 'reached' });
    expect(dayProtein(entries, '2026-03-04', 100 / CLOSE_SHARE)).toMatchObject({ state: 'close' });
    expect(dayProtein(entries, '2026-03-04', 130)).toMatchObject({ state: 'under' });
    expect(dayProtein(entries, '2026-03-05', 100)).toMatchObject({ grams: 300, state: 'reached' });
  });

  it('reads exactly 80 % as close despite float noise', () => {
    expect(dayProtein([entry('2026-03-04', 80.8)], '2026-03-04', 101).state).toBe('close');
    expect(dayProtein([entry('2026-03-04', 80.7)], '2026-03-04', 101).state).toBe('under');
    expect(dayProtein([entry('2026-03-04', 60.3), entry('2026-03-04', 20.5)], '2026-03-04', 101).state).toBe('close');
  });

  it('adds fractions without float noise', () => {
    expect(dayProtein([entry('2026-03-04', 0.1), entry('2026-03-04', 0.2)], '2026-03-04', 100).grams).toBe(0.3);
  });

  it('reads a logged day with no target as logged, neither under nor reached', () => {
    expect(dayProtein([entry('2026-03-04', 200)], '2026-03-04', null)).toMatchObject({ grams: 200, state: 'logged' });
  });
});

describe('weekProtein', () => {
  // 2026-03-02 is a Monday, 2026-03-08 the Sunday.
  const entries = [
    entry('2026-03-01', 500), // the Sunday before
    entry('2026-03-02', 120),
    entry('2026-03-04', 100),
    entry('2026-03-08', 60),
    entry('2026-03-09', 500), // the Monday after
  ];

  it('runs Monday to Sunday from any day in the week', () => {
    for (const day of ['2026-03-02', '2026-03-05', '2026-03-08']) {
      const week = weekProtein(entries, day, 120);
      expect(week.days.map((d) => d.date)).toEqual([
        '2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07', '2026-03-08',
      ]);
    }
  });

  it('averages over logged days only', () => {
    const week = weekProtein(entries, '2026-03-04', 120);
    expect(week.logged).toBe(3);
    expect(week.reached).toBe(1);
    expect(week.averageLogged).toBe(93.3); // (120 + 100 + 60) / 3, not / 7
    expect(week.days.map((d) => d.state)).toEqual(['reached', 'none', 'close', 'none', 'none', 'none', 'under']);
  });

  it('counts days with no target as logged, not reached', () => {
    const week = weekProtein(entries, '2026-03-04', null);
    expect(week).toMatchObject({ logged: 3, reached: 0, averageLogged: 93.3 });
    expect(week.days.map((d) => d.state)).toEqual(['logged', 'none', 'logged', 'none', 'none', 'none', 'logged']);
  });

  it('gives 0 and no logged days for an empty week', () => {
    expect(weekProtein([], '2026-03-04', 120)).toMatchObject({ logged: 0, reached: 0, averageLogged: 0 });
  });

  it('reads a past day at the weight on that day', () => {
    const log: BodyWeight[] = [
      { date: '2026-02-20', kg: 100 },
      { date: '2026-03-05', kg: 75 },
    ];
    const target = perKg(1.6);
    expect(targetOn(target, log, '2026-03-04')).toBe(160);
    expect(targetOn(target, log, '2026-03-05')).toBe(120);
    expect(targetOn(target, log, '2026-02-01')).toBe(160); // before the log: the first weigh-in
    expect(targetOn(target, [], '2026-03-05')).toBeNull();
    const week = weekProtein([entry('2026-03-04', 130), entry('2026-03-05', 130)], '2026-03-02', (day) => targetOn(target, log, day));
    expect(week.days[2]).toMatchObject({ date: '2026-03-04', state: 'close' }); // 130 of 160
    expect(week.days[3]).toMatchObject({ date: '2026-03-05', state: 'reached' }); // 130 of 120
  });
});
