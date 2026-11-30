import { difficultyOf } from '../catalog/difficulty';
import { weekStart } from '../coach/summary';
import type { ExerciseState, ExerciseStatus } from '../coach/status';
import { daysBetween, fromISODate, toISODate } from '../dates';
import type { CreatineDose, Exercise, ExerciseNote, ProteinEntry } from '../types';
import { dayProtein, weekProtein, type DayProtein, type DayState } from './protein';

/**
 * Nutrition next to training (docs/plan-nutrition.md, N4). Everything here reads training and
 * nutrition side by side for the screens; nothing under src/lib/coach reads it back, so protein and
 * creatine never steer a weight, a set, a Focus pick or the rotation. Nothing here is stored except
 * the date a dip note was dismissed.
 */

/** Days the dip note looks back over: the two weeks before today. A starting value. */
export const DIP_DAYS = 14;
/** Logged days in those 14 the note needs before it says anything. A starting value. */
export const MIN_LOGGED = 6;
/** A dismissed note stays away at least this long. */
export const DIP_DISMISS_DAYS = 28;
/** localStorage key holding the date the note was last dismissed. */
export const DIP_KEY = 'nutrition.dipNote';
/** A main lift counts for the note only when it was done this recently: it's about now. */
export const MAIN_LIFT_DAYS = 28;
/** Weeks in the Progress chart. */
export const NUTRITION_WEEKS = 8;

/** Off-day tags that explain a dip better than food, named first. */
export const DIP_TAGS = ['tired', 'poorSleep', 'sick'] as const;
export type DipTag = (typeof DIP_TAGS)[number];

function addDays(date: string, days: number): string {
  const day = fromISODate(date);
  day.setDate(day.getDate() + days);
  return toISODate(day);
}

type Target = number | null | ((date: string) => number | null);
const targetFor = (target: Target, date: string) => (typeof target === 'function' ? target(date) : target);

// ---------- A day's dot ----------

/**
 * How a day's protein dot reads. Today isn't over, so until it reaches the target it reads `'soFar'`,
 * neutral, never under or close; a day with nothing logged stays `'none'`.
 */
export type DotState = DayState | 'soFar';

export function dotState(day: Pick<DayProtein, 'date' | 'state'>, today: string): DotState {
  if (day.date === today && day.state !== 'none' && day.state !== 'reached') return 'soFar';
  return day.state;
}

// ---------- Main lifts ----------

/** What the dip note needs of an exercise as Progress has it (`ExerciseView`, src/lib/coach/data.ts). */
export interface LiftView {
  exercise: Pick<Exercise, 'id' | 'compound' | 'equipment'>;
  status: Pick<ExerciseStatus, 'state' | 'maybeMachineChange'>;
  sessions: { date: string }[];
}

/**
 * The main lifts as the note reads them: compound lifts above light difficulty
 * (src/lib/catalog/difficulty.ts) done in the last `MAIN_LIFT_DAYS`. A lift whose numbers may be a
 * different machine is left out, as Progress's own lists leave it out of a status.
 */
export function mainLiftStatuses(views: LiftView[], today: string): { exerciseId: string; state: ExerciseState }[] {
  return views
    .filter((view) => {
      const last = view.sessions[view.sessions.length - 1]?.date;
      if (!last || !view.exercise.compound || view.status.maybeMachineChange) return false;
      if (difficultyOf(view.exercise) === 'light') return false;
      const age = daysBetween(last, today);
      return age >= 0 && age < MAIN_LIFT_DAYS;
    })
    .map((view) => ({ exerciseId: view.exercise.id, state: view.status.state }));
}

// ---------- The careful note ----------

export interface ProteinDipNote {
  /** Days under the target, of the logged days. */
  under: number;
  logged: number;
  /** The main lifts that stalled or dropped. */
  exerciseIds: string[];
  /** Off-day tags in the same days, named before protein. */
  tags: DipTag[];
}

/**
 * The one note that sets protein next to strength, only in one direction and only when all hold:
 * at least 2 main lifts `'stalled'` or `'dropping'` and none `'returning'` from a break; at least
 * `MIN_LOGGED` of the last `DIP_DAYS` days logged, protein under the target on at least half of
 * them; a target. A day with nothing logged is never under. The days are the 14 before today: today
 * isn't over, so a lunch-time total would read as under. `target` is one number, or each day's.
 */
