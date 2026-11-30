import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog/exercises';
import { db } from '../db/schema';
import { addExercise, createWorkout, finishWorkout, markMissing, saveGymSince, sinceRange, unmarkMissing } from '../db/repo';
import type { Exercise, Gym, WorkoutSet } from '../types';
import { loadGymPage, loadNextWorkout, loadReplacements, unsuggestedIds } from './data';
import { available, doneAt, gearAnswers, gearFromHistory, gymGear, NO_GEAR } from './gym';
import { planNextType, type RotationWorkout } from './next';
import { replacementOptions } from './standIn';

/** Invented gyms and workouts only. */
const exercises = new Map<string, Exercise>(CATALOG.map((e) => [e.id, e]));
const ex = (id: string) => exercises.get(id)!;
const OLD: Gym = { id: 'old', name: 'Old', since: '2025-12-01' };
const NEW: Gym = { id: 'new', name: 'New', since: '2026-01-10' };

const at = (gym: Gym | undefined, done: string[] = []) => {
  const set = new Set(done);
  return (id: string) => available(ex(id), gym, set, gearAnswers(gym, gearFromHistory(set, exercises, gym?.missing)));
};

describe('availability, first match wins', () => {
  it('says yes to what was done there, whatever the checklist says', () => {
    const gym: Gym = { ...NEW, gear: { 'leg-press': 'no' } };
    expect(at(gym, ['leg-press'])('leg-press')).toBe('yes');
  });

  it('says no to what was marked missing there, even if done there before', () => {
    const gym: Gym = { ...NEW, missing: ['leg-press'] };
    expect(at(gym, ['leg-press'])('leg-press')).toBe('no');
    // The machine it was done on tells nothing about the gear any more.
    expect(at({ ...gym, gear: { cable: 'yes' } }, ['leg-press'])('leg-press-narrow')).toBe('maybe');
  });

  it('says no to what was marked missing there', () => {
    expect(at({ ...NEW, missing: ['pec-deck'] })('pec-deck')).toBe('no');
  });

  it('says no when any gear it needs is missing, yes when all is there, maybe otherwise', () => {
    const gym: Gym = { ...NEW, gear: { dumbbells: 'yes', 'flat-bench': 'yes', 'adjustable-bench': 'no' } };
    expect(at(gym)('dumbbell-bench-press')).toBe('yes');
    expect(at(gym)('incline-dumbbell-press')).toBe('no');
    expect(at(gym)('leg-press')).toBe('maybe');
    expect(at(gym)('push-up')).toBe('yes');
  });

  it('knows gear from what was done there', () => {
    const gym: Gym = { ...NEW, gear: { cable: 'no' } };
    const here = at(gym, ['barbell-bench-press']);
    expect(here('barbell-row')).toBe('yes');
    expect(here('incline-barbell-press')).toBe('maybe');
    expect(here('face-pull')).toBe('no');
  });

  it('lets the user’s own answer win over what history shows', () => {
    const gym: Gym = { ...NEW, gear: { barbell: 'no' } };
    expect(at(gym, ['barbell-bench-press'])('barbell-row')).toBe('no');
  });

  it('reads a gym with no answers as having everything not marked missing', () => {
    expect(at(NEW)('leg-press')).toBe('yes');
    expect(at(undefined)('leg-press')).toBe('yes');
  });

  it('marks nothing, and rules nothing out, with nothing said about the gym', () => {
    expect(gymGear(CATALOG, undefined, new Set(), exercises)).toBe(NO_GEAR);
    expect(gymGear(CATALOG, NEW, new Set(), exercises)).toBe(NO_GEAR);
    // Gear this build doesn't know, from a newer one, says nothing either.
    expect(gymGear(CATALOG, { ...NEW, gear: { 'laser-rack': 'yes' } }, new Set(), exercises)).toBe(NO_GEAR);
  });

  it('rules out only what was marked missing when there’s no checklist', () => {
    const gear = gymGear(CATALOG, { ...NEW, missing: ['hack-squat'] }, new Set(), exercises);
    expect([...gear.no]).toEqual(['hack-squat']);
    expect(gear.maybe.size).toBe(0);
  });
});

describe('history is inventory', () => {
  const workouts = new Map([
    ['w1', { date: '2026-01-02' }],
    ['w2', { date: '2026-01-12' }],
    ['w3', { date: '2026-01-14', gymId: 'old' }],
  ]);
  const sets = [
    { workoutId: 'w1', exerciseId: 'leg-press' },
    { workoutId: 'w2', exerciseId: 'hack-squat' },
    { workoutId: 'w3', exerciseId: 'pec-deck' },
  ];

  it('counts what was done at each gym, by its own gym or its date', () => {
    expect([...doneAt(NEW, [OLD, NEW], sets, workouts)]).toEqual(['hack-squat']);
    expect([...doneAt(OLD, [OLD, NEW], sets, workouts)].sort()).toEqual(['leg-press', 'pec-deck']);
  });

  it('reads a device with no gyms as one gym', () => {
    expect(doneAt(undefined, [], sets, workouts).size).toBe(3);
  });
});

