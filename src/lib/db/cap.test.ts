import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { chooseStallAction, loadExerciseView, saveExerciseSettings, undoStallAction } from '../coach/data';
import { toISODate } from '../dates';
import { primaryKey } from '../machines';
import type { WorkoutSet } from '../types';
import { saveMachineMax, undoMachineMax } from './repo';
import { db } from './schema';

/** Invented numbers only: a leg press done weekly up to last week, always 100 kg × 10. */
const PRESS = 'leg-press';
const BENCH = 'barbell-bench-press';
const GYM = { id: 'gym-1', name: 'Test gym', since: '2020-01-01' };

let nextId = 0;

/** `weeks` weekly dates, the last one 7 days before today. */
function weeklyDates(weeks: number): string[] {
  return Array.from({ length: weeks }, (_, i) => {
    const d = new Date();
    d.setHours(12);
    d.setDate(d.getDate() - 7 * (weeks - i));
    return toISODate(d);
  });
}

async function history(exerciseId: string, weeks: number, weightKg = 100, reps = 10) {
  for (const date of weeklyDates(weeks)) {
    const id = `w${nextId++}`;
    await db.workouts.add({ id, date, status: 'done', source: 'app', updatedAt: 1 });
    await db.sets.bulkAdd(
      [0, 1, 2].map((order): WorkoutSet => ({ id: `s${nextId++}`, workoutId: id, exerciseId, date, entry: 0, order, kind: 'work', weightKg, reps, done: true })),
    );
  }
}

const view = async (id = PRESS, machine?: string) => (await loadExerciseView(id, undefined, machine))!;

beforeEach(async () => {
  await db.delete();
  await db.open();
});

describe('a device with no machines and no caps', () => {
  it('suggests as before and only offers the cap', async () => {
    await history(PRESS, 3);
    const v = await view();
    expect(v.suggestion).toMatchObject({ weightKg: 105, reason: 'up' });
    expect(v.cap).toEqual({ possible: true, offer: 100, options: [], room: [] });
    expect(await db.machines.count()).toBe(0);
    expect(await db.gyms.count()).toBe(0);
  });

  it('offers no cap on a free weight, whose weights don’t run out on one machine', async () => {
    await history(BENCH, 3);
    expect((await view(BENCH)).cap).toEqual({ possible: false, options: [], room: [] });
  });

  it('offers no cap while the suggestion stays within what the machine has done', async () => {
    await history(PRESS, 3, 100, 8);
    expect((await view()).cap.offer).toBeUndefined();
  });
});

describe('No more weight on this machine', () => {
  it('stores the cap on a new primary row and its gym, without moving any set', async () => {
    await history(PRESS, 3);
    const before = await view();
    const setsBefore = await db.sets.toArray();
    const change = (await saveMachineMax(PRESS, before.machine, 100, before.sessions.at(-1)!.date))!;
    const [gym] = await db.gyms.toArray();
    expect(gym.since).toBe(weeklyDates(3)[0]);
    expect(await db.machines.toArray()).toEqual([expect.objectContaining({ gymId: gym.id, exerciseId: PRESS, primary: true, maxKg: 100 })]);
    expect(change.key).toBe(primaryKey({ equipment: 'machine' }, gym.id));
    expect(await db.sets.toArray()).toEqual(setsBefore);

    const after = await view();
    expect(after.machine).toBe(change.key);
    expect(after.sessions).toHaveLength(3);
    expect(after.cap.maxKg).toBe(100);
    expect(after.cap.offer).toBeUndefined();
    expect(after.suggestion).toMatchObject({ weightKg: 100, reason: 'atMax' });
    expect(Math.max(...after.suggestion!.sets.map((s) => s.weightKg))).toBe(100);
  });

  it('can be undone, edited and removed', async () => {
    await db.gyms.add(GYM);
    await history(PRESS, 3);
    const key = (await view()).machine;
    const first = (await saveMachineMax(PRESS, key, 100))!;
    expect(first.before).toBeUndefined();
    const edited = (await saveMachineMax(PRESS, key, 110))!;
    expect(edited.before).toBe(100);
    expect((await view()).suggestion?.weightKg).toBe(105);
    await undoMachineMax(edited);
    expect((await view()).cap.maxKg).toBe(100);
    await saveMachineMax(PRESS, key, undefined);
    expect((await view()).cap).toEqual({ possible: true, offer: 100, options: [], room: [] });
  });

  it('caps a named machine on its own row and leaves the others', async () => {
    await db.gyms.add(GYM);
    await db.machines.add({ id: 'm2', gymId: GYM.id, exerciseId: PRESS, createdAt: 1 });
    await history(PRESS, 3);
    await db.sets.toCollection().modify({ machineId: 'm2' });
    await saveMachineMax(PRESS, 'm2', 100);
    expect(await db.machines.toArray()).toEqual([{ id: 'm2', gymId: GYM.id, exerciseId: PRESS, createdAt: 1, maxKg: 100 }]);
    expect((await view(PRESS, 'm2')).cap.maxKg).toBe(100);
    expect((await view(PRESS, primaryKey({ equipment: 'machine' }, GYM.id))).cap.maxKg).toBeUndefined();
  });
});

