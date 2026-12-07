import { afterEach, describe, expect, it } from 'vitest';
import { setUiLang } from '../i18n.svelte';
import type { Exercise, ExerciseSettings } from '../types';
import type { Session } from './strength';
import { climbRange, settledSessions, suggestSets } from './suggest';
import { reasonText } from './text';

// Invented exercises and numbers.
const curl: Exercise = {
  id: 'test-leg-curl',
  names: { en: 'Leg curl', de: 'Beinbeuger', ru: 'Сгибание ног' },
  muscle: 'legs',
  equipment: 'machine',
  load: 'weight',
  compound: false,
};
const setting: ExerciseSettings = { exerciseId: curl.id, repLow: 8, repHigh: 12, stepKg: 2.5 };
const pullUp: Exercise = { ...curl, id: 'test-pull-up', muscle: 'back', equipment: 'bodyweight', load: 'body', compound: true };
const plank: Exercise = { ...curl, id: 'test-plank', muscle: 'abs', equipment: 'bodyweight', load: 'time' };

function session(date: string, ...work: [number, number][]): Session {
  return { workoutId: date, date, position: 1, sets: work.map(([weightKg, reps]) => ({ kind: 'work', weightKg, reps })) };
}

/** Weekly sessions of the same sets, ending on 2032-05-03; today is 25 days later, a 0.9 break. */
const weekly = (...work: [number, number][]) => ['2032-04-12', '2032-04-19', '2032-04-26', '2032-05-03'].map((d) => session(d, ...work));
const today = '2032-05-28';

describe('a break keeps the reps within the range', () => {
  afterEach(() => setUiLang('en'));

  it('brings reps below the range up to its low, at a lighter weight than the plain cut', () => {
    const history = weekly([62.5, 4], [62.5, 4], [62.5, 3]);
    const s = suggestSets(curl, history, { today, setting })!;
    // The plain cut would be 57.5 × 4: 62.5 × 0.9, to the nearest step.
    expect(s.reason).toBe('afterBreakRange');
    expect(s.reps).toBe(8);
    // The same effort as 57.5 × 4 at 8 reps (Epley), rounded down to a step: 50 kg.
    expect(s.weightKg).toBe(50);
    const work = s.sets.filter((set) => set.kind === 'work');
    expect(work.every((set) => set.weightKg === 50)).toBe(true);
    expect(work.map((set) => set.reps)).toEqual([8, 8, 7]);
    expect(reasonText(s)).toBe('25 days since last time, so a lighter weight to start, with reps back in your 8–12 range.');
    setUiLang('de');
    expect(reasonText(s)).toContain('Bereich 8–12');
    setUiLang('ru');
    expect(reasonText(s)).toContain('диапазоне 8–12');
  });

  it('leaves reps already in the range as before: a lighter weight at the same reps', () => {
    const s = suggestSets(curl, weekly([62.5, 10], [62.5, 9]), { today, setting })!;
    expect(s.reason).toBe('afterBreak');
    expect(s.weightKg).toBe(57.5);
    expect(s.reps).toBe(10);
    expect(s.sets.map((set) => set.reps)).toEqual([10, 9]);
  });

  it('brings reps above the range down to its high, never heavier', () => {
    const s = suggestSets(curl, weekly([40, 15]), { today, setting })!;
    expect(s.reps).toBe(12);
    expect(s.weightKg).toBeLessThan(40);
    expect(s.reason).toBe('afterBreak');
  });

  it('keeps the old reps when no lighter weight can be loaded', () => {
    const s = suggestSets(curl, weekly([2.5, 4]), { today, setting })!;
    expect(s.weightKg).toBe(2.5);
    expect(s.reps).toBeLessThan(4);
    expect(s.reason).toBe('afterBreakReps');
  });

  it('leaves bodyweight reps and timed work as they were', () => {
    const pull = suggestSets(pullUp, weekly([0, 3]), { today })!;
    expect(pull.weightKg).toBe(0);
    expect(pull.reps).toBe(2);
    expect(pull.reason).toBe('afterBreakReps');
    const plankHistory = ['2032-04-12', '2032-04-19', '2032-04-26', '2032-05-03'].map(
      (date): Session => ({ workoutId: date, date, position: 1, sets: [{ kind: 'work', weightKg: 0, reps: 0, seconds: 60 }] }),
    );
    const timed = suggestSets(plank, plankHistory, { today })!;
    expect(timed.reason).toBe('afterBreakTime');
    expect(timed.reps).toBe(0);
    expect(timed.seconds).toBeLessThan(60);
  });

  it('climbs back a step a session to the old numbers, kept within the range', () => {
    // Back after the break at the suggested 50 × 8.
    const history = [...weekly([62.5, 4]), session('2032-05-28', [50, 8])];
    const s = suggestSets(curl, history, { today: '2032-06-04', setting })!;
    expect(s.reason).toBe('climbBack');
    expect(s.weightKg).toBe(52.5);
    expect(s.reps).toBe(8);
    // 62.5 × 4 is about 55 × 8, which the climb aims for, and the text says so.
    expect(s.params.before).toEqual({ weightKg: 55, reps: 8 });
    expect(reasonText(s)).toContain('55 kg × 8');
    // Once there, the usual progression takes over.
    const there = suggestSets(curl, [...history, session('2032-06-04', [52.5, 8]), session('2032-06-11', [55, 8])], { today: '2032-06-18', setting })!;
    expect(there.reason).toBe('moreReps');
    expect(there.weightKg).toBe(55);
    expect(there.reps).toBe(9);
  });

  it('climbs back at the old reps when they were within the range', () => {
    const history = [...weekly([62.5, 10]), session('2032-05-28', [57.5, 10])];
    const s = suggestSets(curl, history, { today: '2032-06-04', setting })!;
    expect(s.reason).toBe('climbBack');
    expect(s.weightKg).toBe(60);
    expect(s.reps).toBe(10);
    expect(s.params.before).toEqual({ weightKg: 62.5, reps: 10 });
  });
});

describe('the climb back settles at the in-range target', () => {
  // Invented: 62.5 × 4 before a break, at 8–12 reps, is about 55 × 8.
  const back = [session('2032-05-28', [50, 8]), session('2032-06-04', [52.5, 8]), session('2032-06-11', [55, 8]), session('2032-06-18', [55, 9])];

  it('reads the sessions from the one that reaches the in-range target, as the suggestions do', () => {
    const history = [...weekly([62.5, 4]), ...back];
    const range = climbRange(curl, history, setting);
    expect(settledSessions(history, '2032-06-25', 0, range).map((s) => s.date)).toEqual(['2032-06-11', '2032-06-18']);
    // The suggestions have stopped climbing there too.
    expect(suggestSets(curl, history.slice(0, -1), { today: '2032-06-18', setting })!.reason).toBe('moreReps');
    // Without the range it still waits for the old 62.5 kg.
    expect(settledSessions(history, '2032-06-25')).toEqual([]);
  });

  it('still waits for the old weight when the old reps were within the range', () => {
    const history = [...weekly([62.5, 10]), session('2032-05-28', [57.5, 10]), session('2032-06-04', [60, 10]), session('2032-06-11', [62.5, 10])];
    expect(settledSessions(history, '2032-06-18', 0, climbRange(curl, history, setting)).map((s) => s.date)).toEqual(['2032-06-11']);
  });
});
