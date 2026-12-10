import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { allSets, doneWorkouts } from './historyCache';
import { db } from './schema';

const set = (id: string, reps: number) => ({ id, workoutId: 'w', exerciseId: 'leg-press', date: '2026-01-05', entry: 1, order: 0, kind: 'work' as const, weightKg: 50, reps, done: true });

describe('history cache', () => {
  it('reads again after any write', async () => {
    await db.sets.add(set('a', 8));
    expect(await allSets()).toHaveLength(1);
    await db.sets.add(set('b', 8));
    expect(await allSets()).toHaveLength(2);
    await db.sets.update('a', { reps: 10 });
    expect((await allSets()).find((s) => s.id === 'a')?.reps).toBe(10);
    await db.sets.delete('b');
    expect(await allSets()).toHaveLength(1);

    expect(await doneWorkouts()).toHaveLength(0);
    await db.workouts.add({ id: 'w', date: '2026-01-05', status: 'done', updatedAt: 0 } as never);
    expect(await doneWorkouts()).toHaveLength(1);
    await db.workouts.clear();
    expect(await doneWorkouts()).toHaveLength(0);
  });

  it('gives each caller its own list', async () => {
    (await allSets()).length = 0;
    expect(await allSets()).not.toHaveLength(0);
  });
});
