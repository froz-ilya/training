import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog/exercises';
import type { Exercise } from '../types';
import { planNextType, type RotationWorkout } from './next';

const exercises = new Map<string, Exercise>(CATALOG.map((e) => [e.id, e]));
/** A Monday. */
const TODAY = '2026-03-02';
const pace = { today: TODAY, perWeek: 3 };
const daysBefore = (days: number) => {
  const d = new Date(`${TODAY}T12:00:00`);
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const on = (daysAgo: number, exerciseIds: string[]): RotationWorkout => {
  const date = daysBefore(daysAgo);
  return { id: date, date, exerciseIds, workSets: Object.fromEntries(exerciseIds.map((id) => [id, 3])) };
};
const LEGS = ['barbell-squat', 'leg-press', 'lying-leg-curl', 'leg-extension', 'seated-leg-curl'];
const BACK = ['deadlift', 'barbell-row', 'lat-pulldown', 'seated-cable-row', 'shrug'];
const plan = (older: string[]) =>
  planNextType([on(22, older), on(20, LEGS), on(18, BACK), on(16, LEGS), on(14, BACK), on(12, LEGS)], exercises, pace, {}, {}, new Set())!;

describe('the rotation’s pool swap', () => {
  it('rotates in another grip of the same movement before another exercise for the muscle', () => {
    const next = plan(['deadlift', 'barbell-row', 'dumbbell-row', 'neutral-grip-cable-row', 'shrug']);
    expect(next.exerciseIds.slice(0, 4)).toEqual(['deadlift', 'barbell-row', 'lat-pulldown', 'neutral-grip-cable-row']);
    expect(next.exerciseIds).toContain('dumbbell-row');
  });

  it('without a sibling in the pool, takes the muscle’s longest-ago exercise as before', () => {
    const next = plan(['deadlift', 'barbell-row', 'dumbbell-row', 'close-grip-pulldown', 'shrug']);
    expect(next.exerciseIds).toEqual(['deadlift', 'barbell-row', 'lat-pulldown', 'dumbbell-row', 'close-grip-pulldown']);
  });
});
