import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toISODate } from '../dates';
import { db } from '../db/schema';
import { settings } from '../settings.svelte';
import type { PlanMode } from '../types';
import type { StallRecord, WorkoutSet } from '../types';
import { chooseStallAction, loadExerciseView, loadNextWorkout, undoStallAction } from './data';
import { capOptions, MAX_WORK_SETS, plateauOptions } from './plateau';
import { sinceBaseline, type Session } from './strength';
import { usualWorkSets } from './suggest';
import {
  choseFewer,
  derivedSets,
  dismissHint,
  FIRST_TIME_SETS,
  HINT_KEY,
  hintQuiet,
  MAX_EXERCISE_SETS,
  MIN_EXERCISE_SETS,
  rangePlace,
  readHintDismissals,
  readSignals,
  setCount,
  stallSetAction,
  volumeHint,
  type SignalInput,
} from './volume';

/**
 * Focus with new exercises runs in neither mode since step 5.4 (mode.ts). These cases keep its card
 * wiring checked with Plan mode's gate off, as it was before the planner.
 */
vi.mock('./mode', async (importOriginal) => {
  const mode = await importOriginal<typeof import('./mode')>();
  return { ...mode, coachGoals: (m: PlanMode, goals: Parameters<typeof mode.coachGoals>[1]) => mode.coachGoals(m, goals, m === 'plan' ? false : undefined) };
});

/** Invented sessions, dated by days before TODAY. */
const TODAY = '2031-03-01';
const day = (daysAgo: number) => toISODate(new Date(2031, 2, 1 - daysAgo));
const session = (daysAgo: number, reps: number[], extra: Partial<Session> & { weightKg?: number; failure?: boolean } = {}): Session => {
  const { weightKg = 50, failure, ...rest } = extra;
  return {
    workoutId: `w${daysAgo}`,
    date: day(daysAgo),
    position: 1,
    sets: reps.map((r) => ({ kind: 'work' as const, weightKg, reps: r, ...(failure && { failure: true }) })),
    ...rest,
  };
};
const signals = (sessions: Session[], more: Partial<SignalInput> = {}) =>
  readSignals({ sessions, load: 'weight', today: TODAY, offDay: (s) => !!s.offDay, failureUser: true, ...more });

const record = (action: StallRecord['action'], date: string): StallRecord => ({ id: `${action}${date}`, exerciseId: 'x', action, date });

describe('derivedSets', () => {
  it('works down from the week, within its bounds', () => {
    expect(derivedSets(8, 2, 2)).toBe(2);
    expect(derivedSets(8, 1, 2)).toBe(4);
    expect(derivedSets(40, 1, 1)).toBe(MAX_EXERCISE_SETS);
    expect(derivedSets(2, 3, 3)).toBe(MIN_EXERCISE_SETS);
  });

  it('takes off what other exercises give the region as helpers', () => {
    // A back day's rows leave less for curls.
    expect(derivedSets(6, 1, 1)).toBe(4);
    expect(derivedSets(6, 1, 1, 3)).toBe(3);
    expect(derivedSets(6, 1, 1, 6)).toBe(MIN_EXERCISE_SETS);
  });
});

describe('which count is used', () => {
  const history = [session(9, [10, 10, 10, 10]), session(6, [10, 10, 10, 10])];
  it('is the user’s own, then the usual, then the derived one', () => {
    expect(setCount({ workSets: 2 }, history, 3)).toEqual({ sets: 2, source: 'own' });
    expect(setCount(undefined, history, 3)).toEqual({ sets: 4, source: 'usual' });
    expect(setCount(undefined, [], 3)).toEqual({ sets: 3, source: 'derived' });
  });

  it('gives something never done FIRST_TIME_SETS at most, unless the user chose a count', () => {
    expect(FIRST_TIME_SETS).toBeLessThanOrEqual(3);
    expect(setCount(undefined, [], 4, true)).toEqual({ sets: FIRST_TIME_SETS, source: 'first' });
    expect(setCount(undefined, [], 1, true)).toEqual({ sets: 1, source: 'first' });
    expect(setCount({ workSets: 4 }, [], 3, true)).toEqual({ sets: 4, source: 'own' });
    // Done on another machine isn't never done: the derived count, as before.
    expect(setCount(undefined, [], 4)).toEqual({ sets: 4, source: 'derived' });
  });

  it('doesn’t let a first time of FIRST_TIME_SETS set the usual count, so the next time isn’t stuck there', () => {
    expect(usualWorkSets([session(9, [10, 10])])).toBe(3);
    expect(usualWorkSets([session(9, [10, 10]), session(6, [10, 10, 10, 10])])).toBe(3);
    // Done once with another count, or more than once: the usual reading, unchanged.
    expect(usualWorkSets([session(9, [10, 10, 10, 10])])).toBe(4);
    expect(usualWorkSets([session(9, [10])])).toBe(1);
    expect(usualWorkSets([session(9, [10, 10]), session(6, [10, 10])])).toBe(2);
  });
});

