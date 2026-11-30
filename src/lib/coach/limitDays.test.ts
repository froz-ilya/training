import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog/exercises';
import { mainGroups } from '../catalog/groups';
import { toISODate } from '../dates';
import { db } from '../db/schema';
import { allowOnLimitation, restoreLimitation } from '../limitations';
import { settings } from '../settings.svelte';
import type { Exercise, Limitation, WorkoutSet } from '../types';
import { loadAllowOffers, loadNextWorkout } from './data';
import { focusWeek } from './focus';
import { limitState, type LimitState } from './limits';
import { MIN_LIGHT_EXERCISES, MOVED_PER_WORKOUT, planNextType, rotationKeys, workoutTypes, type PlannedType, type RotationWorkout } from './next';
import before from './limitDays.before.json';

/**
 * A limitation acts on exercises; days are a consequence. A day it touches is rebuilt with what's
 * allowed: it stays as a light day, or is skipped and its leftover moves into other days.
 * Invented history only.
 */

const exercises = new Map<string, Exercise>(CATALOG.map((e) => [e.id, e]));

/** A Monday. */
const TODAY = '2026-03-02';
const pace = { today: TODAY, perWeek: 3 };

function daysBefore(days: number, from = TODAY): string {
  const d = new Date(`${from}T12:00:00`);
  d.setDate(d.getDate() - days);
  return toISODate(d);
}

const on = (daysAgo: number, exerciseIds: string[], sets = 3, minutes?: number): RotationWorkout => {
  const date = daysBefore(daysAgo);
  return { id: date, date, exerciseIds, workSets: Object.fromEntries(exerciseIds.map((id) => [id, sets])), ...(minutes !== undefined && { minutes }) };
};

const CHEST = ['barbell-bench-press', 'incline-dumbbell-press', 'dips', 'rope-pushdown', 'skull-crusher'];
const BACK = ['pull-up', 'lat-pulldown', 'seated-cable-row', 'barbell-curl', 'hammer-curl'];
const LEGS = ['barbell-squat', 'leg-press', 'lying-leg-curl', 'overhead-press', 'lateral-raise', 'standing-calf-raise'];
const TRICEPS = ['rope-pushdown', 'skull-crusher'];

/** Chest and triceps, back and biceps, legs and shoulders in turn; chest comes next. */
const rotation = (minutes?: number) => [24, 22, 20, 18, 16, 14, 12, 10, 8].map((daysAgo, i) => on(daysAgo, [CHEST, BACK, LEGS][i % 3], 3, minutes));

const shoulderPause: Limitation = { id: 'l1', joint: 'shoulder', level: 'pause', from: daysBefore(7) };
/** The two gentle dumbbell presses switched on. */
const offerTwo: Limitation = { ...shoulderPause, exercises: { 'neutral-grip-dumbbell-press': 'careful', 'dumbbell-floor-press': 'careful' } };
const kneePause: Limitation = { id: 'l3', joint: 'knee', level: 'pause', from: daysBefore(7) };

const state = (limitations: Limitation[]): LimitState => limitState(limitations, exercises, TODAY);
const plan = (history: RotationWorkout[], limits: LimitState, pick = {}) => planNextType(history, exercises, pace, pick, {}, new Set(), new Set(), limits)!;
const movedIds = (next: PlannedType) => next.moved.map((m) => m.exerciseId);

