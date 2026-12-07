import type { BodyRegion, PlanLock, PlanSettings } from '../types';
import { MAX_SLOTS, SHORT_MIN, type DoesntFit, type PlanItem, type PlannedWeek, type PlanOption } from './planner';
import type { SetPlan } from './suggest';
import type { SlotState, WeekState } from './weekPlan';

/**
 * What Сколько ходить and План недели show, worked out from the planner's results (planner.ts,
 * weekPlan.ts). Pure: the screens only turn these into text. Nothing here is stored.
 */

/** A region's bar under an option: what the week asks for and what the option gives it. */
export interface CoverBar {
  region: BodyRegion;
  /** `paused`: a limitation leaves nothing to train it, so it's never short. */
  state: 'paused' | 'short' | 'met';
  need: number;
  planned: number;
  /** Sets short, whole; 0 unless `short`. */
  short: number;
  /** How full the bar is, 0–1. */
  fill: number;
}

/**
 * One bar per region the week asks something of, the shortest first and paused ones last. Paused
 * regions show as a pause, never as short.
 */
export function coverBars(option: PlanOption, paused: readonly BodyRegion[]): CoverBar[] {
  const pausedSet = new Set(paused);
  const shortOf = new Map(option.short.map((s) => [s.region, s.sets]));
  const bars: CoverBar[] = option.cover
    .filter((c) => c.need > 0 && !pausedSet.has(c.region))
    .map((c) => {
      const short = shortOf.get(c.region) ?? 0;
      const isShort = short >= SHORT_MIN;
      return {
        region: c.region,
        state: isShort ? 'short' : 'met',
        need: c.need,
        planned: c.planned,
        short: isShort ? Math.round(short) || 1 : 0,
        fill: Math.max(0, Math.min(1, c.planned / c.need)),
      };
    });
  bars.sort((a, b) => a.fill - b.fill);
  for (const region of paused) bars.push({ region, state: 'paused', need: 0, planned: 0, short: 0, fill: 0 });
  return bars;
}

/** Nothing to plan: every option has no exercise in any workout (all regions paused or ignored). */
export function isEmptyWeek(planned: PlannedWeek): boolean {
  return planned.options.every((option) => option.plan.every((slot) => slot.items.length === 0));
}

/**
 * The length an option's card says it needs: only when it leaves something short and a longer max at
 * its own day count would leave less short (`PlanOption.longer`, the same as the doesn't-fit lever).
 */
export function optionNeeds(option: PlanOption): number | undefined {
  return option.short.length && option.longer !== undefined && option.longer > option.minutes ? option.longer : undefined;
}

/** The three ways out when the goals don't fit, each with the settings it would save. Nothing is saved here. */
export interface FitLevers {
  moreDays?: { days: number; patch: Partial<PlanSettings> };
  /** `short`: what that length still leaves short. */
  longer?: { minutes: number; short: BodyRegion[]; patch: Partial<PlanSettings> };
  /** Regions whose goal could go, the furthest short first. */
  trim: BodyRegion[];
}

/**
 * `plan` is the stored plan; `least` the fewest workouts the week planned with (days 0 reads the
 * user's usual week, which then becomes the range's low). More days raises the count that limits:
 * the pinned one, else the range's high. Never past 6 days.
 */
export function fitLevers(fit: DoesntFit, plan: PlanSettings, least: number): FitLevers {
  const levers: FitLevers = { trim: fit.trim };
  if (fit.moreDays !== undefined && fit.moreDays <= MAX_SLOTS) {
    const days = fit.moreDays;
    const patch: Partial<PlanSettings> =
      plan.pinned !== undefined
        ? { pinned: days }
        : { days: { min: Math.min(days, plan.days.max > 0 ? plan.days.min || plan.days.max : least), max: days, more: plan.days.more } };
    levers.moreDays = { days, patch };
  }
  if (fit.longer !== undefined && fit.longer > plan.maxMinutes) levers.longer = { minutes: fit.longer, short: fit.longerShort ?? [], patch: { maxMinutes: fit.longer } };
  return levers;
}

/**
 * The sets a slot's exercise starts with: the suggestion's (its warm-ups and work sets) resized to
 * the plan's count of work sets, the last work set repeated or the last ones dropped. The last
 * `extra` of them are a set more for a short region, marked as such. With no suggestion, empty sets.
 */
export function slotSets(usual: SetPlan[], count: number, extra = 0): SetPlan[] {
  const warmups = usual.filter((set) => set.kind !== 'work');
  const work = usual.filter((set) => set.kind === 'work');
  const n = Math.max(1, Math.round(count));
  const last: SetPlan = work.at(-1) ?? { kind: 'work', weightKg: 0, reps: 0 };
  const sized = Array.from({ length: n }, (_, i) => {
    const { extra: _x, ...set } = work[i] ?? last;
    return i >= n - extra ? { ...set, extra: true } : set;
  });
  return [...warmups, ...sized];
}

/**
 * How many work sets a slot's exercise starts with, and how many of them are a set more. The plan's
 * count, unless the coach eases off today (`held`: a break, pain, a lighter week, a careful joint,
 * fewer sets), when it's no more than the `suggested` work sets. The plan's set more stays only where
 * the coach would add one today (`more`), as on the next-workout card.
 */
export function slotCount(item: Pick<PlanItem, 'sets' | 'extraSets'>, suggested: number | undefined, held: boolean, more: boolean): { count: number; extra: number } {
  const planExtra = item.extraSets ?? 0;
  let base = Math.max(1, item.sets - planExtra);
  if (held && suggested !== undefined && suggested > 0) base = Math.min(base, suggested);
  const extra = more ? planExtra : 0;
  return { count: base + extra, extra };
}

export const isLocked =(locks: readonly PlanLock[], slot: string, exerciseId: string) => locks.some((l) => l.slot === slot && l.exerciseId === exerciseId);

/** Locks with this one switched: added when it wasn't there, else taken away. */
export function toggleLock(locks: readonly PlanLock[], slot: string, exerciseId: string): PlanLock[] {
  return isLocked(locks, slot, exerciseId) ? locks.filter((l) => !(l.slot === slot && l.exerciseId === exerciseId)) : [...locks, { slot, exerciseId }];
}

/** The slot the next workout comes from, if the week has one. */
export function nextSlot(state: WeekState): SlotState | undefined {
  return state.next === undefined ? undefined : state.slots.find((slot) => slot.letter === state.next);
}

/** A slot that can still be started: not done, missed or closed. */
export const canStart = (slot: SlotState) => slot.status === 'next' || slot.status === 'open';

/** The slot the next-workout card offers: the week's next one, unless it has nothing left to do; then the first other slot that has. */
export function upNextSlot(state: WeekState): SlotState | undefined {
  const upNext = nextSlot(state);
  return upNext?.items.length ? upNext : state.slots.find((slot) => canStart(slot) && slot.items.length);
}