describe('signals from the stored sets', () => {
  const steady = [session(12, [10, 10, 9]), session(9, [10, 9, 9]), session(6, [11, 10, 9]), session(3, [11, 10, 10])];

  it('gives nothing for ordinary sets', () => {
    expect(signals(steady)).toEqual({ lastSetDrop: false, easySets: false });
    expect(volumeHint(signals(steady), undefined, 3)).toBeNull();
  });

  it('reads a last set that falls far below the first, in two sessions including the latest', () => {
    const drop = [session(9, [10, 10, 9]), session(6, [12, 9, 6]), session(3, [12, 9, 6])];
    expect(signals(drop).lastSetDrop).toBe(true);
    expect(volumeHint(signals(drop), undefined, 3)).toEqual({ code: 'lastSetDrop', action: 'fewerSets', sets: 3, to: 2 });
  });

  it('never decides on one session, and not when the latest doesn’t show it', () => {
    expect(signals([session(9, [10, 10, 9]), session(6, [10, 10, 9]), session(3, [12, 9, 6])]).lastSetDrop).toBe(false);
    expect(signals([session(9, [12, 9, 6]), session(6, [12, 9, 6]), session(3, [10, 10, 9])]).lastSetDrop).toBe(false);
  });

  it('reads a gentle fall as what failure looks like', () => {
    expect(signals([session(6, [12, 11, 10]), session(3, [12, 11, 10])]).lastSetDrop).toBe(false);
  });

  it('never goes below the smallest count', () => {
    const drop = [session(6, [12, 9, 6]), session(3, [12, 9, 6])];
    expect(volumeHint(signals(drop), undefined, MIN_EXERCISE_SETS)).toBeNull();
  });

  it('reads equal sets with no failure as easy, only from a user who marks failure', () => {
    const easy = [session(6, [10, 10, 10]), session(3, [10, 10, 10])];
    expect(signals(easy).easySets).toBe(true);
    expect(volumeHint(signals(easy), undefined, 3)).toEqual({ code: 'easySets', sets: 3 });
    expect(signals(easy, { failureUser: false }).easySets).toBe(false);
    expect(signals([session(6, [10, 10, 10], { failure: true }), session(3, [10, 10, 10], { failure: true })]).easySets).toBe(false);
  });

  it('leaves out off days and pain, and says nothing when the latest is one', () => {
    const drop = [session(9, [12, 9, 6]), session(6, [10, 10, 9], { offDay: true }), session(3, [12, 9, 6])];
    expect(signals(drop).lastSetDrop).toBe(true);
    expect(signals([session(6, [12, 9, 6]), session(3, [12, 9, 6], { pain: true })]).lastSetDrop).toBe(false);
  });

  it('starts again after a machine or gym change', () => {
    const drop = [session(9, [12, 9, 6]), session(6, [12, 9, 6]), session(3, [12, 9, 6])];
    const changed = sinceBaseline(drop, [{ id: 'b', exerciseId: 'x', date: day(4) }]);
    expect(signals(changed).lastSetDrop).toBe(false);
  });

  it('starts again after a break, and while climbing back from it', () => {
    const before = [session(60, [12, 9, 6], { weightKg: 60 }), session(57, [12, 9, 6], { weightKg: 60 })];
    const back = [session(9, [12, 9, 6], { weightKg: 50 }), session(6, [12, 9, 6], { weightKg: 55 }), session(3, [12, 9, 6], { weightKg: 55 })];
    expect(signals([...before, ...back]).lastSetDrop).toBe(false);
    // Back at the old weight: the reading starts from there.
    expect(signals([...before, ...back, session(1, [12, 9, 6], { weightKg: 60 }), session(0, [12, 9, 6], { weightKg: 60 })]).lastSetDrop).toBe(true);
    // Today itself after a break.
    expect(signals(before).lastSetDrop).toBe(false);
  });

  it('starts again after a set-count choice', () => {
    const drop = [session(9, [12, 9, 6]), session(6, [12, 9, 6]), session(3, [12, 9, 6])];
    expect(signals(drop, { since: day(5) }).lastSetDrop).toBe(false);
  });

  it('says nothing for a timed exercise', () => {
    expect(signals([session(6, [12, 9, 6]), session(3, [12, 9, 6])], { load: 'time' }).lastSetDrop).toBe(false);
  });
});

