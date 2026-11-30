import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadExerciseView, loadMachineHistories, loadWorkoutSummary } from '../coach/data';
import { primaryKey } from '../machines';
import type { WorkoutSet, WorkoutStatus } from '../types';
import {
  addExercise,
  addMachineToEntry,
  addSet,
  createFromPlan,
  lastPerformance,
  moveToNewMachine,
  undoMachineMove,
  renameMachine,
  saveMachineSetting,
  setEntryMachine,
} from './repo';
import { db } from './schema';

/** Invented numbers only: one leg press on two machines in one gym. */
const PRESS = 'leg-press';
const PRESS_EX = { equipment: 'machine' as const };
const GYM = { id: 'gym-1', name: 'Test gym', since: '2026-01-01' };

let nextId = 0;

async function workout(id: string, date: string, sets: [weightKg: number, reps: number][], machineId?: string, status: WorkoutStatus = 'done') {
  await db.workouts.add({ id, date, status, source: 'app', updatedAt: 1 });
  await db.sets.bulkAdd(
    sets.map(([weightKg, reps], order): WorkoutSet => ({
      id: `s${nextId++}`,
      workoutId: id,
      exerciseId: PRESS,
      date,
      entry: 0,
      order,
      kind: 'work',
      weightKg,
      reps,
      done: status === 'done',
      ...(machineId && { machineId }),
    })),
  );
}

const entrySets = async (workoutId: string) => (await db.sets.where('workoutId').equals(workoutId).toArray()).sort((a, b) => a.order - b.order);

beforeEach(async () => {
  await db.delete();
  await db.open();
});

describe('a user who never adds a machine', () => {
  it('reads every session as one machine, as before', async () => {
    await workout('a', '2026-03-01', [[100, 10]]);
    await workout('b', '2026-03-05', [[105, 10]]);
    const view = (await loadExerciseView(PRESS))!;
    expect(view.machine).toBe(primaryKey(PRESS_EX, undefined));
    expect(view.sessions).toBe(view.allSessions);
    expect(view.sessions.map((s) => s.date)).toEqual(['2026-03-01', '2026-03-05']);
    expect((await lastPerformance(PRESS, { machine: view.machine }))?.workoutId).toBe('b');
    expect(await db.gyms.count()).toBe(0);
  });
});

describe('machines in comparisons', () => {
  beforeEach(async () => {
    await db.gyms.add(GYM);
    await db.machines.add({ id: 'm2', gymId: GYM.id, exerciseId: PRESS, createdAt: 1 });
    await workout('a', '2026-03-01', [[100, 10], [100, 10]]);
    await workout('b', '2026-03-05', [[100, 10], [100, 10]]);
    await workout('c', '2026-03-09', [[40, 10], [40, 10]], 'm2');
  });

  it('finds last time on the machine asked for', async () => {
    expect((await lastPerformance(PRESS))?.workoutId).toBe('c');
    expect((await lastPerformance(PRESS, { machine: primaryKey(PRESS_EX, GYM.id) }))?.workoutId).toBe('b');
    expect((await lastPerformance(PRESS, { machine: 'm2' }))).toMatchObject({ workoutId: 'c', machine: 'm2' });
  });

  it('builds status and suggestion from one machine’s sessions only', async () => {
    const primary = (await loadExerciseView(PRESS, undefined, primaryKey(PRESS_EX, GYM.id)))!;
    expect(primary.sessions.map((s) => s.workoutId)).toEqual(['a', 'b']);
    expect(primary.allSessions.map((s) => s.workoutId)).toEqual(['a', 'b', 'c']);
    // What the suggestion builds on is last time on this machine.
    expect(primary.suggestion?.params.weightKg).toBe(100);
    const other = (await loadExerciseView(PRESS, undefined, 'm2'))!;
    expect(other.sessions.map((s) => s.workoutId)).toEqual(['c']);
    expect(other.suggestion?.params.weightKg).toBe(40);
    // A fall to the other machine's numbers isn't a fall in strength.
    expect(primary.status.maybeMachineChange).toBe(false);
  });

  it('reads the machine of the latest session at the gym when none is asked for', async () => {
    expect((await loadExerciseView(PRESS))!.machine).toBe('m2');
  });

  it('gives a machine never used no suggestion and a new status: the user enters the first weight', async () => {
    await db.machines.add({ id: 'm3', gymId: GYM.id, exerciseId: PRESS, createdAt: 2 });
    const view = (await loadExerciseView(PRESS, undefined, 'm3'))!;
    expect(view.sessions).toEqual([]);
    expect(view.suggestion).toBeNull();
    expect(view.status.state).toBe('new');
  });

  it('shows no change in the summary across machines, and counts a best on its own machine', async () => {
    await workout('d', '2026-03-12', [[45, 10], [45, 10]], 'm2');
    const onOther = (await loadWorkoutSummary('c'))!;
    expect(onOther.exercises[0]).toMatchObject({ first: false, restarted: true, comparison: null });
    const next = (await loadWorkoutSummary('d'))!;
    expect(next.exercises[0].comparison?.trend).toBe('up');
    expect(next.bests.map((b) => b.workoutId)).toEqual(['d']);
  });

  it('lists each machine with its own sessions', async () => {
    const histories = await loadMachineHistories(PRESS);
    expect(Object.fromEntries(histories.map((h) => [h.machine, h.sessions]))).toEqual({ [primaryKey(PRESS_EX, GYM.id)]: 2, m2: 1 });
    expect(histories.every((h) => h.gymId === GYM.id)).toBe(true);
  });
});