describe('suggestions', () => {
  it('leave out what the gym doesn’t have and mark what it may not', () => {
    const gym: Gym = { ...NEW, gear: { 'leg-press': 'no', barbell: 'yes', 'squat-rack': 'yes' } };
    const gear = gymGear(CATALOG, gym, new Set(), exercises);
    const options = replacementOptions(ex('barbell-squat'), exercises, gear.no, new Set(), [], 20, gear.maybe);
    expect(options.map((o) => o.exercise.id)).not.toContain('leg-press');
    expect(options.find((o) => o.exercise.id === 'hack-squat')).toMatchObject({ maybe: true });
    expect(options.find((o) => o.exercise.id === 'front-squat')).not.toHaveProperty('maybe');
  });

  it('take what the gym is known to have before what it may not', () => {
    const plain = replacementOptions(ex('barbell-squat'), exercises, new Set(), new Set(), []);
    const first = plain[0].exercise.id;
    const unsure = replacementOptions(ex('barbell-squat'), exercises, new Set(), new Set(), [], 4, new Set([first]));
    expect(unsure[0].exercise.id).not.toBe(first);
    expect(plain.map((o) => o.exercise.id)).toEqual(replacementOptions(ex('barbell-squat'), exercises, new Set(), new Set(), [], 4, new Set()).map((o) => o.exercise.id));
  });

  it('never bring back an exercise marked Sometimes that the gym doesn’t have', () => {
    const day = (date: string, ids: string[]): RotationWorkout => ({ id: date, date, exerciseIds: ids, workSets: Object.fromEntries(ids.map((id) => [id, 3])) });
    const legs = ['barbell-squat', 'leg-press', 'lying-leg-curl', 'leg-extension'];
    const chest = ['barbell-bench-press', 'machine-chest-press', 'pec-deck', 'cable-crossover'];
    const history = [day('2025-11-01', [...legs, 'hack-squat']), day('2026-02-20', legs), day('2026-02-23', chest), day('2026-02-26', legs), day('2026-02-28', chest)];
    const pace = { today: '2026-03-02', perWeek: 3 };
    const sometimes = new Set(['hack-squat']);
    const due = planNextType(history, exercises, pace, {}, {}, new Set(), sometimes);
    expect(due?.exerciseIds).toContain('hack-squat');
    const gone = planNextType(history, exercises, pace, {}, {}, new Set(['hack-squat']), sometimes);
    expect(gone?.exerciseIds).not.toContain('hack-squat');
  });
});

