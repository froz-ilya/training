import { daysBetween } from '../dates';
import type { ExerciseSettings, Load, StallRecord } from '../types';
import type { SetRange } from './balance';
import { MAX_WORK_SETS } from './plateau';
import { doneWork, leadSet, type Session } from './strength';
import { FIRST_TIME_SETS, settledSessions, usualWorkSets, type ClimbRange } from './suggest';

export { FIRST_TIME_SETS };

/**
 * How many work sets an exercise gets, and what the user's own sets say about that count
 * (docs/plan-week.md, "Sets per exercise"). Nothing here is stored: the count is the user's own
 * choice (`exerciseSettings.workSets`), else their habit, else worked out from the week. Signals only
 * ever lead to a hint the user can take or leave; they never change a plan by themselves, and no
 * signal changes a weight. All numbers are starting values that suit any user.
 */

/** Hard sets per region in one workout: about where one session stops adding much. */
export const SESSION_REGION_SETS = { low: 6, high: 8 } as const;
/** Work sets an exercise usually gets, when worked out from the week. */
export const MIN_EXERCISE_SETS = 2;
export const MAX_EXERCISE_SETS = 4;
/** Comparable sessions the signals read, and how many of them a signal has to hold in, the latest one included. */
export const SIGNAL_SESSIONS = 3;
export const SIGNAL_MIN = 2;
/** The last set at the lead weight under this share of the first set's reps: it adds little. 12 → 9 → 6. */
export const DROP_SHARE = 0.6;
/** Equal sets only say "easy" from a user who marks failure: some set marked in this many latest workouts. */
export const FAILURE_USER_SESSIONS = 20;
/** At or past this share of the way from the range's low to its high, a region counts as high in it. */
export const HIGH_IN_RANGE = 0.75;
/** A dismissed hint stays away this long, then comes back if it still holds. */
export const HINT_QUIET_DAYS = 28;
/** The localStorage key for dismissed hints. */
export const HINT_KEY = 'volume.hint';

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

/**
 * Work sets for an exercise the user hasn't done yet, from the top down: the region's weekly need over
 * its sessions a week, at most SESSION_REGION_SETS.high for the workout, less the work other exercises
 * in the workout give it as helpers (by region weight), shared by the exercises mainly for it.
 * Lats `8` a week over 2 sessions with 2 lat exercises gives 2 each; over 1 session, 4 each.
 */
export function derivedSets(weekNeed: number, sessions: number, exercisesForRegion: number, helperWork = 0): number {
  const perSession = Math.min(weekNeed / Math.max(1, sessions), SESSION_REGION_SETS.high);
  const left = Math.max(0, perSession - helperWork);
  return clamp(Math.round(left / Math.max(1, exercisesForRegion)), MIN_EXERCISE_SETS, MAX_EXERCISE_SETS);
}

/** Where a count came from. Not stored: `first` is an exercise the user has never done (FIRST_TIME_SETS). */
export type SetSource = 'own' | 'usual' | 'derived' | 'first';

/** A count for an exercise the user has never done: FIRST_TIME_SETS at most. */
export const firstTimeSets = (sets: number) => Math.min(sets, FIRST_TIME_SETS);

/**
 * The count used, first that applies: the user's own, else FIRST_TIME_SETS at most for an exercise
 * `neverDone` (on any machine), else their usual, else `derived` for something new here.
 */
export function setCount(setting: Pick<ExerciseSettings, 'workSets'> | undefined, history: Session[], derived?: number, neverDone = false): { sets: number; source: SetSource } {
  if (setting?.workSets !== undefined) return { sets: setting.workSets, source: 'own' };
  if (neverDone) return { sets: firstTimeSets(derived ?? usualWorkSets(history)), source: 'first' };
  if (!history.some((s) => doneWork(s).length) && derived !== undefined) return { sets: derived, source: 'derived' };
  return { sets: usualWorkSets(history), source: 'usual' };
}

/** Set-count choices: from the plateau options, the cap options or a hint. */
const isSetChoice = (r: StallRecord) => r.action === 'moreSets' || r.action === 'fewerSets';

/** The latest set-count choice, if any. */
export function latestSetChoice(records: StallRecord[]): StallRecord | undefined {
  return records.filter(isSetChoice).sort((a, b) => b.date.localeCompare(a.date))[0];
}

/**
 * The user's own count stands for fewer sets: their latest set-count choice was one fewer, and it's
 * still in place. Focus adds no set on top of that, since a set more would undo it.
 */
export function choseFewer(setting: Pick<ExerciseSettings, 'workSets'> | undefined, records: StallRecord[]): boolean {
  return setting?.workSets !== undefined && latestSetChoice(records)?.action === 'fewerSets';
}

export interface SignalInput {
  /** Sessions on this machine since the latest machine or gym change, at the latest level, oldest first. */
  sessions: Session[];
  load: Load;
  today: string;
  /** A tag says the session doesn't reflect the exercise. Only the user's own tags, not a session read as held back. */
  offDay: (session: Session) => boolean;
  /** The user has marked failure on some set in their latest FAILURE_USER_SESSIONS workouts. */
  failureUser: boolean;
  /** The latest set-count choice: the reading starts again after it. */
  since?: string;
  expectedGapDays?: number;
  /** The rep range a climb back after a break is held to (`climbRange()`), as the suggestions hold it. */
  climb?: ClimbRange;
}

export interface Signals {
  lastSetDrop: boolean;
  easySets: boolean;
}

const NO_SIGNALS: Signals = { lastSetDrop: false, easySets: false };

