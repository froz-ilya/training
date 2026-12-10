import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { addExercise, addSet, createWorkout, finishWorkout, updateSet } from '../db/repo';
import { db } from '../db/schema';
import { suggestionInputs } from './data';

const ID = 'leg-press';
const setsOf = (workoutId: string) => db.sets.where('workoutId').equals(workoutId).sortBy('order');

beforeEach(async () => {
  await Promise.all(db.tables.map((table) => table.clear()));
});

describe('suggestionInputs', () => {
  it('stays the same through taps on an open workout', async () => {
    const workout = await createWorkout();
    await addExercise(workout, ID);
    const [set] = await setsOf(workout);
    await updateSet(set.id, { reps: 10 });
    const before = await suggestionInputs(ID);
    await updateSet(set.id, { weightKg: 60, reps: 12, done: true, failure: true });
    expect(await suggestionInputs(ID)).toBe(before);
  });

  it('changes with the sets planned and with finished work', async () => {
    const workout = await createWorkout();
    const entry = await addExercise(workout, ID);
    const first = await suggestionInputs(ID);
    await addSet(workout, entry);
    const added = await suggestionInputs(ID);
    expect(added).not.toBe(first);

    await finishWorkout(workout);
    const finished = await suggestionInputs(ID);
    expect(finished).not.toBe(added);

    const [set] = await setsOf(workout);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await updateSet(set.id, { weightKg: 70 });
    expect(await suggestionInputs(ID)).not.toBe(finished);
  });
});