describe('in the app', () => {
  let nextSet = 0;
  const CHEST = ['barbell-bench-press', 'incline-dumbbell-press', 'machine-chest-press', 'pec-deck', 'cable-crossover'];
  const LEGS = ['barbell-squat', 'leg-press', 'lying-leg-curl', 'leg-extension', 'seated-leg-curl'];

  async function finished(id: string, date: string, exerciseIds: string[]) {
    await db.workouts.add({ id, date, status: 'done', source: 'app', updatedAt: 1 });
    await db.sets.bulkAdd(
      exerciseIds.map((exerciseId, entry): WorkoutSet => ({ id: `s${nextSet++}`, workoutId: id, exerciseId, date, entry, order: 0, kind: 'work', weightKg: 50, reps: 8, done: true })),
    );
  }

  /** Legs come up next. The last chest day was at the new gym. */
  async function rotation() {
    await finished('a', '2026-01-01', LEGS);
    await finished('b', '2026-01-03', CHEST);
    await finished('c', '2026-01-05', LEGS);
    await finished('d', '2026-01-07', CHEST);
    await finished('e', '2026-01-09', LEGS);
    await finished('f', '2026-01-11', CHEST);
  }

  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('plans exactly as before with nothing said about the gym', async () => {
    await rotation();
    const before = await loadNextWorkout();
    const options = await loadReplacements('leg-press', []);
    const similar = await unsuggestedIds();
    await db.gyms.add({ id: 'only', name: '', since: '2026-01-01' });
    expect(await loadNextWorkout()).toEqual(before);
    expect(await loadReplacements('leg-press', [], 'e')).toEqual(options);
    expect(await unsuggestedIds()).toEqual(similar);
    expect(before?.exercises.some((e) => e.maybe)).toBe(false);
    expect(options.some((o) => o.maybe)).toBe(false);
  });

  it('keeps gyms in order when a start day changes', async () => {
    await db.gyms.bulkAdd([OLD, NEW, { id: 'third', name: 'Third', since: '2026-03-01' }]);
    expect(sinceRange(await db.gyms.toArray(), 'new')).toEqual({ after: '2025-12-01', before: '2026-03-01' });
    expect(await saveGymSince('new', '2025-11-20')).toBe(false);
    expect(await saveGymSince('new', '2025-12-01')).toBe(false);
    expect(await saveGymSince('new', '2026-03-01')).toBe(false);
    expect((await db.gyms.get('new'))?.since).toBe('2026-01-10');
    expect(await saveGymSince('new', '2026-02-01')).toBe(true);
    expect((await db.gyms.get('new'))?.since).toBe('2026-02-01');
    // The first and last only have one side.
    expect(await saveGymSince('old', '2025-01-01')).toBe(true);
    expect(await saveGymSince('third', '2026-06-01')).toBe(true);
  });

  it('never plans what the gym doesn’t have, says why, and marks what it may not have', async () => {
    await db.gyms.bulkAdd([OLD, { ...NEW, gear: { 'leg-press': 'no', 'leg-curl': 'yes' } }]);
    await rotation();
    const next = (await loadNextWorkout())!;
    const ids = next.exercises.map((e) => e.exercise.id);
    expect(ids).not.toContain('leg-press');
    expect(next.standIns).toContainEqual(expect.objectContaining({ instead: ex('leg-press'), missing: true }));
    expect(next.exercises.find((e) => e.exercise.id === 'lying-leg-curl')?.maybe).toBeUndefined();
    // The squat's rack isn't known; the bar and bench are, from the chest day done there.
    expect(next.exercises.find((e) => e.exercise.id === 'barbell-squat')?.maybe).toBe(true);
    expect(next.exercises.find((e) => e.exercise.id === 'leg-extension')?.maybe).toBe(true);
    const options = await loadReplacements('barbell-squat', ids);
    expect(options.map((o) => o.exercise.id)).not.toContain('leg-press');
  });

  it('keeps its gym-change wording apart from what the user avoids', async () => {
    await db.gyms.bulkAdd([OLD, { ...NEW, gear: { 'leg-press': 'no' } }]);
    await rotation();
    await db.exerciseSettings.put({ exerciseId: 'leg-press', avoid: true });
    const next = (await loadNextWorkout())!;
    expect(next.standIns.find((s) => s.instead.id === 'leg-press')).not.toHaveProperty('missing');
  });

  it('learns in a workout: "This gym doesn’t have it" makes the implicit gym’s row and can be taken back', async () => {
    await rotation();
    const before = await loadReplacements('leg-press', []);
    // Something never done here: what was done here is there.
    const first = before.find((o) => o.fresh)!.exercise.id;
    const { gymId, added } = await markMissing(first);
    expect(added).toBe(true);
    expect(await db.gyms.toArray()).toEqual([{ id: gymId, name: '', since: '2026-01-01', missing: [first] }]);
    // Marking it again isn't a new mark, so its undo leaves the first one alone.
    expect(await markMissing(first)).toEqual({ gymId, added: false });
    expect((await loadReplacements('leg-press', [])).map((o) => o.exercise.id)).not.toContain(first);
    expect((await loadGymPage()).missing.map((e) => e.id)).toEqual([first]);
    await unmarkMissing(gymId, first);
    expect(await db.gyms.get(gymId)).toEqual({ id: gymId, name: '', since: '2026-01-01' });
    expect(await loadReplacements('leg-press', [])).toEqual(before);
  });

  it('takes out an exercise done there before once it’s marked missing, until it’s done there again', async () => {
    await rotation();
    expect((await loadNextWorkout())!.exercises.map((e) => e.exercise.id)).toContain('leg-press');
    const { gymId } = await markMissing('leg-press');
    const next = (await loadNextWorkout())!;
    expect(next.exercises.map((e) => e.exercise.id)).not.toContain('leg-press');
    expect(next.standIns).toContainEqual(expect.objectContaining({ instead: ex('leg-press'), missing: true }));
    expect((await loadReplacements('barbell-squat', [])).map((o) => o.exercise.id)).not.toContain('leg-press');
    // Done there after all: the gym has it.
    const workout = await createWorkout();
    await addExercise(workout, 'leg-press');
    const [set] = await db.sets.where('workoutId').equals(workout).toArray();
    await db.sets.update(set.id, { done: true });
    await finishWorkout(workout);
    expect((await db.gyms.get(gymId))?.missing).toBeUndefined();
    expect((await loadReplacements('barbell-squat', [])).map((o) => o.exercise.id)).toContain('leg-press');
  });

  it('keeps a mark when the exercise was only left open in a finished workout', async () => {
    await rotation();
    const { gymId } = await markMissing('leg-press');
    const workout = await createWorkout();
    await addExercise(workout, 'leg-press');
    await finishWorkout(workout, 'discard');
    expect((await db.gyms.get(gymId))?.missing).toEqual(['leg-press']);
  });

  it('marks it missing at the workout’s own gym', async () => {
    await db.gyms.bulkAdd([OLD, NEW]);
    await rotation();
    await markMissing('hack-squat', 'c');
    expect((await db.gyms.get('old'))?.missing).toEqual(['hack-squat']);
    expect((await db.gyms.get('new'))?.missing).toBeUndefined();
  });

  it('shows what history already knows about the gym', async () => {
    await db.gyms.bulkAdd([OLD, NEW]);
    await rotation();
    const page = await loadGymPage();
    expect(page.gym?.id).toBe('new');
    expect(page.workouts).toBe(1);
    expect(page.known.map((k) => k.gear)).toEqual(['dumbbells', 'barbell', 'flat-bench', 'adjustable-bench', 'cable', 'chest-press', 'pec-deck']);
    expect(page.dumbbellsUsedKg).toBe(50);
    expect((await loadGymPage('old')).workouts).toBe(5);
  });
});
