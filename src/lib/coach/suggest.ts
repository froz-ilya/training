import { daysBetween } from '../dates';
import type { Exercise, ExerciseSettings, Joint, Load, Muscle, SetKind } from '../types';
import type { ExerciseStatus } from './status';
import { DEFAULT_POSITION_COST, expectedLoss, median } from './position';
import {
  bodyKg,
  countedSessions,
  doneWork,
  leadSet,
  repRange,
  topSet,
  typicalGap,
  weightAtReps,
  weightStep,
  type PriorWork,
  type Session,
  type SessionSet,
} from './strength';

export interface SetPlan {
  kind: SetKind;
  weightKg: number;
  reps: number;
  seconds?: number;
  level?: number;
  failure?: boolean;
  /** Added by Focus on top of the usual sets. */
  extra?: boolean;
}

export type ReasonCode =
  | 'up'
  | 'moreReps'
  | 'moreTime'
  | 'hold'
  | 'down'
  | 'afterBreak'
  | 'afterBreakReps'
  | 'afterBreakTime'
  | 'afterBreakSame'
  /** After a break, below the range last time: lighter, at the range's low. */
  | 'afterBreakRange'
  | 'climbBack'
  | 'maintain'
  | 'noIncrease'
  | 'lighterWeek'
  | 'pain'
  | 'careful'
  | 'laterInWorkout'
  | 'earlierInWorkout'
  | 'earlierWork'
  | 'atMax'
  /** A first time, from a family sibling's latest numbers (src/lib/coach/firstTime.ts). */
  | 'sibling';

export interface Suggestion {
  weightKg: number;
  reps: number;
  seconds?: number;
  sets: SetPlan[];
  reason: ReasonCode;
  /** What the reason's text needs. */
  params: {
    weightKg: number;
    reps: number;
    seconds: number;
    target: number;
    low: number;
    high: number;
    days: number;
    load: Load;
    /** The session this builds on, when it isn't the latest one. */
    baseDate?: string;
    /** The muscle with more earlier work today, for the 'earlierWork' reason. */
    muscle?: Muscle;
    /** The muscle other exercises kept working during a break, which made the cut smaller. */
    keptMuscle?: Muscle;
    /** The numbers from before a break, for the 'climbBack' reason. */
    before?: { weightKg: number; reps: number };
    /** A long break takes one work set off the first session back. */
    fewerSets?: boolean;
    /** The joint a limitation asks to be careful with, for the 'careful' reason. */
    joint?: Joint;
    /** The machine's heaviest weight, for the 'atMax' reason. */
    maxKg?: number;
    /** The family sibling a first time starts from, for the 'sibling' reason. */
    sibling?: Exercise;
  };
}

export interface SuggestOptions {
  today: string;
  setting?: ExerciseSettings;
  status?: ExerciseStatus;
  /** The user chose a lighter week for this exercise. */
  lighterWeek?: boolean;
  /** Where the exercise sits in today's workout, from 1. */
  position?: number;
  /** Earlier work in today's planned order. */
  priorWork?: PriorWork | null;
  /** Strength lost per position later in a workout. */
  positionCost?: number;
  /** Days a rotation normally takes at the user's weekly frequency. */
  expectedGapDays?: number;
  /** The last day other exercises worked this muscle, when they kept it trained during a break. */
  keptUntil?: string;
  /** Used to compare bodyweight sets. */
  body?: number;
  /** A limitation asks for care with this joint: no more weight, and reps no higher than the range. */
  careful?: Joint;
  /** The heaviest weight the machine has: nothing is planned above it. */
  maxKg?: number;
}

interface BreakTier {
  days: number;
  /** A break also has to be this many times the exercise's usual gap. */
  gaps: number;
  /** What's kept of the last numbers. At 1 they stay, without an increase. */
  share: number;
}

