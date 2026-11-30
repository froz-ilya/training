import { describe, expect, it } from 'vitest';
import { CATALOG, catalogExercise } from './exercises';
import { BODY_REGIONS, CATALOG_REGIONS, combinedWork, regionLevels, regionsOf, weightOf, type RegionWork } from './regions';

/** The two lists, as callers that don't read weights see them. */
const lists = ({ main, helpers }: RegionWork) => ({ main, helpers });

describe('body regions', () => {
  it('lists every exercise in the catalogue, and nothing else', () => {
    expect([...CATALOG_REGIONS.keys()].sort()).toEqual(CATALOG.map((e) => e.id).sort());
  });

  it('gives every exercise a region, except cardio', () => {
    for (const exercise of CATALOG) {
      const { main, helpers } = regionsOf(exercise);
      const count = main.length + helpers.length;
      if (exercise.muscle === 'cardio') expect(count, exercise.id).toBe(0);
      else expect(count, exercise.id).toBeGreaterThan(0);
    }
  });

  it('never lists a region twice for an exercise', () => {
    for (const exercise of CATALOG) {
      const { main, helpers } = regionsOf(exercise);
      expect(new Set([...main, ...helpers]).size, exercise.id).toBe(main.length + helpers.length);
    }
  });

  it('has exercises that train each region directly', () => {
    const trained = new Set(CATALOG.flatMap((e) => regionsOf(e).main));
    expect(BODY_REGIONS.filter((region) => !trained.has(region))).toEqual([]);
  });

  it('tells apart exercises that share a muscle', () => {
    expect(regionsOf(catalogExercise('lateral-raise')!).main).toEqual(['sideDelts']);
    expect(regionsOf(catalogExercise('face-pull')!).main).toEqual(['rearDelts']);
    expect(regionsOf(catalogExercise('lying-leg-curl')!).main).toEqual(['hamstrings']);
    expect(regionsOf(catalogExercise('leg-extension')!).main).toEqual(['quads']);
  });

  it('counts the glutes as a main muscle where the hip drives the lift', () => {
    const forGlutes = ['barbell-squat', 'plie-squat', 'bulgarian-split-squat', 'lunge', 'smith-lunge', 'pistol-squat', 'step-up', 'deadlift', 'romanian-deadlift', 'hip-thrust'];
    for (const id of forGlutes) expect(regionsOf(catalogExercise(id)!).main, id).toContain('glutes');
    for (const id of ['leg-press', 'hack-squat', 'front-squat']) expect(regionsOf(catalogExercise(id)!).helpers, id).toContain('glutes');
  });

  it('counts the lower back in a row only when nothing supports the chest', () => {
    for (const id of ['barbell-row', 't-bar-row', 'underhand-barbell-row']) expect(regionsOf(catalogExercise(id)!).helpers, id).toContain('lowerBack');
    for (const id of ['chest-supported-row', 'seated-cable-row', 'dumbbell-row']) expect(regionsOf(catalogExercise(id)!).helpers, id).not.toContain('lowerBack');
  });

  describe('weights', () => {
    it('are 1, 0.5 or 0.25', () => {
      for (const exercise of CATALOG) {
        for (const weight of Object.values(regionsOf(exercise).weights)) expect([1, 0.5, 0.25], exercise.id).toContain(weight);
      }
    });

    it('give every exercise a main region, except cardio, full-body work and the adductor', () => {
      // The inner thigh has no region of its own, and a full-body exercise isn't for one part.
      const without = CATALOG.filter((e) => !regionsOf(e).main.length).map((e) => e.id);
      for (const id of without) expect(['cardio', 'fullBody'].includes(catalogExercise(id)!.muscle) || id === 'hip-adductor', id).toBe(true);
    });

    it('make main the regions at 1 and helpers the rest', () => {
      for (const exercise of CATALOG) {
        const { weights, main, helpers } = regionsOf(exercise);
        expect(main.every((region) => weights[region] === 1), exercise.id).toBe(true);
        expect(helpers.every((region) => weights[region] === 0.5 || weights[region] === 0.25), exercise.id).toBe(true);
        expect(main.length + helpers.length, exercise.id).toBe(Object.keys(weights).length);
      }
    });

    it('read a pulldown and a bent-over row as the spec gives them', () => {
      expect(regionsOf(catalogExercise('lat-pulldown')!).weights).toEqual({ lats: 1, biceps: 0.5, upperBack: 0.5 });
      expect(regionsOf(catalogExercise('barbell-row')!).weights).toEqual({ lats: 1, upperBack: 1, biceps: 0.5, rearDelts: 0.5, lowerBack: 0.25 });
    });

    it('count the lower back for a quarter in a barbell or front squat, and not in a leg press', () => {
      for (const id of ['barbell-squat', 'front-squat']) expect(weightOf(regionsOf(catalogExercise(id)!), 'lowerBack'), id).toBe(0.25);
      for (const id of ['leg-press', 'hack-squat', 'goblet-squat']) expect(weightOf(regionsOf(catalogExercise(id)!), 'lowerBack'), id).toBe(0);
    });

    it('count grip work for a quarter', () => {
      for (const id of ['pull-up', 'chin-up', 'hanging-leg-raise']) expect(weightOf(regionsOf(catalogExercise(id)!), 'forearms'), id).toBe(0.25);
      expect(weightOf(regionsOf(catalogExercise('hammer-curl')!), 'forearms')).toBe(0.5);
    });

    it('give a user’s own exercise its muscle at 1 and its helpers at half', () => {
      expect(regionsOf({ id: 'custom-1', muscle: 'chest', helpers: ['triceps'] }).weights).toEqual({ chest: 1, triceps: 0.5 });
    });

    it('read 0 for a region the exercise doesn’t work', () => {
      expect(weightOf(regionsOf(catalogExercise('pec-deck')!), 'lats')).toBe(0);
    });
  });

  describe('a user’s own exercise', () => {
    it('goes by its muscle', () => {
      expect(lists(regionsOf({ id: 'custom-1', muscle: 'back' }))).toEqual({ main: ['lats'], helpers: ['upperBack'] });
    });

    it('adds the muscles that help', () => {
      expect(lists(regionsOf({ id: 'custom-1', muscle: 'chest', helpers: ['triceps'] }))).toEqual({ main: ['chest'], helpers: ['triceps'] });
    });

    it('never counts a region as its own helper', () => {
      expect(lists(regionsOf({ id: 'custom-1', muscle: 'legs', helpers: ['legs', 'glutes'] }))).toEqual({ main: ['quads'], helpers: ['hamstrings', 'glutes'] });
    });

    it('has no regions for cardio', () => {
      expect(lists(regionsOf({ id: 'custom-1', muscle: 'cardio' }))).toEqual({ main: [], helpers: [] });
    });

    it('skips helpers a damaged backup left unreadable', () => {
      const plain = { main: ['chest'], helpers: [] };
      expect(lists(regionsOf({ id: 'custom-1', muscle: 'chest', helpers: ['tail' as never] }))).toEqual(plain);
      expect(lists(regionsOf({ id: 'custom-1', muscle: 'chest', helpers: 'legs' as never }))).toEqual(plain);
    });
  });
});

