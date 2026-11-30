import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog/exercises';
import { toISODate } from '../dates';
import type { Exercise, RegionGoal } from '../types';
import { applyFocus, type FocusPlan } from './focus';
import { NO_LIMITS } from './limits';
import { coachGoals, MODE_GATING } from './mode';
import { planNextType, type RotationWorkout } from './next';

const exercises = new Map<string, Exercise>(CATALOG.map((e) => [e.id, e]));
const goals = { chest: 'focus', biceps: 'focus', calves: 'focus', sideDelts: 'focus', lats: 'maintain', quads: 'ignore' } as const;

describe('coachGoals', () => {
  it('freezes Focus in History mode, and runs none in Plan mode, where the planner owns the goals', () => {
    expect(MODE_GATING).toEqual({ history: true, plan: true });
    expect(coachGoals('history', goals)).toEqual({ goals: { biceps: 'focus', calves: 'focus', lats: 'maintain', quads: 'ignore' }, picks: false });
    expect(coachGoals('plan', goals)).toEqual({ goals: { lats: 'maintain', quads: 'ignore' }, picks: false });
  });

  it('with a gate off, passes every goal through with picks, as both modes did before', () => {
    expect(coachGoals('plan', goals, false)).toEqual({ goals, picks: true });
  });

  it('reads Rare as no goal in both modes: it is the planner’s alone', () => {
    const withRare = { ...goals, hamstrings: 'rare' } as const;
    expect(coachGoals('history', withRare).goals).not.toHaveProperty('hamstrings');
    expect(coachGoals('plan', withRare).goals).not.toHaveProperty('hamstrings');
    expect(coachGoals('plan', withRare, false).goals).not.toHaveProperty('hamstrings');
  });

  it('passes no goals through as none', () => {
    expect(coachGoals('history', {})).toEqual({ goals: {}, picks: false });
  });

  it('narrows Focus to small muscles in History mode, with extra sets only', () => {
    expect(coachGoals('history', goals, true)).toEqual({ goals: { biceps: 'focus', calves: 'focus', lats: 'maintain', quads: 'ignore' }, picks: false });
  });

  it('leaves Focus to the planner in Plan mode, and Maintain and Ignore as they are', () => {
    expect(coachGoals('plan', goals, true)).toEqual({ goals: { lats: 'maintain', quads: 'ignore' }, picks: false });
  });
});

describe('Focus with picks off', () => {
  const LEGS = ['barbell-squat', 'leg-press', 'lying-leg-curl', 'leg-extension', 'seated-leg-curl'];
  const legDay: FocusPlan = { exerciseIds: LEGS, anchors: LEGS.slice(0, 3), groups: ['legs'], partners: [], leftOut: [], max: 6, recent: ['standing-calf-raise'], older: [], usualPoints: 30 };
  const PRESSES = ['barbell-bench-press', 'incline-dumbbell-press', 'pec-deck'];
  const chestDay: FocusPlan = { exerciseIds: PRESSES, anchors: PRESSES.slice(0, 2), groups: ['chest'], partners: [], leftOut: [], max: 3, recent: PRESSES, older: [], usualPoints: 30 };

  it('brings in no new exercise', () => {
    expect(applyFocus(legDay, { calves: 'focus' }, new Map(), exercises).picks.map((p) => p.exerciseId)).toEqual(['standing-calf-raise']);
    expect(applyFocus({ ...legDay, picks: false }, { calves: 'focus' }, new Map(), exercises)).toEqual({ exerciseIds: LEGS, picks: [], extra: [] });
  });

  it('still adds a set more', () => {
    expect(applyFocus({ ...chestDay, picks: false }, { chest: 'focus' }, new Map(), exercises).extra).toEqual([{ exerciseId: 'pec-deck', region: 'chest' }]);
  });
});

describe('the rotation in each mode', () => {
  /** A Sunday, so "n days ago" falls in this calendar week for the last 6 days. */
  const TODAY = '2026-03-08';
  const pace = { today: TODAY, perWeek: 3 };
  function on(daysAgo: number, exerciseIds: string[]): RotationWorkout {
    const d = new Date(`${TODAY}T12:00:00`);
    d.setDate(d.getDate() - daysAgo);
    const date = toISODate(d);
    return { id: date, date, exerciseIds, workSets: Object.fromEntries(exerciseIds.map((id) => [id, 3])) };
  }
  const CHEST = ['barbell-bench-press', 'incline-dumbbell-press', 'machine-chest-press', 'pec-deck', 'rope-pushdown'];
  const LEGS = ['barbell-squat', 'leg-press', 'lying-leg-curl', 'leg-extension', 'standing-calf-raise'];
  const history = [20, 18, 16, 14, 12, 10].map((daysAgo, i) => on(daysAgo, i % 2 ? LEGS : CHEST));
  const plan = (mode: 'history' | 'plan', goals: Partial<Record<string, RegionGoal>>, workouts = history) => {
    const coach = coachGoals(mode, goals);
    return planNextType(workouts, exercises, pace, {}, coach.goals, new Set(), new Set(), NO_LIMITS, new Set(), coach.picks)!;
  };

  it('History mode brings in nothing new and adds a set only for a small muscle', () => {
    const goals = { chest: 'focus', triceps: 'focus' } as const;
    const open = coachGoals('plan', goals, false);
    const unfrozen = planNextType(history, exercises, pace, {}, open.goals, new Set(), new Set(), NO_LIMITS, new Set(), open.picks)!;
    expect(unfrozen.focus.map((pick) => pick.exerciseId)).toEqual(['cable-pushdown']);
    const frozen = plan('history', goals);
    expect(frozen.focus).toEqual([]);
    expect(frozen.exerciseIds).toEqual(CHEST);
    expect(frozen.extraSets).toEqual([{ exerciseId: 'rope-pushdown', region: 'triceps' }]);
  });

  it('History mode with Focus only on big muscles plans as with no goals', () => {
    expect(plan('history', { hamstrings: 'focus', glutes: 'focus' })).toEqual(plan('history', {}));
  });

  it('Plan mode’s rotation runs no Focus at all: no picks and no set more, even for a small muscle', () => {
    const ruled = plan('plan', { chest: 'focus', triceps: 'focus' });
    expect(ruled.focus).toEqual([]);
    expect(ruled.extraSets).toEqual([]);
    expect(ruled.exerciseIds).toEqual(CHEST);
  });

  it('Maintain still drops a filler in History mode', () => {
    const day = [...CHEST.slice(0, 3), 'pec-deck', 'barbell-curl'];
    const curled = [...[20, 18, 16, 14, 12].map((daysAgo, i) => on(daysAgo, i % 2 ? LEGS : day)), on(3, [...LEGS.slice(0, 4), 'barbell-curl'])];
    const { exerciseIds, leftOut } = plan('history', { biceps: 'maintain' }, curled);
    expect(leftOut).toEqual(['barbell-curl']);
    expect(exerciseIds).not.toContain('barbell-curl');
  });
});