/** Below this, an exercise hasn't been away for long enough to count as any kind of break. */
export const BREAK_MIN_DAYS = 10;
const SHORT_BREAK: BreakTier = { days: 14, gaps: 1.5, share: 0.95 };
/** Starting values, longest first: strength holds for a couple of weeks, then fades slowly. */
const BREAKS: BreakTier[] = [
  { days: 180, gaps: 8, share: 0.75 },
  { days: 60, gaps: 4, share: 0.85 },
  { days: 21, gaps: 2.25, share: 0.9 },
  SHORT_BREAK,
  { days: BREAK_MIN_DAYS, gaps: 1.5, share: 1 },
];
/** The part of the cut that stays when other exercises kept the muscle working: the movement is still out of practice. */
const KEPT_CUT = 0.5;
/** A cut this big or bigger takes a set off the first session back, because soreness comes from volume too. */
const FEWER_SETS_SHARE = 0.85;
/** Sessions after a break that can still be climbing back to the numbers from before it. */
const CLIMB_SESSIONS = 16;
const LIGHTER_WEEK = 0.9;
/** Warm-ups stay as last time while the top weight is within this share of last time's. */
const SIMILAR_TOP = 0.15;
/** A warm-up ramp for when the user's own pattern doesn't fit: share of top weight × reps. */
const RAMP = [
  [0.4, 12],
  [0.6, 8],
  [0.8, 4],
] as const;
const TIME_STEP_SECONDS = 5;
/** How far back a session at the same position can be the starting point. */
const RECENT_SESSIONS = 4;
/** Reps a later position takes off, at most. */
const MAX_LATER_DROP = 2;
/**
 * How much more today's order must be expected to cost than the base session's before the target
 * stops rising: twice the 1% day-to-day band, so comparable fatigue leaves the usual increases alone.
 */
const FATIGUE_HOLD = 0.02;
/** And before the target gives up a rep: about two reps' worth in a set of 10, of which it takes one. */
const FATIGUE_DROP = 0.05;
const DEFAULT_WORK_SETS = 3;
/**
 * Work sets for an exercise the user has never done, at most (setCount() in volume.ts): the first time
 * is for finding a working weight, not for volume. A starting value; 3 at most.
 */
export const FIRST_TIME_SETS = 2;
/**
 * At a machine's cap, reps climb no further than this unless the user's own range goes higher: past
 * about 20 reps a set gets long and tiring for little extra. A starting value.
 */
export const MAX_CAP_REPS = 20;
/** Sessions the usual number of work sets comes from. */
export const USUAL_SETS_SESSIONS = 6;

const breakLength = (tier: BreakTier, gap: number) => Math.max(tier.days, tier.gaps * gap);

/** What's kept of the last numbers after `days` away, or null when that's no break. */
export function breakShare(days: number, gap: number): number | null {
  return BREAKS.find((tier) => days >= breakLength(tier, gap))?.share ?? null;
}

/** The muscle's own rest counts in full; the rest of the exercise's break counts for part of its cut. */
function keptShare(share: number, restDays: number, gap: number): number {
  return Math.min(breakShare(restDays, gap) ?? 1, 1 - (1 - share) * KEPT_CUT);
}

/** The lead set from before the latest break, until a session since then has got back to its weight. */
function beforeBreak(history: Session[], counted: Session[], breakDays: number): SessionSet | null {
  const oldest = Math.max(1, history.length - CLIMB_SESSIONS);
  for (let i = history.length - 1; i >= oldest; i--) {
    const returned = history[i].date;
    if (daysBetween(history[i - 1].date, returned) < breakDays) continue;
    const earlier = counted.filter((s) => s.date < returned);
    const before = earlier.length ? leadSet(earlier[earlier.length - 1]) : null;
    const reached = before && counted.some((s) => s.date >= returned && (leadSet(s)?.weightKg ?? 0) >= before.weightKg);
    return reached ? null : before;
  }
  return null;
}