describe('a shoulder pause with nothing allowed', () => {
  const limits = state([shoulderPause]);

  it('skips the chest day, never overdue, and says so', () => {
    expect(plan(rotation(), state([])).key).toBe('chest');
    const next = plan(rotation(), limits);
    expect(next.key).toBe('back');
    expect(next.skippedTypes).toEqual([{ key: 'chest', joint: 'shoulder' }]);
    expect(next.otherTypes).not.toContain('chest');
    expect(next.lightDay).toBeUndefined();
  });

  it('moves the triceps work into the next day, as plain planned work', () => {
    const next = plan(rotation(), limits);
    expect(next.moved).toEqual(TRICEPS.map((exerciseId) => ({ exerciseId, from: 'chest' })));
    expect(next.exerciseIds.slice(-2)).toEqual(TRICEPS);
    expect(next.moved.length).toBeLessThanOrEqual(MOVED_PER_WORKOUT);
    expect(next.extraSets).toEqual([]);
  });

  it('keeps the back day its pulldowns and pull-ups, careful', () => {
    const next = plan(rotation(), limits);
    expect(next.exerciseIds).toEqual(expect.arrayContaining(['pull-up', 'lat-pulldown']));
    expect(limits.careful.get('pull-up')).toBe('shoulder');
    expect(limits.careful.get('lat-pulldown')).toBe('shoulder');
  });

  it('pauses the chest, never the triceps the joint doesn’t load', () => {
    expect(limits.regions.has('chest')).toBe(true);
    expect(limits.regions.has('triceps')).toBe(false);
  });

  it('keeps the legs day as a light day without its shoulder work', () => {
    const legs = plan(rotation(), limits, { type: 'legs' });
    expect(legs.key).toBe('legs');
    expect(legs.lightDay).toBe('shoulder');
    expect(legs.exerciseIds).not.toContain('overhead-press');
    expect(legs.exerciseIds).not.toContain('lateral-raise');
    expect(legs.exerciseIds.length).toBeGreaterThanOrEqual(MIN_LIGHT_EXERCISES);
  });

  it('moves only what fits the workout’s usual length', () => {
    // 15 sets in 45 minutes: 3 a set, so the back day may come to (45 + 15) / 3 = 20 sets.
    const next = plan(rotation(45), limits);
    expect(next.key).toBe('back');
    expect(movedIds(next)).toEqual(['rope-pushdown']);
  });

  it('moves nothing the day after the muscle’s main work, or done within the usual wait', () => {
    const yesterday = [...rotation(), on(1, ['skull-crusher'])];
    expect(plan(yesterday, limits).moved).toEqual([]);
    // Moved three days ago: it has had its turn this round.
    const done = [...rotation().slice(0, -1), on(3, [...LEGS, 'rope-pushdown'])];
    expect(movedIds(plan(done, limits))).toEqual(['skull-crusher']);
  });
});

describe('a shoulder pause with two gentle presses allowed', () => {
  const limits = state([offerTwo]);

  it('brings the chest day back as a light day, the presses first and careful, with nothing moved', () => {
    const next = plan(rotation(), limits);
    expect(next.key).toBe('chest');
    expect(next.skippedTypes).toEqual([]);
    expect(next.lightDay).toBe('shoulder');
    expect(next.exerciseIds.slice(0, 2).sort()).toEqual(['dumbbell-floor-press', 'neutral-grip-dumbbell-press']);
    for (const id of next.exerciseIds.slice(0, 2)) expect(limits.careful.get(id), id).toBe('shoulder');
    expect(next.exerciseIds.length).toBeGreaterThanOrEqual(MIN_LIGHT_EXERCISES);
    expect(next.moved).toEqual([]);
    expect(limits.regions.has('chest')).toBe(false);
  });

  it('moves nothing on the other days while the chest day is back', () => {
    expect(plan(rotation(), limits, { type: 'back' }).moved).toEqual([]);
  });

  it('skips a day that keeps under 60% of its usual sets', () => {
    // One press for a day of six exercises: 3 left of 6, 9 of 18 sets.
    const one = state([{ ...shoulderPause, exercises: { 'neutral-grip-dumbbell-press': 'careful' } }]);
    const bigger = [24, 22, 20, 18, 16, 14, 12, 10, 8].map((daysAgo, i) => on(daysAgo, [[...CHEST, 'cable-crossover'], BACK, LEGS][i % 3]));
    const next = plan(bigger, one);
    expect(next.skippedTypes).toEqual([{ key: 'chest', joint: 'shoulder' }]);
    expect(next.key).toBe('back');
  });
});

describe('a knee pause on a legs day with nothing allowed in its place', () => {
  const KNEE_LEGS = ['barbell-squat', 'leg-press', 'leg-extension', 'standing-calf-raise', 'crunch'];
  const history = [24, 22, 20, 18, 16, 14, 12, 10, 8].map((daysAgo, i) => on(daysAgo, [KNEE_LEGS, BACK, CHEST][i % 3]));

  it('skips the legs day and moves its calves and abs into the next day', () => {
    expect(plan(history, state([])).key).toBe('legs');
    const next = plan(history, state([kneePause]));
    expect(next.key).not.toBe('legs');
    expect(next.skippedTypes).toEqual([{ key: 'legs', joint: 'knee' }]);
    expect(next.moved).toEqual([
      { exerciseId: 'standing-calf-raise', from: 'legs' },
      { exerciseId: 'crunch', from: 'legs' },
    ]);
  });
});

