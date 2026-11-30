import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Baseline, WorkoutSet } from '../types';

/**
 * Invented history shaped like an imported one with a move to another gym: the importer's
 * gym-change baselines, and the gyms the v4 upgrade made from them. Machines split by gym now, but
 * comparisons already restarted at the move, so status, suggestions, records, the summary and the
 * next workout read exactly as they do with no gyms at all.
 */
const PRESS = 'leg-press';
const PULLDOWN = 'lat-pulldown';
const DUMBBELL = 'dumbbell-bench-press';
const MOVE = '2026-03-15';

const DATES = [
  '2026-01-05', '2026-01-09', '2026-01-13', '2026-01-17', '2026-01-21', '2026-01-25', '2026-01-29',
  '2026-02-02', '2026-02-06', '2026-02-10', '2026-02-14', '2026-02-18', '2026-02-22', '2026-02-26',
  '2026-03-02', '2026-03-06', '2026-03-10', '2026-03-16', '2026-03-20',
];

type Modules = { db: typeof import('../db/schema').db; data: typeof import('./data'); gyms: typeof import('../gyms') };

async function fresh(): Promise<Modules> {
  vi.resetModules();
  const [{ db }, data, gyms] = await Promise.all([import('../db/schema'), import('./data'), import('../gyms')]);
  await db.open();
  return { db, data, gyms };
}

async function seed({ db, gyms }: Modules) {
  let n = 0;
  const sets: WorkoutSet[] = [];
  DATES.forEach((date, i) => {
    const moved = date >= MOVE;
    const plans: [string, number, number][] = [
      // Another gym's machines read lighter: a new start, not lost strength.
      [PRESS, moved ? 80 + i : 140 + i * 2.5, 10],
      [PULLDOWN, moved ? 40 : 60 + i, 9 + (i % 3)],
      [DUMBBELL, 20 + Math.floor(i / 3) * 2, 8 + (i % 3)],
    ];
    plans.forEach(([exerciseId, weightKg, reps], entry) => {
      for (let order = 0; order < 3; order++) {
        sets.push({ id: `s${n++}`, workoutId: `w${i}`, exerciseId, date, entry, order, kind: 'work', weightKg, reps, done: true });
      }
    });
  });
  await db.workouts.bulkAdd(DATES.map((date, i) => ({ id: `w${i}`, date, status: 'done' as const, source: 'import' as const, updatedAt: 1 })));
  await db.sets.bulkAdd(sets);
  const baselines: Baseline[] = [PRESS, PULLDOWN].map((exerciseId) => ({ id: `gym-${MOVE}-${exerciseId}`, exerciseId, date: MOVE, note: 'New gym' }));
  await db.baselines.bulkAdd(baselines);
  return gyms.gymsFromBaselines(baselines);
}

/** Everything the coach shows, as plain data. */
async function read({ data }: Modules) {
  const views = await Promise.all(
    [PRESS, PULLDOWN, DUMBBELL].map(async (id) => {
      const view = (await data.loadExerciseView(id))!;
      return { id, status: view.status, compared: view.compared.map((s) => s.date), suggestion: view.suggestion?.sets, all: view.allSessions.length };
    }),
  );
  const progress = await data.loadProgress();
  const summaries = await Promise.all(
    DATES.map(async (_, i) => {
      const summary = (await data.loadWorkoutSummary(`w${i}`))!;
      return {
        exercises: summary.exercises.map((e) => ({ first: e.first, restarted: e.restarted, trend: e.comparison?.trend })),
        bests: summary.bests.map((b) => [b.exercise.id, b.date, b.gain]),
      };
    }),
  );
  const next = await data.loadNextWorkout();
  return {
    views,
    progress: { bests: progress.bests.map((b) => [b.exercise.id, b.date, b.gain]), states: progress.views.map((v) => [v.exercise.id, v.status.state]) },
    summaries,
    next: next?.exercises.map((e) => [e.exercise.id, e.sets, e.machineId]),
    positionCost: await data.loadPositionCost(),
  };
}

describe('an imported history with a gym change', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-24T12:00:00'));
  });
  afterEach(() => vi.useRealTimers());

  it('reads status, suggestions, records, summary and the next workout as with no gyms', async () => {
    const first = await fresh();
    await first.db.delete();
    await first.db.open();
    const gyms = await seed(first);
    const without = await read(first);
    await first.db.gyms.bulkAdd(gyms);
    first.db.close();

    const second = await fresh();
    expect(await second.db.gyms.count()).toBe(1);
    const withGyms = await read(second);
    // The move restarted the machines' comparisons, so they read as returning, not new.
    expect(withGyms.views[0].status.restartedOn).toBe(MOVE);
    expect(withGyms.views[0].status.state).toBe('returning');
    expect(withGyms).toEqual(without);
    second.db.close();
  });
});
