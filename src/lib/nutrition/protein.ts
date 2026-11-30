import { fromISODate, toISODate } from '../dates';
import { weekStart } from '../coach/summary';
import type { BodyWeight, ProteinEntry, ProteinTarget } from '../types';
import { weightOn } from '../weightOn';

/**
 * The daily protein target and how a day or a week reads against it (docs/plan-nutrition.md, N1).
 * Nothing here is stored: entries hold the grams eaten, and everything else is worked out here, so
 * changing a rule never needs a migration. Pure: callers pass the rows and settings in.
 */

/** A day at this share of its target or more reads as close. A starting value. */
export const CLOSE_SHARE = 0.8;
/** The top of the range usually given for people who train, in g/kg; above it adds little. */
export const USUAL_MAX_G_PER_KG = 2.2;
/** Targets are rounded to this many grams. */
const ROUND_G = 5;

/** Grams a day, rounded to 5; null when it's per kg and there's no weigh-in yet. A fixed target is the user's own number, kept as set. */
export function targetGrams(target: ProteinTarget, bodyKg: number | null | undefined): number | null {
  if (target.kind === 'fixed') return Math.round(target.grams);
  if (!bodyKg || !Number.isFinite(bodyKg) || bodyKg <= 0) return null;
  // In tenths of g/kg and of kg, so 1.4 × 87.5 is exactly 122.5 and rounds up to 125.
  const hundredths = Math.round(target.gPerKg * 10) * Math.round(bodyKg * 10);
  return Math.round(hundredths / (ROUND_G * 100)) * ROUND_G;
}

/**
 * Why the target is what it is, as data the screen turns into text: "1.6 g × 81 kg (weigh-in
 * 12 Nov)", "Your own number", or "Add your weight to get a target".
 */
export type TargetReason =
  | { kind: 'perKg'; gPerKg: number; bodyKg: number; weighIn?: string; aboveUsual: boolean }
  | { kind: 'fixed'; grams: number }
  | { kind: 'noWeight'; gPerKg: number };

/** `weighIn` is the date of the weigh-in the weight comes from, when the caller knows it. */
export function targetReason(target: ProteinTarget, bodyKg: number | null | undefined, weighIn?: string): TargetReason {
  if (target.kind === 'fixed') return { kind: 'fixed', grams: Math.round(target.grams) };
  if (targetGrams(target, bodyKg) === null) return { kind: 'noWeight', gPerKg: target.gPerKg };
  return {
    kind: 'perKg',
    gPerKg: target.gPerKg,
    bodyKg: bodyKg as number,
    ...(weighIn ? { weighIn } : {}),
    aboveUsual: target.gPerKg > USUAL_MAX_G_PER_KG,
  };
}

/**
 * The target for a day, at what the user weighed then (`weightOn()`), against today's target
 * setting. `log` is the weigh-ins, oldest first.
 */
export function targetOn(target: ProteinTarget, log: BodyWeight[], date: string): number | null {
  return targetGrams(target, weightOn(log, date));
}

/** `logged`: entries, but no target to read them against (per kg, no weigh-in yet). */
export type DayState = 'reached' | 'close' | 'under' | 'logged' | 'none';
export interface DayProtein {
  date: string;
  grams: number;
  state: DayState;
}

/** Sums without float noise: 0.1 + 0.2 reads as 0.3. */
function tidy(grams: number): number {
  return Math.round(grams * 10) / 10;
}

/**
 * A day against its target. A day with no entries is `'none'`, never 0 g: a forgotten log must not
 * read as a day without protein. With no target (per kg, no weigh-in) a logged day reads `'logged'`.
 */
export function dayProtein(entries: ProteinEntry[], date: string, target: number | null): DayProtein {
  const today = entries.filter((entry) => entry.date === date);
  if (!today.length) return { date, grams: 0, state: 'none' };
  const grams = tidy(today.reduce((sum, entry) => sum + entry.grams, 0));
  if (target === null || !(target > 0)) return { date, grams, state: 'logged' };
  // In tenths of a gram and of the share, so exactly 80 % reads as close despite float noise.
  const tenths = Math.round(grams * 10);
  const targetTenths = Math.round(target * 10);
  const state: DayState =
    tenths >= targetTenths ? 'reached' : tenths * 10 >= targetTenths * Math.round(CLOSE_SHARE * 10) ? 'close' : 'under';
  return { date, grams, state };
}

export interface WeekProtein {
  days: DayProtein[];
  /** Days with at least one entry, with a target or not. */
  logged: number;
  reached: number;
  /** Average grams over logged days only; 0 when none is logged. */
  averageLogged: number;
}

function addDays(date: string, days: number): string {
  const day = fromISODate(date);
  day.setDate(day.getDate() + days);
  return toISODate(day);
}

/**
 * Monday to Sunday of the week `date` falls in (`weekStart()`). `target` is one number for every
 * day, or a function giving each day's, such as `(date) => targetOn(setting, log, date)` so past
 * days read the weight on that day.
 */
export function weekProtein(
  entries: ProteinEntry[],
  date: string,
  target: number | null | ((date: string) => number | null),
): WeekProtein {
  const monday = weekStart(date);
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(monday, i);
    return dayProtein(entries, day, typeof target === 'function' ? target(day) : target);
  });
  const logged = days.filter((day) => day.state !== 'none');
  const total = logged.reduce((sum, day) => sum + day.grams, 0);
  return {
    days,
    logged: logged.length,
    reached: days.filter((day) => day.state === 'reached').length,
    averageLogged: logged.length ? tidy(total / logged.length) : 0,
  };
}
