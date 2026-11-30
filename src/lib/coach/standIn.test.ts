import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog/exercises';
import type { Equipment, Exercise, Joint } from '../types';
import { findStandIn, replaceAvoided, replacementOptions } from './standIn';

const catalog = new Map<string, Exercise>(CATALOG.map((e) => [e.id, e]));
const NONE = new Set<string>();

const standInFor = (id: string, done: string[] = [], avoid: Set<string> = new Set([id]), taken: Set<string> = NONE, exercises = catalog) =>
  findStandIn(exercises.get(id)!, exercises, avoid, taken, done);

/** A user's own legs exercise, so only its equipment tells it from the others. */
const own = (id: string, equipment: Equipment, extra: Partial<Exercise> = {}): Exercise => ({
  id,
  names: { en: id, de: id, ru: id },
  muscle: 'legs',
  equipment,
  load: 'weight',
  compound: true,
  ...extra,
});
const mapOf = (...list: Exercise[]) => new Map(list.map((e) => [e.id, e]));

describe('findStandIn', () => {
  it('picks the Smith squat for someone who already does it', () => {
    expect(standInFor('barbell-squat', ['barbell-squat', 'smith-squat'])).toEqual({ exerciseId: 'smith-squat', instead: 'barbell-squat', fresh: false });
  });

  it('takes what the user has done over a closer new exercise', () => {
    expect(standInFor('barbell-squat', ['leg-press'])).toMatchObject({ exerciseId: 'leg-press', fresh: false });
  });

  it('among what they have done, takes the most alike', () => {
    expect(standInFor('barbell-squat', ['smith-lunge', 'smith-squat'])?.exerciseId).toBe('smith-lunge');
  });

  it('then the latest', () => {
    expect(standInFor('barbell-squat', ['smith-squat', 'leg-press'])?.exerciseId).toBe('leg-press');
    expect(standInFor('barbell-squat', ['leg-press', 'smith-squat'])?.exerciseId).toBe('smith-squat');
  });

  it('doesn’t take a hinge for a squat because of the glutes they share', () => {
    expect(standInFor('barbell-squat', ['smith-squat', 'romanian-deadlift'])?.exerciseId).toBe('smith-squat');
    expect(standInFor('barbell-squat', ['romanian-deadlift'])).toEqual({ exerciseId: 'plie-squat', instead: 'barbell-squat', fresh: true });
  });

  it('doesn’t take a squat for a hinge either', () => {
    expect(standInFor('romanian-deadlift', ['barbell-squat'])).toBeUndefined();
  });

  it('with no history, leaves the barbell for a lifter who dropped it', () => {
    const pick = standInFor('barbell-squat');
    expect(pick).toMatchObject({ exerciseId: 'plie-squat', fresh: true });
    expect(catalog.get(pick!.exerciseId)!.equipment).not.toBe('barbell');
  });

  it('prefers other equipment among new exercises', () => {
    const list = mapOf(own('out', 'barbell'), own('same', 'barbell'), own('other', 'dumbbell'));
    expect(standInFor('out', [], new Set(['out']), NONE, list)).toMatchObject({ exerciseId: 'other', fresh: true });
  });

  it('then equipment the user has used, then catalogue order', () => {
    const list = mapOf(own('out', 'barbell'), own('first', 'dumbbell'), own('second', 'machine'), own('third', 'machine'), own('curl', 'machine', { muscle: 'biceps' }));
    expect(standInFor('out', [], new Set(['out']), NONE, list)?.exerciseId).toBe('first');
    expect(standInFor('out', ['curl'], new Set(['out']), NONE, list)?.exerciseId).toBe('second');
  });

  it('takes more shared regions over equipment the user has used', () => {
    expect(standInFor('barbell-squat', ['leg-extension'])?.exerciseId).toBe('plie-squat');
  });

  it('counts a user’s own exercises', () => {
    const list = new Map([...catalog, ['custom-squat', own('custom-squat', 'smith')]]);
    expect(standInFor('barbell-squat', ['custom-squat'], new Set(['barbell-squat']), NONE, list)).toMatchObject({ exerciseId: 'custom-squat', fresh: false });
  });

  it('skips other muscles, kinds of lift and loads', () => {
    const list = mapOf(
      own('out', 'barbell'),
      own('back', 'smith', { muscle: 'back' }),
      own('single', 'smith', { compound: false }),
      own('body', 'smith', { load: 'body' }),
    );
    expect(standInFor('out', ['back', 'single', 'body'], new Set(['out']), NONE, list)).toBeUndefined();
  });

  it('skips what doesn’t share a main region', () => {
    expect(standInFor('lying-leg-curl', ['leg-extension'])?.exerciseId).toBe('seated-leg-curl');
  });

  it('skips the avoided, the taken and the exercise itself', () => {
    const done = ['barbell-squat', 'hack-squat', 'smith-squat'];
    expect(standInFor('barbell-squat', done, new Set(['barbell-squat', 'smith-squat']))?.exerciseId).toBe('hack-squat');
    expect(standInFor('barbell-squat', done, new Set(['barbell-squat']), new Set(['smith-squat']))?.exerciseId).toBe('hack-squat');
  });

  it('finds nothing for what has no region to share', () => {
    expect(standInFor('treadmill', ['elliptical'])).toBeUndefined();
  });

  it('finds nothing when no exercise is like it', () => {
    expect(standInFor('leg-extension')).toBeUndefined();
  });

  it('never takes the one-limb version of the same machine, nor the other way round', () => {
    expect(standInFor('leg-extension', ['single-leg-extension'])).toBeUndefined();
    expect(standInFor('single-leg-extension', ['leg-extension'])).toBeUndefined();
    expect(standInFor('lying-leg-curl', ['single-leg-lying-curl', 'seated-leg-curl'])?.exerciseId).toBe('seated-leg-curl');
  });

  it('survives history of exercises that are gone', () => {
    expect(standInFor('barbell-squat', ['gone', 'smith-squat'])?.exerciseId).toBe('smith-squat');
  });
});