describe('the machine in the logger', () => {
  beforeEach(async () => {
    await db.gyms.add(GYM);
    await workout('a', '2026-03-01', [[100, 10], [100, 9]]);
  });

  it('starts a new card on the machine last used at the gym, with its numbers', async () => {
    await db.machines.add({ id: 'm2', gymId: GYM.id, exerciseId: PRESS, createdAt: 1 });
    await workout('b', '2026-03-05', [[50, 12]], 'm2');
    await db.workouts.add({ id: 'now', date: '2026-03-09', status: 'active', source: 'app', updatedAt: 1 });
    const entry = await addExercise('now', PRESS);
    const [first] = await entrySets('now');
    expect(first).toMatchObject({ machineId: 'm2', weightKg: 50, reps: 12 });
    await addSet('now', entry);
    expect((await entrySets('now')).map((s) => s.machineId)).toEqual(['m2', 'm2']);
  });

  it('switches a card to a new machine with no weight, and back to last time’s numbers', async () => {
    await db.workouts.add({ id: 'now', date: '2026-03-09', status: 'active', source: 'app', updatedAt: 1 });
    await addExercise('now', PRESS);
    const before = await entrySets('now');
    expect(before.map((s) => [s.weightKg, s.reps, s.machineId])).toEqual([
      [100, 10, undefined],
      [100, 9, undefined],
    ]);
    const created = await addMachineToEntry('now', 0);
    const onNew = await entrySets('now');
    expect(onNew.map((s) => [s.weightKg, s.machineId])).toEqual([
      [0, created],
      [0, created],
    ]);
    // Rows keep their ids, so they change in place on screen.
    expect(onNew.map((s) => s.id)).toEqual(before.map((s) => s.id));
    expect(await db.machines.get(created)).toMatchObject({ gymId: GYM.id, exerciseId: PRESS });
    await setEntryMachine('now', 0, undefined);
    const back = await entrySets('now');
    expect(back.map((s) => [s.weightKg, s.reps])).toEqual([
      [100, 10],
      [100, 9],
    ]);
    expect(back.every((s) => !('machineId' in s))).toBe(true);
  });

  it('only moves sets already done, keeping what was logged', async () => {
    await db.workouts.add({ id: 'now', date: '2026-03-09', status: 'active', source: 'app', updatedAt: 1 });
    await addExercise('now', PRESS);
    const [done] = await entrySets('now');
    await db.sets.update(done.id, { done: true, weightKg: 70 });
    const created = await addMachineToEntry('now', 0);
    expect((await entrySets('now')).map((s) => [s.weightKg, s.machineId])).toEqual([
      [70, created],
      [100, created],
    ]);
  });

  it('starts a planned workout on the machine the plan was for', async () => {
    await db.machines.add({ id: 'm2', gymId: GYM.id, exerciseId: PRESS, createdAt: 1 });
    const id = await createFromPlan({ exercises: [{ exerciseId: PRESS, sets: [{ kind: 'work', weightKg: 50, reps: 10 }], machineId: 'm2' }] }, 'planned');
    expect((await entrySets(id))[0].machineId).toBe('m2');
  });
});