describe('at the cap', () => {
  beforeEach(async () => {
    await db.gyms.add(GYM);
    await history(PRESS, 8);
    await saveMachineMax(PRESS, primaryKey({ equipment: 'machine' }, GYM.id), 100);
  });

  it('reads as atMax, not a plateau, with the ways forward in their order', async () => {
    const v = await view();
    expect(v.status.state).toBe('atMax');
    expect(v.cap.options).toEqual(['repRange', 'oneSide', 'moreSets']);
    expect(v.cap.singleLimb).toBe('single-leg-press');
  });

  it('leaves out one leg at a time when its exercise is avoided or the gym lacks it', async () => {
    await saveExerciseSettings('single-leg-press', { avoid: true });
    expect((await view()).cap).toMatchObject({ options: ['repRange', 'moreSets'] });
    expect((await view()).cap.singleLimb).toBeUndefined();
    await saveExerciseSettings('single-leg-press', { avoid: false });
    expect((await view()).cap.options).toContain('oneSide');
    await db.gyms.update(GYM.id, { missing: ['single-leg-press'] });
    expect((await view()).cap.options).toEqual(['repRange', 'moreSets']);
  });

  it('offers another machine with more weight, first when the goal is to progress', async () => {
    await db.machines.bulkAdd([
      { id: 'low', gymId: GYM.id, exerciseId: PRESS, maxKg: 90, createdAt: 1 },
      { id: 'roomy', gymId: GYM.id, exerciseId: PRESS, createdAt: 2 },
    ]);
    const v = await view();
    expect(v.cap.room.map((c) => c.key)).toEqual(['roomy']);
    expect(v.cap.options).toEqual(['repRange', 'oneSide', 'otherMachine', 'moreSets']);
    await saveExerciseSettings(PRESS, { goal: 'progress' });
    expect((await view()).cap.options).toEqual(['otherMachine', 'repRange', 'oneSide', 'moreSets']);
  });

  it('raises the rep range from its top and takes it back', async () => {
    await chooseStallAction(await view(), 'repRange');
    expect(await db.exerciseSettings.get(PRESS)).toMatchObject({ repLow: 10, repHigh: 18 });
    const v = await view();
    expect(v.suggestion).toMatchObject({ weightKg: 100, reps: 11 });
    await undoStallAction(v, (await db.stallRecords.toArray())[0]);
    expect(await db.exerciseSettings.get(PRESS)).toMatchObject({ repLow: undefined, repHigh: undefined });
  });

  it('plans one more set, and undo goes back to the usual count', async () => {
    await chooseStallAction(await view(), 'moreSets');
    expect((await db.exerciseSettings.get(PRESS))?.workSets).toBe(4);
    const v = await view();
    expect(v.suggestion!.sets.filter((s) => s.kind === 'work')).toHaveLength(4);
    await undoStallAction(v, (await db.stallRecords.toArray())[0]);
    expect((await db.exerciseSettings.get(PRESS))?.workSets).toBeUndefined();
  });

  it('plans one set fewer, and undo puts the user’s own count back', async () => {
    await saveExerciseSettings(PRESS, { workSets: 4 });
    await chooseStallAction(await view(), 'fewerSets');
    expect((await db.exerciseSettings.get(PRESS))?.workSets).toBe(3);
    const [record] = await db.stallRecords.toArray();
    expect(record.before?.workSets).toBe(4);
    await undoStallAction(await view(), record);
    expect((await db.exerciseSettings.get(PRESS))?.workSets).toBe(4);
  });
});