/** What the numbers from before a break are held to: the rep range and how weights convert across reps. */
export interface ClimbRange {
  low: number;
  high: number;
  load: Load;
  body: number;
  step: number;
}

/** The rep range and step suggestSets() goes by, so a climb's target reads the same everywhere. */
export function climbRange(exercise: Exercise, history: Session[], setting: ExerciseSettings | undefined, body?: number): ClimbRange {
  const kg = bodyKg(body);
  const { low, high } = repRange(exercise, setting, countedSessions(history, exercise.load, kg));
  return { low, high, load: exercise.load, body: kg, step: weightStep(exercise, history, setting) };
}

/** The lead set from before a break as the climb back aims for it: within the range when one is given. */
function climbTarget(before: SessionSet, range: ClimbRange | undefined): { weightKg: number; reps: number } {
  return range ? withinRange(before, range.low, range.high, range.load, range.body, range.step) : before;
}

/**
 * The sessions that show the exercise settled: after the latest break and the climb back from it,
 * which ends at the first session that gets back to the lead weight from before the break (at most
 * CLIMB_SESSIONS later). With `range`, that weight is held to the rep range as suggestSets()'s climb
 * is (withinRange()), so a lead below the range is reached at its in-range equivalent. None while
 * today itself comes after a break. Any break counts, the shortest included, so a break always
 * starts the reading again.
 */
export function settledSessions(history: Session[], today: string, expectedGapDays = 0, range?: ClimbRange): Session[] {
  if (!history.length) return [];
  const gap = Math.max(typicalGap(history.map((s) => s.date)), expectedGapDays);
  const length = breakLength(BREAKS[BREAKS.length - 1], gap);
  if (daysBetween(history[history.length - 1].date, today) >= length) return [];
  for (let i = history.length - 1; i >= 1; i--) {
    if (daysBetween(history[i - 1].date, history[i].date) < length) continue;
    const lead = history.slice(0, i).reverse().map(leadSet).find((set) => set !== null);
    const before = lead ? climbTarget(lead, range).weightKg : 0;
    const end = Math.min(history.length, i + CLIMB_SESSIONS);
    for (let j = i; j < end; j++) if ((leadSet(history[j])?.weightKg ?? 0) >= before) return history.slice(j);
    return history.slice(end);
  }
  return history;
}

/**
 * A break's numbers kept within the rep range, for weighted sets. Reps below the range come up to its
 * low at the weight that gives the same estimate there (weightAtReps(), rounded down to a step), so
 * the cut stays a cut; when no lighter weight can be loaded they stay as they were. Reps above the
 * range come down to its high at the same weight. Bodyweight reps with nothing added and timed work
 * are left alone: they progress past the range.
 */
function withinRange(set: SessionSet, low: number, high: number, load: Load, body: number, step: number): { weightKg: number; reps: number } {
  if (load === 'time' || set.weightKg <= 0) return { weightKg: set.weightKg, reps: set.reps };
  if (set.reps > high) return { weightKg: set.weightKg, reps: high };
  if (set.reps >= low) return { weightKg: set.weightKg, reps: set.reps };
  const weightKg = weightAtReps(set, low, load, body, step);
  return weightKg === null ? { weightKg: set.weightKg, reps: set.reps } : { weightKg, reps: low };
}

/** Reasons that ask for more than last time, which pain or a later slot then hold back. */
const asksForMore = (reason: ReasonCode) => reason === 'up' || reason === 'moreReps' || reason === 'hold' || reason === 'climbBack';

/** A plan stays at the height the set was done at, and adds nothing when it has none. */
const atLevel = (level: number | undefined) => (level === undefined ? {} : { level });