describe('names and settings', () => {
  beforeEach(() => db.gyms.add(GYM));

  it('keeps the primary machine’s setting in the exercise’s own field', async () => {
    await saveMachineSetting(PRESS, GYM.id, undefined, ' seat 5 ');
    expect((await db.exerciseSettings.get(PRESS))?.machineSetting).toBe('seat 5');
    expect(await db.machines.count()).toBe(0);
  });

  it('gives a named machine its own setting, and leaves the primary’s alone', async () => {
    await saveMachineSetting(PRESS, GYM.id, undefined, 'seat 5');
    await db.machines.add({ id: 'm2', gymId: GYM.id, exerciseId: PRESS, createdAt: 1 });
    await saveMachineSetting(PRESS, GYM.id, 'm2', 'seat 2');
    expect((await db.machines.get('m2'))?.setting).toBe('seat 2');
    expect((await db.exerciseSettings.get(PRESS))?.machineSetting).toBe('seat 5');
  });

  it('names the primary machine through a row of its own, and an empty name goes back to the number', async () => {
    await renameMachine(PRESS, GYM.id, undefined, 'By the window');
    const [row] = await db.machines.toArray();
    expect(row).toMatchObject({ gymId: GYM.id, exerciseId: PRESS, primary: true, name: 'By the window' });
    await renameMachine(PRESS, GYM.id, undefined, '  ');
    expect((await db.machines.get(row.id))?.name).toBeUndefined();
    expect(await db.machines.count()).toBe(1);
  });
});

describe('“Yes, another machine”', () => {
  it('moves the sessions from the fall on to a new machine, and the earlier ones stay', async () => {
    await workout('a', '2026-03-01', [[100, 10]]);
    await workout('b', '2026-03-05', [[100, 10]]);
    await workout('c', '2026-03-09', [[60, 10]]);
    await workout('d', '2026-03-13', [[60, 10]]);
    const machine = primaryKey(PRESS_EX, undefined);
    const move = await moveToNewMachine(PRESS, machine, '2026-03-09');
    const created = move?.machineId;
    expect(created).toBeTruthy();
    // A device with no gyms gets one, from its first workout, so all its history stays together.
    const [gym] = await db.gyms.toArray();
    expect(gym).toMatchObject({ name: '', since: '2026-03-01' });
    expect(await db.machines.get(created!)).toMatchObject({ gymId: gym.id, exerciseId: PRESS });
    const moved = (await db.sets.toArray()).sort((x, y) => x.date.localeCompare(y.date)).map((s) => s.machineId);
    expect(moved).toEqual([undefined, undefined, created, created]);
    const old = (await loadExerciseView(PRESS, undefined, primaryKey(PRESS_EX, gym.id)))!;
    expect(old.sessions.map((s) => s.workoutId)).toEqual(['a', 'b']);
  });

  it('can be undone: every set goes back where it was, none is lost, and the machine goes', async () => {
    await db.gyms.add(GYM);
    await db.machines.add({ id: 'p', gymId: GYM.id, exerciseId: PRESS, primary: true, name: 'By the door', createdAt: 1 });
    await workout('a', '2026-03-01', [[100, 10]]);
    await workout('b', '2026-03-05', [[100, 10]], 'p');
    await workout('c', '2026-03-09', [[60, 10]]);
    await workout('d', '2026-03-13', [[60, 10]], 'p');
    const before = (await db.sets.toArray()).sort((x, y) => x.id.localeCompare(y.id));
    const move = (await moveToNewMachine(PRESS, primaryKey(PRESS_EX, GYM.id), '2026-03-09'))!;
    expect(move.sets).toHaveLength(2);
    await undoMachineMove(move);
    expect((await db.sets.toArray()).sort((x, y) => x.id.localeCompare(y.id))).toEqual(before);
    expect(await db.machines.get(move.machineId)).toBeUndefined();
    expect(await db.machines.get('p')).toBeTruthy();
  });
});

describe('the machine list after moves between gyms', () => {
  it('gives each gym its own sessions and best, though the latest change came later', async () => {
    const gyms = [
      { id: 'gym-2026-01-01', name: 'First', since: '2026-01-01' },
      { id: 'gym-2026-04-01', name: 'Second', since: '2026-04-01' },
    ];
    await db.gyms.bulkAdd(gyms);
    await db.baselines.bulkAdd(gyms.map((g) => ({ id: `gym-${g.since}-${PRESS}`, exerciseId: PRESS, date: g.since })));
    await workout('a', '2026-01-10', [[120, 10]]);
    await workout('b', '2026-01-20', [[125, 10]]);
    await workout('c', '2026-04-10', [[80, 10]]);
    const histories = await loadMachineHistories(PRESS);
    const byGym = Object.fromEntries(histories.map((h) => [h.gymId, [h.sessions, h.best?.weightKg]]));
    expect(byGym).toEqual({ 'gym-2026-01-01': [2, 125], 'gym-2026-04-01': [1, 80] });
  });
});
