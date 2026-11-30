import { describe, expect, it } from 'vitest';
import { singleLimbOf } from '../catalog/singleLimb';
import type { Exercise } from '../types';
import { statusLists } from './overview';
import { capOptions, capRange, MAX_WORK_SETS, needsOptions } from './plateau';
import { exerciseStatus } from './status';
import type { Session, StrengthPoint } from './strength';
import { MAX_CAP_REPS, suggestSets } from './suggest';

/** Invented numbers only: one machine press, done weekly. */
const press: Exercise = {
  id: 'press',
  names: { en: 'Press', de: 'Drücken', ru: 'Жим' },
  muscle: 'chest',
  equipment: 'machine',
  load: 'weight',
  compound: true,
};
const plank: Exercise = { ...press, id: 'plank', equipment: 'bodyweight', load: 'time', compound: false };

const TODAY = '2031-03-01';

function session(date: string, weightKg: number, reps: number, sets = 3): Session {
  return { workoutId: date, date, position: 1, sets: Array.from({ length: sets }, () => ({ kind: 'work' as const, weightKg, reps })) };
}

/** Three weekly sessions up to the week before TODAY. */
const weekly = (weightKg: number, reps: number) => [
  session('2031-02-08', weightKg - 5, reps),
  session('2031-02-15', weightKg, reps - 1),
  session('2031-02-22', weightKg, reps),
];

/** Weekly sessions from 2031-01-01. */
const points = (values: number[]): StrengthPoint[] =>
  values.map((value, i) => {
    const d = new Date(2031, 0, 1 + 7 * i, 12);
    return { date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, value };
  });

describe('suggestions with a machine cap', () => {
  it('change nothing without a cap, or with one above anything planned', () => {
    const history = weekly(100, 10);
    const plain = suggestSets(press, history, { today: TODAY });
    expect(plain?.reason).toBe('up');
    expect(suggestSets(press, history, { today: TODAY, maxKg: undefined })).toEqual(plain);
    expect(suggestSets(press, history, { today: TODAY, maxKg: 500 })).toEqual(plain);
  });

  it('never plan a weight above the cap', () => {
    const s = suggestSets(press, weekly(100, 10), { today: TODAY, maxKg: 100 })!;
    expect(s.weightKg).toBe(100);
    expect(Math.max(...s.sets.map((set) => set.weightKg))).toBeLessThanOrEqual(100);
    expect(s.reason).toBe('atMax');
    expect(s.params.maxKg).toBe(100);
    // Already at the top of the 6–10 range, so the same reps: the ways forward take it from here.
    expect(s.reps).toBe(10);
  });

  it('go up to the cap when it sits between the last weight and the next step', () => {
    const s = suggestSets(press, weekly(100, 10), { today: TODAY, maxKg: 102.5 })!;
    expect(s.weightKg).toBe(102.5);
    expect(s.reason).toBe('up');
  });

  it('keep adding reps at the cap inside the range', () => {
    const s = suggestSets(press, weekly(100, 8), { today: TODAY, maxKg: 100 })!;
    expect(s).toMatchObject({ weightKg: 100, reps: 9, reason: 'moreReps' });
  });

  it('plan a weight done above a cap typed lower down to the cap', () => {
    const s = suggestSets(press, weekly(100, 10), { today: TODAY, maxKg: 90 })!;
    expect(s.weightKg).toBe(90);
    expect(s.sets.every((set) => set.weightKg <= 90)).toBe(true);
  });

  it(`plan no reps past ${MAX_CAP_REPS} at the cap, unless the user's own range goes higher`, () => {
    // A habit of 22 reps gives a range past 20 that the user never set.
    const history = [session('2031-02-01', 100, 22), session('2031-02-08', 100, 22), session('2031-02-15', 100, 22), session('2031-02-22', 100, 22)];
    expect(suggestSets(press, history, { today: TODAY })!.reps).toBe(23);
    expect(suggestSets(press, history, { today: TODAY, maxKg: 100 })!.reps).toBe(22);
    const own = { exerciseId: 'press', repLow: 20, repHigh: 25 };
    expect(suggestSets(press, history, { today: TODAY, maxKg: 100, setting: own })!.reps).toBe(23);
  });

  it('leave timed exercises alone', () => {
    const history = [1, 8, 15].map((d) => ({ ...session(`2031-02-${String(d).padStart(2, '0')}`, 0, 0, 1), sets: [{ kind: 'work' as const, weightKg: 0, reps: 0, seconds: 60 }] }));
    expect(suggestSets(plank, history, { today: '2031-02-20', maxKg: 10 })).toEqual(suggestSets(plank, history, { today: '2031-02-20' }));
  });

  it('stay at or under the cap after a break, on the climb back and after pain', () => {
    const history = weekly(100, 10);
    const away = suggestSets(press, history, { today: '2031-05-01', maxKg: 90 })!;
    expect(away.sets.every((set) => set.weightKg <= 90)).toBe(true);
    // Back from a break at 80, the climb to the old 100 stops at a cap of 90.
    const back = [...history.slice(0, 2), session('2031-02-22', 100, 10), session('2031-04-20', 80, 10)];
    const climb = suggestSets(press, back, { today: '2031-04-27', maxKg: 90 })!;
    expect(climb.weightKg).toBeLessThanOrEqual(90);
    expect(climb.sets.every((set) => set.weightKg <= 90)).toBe(true);
    const sore = [...history.slice(0, 2), { ...session('2031-02-22', 100, 10), pain: true }];
    const pain = suggestSets(press, sore, { today: TODAY, maxKg: 100 })!;
    expect(pain).toMatchObject({ weightKg: 100, reps: 10, reason: 'pain' });
  });

  it('plan the user’s own number of work sets', () => {
    const s = suggestSets(press, weekly(100, 8), { today: TODAY, setting: { exerciseId: 'press', workSets: 4 } })!;
    expect(s.sets.filter((set) => set.kind === 'work')).toHaveLength(4);
    expect(s.params.fewerSets).toBe(false);
  });
});