/** The sets at the session's lead weight, in order. */
function atLeadWeight(session: Session) {
  const lead = leadSet(session);
  return lead ? doneWork(session).filter((s) => s.weightKg === lead.weightKg) : [];
}

/** 3 or more sets at one weight, the last under DROP_SHARE of the first's reps. */
export function dropsOff(session: Session): boolean {
  const sets = atLeadWeight(session);
  return sets.length >= 3 && sets[sets.length - 1].reps < sets[0].reps * DROP_SHARE;
}

/** Two or more work sets, all at one weight with equal reps, none marked failure. */
export function looksEasy(session: Session): boolean {
  const sets = doneWork(session);
  return sets.length >= 2 && sets.every((s) => s.weightKg === sets[0].weightKg && s.reps === sets[0].reps && !s.failure);
}

/** The comparable sessions the signals read: settled after a break, after the latest choice, no off days or pain. */
export function signalSessions({ sessions, today, offDay, since, expectedGapDays, climb }: SignalInput): Session[] {
  const settled = settledSessions(sessions, today, expectedGapDays, climb).filter((s) => (since === undefined || s.date > since) && doneWork(s).length);
  const latest = settled[settled.length - 1];
  // An off day or pain in the latest session says nothing about the count, and the latest has to be in.
  if (!latest || offDay(latest) || latest.pain) return [];
  return settled.filter((s) => !offDay(s) && !s.pain).slice(-SIGNAL_SESSIONS);
}

/** What the stored sets say about the count. A signal has to hold in SIGNAL_MIN sessions, the latest included. */
export function readSignals(input: SignalInput): Signals {
  if (input.load === 'time') return NO_SIGNALS;
  const read = signalSessions(input);
  if (read.length < SIGNAL_MIN) return NO_SIGNALS;
  const holds = (test: (s: Session) => boolean) => test(read[read.length - 1]) && read.filter(test).length >= SIGNAL_MIN;
  return { lastSetDrop: holds(dropsOff), easySets: input.failureUser && holds(looksEasy) };
}

/** Where a region's week stands in its range, for set counts. */
export type RangePlace = 'short' | 'middle' | 'high';

export function rangePlace(perWeek: number, range: SetRange): RangePlace {
  if (perWeek < range.low) return 'short';
  return perWeek >= range.low + HIGH_IN_RANGE * (range.high - range.low) ? 'high' : 'middle';
}

/** Where an exercise's main regions stand together: short or high only when none of them says otherwise. */
export function mainPlace(places: RangePlace[]): RangePlace {
  if (places.includes('short') && !places.includes('high')) return 'short';
  if (places.includes('high') && !places.includes('short')) return 'high';
  return 'middle';
}

/** The set-count option a plateau calls for, from the region's place in its range. Within the bounds only. */
export function stallSetAction(place: RangePlace, sets: number): 'moreSets' | 'fewerSets' | undefined {
  if (place === 'short' && sets < MAX_WORK_SETS) return 'moreSets';
  if (place === 'high' && sets > MIN_EXERCISE_SETS) return 'fewerSets';
  return undefined;
}

export type HintCode = 'lastSetDrop' | 'easySets' | 'stallShort' | 'stallHigh';

export interface VolumeHint {
  code: HintCode;
  /** What taking the hint writes; none for a hint that only explains. */
  action?: 'moreSets' | 'fewerSets';
  /** The count now, and what the action makes it. */
  sets: number;
  to?: number;
}

/**
 * The one hint to show, or null. Fewer sets first: a stall high in the range, then a last set that adds
 * little. Then a stall with the region short. "Easy sets" only explains, and says more weight or reps,
 * never more sets.
 */
export function volumeHint(signals: Signals, stall: 'moreSets' | 'fewerSets' | undefined, sets: number): VolumeHint | null {
  const fewer = sets - 1 >= MIN_EXERCISE_SETS;
  if (stall === 'fewerSets' && fewer) return { code: 'stallHigh', action: 'fewerSets', sets, to: sets - 1 };
  if (signals.lastSetDrop && fewer) return { code: 'lastSetDrop', action: 'fewerSets', sets, to: sets - 1 };
  if (stall === 'moreSets' && sets < MAX_WORK_SETS) return { code: 'stallShort', action: 'moreSets', sets, to: sets + 1 };
  if (signals.easySets) return { code: 'easySets', sets };
  return null;
}

export type HintDismissals = Record<string, { code: HintCode; date: string }>;

const HINT_CODES: readonly string[] = ['lastSetDrop', 'easySets', 'stallShort', 'stallHigh'];
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Dismissed hints. A broken or missing value reads as none, and a broken entry is left out. */
export function readHintDismissals(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): HintDismissals {
  try {
    const raw = storage?.getItem(HINT_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: HintDismissals = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      const v = value as { code?: unknown; date?: unknown } | null;
      if (v && typeof v === 'object' && typeof v.code === 'string' && HINT_CODES.includes(v.code) && isDate(v.date)) {
        out[id] = { code: v.code as HintCode, date: v.date };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function dismissHint(exerciseId: string, code: HintCode, date: string, storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(HINT_KEY, JSON.stringify({ ...readHintDismissals(storage), [exerciseId]: { code, date } }));
  } catch {
    // Private mode or a full disk: the hint just shows again.
  }
}

/** The same hint, dismissed less than HINT_QUIET_DAYS ago. */
export function hintQuiet(dismissals: HintDismissals, exerciseId: string, code: HintCode, today: string): boolean {
  const own = dismissals[exerciseId];
  if (!own || own.code !== code) return false;
  const days = daysBetween(own.date, today);
  return days >= 0 && days < HINT_QUIET_DAYS;
}
