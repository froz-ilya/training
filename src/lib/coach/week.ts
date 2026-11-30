import { BODY_REGIONS } from '../catalog/regions';
import { fromISODate, toISODate } from '../dates';
import type { BodyRegion, RegionGoal } from '../types';
import { regionRange, type SetRange } from './balance';
import type { RegionSets } from './focus';
import { weekStart } from './summary';

/** What the Week screen (src/routes/Week.svelte) reads: nothing in it is stored. */

const DAYS_IN_WEEK = 7;

export interface StripDay {
  date: string;
  /** A finished workout on this day. */
  trained: boolean;
  today: boolean;
  /** After today: nothing can be done there yet. */
  ahead: boolean;
}

function addDays(date: string, days: number): string {
  const day = fromISODate(date);
  day.setDate(day.getDate() + days);
  return toISODate(day);
}

/** Monday to Sunday of today's calendar week, with the days trained in it. */
export function weekStrip(today: string, trainedDates: Iterable<string>): StripDay[] {
  const trained = new Set(trainedDates);
  const monday = weekStart(today);
  return Array.from({ length: DAYS_IN_WEEK }, (_, i) => {
    const date = addDays(monday, i);
    return { date, trained: trained.has(date), today: date === today, ahead: date > today };
  });
}

/** `paused`: a limitation leaves nothing to train it, so it's never short. */
/** `rare`: trained now and then on purpose (goal 'rare'), so never short or over. */
export type RegionWeekState = 'paused' | 'rare' | 'short' | 'within' | 'over';

export interface RegionWeekRow {
  region: BodyRegion;
  /** Work sets this week so far, a helper at its weight (weekSets() in focus.ts). */
  sets: number;
  range: SetRange;
  goal?: RegionGoal;
  state: RegionWeekState;
  /** Whole sets still to the low end of the range; 0 when it's there or paused. */
  short: number;
}

/**
 * Sets this week per region against its range for the goal. Ignored regions are left out; Focus ones
 * come first, then the body's order.
 */
export function regionWeek(week: RegionSets, goals: Partial<Record<BodyRegion, RegionGoal>>, paused: ReadonlySet<BodyRegion>): RegionWeekRow[] {
  const rows = BODY_REGIONS.flatMap((region): RegionWeekRow[] => {
    const goal = goals[region];
    if (goal === 'ignore') return [];
    const sets = week.get(region) ?? 0;
    const range = regionRange(region, goal);
    const rare = goal === 'rare';
    const short = paused.has(region) || rare ? 0 : Math.max(0, Math.ceil(range.low - sets));
    const state: RegionWeekState = paused.has(region) ? 'paused' : rare ? 'rare' : short > 0 ? 'short' : sets > range.high ? 'over' : 'within';
    return [{ region, sets, range, ...(goal && { goal }), state, short }];
  });
  const rank = (row: RegionWeekRow) => (row.goal === 'focus' ? 0 : 1);
  return rows.sort((a, b) => rank(a) - rank(b));
}