describe('moved work is plain work', () => {
  const LEGS_KNEE = ['barbell-squat', 'leg-press', 'leg-extension', 'seated-calf-raise', 'crunch'];
  const SHOULDERS = ['overhead-press', 'lateral-raise', 'face-pull', 'barbell-curl', 'rope-pushdown'];
  /** Legs, back, chest and shoulders in turn, four a week. */
  const four = [32, 30, 28, 26, 24, 22, 20, 18, 16, 14, 12, 10].map((daysAgo, i) => on(daysAgo, [LEGS_KNEE, BACK, CHEST, SHOULDERS][i % 4]));
  const knee = state([kneePause]);
  const planFour = (type: string) => planNextType(four, exercises, { today: TODAY, perWeek: 4 }, { type }, {}, new Set(), new Set(), knee)!;

  it('never turns a shoulders day into a legs day with a calf raise', () => {
    expect(rotationKeys(four, exercises).slice(-4)).toEqual(['legs', 'back', 'chest', 'shoulders']);
    const shoulders = planFour('shoulders');
    expect(shoulders.skippedTypes).toEqual([{ key: 'legs', joint: 'knee' }]);
    expect(movedIds(shoulders)).toEqual(['crunch']);
    expect(rotationKeys([...four, on(0, shoulders.exerciseIds)], exercises).at(-1)).toBe('shoulders');
    // On a back day it only rounds the day off.
    expect(movedIds(planFour('back'))).toEqual(['seated-calf-raise', 'crunch']);
  });

  it('never counts against Focus’s share', () => {
    // Pushdowns moved from a skipped chest day to the back day are new to it, but not Focus’s.
    const history = [...rotation(), on(0, [...BACK, ...TRICEPS])];
    const types = workoutTypes(history, exercises, TODAY);
    const goals = { triceps: 'focus' } as const;
    expect(focusWeek(history, exercises, goals, TODAY, types).given.get('triceps')).toBeGreaterThan(0);
    expect(focusWeek(history, exercises, goals, TODAY, types, new Set(TRICEPS)).given.get('triceps')).toBe(0);
  });
});

describe('no limitation', () => {
  // The same varied history as the snapshot taken before this change (limitDays.before.json).
  const BEFORE_TODAY = '2026-03-04';
  const ago = (n: number) => daysBefore(n, BEFORE_TODAY);
  const LEGS_SH = ['barbell-squat', 'leg-press', 'lying-leg-curl', 'overhead-press', 'lateral-raise', 'standing-calf-raise'];
  const CHEST_TRI = ['barbell-bench-press', 'incline-dumbbell-press', 'dips', 'rope-pushdown', 'overhead-triceps-extension'];
  const varied = (): RotationWorkout[] =>
    [40, 38, 36, 33, 31, 29, 26, 24, 22, 19, 17, 15, 12, 10, 8, 5, 3].map((d, i) => {
      const base = [CHEST_TRI, BACK, LEGS_SH][i % 3];
      const ids = i % 4 === 0 ? [...base, 'crunch'] : i % 5 === 0 ? base.slice(0, -1) : base;
      return { id: `w${i}`, date: ago(d), exerciseIds: ids, workSets: Object.fromEntries(ids.map((id, j) => [id, 2 + ((i + j) % 3)])), ...(i % 2 ? { minutes: 50 + i } : {}) };
    });
  const p = { today: BEFORE_TODAY, perWeek: 3 };
  const strip = (planned: PlannedType | null) => {
    if (!planned) return planned;
    const { skippedTypes, moved, lightDay, ...rest } = planned;
    expect([skippedTypes, moved, lightDay]).toEqual([[], [], undefined]);
    return rest;
  };
  const old = (name: keyof typeof before) => {
    const { pausedTypes, ...rest } = before[name] as unknown as PlannedType & { pausedTypes: unknown[] };
    expect(pausedTypes).toEqual([]);
    return rest;
  };

  it('plans exactly as before', () => {
    expect(strip(planNextType(varied(), exercises, p))).toEqual(old('plain'));
    expect(strip(planNextType(varied(), exercises, p, { type: 'chest' }))).toEqual(old('chest'));
    expect(strip(planNextType(varied(), exercises, p, {}, { triceps: 'focus', abs: 'focus', chest: 'maintain' }))).toEqual(old('focus'));
    expect(strip(planNextType(varied(), exercises, p, { type: 'back' }, { triceps: 'focus', sideDelts: 'focus' }))).toEqual(old('focusBack'));
    expect(strip(planNextType(varied(), exercises))).toEqual(old('noPace'));
    const careful = limitState([{ id: 'e', joint: 'elbow', level: 'careful', from: ago(5) }], exercises, BEFORE_TODAY);
    expect(strip(planNextType(varied(), exercises, p, {}, {}, new Set(), new Set(), careful))).toEqual(old('elbowCareful'));
    const ended = limitState([{ id: 'e', joint: 'knee', level: 'pause', from: ago(60), until: ago(50) }], exercises, BEFORE_TODAY);
    expect(strip(planNextType(varied(), exercises, p, {}, {}, new Set(), new Set(), ended))).toEqual(old('ended'));
  });
});

