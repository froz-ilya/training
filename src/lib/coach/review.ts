import { daysBetween, fromISODate, toISODate } from '../dates';
import type { Load } from '../types';
import { weekStart } from './summary';
import { IMPROVEMENT } from './status';
import { comparableSets, estimateSet, type Session, type SessionSet } from './strength';

/** What a month or a year came to. Worked out from history each time, never stored. */

export type ReviewKind = 'month' | 'year';

export interface Period {
  kind: ReviewKind;
  /** `YYYY-MM` or `YYYY`. */
  key: string;
  from: string;
  /** The last day counted: the period's last, or today while it's running. */
  to: string;
  /** The same stretch of the period before, so a running one isn't held against a whole one. */
  previous: { from: string; to: string };
  running: boolean;
}

/** Sessions without a new best, in a period, from which an exercise counts as not having grown. */
export const STILL_SESSIONS = 3;

/** The day a year's own summary opens, as `MM-DD`: by then the year is all but done. */
export const YEAR_OPENS = '12-15';

const day = (year: number, month: number, date: number) => toISODate(new Date(year, month, date, 12));

export const periodKey = (kind: ReviewKind, date: string) => date.slice(0, kind === 'month' ? 7 : 4);

/** The newest period there's a summary for: this month, and this year only from `YEAR_OPENS`. */
export function latestKey(kind: ReviewKind, today: string): string {
  const now = periodKey(kind, today);
  return kind === 'year' && today.slice(5) < YEAR_OPENS ? shiftKey(kind, now, -1) : now;
}

export function isPeriodKey(kind: ReviewKind, value: string | null): value is string {
  return value !== null && (kind === 'month' ? /^\d{4}-(0[1-9]|1[0-2])$/ : /^\d{4}$/).test(value);
}

/** The key `by` periods away: -1 is the one before. */
export function shiftKey(kind: ReviewKind, key: string, by: number): string {
  const [year, month = 1] = key.split('-').map(Number);
  return kind === 'month' ? periodKey(kind, day(year, month - 1 + by, 1)) : String(year + by);
}

export function periodOf(kind: ReviewKind, key: string, today: string): Period {
  const bounds = (k: string) => {
    const [year, month] = k.split('-').map(Number);
    // Day 0 of the next month is the last of this one.
    return kind === 'month' ? { from: day(year, month - 1, 1), to: day(year, month, 0) } : { from: day(year, 0, 1), to: day(year, 11, 31) };
  };
  const own = bounds(key);
  const before = bounds(shiftKey(kind, key, -1));
  const running = today >= own.from && today < own.to;
  if (!running) return { kind, key, ...own, previous: before, running };
  const date = Number(today.slice(8));
  const [y, m] = before.from.split('-').map(Number);
  // The same day of the same month before; a day it doesn't have rolls over and is capped below.
  const same = kind === 'month' ? day(y, m - 1, date) : day(y, Number(today.slice(5, 7)) - 1, date);
  return { kind, key, from: own.from, to: today, previous: { from: before.from, to: same < before.to ? same : before.to }, running };
}

export const within = (date: string, range: { from: string; to: string }) => date >= range.from && date <= range.to;

export interface Progression {
  /** The best estimate in the period against the best before it, as a share. */
  gain: number;
  before: SessionSet;
  after: SessionSet;
}

export interface PeriodProgress {
  /** Sessions in the period. */
  sessions: number;
  /** Set when the period beat what came before it. */
  grown: Progression | null;
  /** Done often enough in the period, with history before it, and never beat it. */
  still: boolean;
}

/**
 * One machine's sessions of an exercise, held against everything before the period. Sessions must
 * already be comparable with each other (one machine, since its last baseline, one level).
 */
export function periodProgress(sessions: Session[], load: Load, body: number, range: { from: string; to: string }): PeriodProgress {
  let before: { value: number; set: SessionSet } | null = null;
  let after: { value: number; set: SessionSet } | null = null;
  let count = 0;
  for (const session of sessions) {
    if (session.date > range.to) continue;
    const inside = session.date >= range.from;
    if (inside) count++;
    for (const set of comparableSets(session)) {
      const value = estimateSet(set, load, body);
      if (value <= 0) continue;
      if (inside) {
        if (!after || value > after.value) after = { value, set };
      } else if (!before || value > before.value) before = { value, set };
    }
  }
  const grown = before && after && after.value > before.value * IMPROVEMENT ? { gain: after.value / before.value - 1, before: before.set, after: after.set } : null;
  return { sessions: count, grown, still: !grown && !!before && !!after && count >= STILL_SESSIONS };
}

/** Workouts on each weekday, Monday first. */
export function weekdayCounts(dates: string[]): number[] {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const date of dates) counts[(fromISODate(date).getDay() + 6) % 7]++;
  return counts;
}

/** The most calendar weeks in a row with a workout. */
export function weekStreak(dates: string[]): number {
  const weeks = [...new Set(dates.map(weekStart))].sort();
  let best = 0;
  let run = 0;
  weeks.forEach((week, i) => {
    run = i > 0 && daysBetween(weeks[i - 1], week) === 7 ? run + 1 : 1;
    best = Math.max(best, run);
  });
  return best;
}