/** How many work sets this user usually does for this exercise. Sets Focus added don't count. */
export function usualWorkSets(history: Session[]): number {
  const counts = history.slice(-USUAL_SETS_SESSIONS).map((s) => doneWork(s).filter((set) => !set.extra).length).filter(Boolean);
  // A first session alone of FIRST_TIME_SETS was finding a weight: it doesn't set the count,
  // or the next time would copy it and the exercise would stay at the first time's sets.
  const done = history.filter((s) => doneWork(s).length);
  if (done.length === 1 && doneWork(done[0]).filter((set) => !set.extra).length === FIRST_TIME_SETS) return DEFAULT_WORK_SETS;
  return counts.length ? Math.max(1, Math.round(median(counts))) : DEFAULT_WORK_SETS;
}

/** Sessions to go by: the latest one at today's position, else a neighbouring one, else the latest. */
function baseSession(history: Session[], position: number | undefined): Session | undefined {
  const latest = history[history.length - 1];
  if (position === undefined) return latest;
  const recent = history.slice(-RECENT_SESSIONS).reverse();
  return recent.find((s) => s.position === position) ?? recent.find((s) => Math.abs(s.position - position) <= 1) ?? latest;
}

/** Moves from a weight the user has loaded before, so the result is always one they can load. */
function stepsFrom(anchor: number, target: number, step: number): number {
  const value = anchor + Math.round((target - anchor) / step) * step;
  return Math.max(0, Math.round(value * 1000) / 1000);
}

/**
 * About `share` of what was done. A step down when one fits; when the step is too big for that, the
 * same weight with fewer reps, so the plan really is lighter. Unchanged only at a single rep with
 * no weight to take off. `repDrop` is what later sets at that weight lose too.
 */
function eased(top: SessionSet, share: number, step: number): { weightKg: number; reps: number; repDrop: number } {
  if (share >= 1) return { weightKg: top.weightKg, reps: top.reps, repDrop: 0 };
  const weightKg = stepsFrom(top.weightKg, top.weightKg * share, step);
  if (weightKg < top.weightKg) return { weightKg, reps: top.reps, repDrop: 0 };
  const repDrop = Math.max(1, Math.round(top.reps * (1 - share)));
  const reps = Math.min(top.reps, Math.max(1, Math.ceil(top.reps) - repDrop));
  return { weightKg: top.weightKg, reps, repDrop: reps < top.reps ? repDrop : 0 };
}

/** About `share` of a duration, at least one time step shorter; unchanged when that leaves nothing. */
function easedSeconds(seconds: number, share: number): number {
  if (share >= 1) return seconds;
  const target = Math.min(stepsFrom(seconds, seconds * share, TIME_STEP_SECONDS), seconds - TIME_STEP_SECONDS);
  return target > 0 ? target : seconds;
}

/** What a planned set keeps from the same set last time. */
function carried(set: SessionSet): Pick<SetPlan, 'level' | 'failure'> {
  return { ...atLevel(set.level), ...(set.failure ? { failure: true } : {}) };
}

function warmUps(last: Session, top: number, lastTop: number, step: number, compound: boolean, level: number | undefined): SetPlan[] {
  const own = last.sets.filter((s) => s.kind === 'warmup');
  if (own.length && lastTop > 0 && Math.abs(top - lastTop) / lastTop <= SIMILAR_TOP) {
    return own.map((s) => ({ kind: 'warmup', weightKg: s.weightKg, reps: s.reps, ...atLevel(level) }));
  }
  if (!own.length && !compound) return [];
  const ramp: SetPlan[] = [];
  for (const [share, reps] of RAMP) {
    const weightKg = stepsFrom(top, top * share, step);
    if (weightKg > 0 && !ramp.some((s) => s.weightKg === weightKg)) ramp.push({ kind: 'warmup', weightKg, reps, ...atLevel(level) });
  }
  return ramp;
}

/**
 * The usual work sets. Each one expects what the same set did last time, so sets to failure keep
 * falling from one to the next. Only the lead set carries the target; a lighter back-off set keeps
 * its share of the weight, and a set at full weight never expects more than the lead.
 */
