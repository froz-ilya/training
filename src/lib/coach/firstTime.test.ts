import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { CATALOG, catalogExercise } from '../catalog/exercises';
import { toISODate } from '../dates';
import { db } from '../db/schema';
import { setUiLang } from '../i18n.svelte';
import { settings } from '../settings.svelte';
import type { Exercise, WorkoutSet } from '../types';
import { loadExerciseView } from './data';
import { firstTimeStart, startingSibling, type DoneSet } from './firstTime';
import { FIRST_TIME_SETS, suggestSets } from './suggest';
import { reasonText } from './text';
import { setCount } from './volume';

const exercises = new Map<string, Exercise>(CATALOG.map((e) => [e.id, e]));
const get = (id: string) => catalogExercise(id)!;
const TODAY = '2031-03-10';

/** Invented work sets of one exercise in one workout. */
function done(exerciseId: string, date: string, sets: [weightKg: number, reps: number][], workoutId = `${exerciseId}-${date}`): DoneSet[] {
  return sets.map(([weightKg, reps], order) => ({ exerciseId, workoutId, date, kind: 'work', weightKg, reps, entry: 1, order }));
}

const first = (id: string, work: DoneSet[], more: { maxKg?: number; count?: number; atGym?: (set: DoneSet) => boolean } = {}) =>
  firstTimeStart(get(id), work, exercises, { today: TODAY, count: more.count ?? setCount(undefined, [], undefined, true).sets, maxKg: more.maxKg, atGym: more.atGym });

describe('a first time from a family sibling', () => {
  afterEach(() => setUiLang('en'));

  it('starts at the sibling’s latest lead weight, for the first time’s sets, with its reason', () => {
    const work = [...done('dumbbell-bench-press', '2031-03-01', [[20, 10], [20, 9], [17.5, 10]]), ...done('dumbbell-bench-press', '2031-03-05', [[22.5, 8], [22.5, 7]])];
    const s = first('neutral-grip-dumbbell-press', work)!;
    expect(s.reason).toBe('sibling');
    expect(s.weightKg).toBe(22.5);
    expect(s.reps).toBe(8);
    expect(s.sets).toHaveLength(FIRST_TIME_SETS);
    expect(s.sets.every((set) => set.kind === 'work' && set.weightKg === 22.5 && set.reps === 8)).toBe(true);
    expect(s.params.sibling?.id).toBe('dumbbell-bench-press');
    expect(reasonText(s)).toContain('Dumbbell bench press');
    setUiLang('ru');
    expect(reasonText(s)).toBe('Вес как в «Жим гантелей лёжа». Вы делаете это впервые — подберите от него рабочий вес.');
    setUiLang('de');
    expect(reasonText(s)).toContain('Kurzhantel-Bankdrücken');
  });

  it('never goes above the target machine’s cap, and then doesn’t say it’s the sibling’s weight', () => {
    const work = done('seated-cable-row', '2031-03-05', [[70, 10]]);
    const s = first('neutral-grip-cable-row', work, { maxKg: 60 })!;
    expect(s.weightKg).toBe(60);
    expect(reasonText(s)).toBe('A lighter start than Seated cable row: it’s your first time, so find your working weight from there.');
    setUiLang('ru');
    expect(reasonText(s)).toContain('Начало от «');
    setUiLang('de');
    expect(reasonText(s)).toContain('Leichter als bei');
  });

  it('keeps reps within the exercise’s range and copies no failure mark', () => {
    const high = first('neutral-grip-cable-row', done('seated-cable-row', '2031-03-05', [[50, 20]]))!;
    const { low, high: top } = high.params;
    expect(high.reps).toBe(top);
    const low3 = first('neutral-grip-cable-row', done('seated-cable-row', '2031-03-05', [[50, 3]]))!;
    expect(low3.reps).toBe(low);
    // Up to the range's low at the same effort, as after a break: 50 × 3 is about 45 × 6, rounded down.
    expect(low3.weightKg).toBe(45);
    expect(low3.sets.every((set) => set.weightKg === 45 && set.reps === low)).toBe(true);
    const failed = done('seated-cable-row', '2031-03-05', [[50, 8]]).map((set) => ({ ...set, failure: true }));
    expect(first('neutral-grip-cable-row', failed)!.sets.some((set) => set.failure)).toBe(false);
  });

  it('cuts the weight after time away as a break would, rounded down to a step', () => {
    const work = [...done('dumbbell-bench-press', '2031-01-01', [[40, 8]]), ...done('dumbbell-bench-press', '2031-01-04', [[40, 8]])];
    const s = first('neutral-grip-dumbbell-press', work)!;
    expect(s.weightKg).toBeLessThan(40);
    expect(s.weightKg).toBeLessThanOrEqual(40 * 0.85);
    expect(s.weightKg).toBeGreaterThanOrEqual(30);
    expect(reasonText(s)).toContain('lighter start');
    // Recent: no cut.
    expect(first('neutral-grip-dumbbell-press', done('dumbbell-bench-press', '2031-03-08', [[40, 8]]))!.weightKg).toBe(40);
  });

  it('reads machines and cables only at the gym they’re done at now, free weights anywhere', () => {
    const here = (set: DoneSet) => set.workoutId !== 'elsewhere';
    const cable = [...done('lat-pulldown', '2031-03-01', [[50, 10]]), ...done('lat-pulldown', '2031-03-06', [[70, 10]], 'elsewhere')];
    expect(first('neutral-grip-pulldown', cable, { atGym: here })!.weightKg).toBe(50);
    expect(first('neutral-grip-pulldown', cable.filter((set) => set.workoutId === 'elsewhere'), { atGym: here })).toBeNull();
    const dumbbells = [...done('dumbbell-bench-press', '2031-03-01', [[20, 10]]), ...done('dumbbell-bench-press', '2031-03-06', [[24, 10]], 'elsewhere')];
    expect(first('neutral-grip-dumbbell-press', dumbbells, { atGym: here })!.weightKg).toBe(24);
  });

  it('settles a tie on the same day by the session with more sets, then by id', () => {
    const work = [...done('dumbbell-floor-press', '2031-03-06', [[24, 8]]), ...done('dumbbell-bench-press', '2031-03-06', [[22, 8], [22, 8]])];
    expect(startingSibling(get('neutral-grip-dumbbell-press'), work, exercises)?.exercise.id).toBe('dumbbell-bench-press');
    const even = [...done('dumbbell-floor-press', '2031-03-06', [[24, 8]]), ...done('dumbbell-bench-press', '2031-03-06', [[22, 8]])];
    expect(startingSibling(get('neutral-grip-dumbbell-press'), even, exercises)?.exercise.id).toBe('dumbbell-bench-press');
    expect(startingSibling(get('neutral-grip-dumbbell-press'), [...even].reverse(), exercises)?.exercise.id).toBe('dumbbell-bench-press');
  });

  it('takes the sibling done most recently when several fit', () => {
    const work = [...done('dumbbell-bench-press', '2031-03-01', [[20, 10]]), ...done('dumbbell-floor-press', '2031-03-06', [[24, 8]])];
    expect(startingSibling(get('neutral-grip-dumbbell-press'), work, exercises)?.exercise.id).toBe('dumbbell-floor-press');
    expect(first('neutral-grip-dumbbell-press', work)!.weightKg).toBe(24);
  });

  it('only starts from a sibling with the same equipment and load', () => {
    // Dumbbell and cable curls are one family, but a cable's numbers say nothing about dumbbells.
    expect(first('dumbbell-curl', done('cable-curl', '2031-03-05', [[30, 10]]))).toBeNull();
    expect(first('barbell-curl', done('dumbbell-curl', '2031-03-05', [[14, 10]]))).toBeNull();
    // Both machines, but a plate-loaded press isn't a selectorized one.
    expect(first('machine-chest-press', done('plate-loaded-chest-press', '2031-03-05', [[80, 10]]))).toBeNull();
  });

  it('guesses nothing with no family, or a family not done', () => {
    expect(first('lateral-raise', done('dumbbell-bench-press', '2031-03-05', [[20, 10]]))).toBeNull();
    expect(first('neutral-grip-dumbbell-press', done('barbell-bench-press', '2031-03-05', [[60, 8]]))).toBeNull();
    // suggestSets itself still has nothing to go on.
    expect(suggestSets(get('neutral-grip-dumbbell-press'), [], { today: TODAY })).toBeNull();
  });
});

