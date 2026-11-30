import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Baseline, WorkoutSet } from '../types';

/**
 * Invented history across two gyms, made the way the importer makes it: a gym-change baseline per
 * exercise done at the new gym, and the gyms derived from them. The pulldown was only ever done at
 * the old gym, so the current gym's machine has no sessions of it. Progress lists it anyway, by
 * the machine of its latest session.
 */
const PRESS = 'leg-press';
const PULLDOWN = 'lat-pulldown';
const MOVE = '2026-03-15';
const DATES = ['2026-02-02', '2026-02-09', '2026-02-16', '2026-02-23', '2026-03-02', '2026-03-09', '2026-03-16', '2026-03-20'];

type Modules = { db: typeof import('../db/schema').db; data: typeof import('./data'); gyms: typeof import('../gyms'); overview: typeof import('./overview') };

async function fresh(): Promise<Modules> {
  vi.resetModules();
  const [{ db }, data, gyms, overview] = await Promise.all([import('../db/schema'), import('./data'), import('../gyms'), import('./overview')]);
  await db.open();
  return { db, data, gyms, overview };
}

describe('progress after a gym change', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-24T12:00:00'));
  });
  afterEach(() => vi.useRealTimers());

  it('lists an exercise done only at the older gym by its latest numbers', async () => {
    const m = await fresh();
    await m.db.delete();
    await m.db.open();
    let n = 0;
    const sets: WorkoutSet[] = [];
    DATES.forEach((date, i) => {
      const moved = date >= MOVE;
      const plans: [string, number][] = moved ? [[PRESS, 90 + i]] : [[PRESS, 140 + i * 2.5], [PULLDOWN, 50 + i * 2.5]];
      plans.forEach(([exerciseId, weightKg], entry) => {
        for (let order = 0; order < 3; order++) {
          sets.push({ id: `s${n++}`, workoutId: `w${i}`, exerciseId, date, entry, order, kind: 'work', weightKg, reps: 10, done: true });
        }
      });
    });
    await m.db.workouts.bulkAdd(DATES.map((date, i) => ({ id: `w${i}`, date, status: 'done' as const, source: 'import' as const, updatedAt: 1 })));
    await m.db.sets.bulkAdd(sets);
    const baselines: Baseline[] = [{ id: `gym-${MOVE}-${PRESS}`, exerciseId: PRESS, date: MOVE, note: 'New gym' }];
    await m.db.baselines.bulkAdd(baselines);
    await m.db.gyms.bulkAdd(m.gyms.gymsFromBaselines(baselines));
    m.db.close();

    const second = await fresh();
    expect(await second.db.gyms.count()).toBe(1);
    const progress = await second.data.loadProgress();
    const pulldown = progress.views.find((v) => v.exercise.id === PULLDOWN)!;
    expect(pulldown).toBeDefined();
    expect(pulldown.sessions.map((s) => s.date)).toEqual(DATES.slice(0, 6));
    expect(pulldown.sessions.at(-1)!.sets[0].weightKg).toBe(62.5);
    const press = progress.views.find((v) => v.exercise.id === PRESS)!;
    // The leg press keeps the current gym's machine.
    expect(press.sessions.map((s) => s.date)).toEqual(DATES.slice(6));

    const today = '2026-03-24';
    const lists = second.overview.statusLists(progress.views, today);
    expect(lists.flatMap((l) => l.items.map((v) => v.exercise.id)).sort()).toEqual([PRESS, PULLDOWN].sort());
    // The exercise page still plans at the current gym, and doesn't break.
    const page = await second.data.loadExerciseView(PULLDOWN);
    expect(page!.allSessions).toHaveLength(6);
    second.db.close();
  });
});

describe('statusLists', () => {
  it('skips a view with no sessions', async () => {
    const { statusLists } = await import('./overview');
    const status = { state: 'new', maybeMachineChange: false, weeksSinceBest: 0 } as never;
    const lists = statusLists([{ status, sessions: [] }, { status, sessions: [{ date: '2026-03-20' }] }], '2026-03-24');
    expect(lists.flatMap((l) => l.items)).toHaveLength(1);
  });
});
