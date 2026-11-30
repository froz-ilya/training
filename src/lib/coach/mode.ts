import { MUSCLE_OF } from '../catalog/regions';
import type { BodyRegion, PlanMode, RegionGoal } from '../types';
import { SMALL } from './budget';

type RegionGoals = Partial<Record<BodyRegion, RegionGoal>>;

/**
 * Whether each mode changes what the coach does. History's went on with the mode switch (step 4.3),
 * Plan's with the planner (step 5.4): in Plan mode the next workout comes from the week plan, and the
 * rotation, read there only for the Week screen's ahead line and a type picked by hand, runs no Focus.
 */
export const MODE_GATING: Readonly<Record<PlanMode, boolean>> = { history: true, plan: true };

/** The goals the rotation and Focus read in a mode, and whether Focus may bring in new exercises. */
export interface CoachGoals {
  goals: RegionGoals;
  /** False: Focus adds extra sets only, no new exercises. */
  picks: boolean;
}

/**
 * History mode freezes Focus: its goals narrow to regions of small muscles (`SMALL`), which get at
 * most a set more. Plan mode builds the week in the planner, so Focus doesn't run there. Maintain
 * and Ignore pass through unchanged in both. Rare is the planner's alone (RARE_DAYS): the rotation and
 * Focus read it as no goal. The stored goals never change.
 */
export function coachGoals(mode: PlanMode, goals: RegionGoals, gating = MODE_GATING[mode]): CoachGoals {
  const known = Object.fromEntries(Object.entries(goals).filter(([, goal]) => goal !== 'rare')) as RegionGoals;
  if (!gating) return { goals: known, picks: true };
  const keep = (region: BodyRegion, goal: RegionGoal) => goal !== 'focus' || (mode === 'history' && SMALL.includes(MUSCLE_OF[region]));
  const narrowed = Object.fromEntries(Object.entries(known).filter(([region, goal]) => keep(region as BodyRegion, goal))) as RegionGoals;
  return { goals: narrowed, picks: false };
}