describe('in the app', () => {
  const ago = (days: number) => {
    const now = new Date();
    return toISODate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days));
  };

  async function history(exerciseId: string, weightKg: number, gymId?: string) {
    await db.delete();
    await db.open();
    let n = 0;
    for (const daysAgo of [12, 8, 4]) {
      const id = `w${daysAgo}`;
      const date = ago(daysAgo);
      await db.workouts.add({ id, date, status: 'done', source: 'app', updatedAt: 1, ...(gymId && { gymId }) });
      await db.sets.bulkAdd(
        [10, 9, 8].map((reps, order): WorkoutSet => ({ id: `s${n++}`, workoutId: id, exerciseId, date, entry: 1, order, kind: 'work', weightKg, reps, done: true })),
      );
    }
  }

  it('gives a never-done grip its start, while it still reads as new', async () => {
    await history('dumbbell-bench-press', 24);
    const view = (await loadExerciseView('neutral-grip-dumbbell-press'))!;
    expect(view.suggestion).toBeNull();
    expect(view.status.state).toBe('new');
    expect(view.firstTime?.reason).toBe('sibling');
    expect(view.firstTime?.sets.map((s) => [s.weightKg, s.reps])).toEqual(Array.from({ length: FIRST_TIME_SETS }, () => [24, 10]));
    // Done itself: its own suggestion, no sibling start.
    const own = (await loadExerciseView('dumbbell-bench-press'))!;
    expect(own.suggestion).not.toBeNull();
    expect(own.firstTime).toBeNull();
  });

  it('reads a cable sibling only at the gym the user trains at now', async () => {
    await history('lat-pulldown', 50, 'g1');
    await db.gyms.bulkAdd([
      { id: 'g1', name: 'One', since: ago(30) },
      { id: 'g2', name: 'Two', since: ago(20) },
    ]);
    try {
      settings.gymId = 'g1';
      expect((await loadExerciseView('neutral-grip-pulldown'))!.firstTime?.weightKg).toBe(50);
      settings.gymId = 'g2';
      expect((await loadExerciseView('neutral-grip-pulldown'))!.firstTime).toBeNull();
    } finally {
      settings.gymId = '';
    }
  });

  it('gives nothing across equipment', async () => {
    await history('dumbbell-curl', 14);
    const view = (await loadExerciseView('barbell-curl'))!;
    expect(view.suggestion).toBeNull();
    expect(view.firstTime).toBeNull();
  });
});