describe('a plateau and the region’s place in its range', () => {
  const range = { low: 8, high: 20 };
  it('offers one more set when short, one fewer when high, and neither in the middle', () => {
    expect(rangePlace(5, range)).toBe('short');
    expect(rangePlace(12, range)).toBe('middle');
    expect(rangePlace(17, range)).toBe('high');
    expect(stallSetAction('short', 3)).toBe('moreSets');
    expect(stallSetAction('high', 3)).toBe('fewerSets');
    expect(stallSetAction('middle', 3)).toBeUndefined();
    expect(stallSetAction('short', MAX_WORK_SETS)).toBeUndefined();
    expect(stallSetAction('high', MIN_EXERCISE_SETS)).toBeUndefined();
  });

  it('puts that option first, and the hint follows it', () => {
    expect(plateauOptions([], [], undefined, 'fewerSets')[0]).toBe('fewerSets');
    expect(plateauOptions([], [])).not.toContain('moreSets');
    expect(volumeHint({ lastSetDrop: false, easySets: true }, 'moreSets', 3)).toEqual({ code: 'stallShort', action: 'moreSets', sets: 3, to: 4 });
    expect(volumeHint({ lastSetDrop: true, easySets: false }, 'fewerSets', 3)?.code).toBe('stallHigh');
  });

  it('keeps "One more set" at a cap out when the region is high', () => {
    const cap = { range: { low: 8, high: 20 }, sets: 3, roomElsewhere: false };
    expect(capOptions(cap)).toContain('moreSets');
    expect(capOptions({ ...cap, high: true })).not.toContain('moreSets');
  });
});

describe('a fewer-sets choice', () => {
  it('counts while the user’s own count is in place and the latest choice was fewer', () => {
    expect(choseFewer({ workSets: 2 }, [record('fewerSets', day(3))])).toBe(true);
    expect(choseFewer({ workSets: 4 }, [record('fewerSets', day(9)), record('moreSets', day(3))])).toBe(false);
    expect(choseFewer(undefined, [record('fewerSets', day(3))])).toBe(false);
  });
});

describe('dismissed hints', () => {
  const store = (value?: string) => {
    const data = new Map<string, string>(value === undefined ? [] : [[HINT_KEY, value]]);
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
  };

  it('stay away for 28 days, then come back', () => {
    const storage = store();
    dismissHint('x', 'lastSetDrop', '2031-03-01', storage);
    const read = readHintDismissals(storage);
    expect(hintQuiet(read, 'x', 'lastSetDrop', '2031-03-28')).toBe(true);
    expect(hintQuiet(read, 'x', 'lastSetDrop', '2031-03-29')).toBe(false);
    // Another hint isn't dismissed by this one.
    expect(hintQuiet(read, 'x', 'easySets', '2031-03-02')).toBe(false);
  });

  it('read a broken value as none', () => {
    expect(readHintDismissals(store('{nope'))).toEqual({});
    expect(readHintDismissals(store('[1]'))).toEqual({});
    expect(readHintDismissals(store(JSON.stringify({ x: { code: 'other', date: '2031-03-01' }, y: { code: 'easySets', date: 5 } })))).toEqual({});
    expect(readHintDismissals({ getItem: () => { throw new Error('blocked'); } })).toEqual({});
  });
});