describe('replaceAvoided', () => {
  const replace = (ids: string[], avoid: string[], done: string[] = []) => replaceAvoided(ids, catalog, new Set(avoid), done);

  it('keeps each stand-in in the place of what it replaces', () => {
    const { exerciseIds, standIns } = replace(['lying-leg-curl', 'barbell-squat', 'leg-extension'], ['barbell-squat'], ['smith-squat']);
    expect(exerciseIds).toEqual(['lying-leg-curl', 'smith-squat', 'leg-extension']);
    expect(standIns).toEqual([{ exerciseId: 'smith-squat', instead: 'barbell-squat', fresh: false }]);
  });

  it('takes out what has no stand-in', () => {
    expect(replace(['barbell-squat', 'leg-extension'], ['leg-extension'])).toEqual({ exerciseIds: ['barbell-squat'], standIns: [] });
  });

  it('doesn’t use one exercise twice', () => {
    const { exerciseIds } = replace(['barbell-squat', 'front-squat', 'leg-press'], ['barbell-squat', 'front-squat'], ['smith-squat']);
    expect(exerciseIds[0]).toBe('smith-squat');
    expect(exerciseIds[1]).not.toBe('smith-squat');
    expect(new Set(exerciseIds).size).toBe(3);
  });

  it('doesn’t use what comes later in the list', () => {
    const { exerciseIds } = replace(['barbell-squat', 'smith-squat'], ['barbell-squat'], ['smith-squat']);
    expect(exerciseIds).toHaveLength(2);
    expect(new Set(exerciseIds).size).toBe(2);
  });

  it('leaves a list with nothing avoided as it is', () => {
    expect(replace(['barbell-squat', 'leg-press'], [])).toEqual({ exerciseIds: ['barbell-squat', 'leg-press'], standIns: [] });
  });
});

describe('replacementOptions', () => {
  const optionsFor = (id: string, done: string[] = [], taken: Set<string> = NONE, avoid: Set<string> = NONE) =>
    replacementOptions(catalog.get(id)!, catalog, avoid, taken, done).map((o) => o.exercise.id);

  it('still offers the one-limb version by hand', () => {
    expect(optionsFor('leg-extension')).toContain('single-leg-extension');
  });

  it('starts with the stand-in the plan would pick', () => {
    const done = ['barbell-squat', 'smith-squat'];
    expect(optionsFor('barbell-squat', done)[0]).toBe(standInFor('barbell-squat', done)?.exerciseId);
  });

  it('offers a few for the same muscle, never the exercise itself, one already in the workout or an avoided one', () => {
    const options = optionsFor('hip-adductor', [], new Set(['leg-press']), new Set(['smith-squat']));
    expect(options.length).toBeGreaterThan(0);
    expect(options.length).toBeLessThanOrEqual(4);
    expect(options).not.toContain('hip-adductor');
    expect(options).not.toContain('leg-press');
    expect(options).not.toContain('smith-squat');
    expect(options.every((id) => catalog.get(id)!.muscle === 'legs')).toBe(true);
  });

  it('puts what the user has done first', () => {
    const options = replacementOptions(catalog.get('barbell-squat')!, catalog, NONE, NONE, ['leg-press']);
    expect(options[0]).toEqual({ exercise: catalog.get('leg-press'), fresh: false });
    expect(options.slice(1).every((o) => o.fresh)).toBe(true);
  });
});

