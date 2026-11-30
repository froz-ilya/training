import { describe, expect, it } from 'vitest';
import { CATALOG, catalogExercise } from './exercises';
import { regionsOf } from './regions';
import { CATALOG_JOINTS, DUPLICATE_JOINT_IDS, JOINTS, STRESS_RANK, atLeast, jointStress, stressOn, stressedJoints, stressing } from './joints';

const of = (id: string) => catalogExercise(id)!;

describe('joint stress', () => {
  it('lists every exercise in the catalogue, and nothing else', () => {
    expect([...CATALOG_JOINTS.keys()].sort()).toEqual(CATALOG.map((e) => e.id).sort());
  });

  it('lists each exercise once', () => {
    expect(DUPLICATE_JOINT_IDS).toEqual([]);
  });

  it('rates every compound exercise on at least one joint', () => {
    const unrated = CATALOG.filter((e) => e.compound && Object.keys(jointStress(e)).length === 0).map((e) => e.id);
    expect(unrated).toEqual([]);
  });

  it('uses only known joints and levels', () => {
    for (const [id, stress] of CATALOG_JOINTS) {
      for (const [joint, level] of Object.entries(stress)) {
        expect(JOINTS, id).toContain(joint);
        expect(Object.keys(STRESS_RANK), id).toContain(level);
      }
    }
  });

  it('has exercises that load each joint more than a little', () => {
    const loaded = new Set(CATALOG.flatMap((e) => JOINTS.filter((joint) => stressOn(e, joint) !== 'low')));
    expect(JOINTS.filter((joint) => !loaded.has(joint))).toEqual([]);
  });

  it('puts presses, dips and raises high on the shoulder', () => {
    const high = ['barbell-bench-press', 'incline-barbell-press', 'decline-barbell-press', 'dumbbell-bench-press', 'dips', 'overhead-press', 'dumbbell-shoulder-press', 'lateral-raise', 'plate-front-raise', 'upright-row', 'dumbbell-fly', 'pec-deck'];
    for (const id of high) expect(stressOn(of(id), 'shoulder'), id).toBe('high');
  });

  // Anything the chest works in, as its main muscle or as a helper, is a press, a dip or a fly.
  const chestWork = CATALOG.filter((e) => e.muscle === 'chest' || regionsOf(e).main.includes('chest') || regionsOf(e).helpers.includes('chest'));
  /** Presses that keep out of the range where the shoulder is loaded most. */
  const SHORT_RANGE = ['neutral-grip-dumbbell-press', 'dumbbell-floor-press', 'barbell-floor-press'];

  it('puts all chest work at least medium on the shoulder: never low, whatever the kit', () => {
    expect(chestWork.length).toBeGreaterThan(15);
    for (const e of chestWork) expect(atLeast(stressOn(e, 'shoulder'), 'medium'), e.id).toBe(true);
  });

  it('keeps every full-range press, push-up, dip and fly high on the shoulder', () => {
    for (const e of chestWork.filter((e) => !SHORT_RANGE.includes(e.id))) expect(stressOn(e, 'shoulder'), e.id).toBe('high');
    for (const id of ['barbell-bench-press', 'dumbbell-bench-press', 'machine-chest-press', 'plate-loaded-chest-press', 'dips', 'push-up', 'pec-deck', 'dumbbell-fly']) {
      expect(stressOn(of(id), 'shoulder'), id).toBe('high');
    }
  });

  it('puts a neutral-grip or floor press medium on the shoulder', () => {
    for (const id of SHORT_RANGE) expect(stressOn(of(id), 'shoulder'), id).toBe('medium');
  });

  it('puts a wide grip overhead above a neutral or close one', () => {
    for (const id of ['lat-pulldown', 'pull-up']) expect(stressOn(of(id), 'shoulder'), id).toBe('medium');
    for (const id of ['neutral-grip-pulldown', 'close-grip-pulldown', 'neutral-grip-pull-up', 'seated-cable-row', 'chest-supported-row']) {
      expect(stressOn(of(id), 'shoulder'), id).toBe('low');
    }
  });

  it('puts squats, lunges and the leg extension on the knee', () => {
    for (const id of ['barbell-squat', 'front-squat', 'hack-squat', 'leg-press', 'lunge', 'bulgarian-split-squat', 'leg-extension']) {
      expect(stressOn(of(id), 'knee'), id).toBe('high');
    }
  });

  it('puts the lower back high only where it holds the load unsupported', () => {
    for (const id of ['deadlift', 'romanian-deadlift', 'barbell-squat', 'barbell-row', 't-bar-row', 'underhand-barbell-row']) expect(stressOn(of(id), 'lowerBack'), id).toBe('high');
    for (const id of ['chest-supported-row', 'seated-cable-row', 'dumbbell-row', 'machine-row']) expect(stressOn(of(id), 'lowerBack'), id).toBe('low');
  });

  it('puts curls, pushdowns and extensions on the elbow, and wrist curls high on the wrist', () => {
    for (const id of ['barbell-curl', 'dumbbell-curl', 'preacher-curl', 'cable-pushdown', 'rope-pushdown', 'skull-crusher', 'overhead-triceps-extension']) {
      expect(atLeast(stressOn(of(id), 'elbow'), 'medium'), id).toBe(true);
    }
    for (const id of ['wrist-curl', 'reverse-wrist-curl']) expect(stressOn(of(id), 'wrist'), id).toBe('high');
  });

  it('lists the joints and the exercises at a level or above', () => {
    expect(stressedJoints(of('overhead-press'), 'high')).toEqual(['shoulder']);
    expect(stressedJoints(of('overhead-press'), 'medium')).toEqual(['shoulder', 'elbow', 'wrist', 'lowerBack']);
    expect(stressedJoints(of('lateral-raise'), 'low')).toEqual(JOINTS);
    const ids = ['lateral-raise', 'face-pull', 'leg-extension'];
    expect(stressing(ids.map(of), 'shoulder', 'medium').map((e) => e.id)).toEqual(['lateral-raise', 'face-pull']);
    expect(stressing(ids.map(of), 'shoulder', 'high').map((e) => e.id)).toEqual(['lateral-raise']);
  });

  it('reads a joint not listed as low', () => {
    expect(jointStress(of('lateral-raise')).knee).toBeUndefined();
    expect(stressOn(of('lateral-raise'), 'knee')).toBe('low');
  });

  it('orders the levels', () => {
    expect(STRESS_RANK.low).toBeLessThan(STRESS_RANK.medium);
    expect(STRESS_RANK.medium).toBeLessThan(STRESS_RANK.high);
  });

  describe('a user’s own exercise', () => {
    it('goes by its muscle, compound work loading more joints', () => {
      expect(jointStress({ id: 'custom-1', muscle: 'chest', compound: true })).toEqual({ shoulder: 'high', elbow: 'medium' });
      expect(jointStress({ id: 'custom-1', muscle: 'chest', compound: false })).toEqual({ shoulder: 'high' });
      expect(stressOn({ id: 'custom-1', muscle: 'legs', compound: true }, 'knee')).toBe('medium');
      expect(stressOn({ id: 'custom-1', muscle: 'biceps', compound: false }, 'elbow')).toBe('medium');
    });

    it('rates an own exercise high only for chest work on the shoulder', () => {
      for (const muscle of ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms', 'legs', 'glutes', 'calves', 'abs', 'cardio', 'fullBody'] as const) {
        for (const compound of [true, false]) {
          const { shoulder, ...rest } = jointStress({ id: 'custom-1', muscle, compound });
          expect(Object.values(rest), muscle).not.toContain('high');
          expect(shoulder === 'high', muscle).toBe(muscle === 'chest');
        }
      }
    });

    it('is empty for a muscle a damaged backup left unreadable', () => {
      expect(jointStress({ id: 'custom-1', muscle: 'tail' as never, compound: true })).toEqual({});
    });
  });
});