describe('in the app', () => {
  // A user with a Focus goal starts in Plan mode; its gate is off here (the mock above), so Focus runs.
  beforeEach(() => {
    settings.planMode = 'plan';
  });
  afterEach(() => {
    settings.regionGoals = {};
    settings.planMode = 'history';
  });

  const CHEST = ['barbell-bench-press', 'incline-dumbbell-press', 'lateral-raise', 'rope-pushdown'];
  const LEGS = ['barbell-squat', 'leg-press', 'lying-leg-curl', 'leg-extension'];
  const BACK = ['barbell-row', 'lat-pulldown', 'seated-cable-row', 'dumbbell-curl'];

  /** Chest, back and legs in turn, three sets of each; `reps` gives the sets of one exercise. */
  async function history(reps: Record<string, number[]> = {}) {
    await db.delete();
    await db.open();
    const now = new Date();
    const ago = (days: number) => toISODate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days));
    let n = 0;
    for (const [i, daysAgo] of [20, 18, 16, 14, 12, 10, 8, 6, 4].entries()) {
      const id = `w${i}`;
      const date = ago(daysAgo);
      await db.workouts.add({ id, date, status: 'done', source: 'app', updatedAt: 1 });
      const sets = [CHEST, BACK, LEGS][i % 3].flatMap((exerciseId, entry) =>
        (reps[exerciseId] ?? [8, 8, 8]).map((r, o): WorkoutSet => ({ id: `s${n++}`, workoutId: id, exerciseId, date, entry: entry + 1, order: o, kind: 'work', weightKg: 40, reps: r, done: true, ...(o === 2 && { failure: true }) })),
      );
      await db.sets.bulkAdd(sets);
    }
  }

  it('gives no hint and leaves the plan alone with no signals', async () => {
    await history();
    const view = (await loadExerciseView('lateral-raise'))!;
    expect(view.volume.hint).toBeNull();
    expect(view.volume.source).toBe('usual');
    settings.regionGoals = { sideDelts: 'focus' };
    const next = (await loadNextWorkout())!;
    expect(next.extraSets.map((e) => e.exercise.id)).toEqual(['lateral-raise']);
  });

  it('starts something new with the count worked out from the week, FIRST_TIME_SETS at most', async () => {
    await history();
    settings.regionGoals = { sideDelts: 'focus' };
    const next = (await loadNextWorkout())!;
    const fresh = next.exercises.find((e) => !e.suggestion)!;
    expect(fresh.startSets).toBeGreaterThanOrEqual(Math.min(MIN_EXERCISE_SETS, FIRST_TIME_SETS));
    expect(fresh.startSets).toBeLessThanOrEqual(FIRST_TIME_SETS);
    // What the user has done keeps its usual count.
    for (const e of next.exercises.filter((e) => e.suggestion)) expect(e.sets.filter((set) => set.kind === 'work' && !set.extra).length).toBe(3);
  });

  it('adds no Focus set while the last set adds little', async () => {
    await history({ 'lateral-raise': [15, 11, 8] });
    expect((await loadExerciseView('lateral-raise'))!.volume.hint?.code).toBe('lastSetDrop');
    settings.regionGoals = { sideDelts: 'focus' };
    expect((await loadNextWorkout())!.extraSets).toEqual([]);
  });

  it('keeps a fewer-sets choice: Focus adds no set back, and undo brings it back', async () => {
    await history({ 'lateral-raise': [15, 11, 8] });
    const view = (await loadExerciseView('lateral-raise'))!;
    const record = (await chooseStallAction(view, 'fewerSets'))!;
    expect((await db.exerciseSettings.get('lateral-raise'))?.workSets).toBe(2);
    const after = (await loadExerciseView('lateral-raise'))!;
    // Taken: the hint goes until new sessions show it again.
    expect(after.volume).toMatchObject({ sets: 2, source: 'own', fewer: true, hint: null });
    settings.regionGoals = { sideDelts: 'focus' };
    const next = (await loadNextWorkout())!;
    expect(next.extraSets).toEqual([]);
    expect(next.exercises.find((e) => e.exercise.id === 'lateral-raise')!.sets.filter((s) => s.kind === 'work')).toHaveLength(2);
    await undoStallAction(after, record);
    const restored = await db.exerciseSettings.get('lateral-raise');
    // As it was: no count of the user's own, not one stored as undefined.
    expect(restored && 'workSets' in restored).toBe(false);
    expect(await db.stallRecords.count()).toBe(0);
  });

  const shoulder = (from: number, until?: number, exercises?: Record<string, 'allowed' | 'careful' | 'pause'>) => {
    const ago = (days: number) => toISODate(new Date(Date.now() - days * 86_400_000));
    return db.limitations.add({ id: `l${from}`, joint: 'shoulder', level: 'careful', from: ago(from), ...(until !== undefined && { until: ago(until) }), ...(exercises && { exercises }) });
  };

  it('gives no hint under a limitation on the exercise, or for a while after it ends', async () => {
    await history({ 'lateral-raise': [15, 11, 8] });
    await shoulder(30, undefined, { 'lateral-raise': 'careful' });
    const view = (await loadExerciseView('lateral-raise'))!;
    expect(view.volume.hint).toBeNull();
    expect(view.volume.stall).toBeUndefined();
    await db.limitations.clear();
    await shoulder(30, 10, { 'lateral-raise': 'careful' });
    expect((await loadExerciseView('lateral-raise'))!.volume.hint).toBeNull();
    await db.limitations.clear();
    await shoulder(90, 40, { 'lateral-raise': 'careful' });
    expect((await loadExerciseView('lateral-raise'))!.volume.hint?.code).toBe('lastSetDrop');
  });

  it('doesn’t read a region’s place while a limitation holds back other work for it', async () => {
    await history({ 'lateral-raise': [15, 11, 8] });
    expect((await loadExerciseView('lateral-raise'))!.volume.place).toBeDefined();
    await shoulder(30, undefined, { 'lateral-raise': 'allowed' });
    const view = (await loadExerciseView('lateral-raise'))!;
    expect(view.volume.place).toBeUndefined();
    // What the sets themselves say still holds.
    expect(view.volume.hint?.code).toBe('lastSetDrop');
  });
});
