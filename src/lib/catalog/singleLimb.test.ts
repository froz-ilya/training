import { describe, expect, it } from 'vitest';
import { CATALOG, allNames, catalogExercise, normalizeName } from './exercises';
import { regionsOf } from './regions';
import { SINGLE_LIMB, singleLimbOf } from './singleLimb';

describe('single-limb versions', () => {
  const pairs = Object.entries(SINGLE_LIMB);

  it('pair catalogue exercises only', () => {
    for (const [both, one] of pairs) {
      expect(catalogExercise(both), both).toBeDefined();
      expect(catalogExercise(one), one).toBeDefined();
    }
  });

  it('keep the muscle, the main regions and the load', () => {
    for (const [both, one] of pairs) {
      const a = catalogExercise(both)!;
      const b = catalogExercise(one)!;
      expect(b.muscle, one).toBe(a.muscle);
      expect(b.load, one).toBe(a.load);
      expect(regionsOf(b).main, one).toEqual(regionsOf(a).main);
    }
  });

  it('list only machines and cables, whose stack caps both limbs together', () => {
    for (const [both] of pairs) expect(['machine', 'cable'], both).toContain(catalogExercise(both)!.equipment);
  });

  it('never point at themselves or at something with its own single-limb version', () => {
    for (const [both, one] of pairs) {
      expect(one).not.toBe(both);
      expect(SINGLE_LIMB[one], one).toBeUndefined();
    }
  });

  it('are found for the machines that have one', () => {
    expect(singleLimbOf('leg-press')).toBe('single-leg-press');
    expect(singleLimbOf('leg-extension')).toBe('single-leg-extension');
    expect(singleLimbOf('cable-pushdown')).toBe('single-arm-pushdown');
    expect(singleLimbOf('barbell-squat')).toBeUndefined();
  });

  it('say one limb in every name and alias, so a two-limb log name never lands on them', () => {
    for (const one of new Set(Object.values(SINGLE_LIMB))) {
      for (const name of allNames(catalogExercise(one)!)) {
        expect(normalizeName(name), one).toMatch(/одн|по одной|поочередно|single|one |einarm|einbein/);
      }
    }
  });

  it('leave a one-limb name that fits several machines unmatched', () => {
    const owned = new Set(CATALOG.flatMap((e) => allNames(e).map(normalizeName)));
    for (const name of ['хаммер одной рукой', 'тяга в тренажере одной рукой']) expect(owned.has(name), name).toBe(false);
  });
});