describe('combinedWork', () => {
  const work = (...ids: string[]) => lists(combinedWork(ids.map((id) => regionsOf(catalogExercise(id)!))));

  it('keeps a region main when another exercise only helps with it', () => {
    expect(work('barbell-bench-press', 'rope-pushdown')).toEqual({ main: ['chest', 'triceps'], helpers: ['frontDelts'] });
  });

  it('lists each region once, in the order of the map', () => {
    expect(work('rope-pushdown', 'barbell-bench-press', 'dumbbell-bench-press')).toEqual({ main: ['chest', 'triceps'], helpers: ['frontDelts'] });
  });

  it('keeps the most any of them gives a region', () => {
    const both = combinedWork([regionsOf(catalogExercise('barbell-row')!), regionsOf(catalogExercise('back-extension')!)]);
    expect(weightOf(both, 'lowerBack')).toBe(1);
    expect(weightOf(both, 'biceps')).toBe(0.5);
    expect(weightOf(combinedWork([regionsOf(catalogExercise('barbell-row')!)]), 'lowerBack')).toBe(0.25);
  });

  it('is empty with nothing that trains a region', () => {
    expect(work('treadmill')).toEqual({ main: [], helpers: [] });
    expect(work()).toEqual({ main: [], helpers: [] });
  });
});

describe('regionLevels', () => {
  it('marks main and helper regions, and leaves the rest out', () => {
    expect(regionLevels(regionsOf(catalogExercise('barbell-bench-press')!))).toEqual({ chest: 'main', triceps: 'helper', frontDelts: 'helper' });
  });

  it('has only helpers for an exercise with no main region', () => {
    expect(regionLevels(regionsOf(catalogExercise('burpee')!))).toEqual({ chest: 'helper', quads: 'helper', abs: 'helper' });
  });

  it('is empty for an exercise with no regions', () => {
    expect(regionLevels(regionsOf(catalogExercise('treadmill')!))).toEqual({});
    expect(regionLevels(regionsOf({ id: 'custom-1', muscle: 'fullBody' }))).toEqual({});
  });

  it('lets main win if a region is listed twice', () => {
    expect(regionLevels({ main: ['chest'], helpers: ['chest', 'triceps'] })).toEqual({ chest: 'main', triceps: 'helper' });
  });
});