function workPlan(
  last: Session,
  lead: SessionSet,
  weightKg: number,
  reps: number,
  step: number,
  repDrop: number,
  count: number,
  repGain = 0,
): SetPlan[] {
  // Focus's extras go by its own plan, so the usual sets are planned from the usual ones.
  const sets = doneWork(last).filter((set) => !set.extra || set === lead);
  const needed = Math.max(count, sets.indexOf(lead) + 1);
  let usedLead = false;
  return Array.from({ length: needed }, (_, i): SetPlan => {
    const set = sets[Math.min(i, sets.length - 1)];
    if (!usedLead && set === lead) {
      usedLead = true;
      return { kind: 'work', weightKg, reps, ...carried(set) };
    }
    const share = lead.weightKg > 0 ? set.weightKg / lead.weightKg : 1;
    const expected = Math.max(1, set.reps - repDrop);
    // Reps brought up into the range after a break lift the sets at the lead's weight alike.
    if (share >= 1) return { kind: 'work', weightKg, reps: Math.min(expected + repGain, reps), ...carried(set) };
    return { kind: 'work', weightKg: stepsFrom(weightKg, weightKg * share, step), reps: expected, ...carried(set) };
  });
}

function timedSuggestion(last: Session, top: SessionSet, reason: ReasonCode, params: Suggestion['params']): Suggestion {
  const seconds = params.target;
  const shorter = seconds < (top.seconds ?? 0);
  const done = doneWork(last).filter((set) => !set.extra || set === top);
  const dropped = params.fewerSets ? [...done].reverse().find((set) => set !== top) : undefined;
  const sets = done.filter((set) => set !== dropped).map((set) => ({
    kind: 'work' as const,
    weightKg: set.weightKg,
    reps: 0,
    seconds: set === top || (shorter && (set.seconds ?? 0) > seconds) ? seconds : set.seconds,
    ...carried(set),
  }));
  return { weightKg: top.weightKg, reps: 0, seconds, sets, reason, params: { ...params, fewerSets: !!dropped } };
}

/**
 * What to do today, from the sessions since the latest baseline. Null with no history: there's
 * nothing to go on, and a guessed weight for someone's first session wouldn't be safe.
 */