export function proteinDipNote(input: {
  statuses: { exerciseId: string; state: ExerciseState }[];
  entries: ProteinEntry[];
  target: Target;
  notes: Pick<ExerciseNote, 'date' | 'tags'>[];
  today: string;
}): ProteinDipNote | null {
  const { statuses, entries, target, notes, today } = input;
  if (targetFor(target, today) === null) return null;
  if (statuses.some((s) => s.state === 'returning')) return null;
  const dipped = statuses.filter((s) => s.state === 'stalled' || s.state === 'dropping');
  if (dipped.length < 2) return null;

  const from = addDays(today, -DIP_DAYS);
  const to = addDays(today, -1);
  const days = Array.from({ length: DIP_DAYS }, (_, i) => addDays(from, i));
  const read = days.map((date) => dayProtein(entries, date, targetFor(target, date)));
  const logged = read.filter((day) => day.state !== 'none').length;
  const under = read.filter((day) => day.state === 'under').length;
  if (logged < MIN_LOGGED || under * 2 < logged) return null;

  const seen = new Set(notes.filter((n) => n.date >= from && n.date <= to).flatMap((n) => n.tags));
  return {
    under,
    logged,
    exerciseIds: dipped.map((s) => s.exerciseId),
    tags: DIP_TAGS.filter((tag) => seen.has(tag)),
  };
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function storage(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** The note was dismissed less than `DIP_DISMISS_DAYS` ago. A missing or unreadable value isn't a dismissal. */
export function dipDismissed(today: string, store: Store | null = storage()): boolean {
  try {
    const raw = store?.getItem(DIP_KEY);
    if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
    const age = daysBetween(raw, today);
    return Number.isFinite(age) && age >= 0 && age < DIP_DISMISS_DAYS;
  } catch {
    return false;
  }
}

/** Keeps the note away for `DIP_DISMISS_DAYS` from `today`. */
export function dismissDip(today: string, store: Store | null = storage()): void {
  try {
    store?.setItem(DIP_KEY, today);
  } catch {
    // Private mode or storage full: the note just comes back next time.
  }
}

// ---------- Progress: weeks ----------

export interface ProteinWeek {
  /** Monday. */
  week: string;
  /** Average grams over the logged days; null with nothing logged, never 0. */
  average: number | null;
  logged: number;
  /** The average of the logged days' targets; null with none. */
  target: number | null;
  /** This week: it reads only the days before today, since today isn't over. */
  soFar: boolean;
}

/**
 * The last `weeks` calendar weeks, oldest first, this one included. Only finished days count: today
 * and later are left out, so this week reads the days so far.
 */
export function proteinWeeks(entries: ProteinEntry[], target: Target, today: string, weeks = NUTRITION_WEEKS): ProteinWeek[] {
  const monday = weekStart(today);
  return Array.from({ length: weeks }, (_, i) => {
    const week = addDays(monday, -7 * (weeks - 1 - i));
    const read = weekProtein(
      entries.filter((entry) => entry.date < today),
      week,
      (date) => (date < today ? targetFor(target, date) : null),
    );
    const logged = read.days.filter((day) => day.state !== 'none');
    const targets = logged.flatMap((day) => {
      const value = targetFor(target, day.date);
      return value === null ? [] : [value];
    });
    return {
      week,
      average: read.logged ? read.averageLogged : null,
      logged: read.logged,
      target: targets.length ? Math.round(targets.reduce((a, b) => a + b, 0) / targets.length) : null,
      soFar: today >= week && today <= addDays(week, 6),
    };
  });
}

export interface CreatineWeek {
  week: string;
  /** Days with a dose, 0–7. */
  days: number;
}

/** Days with a dose in each of the last `weeks` calendar weeks, oldest first. */
export function creatineWeeks(doses: Pick<CreatineDose, 'date'>[], today: string, weeks = NUTRITION_WEEKS): CreatineWeek[] {
  const monday = weekStart(today);
  const dates = new Set(doses.map((dose) => dose.date));
  return Array.from({ length: weeks }, (_, i) => {
    const week = addDays(monday, -7 * (weeks - 1 - i));
    let days = 0;
    for (let d = 0; d < 7; d++) if (dates.has(addDays(week, d))) days++;
    return { week, days };
  });
}