describe('status at the cap', () => {
  const flat = points([150, 150, 150, 150, 150, 150, 150, 150]);
  const today = '2031-02-26';

  it('is atMax where it would read as stalled, so the plateau options stay away', () => {
    const plain = exerciseStatus(flat, { today, expectedGapDays: 1 });
    expect(plain.state).toBe('stalled');
    expect(needsOptions(plain)).toBe(true);
    const capped = exerciseStatus(flat, { today, expectedGapDays: 1, atMax: true });
    expect(capped.state).toBe('atMax');
    expect(needsOptions(capped)).toBe(false);
  });

  it('counts more reps at the cap as progress', () => {
    const climbing = points([140, 142, 144, 146, 148, 150]);
    expect(exerciseStatus(climbing, { today: '2031-02-12', atMax: true }).state).toBe('progressing');
  });

  it('doesn’t hide fewer reps at the cap: a falling trend reads as it would without one', () => {
    // Down about 10%, short of a drop: a plateau with its options, not the cap.
    const falling = points([150, 150, 150, 150, 146, 141, 136, 131]);
    expect(exerciseStatus(falling, { today, expectedGapDays: 1 }).state).toBe('stalled');
    expect(exerciseStatus(falling, { today, expectedGapDays: 1, atMax: true }).state).toBe('stalled');
    const fallen = points([150, 150, 150, 150, 140, 132, 126, 120]);
    expect(exerciseStatus(fallen, { today, expectedGapDays: 1 }).state).toBe('dropping');
    expect(exerciseStatus(fallen, { today, expectedGapDays: 1, atMax: true }).state).toBe('dropping');
  });

  it('stays holding for an exercise the user only maintains', () => {
    expect(exerciseStatus(flat, { today, expectedGapDays: 1, goal: 'maintain', atMax: true }).state).toBe('holding');
  });

  it('is listed as steady, not as needing attention', () => {
    const view = { status: exerciseStatus(flat, { today, expectedGapDays: 1, atMax: true }), sessions: [{ date: '2031-02-19' }] };
    expect(statusLists([view], today)).toEqual([{ heading: 'steady', items: [view] }]);
  });
});

describe('ways forward at the cap', () => {
  const range = { low: 6, high: 10 };

  it('come in the same fixed order for everyone', () => {
    expect(capOptions({ range, sets: 3, singleLimb: 'one-arm-press', roomElsewhere: true })).toEqual(['repRange', 'oneSide', 'otherMachine', 'moreSets']);
  });

  it('skip one leg or arm with no single-limb version, and another machine with no room', () => {
    expect(capOptions({ range, sets: 3, roomElsewhere: false })).toEqual(['repRange', 'moreSets']);
  });

  it(`skip a higher range once it reaches ${MAX_CAP_REPS}, and a set more at ${MAX_WORK_SETS}`, () => {
    expect(capOptions({ range: { low: 12, high: MAX_CAP_REPS }, sets: MAX_WORK_SETS, roomElsewhere: true })).toEqual(['otherMachine']);
    expect(capOptions({ range: { low: 12, high: MAX_CAP_REPS }, sets: MAX_WORK_SETS, roomElsewhere: false })).toEqual([]);
  });

  it('put a machine with more weight first when the goal is to progress', () => {
    expect(capOptions({ range, sets: 3, roomElsewhere: true, goal: 'progress' })).toEqual(['otherMachine', 'repRange', 'moreSets']);
  });

  it(`raise the range from its top, to ${MAX_CAP_REPS} at most`, () => {
    expect(capRange({ low: 8, high: 12 })).toEqual({ low: 12, high: 20 });
    expect(capRange({ low: 15, high: 18 })).toEqual({ low: 18, high: 20 });
  });

  it('find a single-limb version only where the table names one in the catalogue', () => {
    expect(singleLimbOf('leg-press')).toBe('single-leg-press');
    expect(singleLimbOf('barbell-squat')).toBeUndefined();
    expect(singleLimbOf('leg-press', { 'leg-press': 'leg-extension' })).toBe('leg-extension');
    expect(singleLimbOf('leg-press', { 'leg-press': 'no-such-exercise' })).toBeUndefined();
  });
});
