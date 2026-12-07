import { BODY_REGIONS } from '../catalog/regions';
import { fromISODate, toISODate } from '../dates';
import type { BodyRegion, RegionGoal } from '../types';
import { regionRange, type SetRange } from './balance';
import type { RegionSets } from './focus';
import { weekProgress, type WeekProgress } from './frequency';
import { weekStart } from './summary';
import { splitShort, type SlotStatus, type WeekState } from './weekPlan';

/** What the Week screen (src/routes/Week.svelte) and Today's week strip read: nothing in it is stored. */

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

/** A week-plan slot as Today's week strip shows it: done, next, still to do, or no day left. */
export interface GlanceSlot {
  letter: string;
  core: boolean;
  status: Exclude<SlotStatus, 'closed'>;
}

/** Today's week strip: the days, the count the next-workout card goes by, and what's short. */
export interface WeekGlance {
  strip: StripDay[];
  progress: WeekProgress;
  /** Plan mode: the week's slots in order, closed ones left out (not needed). Empty in History mode. */
  slots: GlanceSlot[];
  /**
   * Plan mode: what the week stays short of its own target (`WeekState.short`, `splitShort()`);
   * History mode: Focus regions short so far.
   */
  short: BodyRegion[];
  /** Plan mode: regions short only of what last week left (`lastWeek`), said apart. Empty in History mode. */
  lastWeek: BodyRegion[];
}

/**
 * The week at a glance. Plan mode (`plan` given) counts against the plan's core slots, as the
 * next-workout card does; History mode against the user's usual workouts a week, with the Focus
 * regions `regions` (regionWeek()) reads short.
 */
export function weekGlance(
  today: string,
  trainedDates: string[],
  from: { plan: Pick<WeekState, 'slots' | 'short'> } | { perWeek: number; regions: readonly RegionWeekRow[] },
): WeekGlance {
  const strip = weekStrip(today, trainedDates);
  if ('plan' in from) {
    const slots = from.plan.slots.flatMap((slot): GlanceSlot[] => (slot.status === 'closed' ? [] : [{ letter: slot.letter, core: slot.core, status: slot.status }]));
    const core = from.plan.slots.filter((slot) => slot.core).length;
    const { own, lastWeek } = splitShort(from.plan.short);
    return { strip, progress: weekProgress(trainedDates, today, core), slots, short: own, lastWeek };
  }
  const short = from.regions.filter((row) => row.goal === 'focus' && row.state === 'short').map((row) => row.region);
  return { strip, progress: weekProgress(trainedDates, today, from.perWeek), slots: [], short, lastWeek: [] };
}