it('offers the same kind of lift for an exercise with no main region of its own', () => {
  const options = replacementOptions(catalog.get('hip-adductor')!, catalog, NONE, NONE, []).map((o) => o.exercise);
  expect(options.length).toBeGreaterThan(0);
  expect(options.every((e) => e.muscle === 'legs' && !e.compound && e.load === 'weight')).toBe(true);
});

describe('families', () => {
  const PULLDOWNS = ['close-grip-pulldown', 'neutral-grip-pulldown', 'underhand-pulldown', 'selectorized-pulldown', 'machine-pulldown'];
  const options = (id: string, avoid: Set<string> = NONE, done: string[] = [], joints: Joint[] = []) =>
    replacementOptions(catalog.get(id)!, catalog, avoid, NONE, done, 20, NONE, joints).map((o) => o.exercise.id);

  it('stands in with another grip of the same movement first', () => {
    expect(PULLDOWNS).toContain(standInFor('lat-pulldown')?.exerciseId);
    expect(standInFor('rope-pushdown')?.exerciseId).toBe('cable-pushdown');
  });

  it('still puts what the user has done before a new sibling', () => {
    expect(standInFor('lat-pulldown', ['seated-cable-row'])).toMatchObject({ exerciseId: 'seated-cable-row', fresh: false });
  });

  it('takes a sibling the user has done before anything else they have done', () => {
    expect(standInFor('lat-pulldown', ['neutral-grip-pulldown', 'seated-cable-row'])?.exerciseId).toBe('neutral-grip-pulldown');
  });

  it('skips a sibling that is out too', () => {
    const avoid = new Set(['rope-pushdown', 'cable-pushdown']);
    expect(standInFor('rope-pushdown', [], avoid)?.exerciseId).not.toBe('cable-pushdown');
    expect(options('rope-pushdown', avoid)).not.toContain('cable-pushdown');
  });

  it('with a shoulder limitation, takes the grip that loads it least', () => {
    const pick = findStandIn(catalog.get('lat-pulldown')!, catalog, new Set(['lat-pulldown']), NONE, [], { joint: 'shoulder' });
    expect(['close-grip-pulldown', 'neutral-grip-pulldown', 'underhand-pulldown']).toContain(pick?.exerciseId);
  });

  it('lists the siblings first in Replace', () => {
    expect(options('lat-pulldown').slice(0, PULLDOWNS.length).sort()).toEqual([...PULLDOWNS].sort());
    expect(options('barbell-curl').slice(0, 4).sort()).toEqual(['cable-curl', 'dumbbell-curl', 'ez-bar-curl', 'hammer-curl']);
  });

  it('puts the grips easiest on a limited joint first in Replace, and moves nothing else', () => {
    const plain = options('lat-pulldown');
    const limited = options('lat-pulldown', NONE, [], ['shoulder']);
    expect(limited.slice(0, 3).sort()).toEqual(['close-grip-pulldown', 'neutral-grip-pulldown', 'underhand-pulldown']);
    expect(limited.slice(3, 5).sort()).toEqual(['machine-pulldown', 'selectorized-pulldown']);
    expect(limited.slice(PULLDOWNS.length)).toEqual(plain.slice(PULLDOWNS.length));
    // An elbow limitation puts the underhand grip last of the cable ones.
    expect(options('lat-pulldown', NONE, [], ['elbow']).indexOf('underhand-pulldown')).toBeGreaterThan(2);
  });

  it('leaves an exercise without a family as it was, limitation or not', () => {
    expect(options('barbell-squat', NONE, [], ['knee', 'shoulder'])).toEqual(options('barbell-squat'));
  });
});
