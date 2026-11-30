import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog/exercises';
import type { Exercise } from '../types';
import { applyFocus, type FocusPlan } from './focus';
import { coachGoals, MODE_GATING } from './mode';

const exercises = new Map<string, Exercise>(CATALOG.map((e) => [e.id, e]));
const goals = { chest: 'focus', biceps: 'focus', calves: 'focus', sideDelts: 'focus', lats: 'maintain', quads: 'ignore' } as const;

describe('coachGoals', () => {
  it('changes nothing until the planner and the mode switch are there', () => {
    expect(MODE_GATING).toEqual({ history: false, plan: false });
    expect(coachGoals('history', goals)).toEqual({ goals, picks: true });
    expect(coachGoals('plan', goals)).toEqual({ goals, picks: true });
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