export function suggestSets(exercise: Exercise, history: Session[], options: SuggestOptions): Suggestion | null {
  const { today, setting, status, lighterWeek, position, priorWork, positionCost = DEFAULT_POSITION_COST, expectedGapDays = 0, keptUntil, body, careful, maxKg } = options;
  // An off day says nothing about the next session, so it's never the starting point.
  const counted = countedSessions(history, exercise.load, bodyKg(body));
  const last = baseSession(counted, position);
  // Increases go by the lead set; a later set's low reps are just what failure looks like.
  const top = last && (exercise.load === 'time' ? topSet(last) : leadSet(last));
  if (!last || !top) return null;

  const { low, high } = repRange(exercise, setting, counted);
  const latest = history[history.length - 1];
  const days = daysBetween(latest.date, today);
  /** Positive when today's slot is later in the workout than the session this builds on. */
  const slots = position === undefined ? 0 : position - last.position;
  /** What today's order is expected to cost beyond the session this builds on, rounded so limits hold exactly. */
  const extraLoss =
    position === undefined || !priorWork
      ? 0
      : Math.round((expectedLoss(position, positionCost, priorWork.sets) - expectedLoss(last.position, positionCost, last.priorWork?.sets)) * 1000) / 1000;
  const moreWork = extraLoss >= FATIGUE_HOLD;
  const step = weightStep(exercise, history, setting);
  const lastSeconds = top.seconds ?? 0;
  const baseDate = last === latest ? undefined : last.date;
  const gap = Math.max(typicalGap(history.map((s) => s.date)), expectedGapDays);
  const ownShare = breakShare(days, gap);
  const share = ownShare !== null && keptUntil ? keptShare(ownShare, daysBetween(keptUntil, today), gap) : ownShare;
  const keptMuscle = share !== null && ownShare !== null && share > ownShare ? exercise.muscle : undefined;
  const fewerSets = !lighterWeek && share !== null && share <= FEWER_SETS_SHARE;
  const base = { weightKg: top.weightKg, reps: top.reps, seconds: lastSeconds, target: top.reps, low, high, days, load: exercise.load, baseDate };
  const params = share === null || lighterWeek ? base : { ...base, keptMuscle };

  if (exercise.load === 'time') {
    if (lighterWeek) return timedSuggestion(last, top, 'lighterWeek', { ...params, target: easedSeconds(lastSeconds, LIGHTER_WEEK) });
    if (share !== null) {
      const target = easedSeconds(lastSeconds, share);
      return timedSuggestion(last, top, target < lastSeconds ? 'afterBreakTime' : 'afterBreakSame', { ...params, target, fewerSets });
    }
    const hold = setting?.goal === 'maintain';
    if (hold || latest.pain || careful || slots > 0) {
      const reason = hold ? 'maintain' : latest.pain ? 'pain' : careful ? 'careful' : 'laterInWorkout';
      return timedSuggestion(last, top, reason, { ...params, target: lastSeconds, ...(reason === 'careful' && { joint: careful }) });
    }
    if (moreWork) return timedSuggestion(last, top, 'earlierWork', { ...params, target: lastSeconds, muscle: priorWork?.muscle });
    return timedSuggestion(last, top, 'moreTime', { ...params, target: lastSeconds + TIME_STEP_SECONDS });
  }

  const noIncrease = status?.state === 'stalled' || status?.state === 'dropping';
  const before = beforeBreak(history, counted, breakLength(SHORT_BREAK, gap));
  let weightKg = top.weightKg;
  let reps = top.reps;
  let repDrop = 0;
  /** Reps a break brought up into the range, which the other sets at the lead's weight gain too. */
  let repGain = 0;
  let reason: ReasonCode;
  /** The numbers from before the break, kept within the range: what the climb back aims for. */
  const climbTo = before && climbTarget(before, { low, high, load: exercise.load, body: bodyKg(body), step });

  if (lighterWeek) {
    ({ weightKg, reps, repDrop } = eased(top, LIGHTER_WEEK, step));
    reason = 'lighterWeek';
  } else if (share !== null) {
    ({ weightKg, reps, repDrop } = eased(top, share, step));
    // The cut numbers, kept within the range: below it, lighter still at the range's low.
    const ranged = withinRange({ ...top, weightKg, reps }, low, high, exercise.load, bodyKg(body), step);
    if (ranged.reps > reps) repGain = ranged.reps - reps;
    else repDrop = Math.max(repDrop, Math.ceil(reps - ranged.reps));
    ({ weightKg, reps } = ranged);
    reason = repGain > 0 ? 'afterBreakRange' : weightKg < top.weightKg ? 'afterBreak' : reps < top.reps ? 'afterBreakReps' : 'afterBreakSame';
  } else if (climbTo && top.weightKg < climbTo.weightKg && top.reps >= climbTo.reps) {
    // Lost strength comes back faster than it was built: straight back up, a step a session, at the
    // old reps, or at the range's low at the same effort when the old reps were below it.
    weightKg = Math.min(top.weightKg + step, climbTo.weightKg);
    reps = climbTo.reps;
    reason = 'climbBack';
  } else if (setting?.goal === 'maintain') {
    reason = 'maintain';
  } else if (top.reps >= high) {
    if (top.weightKg <= 0) {
      reps = Math.floor(top.reps) + 1;
      reason = 'moreReps';
    } else if (noIncrease) {
      reason = 'noIncrease';
    } else {
      weightKg = top.weightKg + step;
      reps = low;
      reason = 'up';
    }
  } else if (top.reps < low) {
    const before = counted[counted.indexOf(last) - 1];
    const beforeTop = before && leadSet(before);
    const twice = !!beforeTop && beforeTop.reps < low && beforeTop.weightKg >= top.weightKg;
    if (twice && top.weightKg > 0) {
      weightKg = stepsFrom(top.weightKg, top.weightKg - step, step);
      reason = 'down';
    } else {
      reps = low;
      reason = 'hold';
    }
  } else if (noIncrease) {
    reason = 'noIncrease';
  } else {
    reps = Math.floor(top.reps) + 1;
    reason = 'moreReps';
  }

  // Pain last time: the same numbers at most, whatever the rules above would add.
  if (latest.pain && (asksForMore(reason) || reason === 'noIncrease')) {
    weightKg = top.weightKg;
    reps = top.reps;
    reason = 'pain';
  }

  // A later slot explains fewer reps, and a good session from an earlier slot is no reason to push.
  if (slots > 0 && asksForMore(reason)) {
    repDrop = Math.min(slots, MAX_LATER_DROP);
    weightKg = top.weightKg;
    reps = Math.max(1, top.reps - repDrop);
    reason = 'laterInWorkout';
  } else if (moreWork && asksForMore(reason)) {
    // Never on top of the later slot above, and never a lighter weight: the same numbers, at most a rep fewer.
    repDrop = extraLoss >= FATIGUE_DROP ? 1 : 0;
    weightKg = top.weightKg;
    reps = Math.max(1, top.reps - repDrop);
    reason = 'earlierWork';
  } else if (slots < 0 && extraLoss <= 0 && (reason === 'up' || reason === 'moreReps')) {
    reason = 'earlierInWorkout';
  }

  // A careful joint: never more weight. Reps may still climb to the top of the range, never past it,
  // and never below what was done. A later slot or more earlier work already asks for no more.
  if (careful && (asksForMore(reason) || reason === 'earlierInWorkout')) {
    weightKg = top.weightKg;
    reps = Math.max(top.reps, Math.min(Math.floor(top.reps) + 1, high));
    repDrop = 0;
    reason = 'careful';
  }

  // A machine's cap: never more weight than it has. Where the rules asked for more, the same weight
  // with a rep more, up to the top of the range, and never past MAX_CAP_REPS unless the user set it.
  let cap: { maxKg?: number } = {};
  if (maxKg !== undefined && maxKg > 0) {
    const topReps = setting?.repHigh !== undefined ? high : Math.min(high, MAX_CAP_REPS);
    if (weightKg > maxKg) {
      if (asksForMore(reason) && maxKg <= top.weightKg) {
        reps = Math.max(1, Math.min(Math.floor(top.reps) + 1, Math.max(topReps, Math.floor(top.reps))));
        repDrop = 0;
        reason = 'atMax';
        cap = { maxKg };
      }
      weightKg = maxKg;
    } else if (weightKg === maxKg && reps > topReps && reps > top.reps) {
      reps = Math.max(Math.floor(top.reps), topReps);
    }
  }

  // The user's own count wins over habit.
  const usual = setting?.workSets ?? usualWorkSets(history);
  const work = workPlan(last, top, weightKg, reps, step, repDrop, fewerSets ? Math.max(1, usual - 1) : usual, repGain);
  const warm = warmUps(last, weightKg, top.weightKg, step, exercise.compound, top.level);
  const muscle = reason === 'earlierWork' ? { muscle: priorWork?.muscle } : {};
  const climbing = reason === 'climbBack' && climbTo ? { before: { weightKg: climbTo.weightKg, reps: climbTo.reps } } : {};
  const joint = reason === 'careful' ? { joint: careful } : {};
  return { weightKg, reps, sets: [...warm, ...work], reason, params: { ...params, target: reps, ...muscle, ...climbing, ...joint, ...cap, fewerSets: work.length < usual } };
}