describe('titles', () => {
  it('come from the planned day’s work, and moved triceps don’t change the rotation’s reading', () => {
    const next = plan(rotation(), state([shoulderPause]));
    const work = next.exerciseIds.map((id) => ({ exercise: exercises.get(id)!, sets: 3 }));
    expect(mainGroups(work)[0]).toBe('back');
    // Done as planned, the day still reads as a back day.
    expect(rotationKeys([on(0, next.exerciseIds)], exercises)).toEqual(['back']);
    const light = plan(rotation(), state([offerTwo]));
    expect(mainGroups(light.exerciseIds.map((id) => ({ exercise: exercises.get(id)!, sets: 3 })))[0]).toBe('chest');
  });
});

describe('the Allow shortcut', () => {
  let n = 0;
  const now = new Date();
  const ago = (days: number) => toISODate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days));

  async function finished(daysAgo: number, exerciseIds: string[]) {
    const id = `w${n++}`;
    const date = ago(daysAgo);
    await db.workouts.add({ id, date, status: 'done', source: 'app', updatedAt: 1 });
    await db.sets.bulkAdd(
      exerciseIds.flatMap((exerciseId, entry) =>
        [1, 2, 3].map((order): WorkoutSet => ({ id: `s${n++}`, workoutId: id, exerciseId, date, entry: entry + 1, order, kind: 'work', weightKg: 40, reps: 12, done: true })),
      ),
    );
  }

  const stored: Limitation = { id: 'l1', joint: 'shoulder', level: 'pause', from: ago(5), note: 'invented', exercises: { 'lat-pulldown': 'allowed' } };

  beforeEach(async () => {
    await db.delete();
    await db.open();
    for (const [i, daysAgo] of [24, 22, 20, 18, 16, 14, 12, 10, 8].entries()) await finished(daysAgo, [CHEST, BACK, LEGS][i % 3]);
    await db.limitations.put(stored);
  });

  afterEach(() => {
    settings.regionGoals = {};
  });

  it('offers gentle presses for a chest nothing trains, and the card names the skipped day and what moved', async () => {
    const offers = await loadAllowOffers();
    const chest = offers.find((o) => o.region === 'chest')!;
    expect(chest.limitationId).toBe('l1');
    expect(chest.joint).toBe('shoulder');
    expect(chest.exercises.length).toBeGreaterThan(0);
    for (const e of chest.exercises) expect(e.muscle).toBe('chest');
    const next = (await loadNextWorkout())!;
    expect(next.skippedTypes.map((t) => t.key)).toEqual(['chest']);
    expect(next.moved.map((m) => [m.exercise.id, m.from.key])).toEqual(TRICEPS.map((id) => [id, 'chest']));
  });

  it('stores them as careful choices, brings the chest day back, and undo restores the row exactly', async () => {
    const chest = (await loadAllowOffers()).find((o) => o.region === 'chest')!;
    const was = await allowOnLimitation('l1', chest.exercises);
    expect(was).toEqual(stored);
    const row = (await db.limitations.get('l1'))!;
    expect(row.exercises).toEqual({ 'lat-pulldown': 'allowed', ...Object.fromEntries(chest.exercises.map((e) => [e.id, 'careful'])) });
    expect(row.note).toBe('invented');
    expect((await loadAllowOffers()).some((o) => o.region === 'chest')).toBe(false);
    const next = (await loadNextWorkout())!;
    expect(next.skippedTypes).toEqual([]);
    await restoreLimitation(was!);
    expect(await db.limitations.get('l1')).toEqual(stored);
  });

  it('does nothing for a limitation that’s gone', async () => {
    expect(await allowOnLimitation('nope', [exercises.get('dumbbell-floor-press')!])).toBeUndefined();
  });
});
