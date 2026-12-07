import 'fake-indexeddb/auto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { toISODate } from '../dates';
import { db } from '../db/schema';
import { settings } from '../settings.svelte';
import type { WorkoutSet } from '../types';
import { loadNextWorkout, loadPlanNext, loadWeek, loadWeekStrip } from './data';

/** Today's week strip (`loadWeekStrip()`) against what the next-workout card and Неделя show. Invented data. */

// A Thursday: Monday to Wednesday of its week have gone by.
const NOW = new Date(2031, 2, 6, 12);
const ago = (days: number) => toISODate(new Date(2031, 2, 6 - days));

const CHEST = ['barbell-bench-press', 'incline-dumbbell-press', 'lateral-raise', 'rope-pushdown'];
const BACK = ['barbell-row', 'lat-pulldown', 'seated-cable-row', 'dumbbell-curl'];
const LEGS = ['barbell-squat', 'leg-press', 'lying-leg-curl', 'leg-extension'];

/** Chest, back and legs in turn for four weeks, three sets each; this week Monday and Wednesday. */
async function history() {
  await db.delete();
  await db.open();
  let n = 0;
  const days = [27, 25, 23, 20, 18, 16, 13, 11, 9, 6, 4, 2, 3, 1];
  for (const [i, daysAgo] of days.entries()) {
    const id = `w${i}`;
    const date = ago(daysAgo);
    await db.workouts.add({ id, date, status: 'done', source: 'app', updatedAt: 1 });
    const sets = [CHEST, BACK, LEGS][i % 3].flatMap((exerciseId, entry) =>
      [8, 8, 8].map((reps, order): WorkoutSet => ({ id: `s${n++}`, workoutId: id, exerciseId, date, entry: entry + 1, order, kind: 'work', weightKg: 40, reps, done: true })),
    );
    await db.sets.bulkAdd(sets);
  }
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterAll(() => {
  vi.useRealTimers();
});

describe('loadWeekStrip', () => {
  beforeEach(history);
  afterEach(() => {
    settings.regionGoals = {};
    settings.planMode = 'history';
  });

  it('History mode: the days trained this week, the card’s count, and the Focus regions short', async () => {
    settings.planMode = 'history';
    settings.regionGoals = { calves: 'focus', chest: 'focus' };
    const glance = await loadWeekStrip();
    expect(glance.strip.map((d) => d.date)).toEqual([ago(3), ago(2), ago(1), ago(0), ago(-1), ago(-2), ago(-3)]);
    expect(glance.strip.filter((d) => d.trained).map((d) => d.date)).toEqual([ago(3), ago(2), ago(1)]);
    expect(glance.progress).toEqual((await loadNextWorkout())!.week);
    expect(glance.progress).toEqual((await loadWeek()).progress);
    expect(glance.progress.done).toBe(3);
    expect(glance.slots).toEqual([]);
    // Nothing trains calves here, so that Focus goal is short; other short regions aren't named.
    expect(glance.short).toContain('calves');
    expect(glance.short.every((region) => region === 'calves' || region === 'chest')).toBe(true);
  });

  it('Plan mode: the plan’s slots and count, the same as the next-workout card loads', async () => {
    settings.planMode = 'plan';
    settings.regionGoals = { calves: 'focus' };
    const card = (await loadPlanNext())!;
    const glance = await loadWeekStrip();
    expect(glance).toEqual(card.glance);
    expect(glance.progress).toEqual(card.week);
    expect(glance.slots.length).toBeGreaterThan(0);
    expect(glance.slots.some((slot) => slot.status === 'done')).toBe(true);
    // The card's week, handed over, is used as it is: the plan isn't built again.
    expect(await loadWeekStrip(card.glance)).toBe(card.glance);
  });
});
