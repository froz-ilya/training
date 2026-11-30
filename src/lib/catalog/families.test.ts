import { describe, expect, it } from 'vitest';
import { catalogExercise } from './exercises';
import { FAMILIES, GRIPS, familyOf, gripOf, siblings, type Grip } from './families';
import { STRESS_RANK, stressOn } from './joints';
import { regionsOf } from './regions';
import { SINGLE_LIMB } from './singleLimb';
import type { Joint } from '../types';

const members = FAMILIES.flatMap((f) => f.members);
const rank = (id: string, joint: Joint) => STRESS_RANK[stressOn(catalogExercise(id)!, joint)];

describe('families', () => {
  it('list only catalogue exercises', () => {
    for (const { exerciseId } of members) expect(catalogExercise(exerciseId), exerciseId).toBeDefined();
  });

  it('put each exercise in one family, once', () => {
    const ids = members.map((m) => m.exerciseId);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });

  it('have unique ids, more than one member and a different grip for each', () => {
    expect(new Set(FAMILIES.map((f) => f.id)).size).toBe(FAMILIES.length);
    for (const family of FAMILIES) {
      expect(family.members.length, family.id).toBeGreaterThan(1);
      const grips = family.members.map((m) => m.grip);
      expect(new Set(grips).size, family.id).toBe(grips.length);
      for (const grip of grips) expect(GRIPS, family.id).toContain(grip);
    }
  });

  it('share the muscle and the first main region', () => {
    for (const family of FAMILIES) {
      const [first, ...rest] = family.members.map((m) => catalogExercise(m.exerciseId)!);
      for (const other of rest) {
        expect(other.muscle, other.id).toBe(first.muscle);
        expect(regionsOf(other).main[0], other.id).toBe(regionsOf(first).main[0]);
      }
    }
  });

  it('leave single-limb versions out: they never stand in for the exercise', () => {
    const singles = new Set(Object.values(SINGLE_LIMB));
    for (const { exerciseId } of members) expect(singles.has(exerciseId), exerciseId).toBe(false);
  });

  it('find the family, the siblings and the grip', () => {
    expect(familyOf('close-grip-pulldown')?.id).toBe('pulldown');
    expect(siblings('rope-pushdown')).toEqual(['cable-pushdown']);
    expect(siblings('lat-pulldown')).not.toContain('lat-pulldown');
    expect(gripOf('hammer-curl')).toBe('hammer');
  });

  it('have nothing for an exercise outside them or a user’s own', () => {
    expect(familyOf('barbell-squat')).toBeUndefined();
    expect(siblings('custom-abc')).toEqual([]);
    expect(gripOf('custom-abc')).toBeUndefined();
  });
});

describe('joint stress by grip', () => {
  const pairs = (a: Grip[], b: Grip[]) =>
    FAMILIES.flatMap((f) =>
      f.members.flatMap((x) => (a.includes(x.grip) ? f.members.filter((y) => b.includes(y.grip)).map((y) => [x.exerciseId, y.exerciseId] as const) : [])),
    );

  it('a neutral, close or V grip, or a press from the floor, loads the shoulder no more than a wide or overhand one', () => {
    const found = pairs(['neutral', 'close', 'vBar', 'floor'], ['wide', 'overhand']);
    expect(found.length).toBeGreaterThan(0);
    for (const [easy, wide] of found) expect(rank(easy, 'shoulder'), `${easy} vs ${wide}`).toBeLessThanOrEqual(rank(wide, 'shoulder'));
  });

  it('palms up loads the elbow and the wrist at least as much as palms down', () => {
    const found = pairs(['underhand'], ['wide', 'overhand', 'close', 'neutral']);
    expect(found.length).toBeGreaterThan(0);
    for (const [under, other] of found) {
      for (const joint of ['elbow', 'wrist'] as const) expect(rank(under, joint), `${under} vs ${other}`).toBeGreaterThanOrEqual(rank(other, joint));
    }
  });

  it('a hammer, EZ or rope grip loads the wrist no more than a straight bar', () => {
    const found = pairs(['hammer', 'ez', 'rope'], ['bar']);
    expect(found.length).toBeGreaterThan(0);
    for (const [easy, bar] of found) expect(rank(easy, 'wrist'), `${easy} vs ${bar}`).toBeLessThanOrEqual(rank(bar, 'wrist'));
  });

  it('rates a machine and its plate-loaded version alike: only the numbers differ', () => {
    for (const [a, b] of pairs(['machine'], ['plateLoaded'])) {
      expect(catalogExercise(b)!.compound).toBe(catalogExercise(a)!.compound);
      for (const joint of ['shoulder', 'elbow', 'wrist', 'knee', 'lowerBack', 'hip', 'neck'] as const) expect(rank(a, joint), `${a} vs ${b} ${joint}`).toBe(rank(b, joint));
    }
  });
});
