import { difficultyOf } from '../catalog/difficulty';
import { ANY_DAY_REGIONS, CHAINS } from '../catalog/groups';
import { stressOn } from '../catalog/joints';
import { BODY_REGIONS, regionsOf, weightOf } from '../catalog/regions';
import { daysBetween } from '../dates';
import type { BodyRegion, Exercise } from '../types';
import type { RotationWorkout } from './next';

/**
 * Which muscles share a day. Muscles that work together, in pressing or in pulling, are trained on the
 * same day or at least PAIR_REST_DAYS apart, so a muscle isn't worked hard as a helper one day and as
 * the main target the next. Muscles that don't overlap can share any day: legs and shoulders is a good
 * pairing. Everything here is read from what was done; nothing is stored.
 *
 * In History mode these are only reasons on the next-workout card: the rotation keeps its type, its
 * exercises and the user's order. The planner (Plan mode) calls the same functions to place and order.
 */

/** 48 hours, counted by local date as REST_DAYS and lastMainWork() in focus.ts do: workouts store no time. */
export const PAIR_REST_DAYS = 2;
/** Weighted work sets that make a region worked, helpers included: 6 sets of rows at 0.5 for biceps. */
export const HEAVY_HELPER_SETS = 3;
/** Lifts a day with `lowerBack: 'high'` stress, so deadlift, bent rows and back squats aren't stacked. */
export const MAX_SPINE_LIFTS = 1;

/** The regions rule 1 watches: the push and pull chains, less what can join any day. */
export const PAIRED_REGIONS: readonly BodyRegion[] = [...CHAINS.push, ...CHAINS.pull].filter((region) => !ANY_DAY_REGIONS.includes(region));

/** Most exercises a reason names from the earlier day, so its line stays short on a phone. */
const MAX_FROM = 2;

type Known = Pick<Exercise, 'id' | 'muscle' | 'helpers' | 'compound' | 'equipment'>;

/** A region's work over the days before today that are under PAIR_REST_DAYS ago. */
export interface ChainLoad {
  /** Work sets, each at the exercise's weight for the region. */
  sets: number;
  /** Days ago of the latest of that work. */
  days: number;
  /** The exercises it came from, the most first. */
  from: string[];
}

/**
 * Per region, the weighted work sets of the days before today that are under PAIR_REST_DAYS ago, main
 * and helper alike. Today's own work doesn't count against itself, so a back and biceps day stays one day.
 */
export function chainLoad(workouts: readonly RotationWorkout[], exercises: ReadonlyMap<string, Known>, today: string): Map<BodyRegion, ChainLoad> {
  const sets = new Map<BodyRegion, number>();
  const days = new Map<BodyRegion, number>();
  const from = new Map<BodyRegion, Map<string, number>>();
  for (const workout of workouts) {
    const ago = daysBetween(workout.date, today);
    if (ago <= 0 || ago >= PAIR_REST_DAYS) continue;
    for (const [id, count] of Object.entries(workout.workSets)) {
      const exercise = exercises.get(id);
      if (!exercise || !(count > 0)) continue;
      const work = regionsOf(exercise);
      for (const region of BODY_REGIONS) {
        const weight = weightOf(work, region);
        if (!weight) continue;
        sets.set(region, (sets.get(region) ?? 0) + count * weight);
        days.set(region, Math.min(days.get(region) ?? ago, ago));
        const byId = from.get(region) ?? new Map<string, number>();
        byId.set(id, (byId.get(id) ?? 0) + count * weight);
        from.set(region, byId);
      }
    }
  }
  return new Map(
    [...sets].map(([region, total]) => [
      region,
      { sets: total, days: days.get(region)!, from: [...from.get(region)!].sort((a, b) => b[1] - a[1]).map(([id]) => id) },
    ]),
  );
}

/** The paired regions worked hard (HEAVY_HELPER_SETS) under PAIR_REST_DAYS ago, as chainLoad() reads them. */
export function recoveringRegions(load: ReadonlyMap<BodyRegion, ChainLoad>): Map<BodyRegion, ChainLoad> {
  return new Map([...load].filter(([region, { sets }]) => PAIRED_REGIONS.includes(region) && sets >= HEAVY_HELPER_SETS));
}

/** A lift that loads the lower back hard: deadlift, bent rows, a back squat. */
export function isSpineLift(exercise: Known): boolean {
  return stressOn(exercise, 'lowerBack') === 'high' && weightOf(regionsOf(exercise), 'lowerBack') > 0;
}

const LEG_REGIONS: readonly BodyRegion[] = ['quads', 'glutes', 'hamstrings'];

/** A hard squat or deadlift: after one, there's less left in the tank. */
export function isHeavyLegLift(exercise: Known): boolean {
  const { main } = regionsOf(exercise);
  const loads = stressOn(exercise, 'knee') === 'high' || stressOn(exercise, 'lowerBack') === 'high';
  return exercise.compound && difficultyOf(exercise) === 'hard' && loads && main.some((region) => LEG_REGIONS.includes(region));
}

/** A hard standing press overhead, such as the barbell overhead press. */
export function isHardOverheadPress(exercise: Known): boolean {
  return exercise.muscle === 'shoulders' && exercise.compound && difficultyOf(exercise) === 'hard';
}

/** An isolation exercise for a region that `compound` uses as a real helper (0.5): triceps and the bench press. */
function helps(isolation: Known, compound: Known): boolean {
  if (isolation.compound || !compound.compound) return false;
  const work = regionsOf(compound);
  return regionsOf(isolation).main.some((region) => weightOf(work, region) === 0.5);
}

/** Why a day's pairing or order may cost something. Ids are exercises. */
export type PairingReason =
  /** `region` worked hard `days` ago in `from`; today's `exerciseIds` are mainly for it. */
  | { kind: 'recovering'; region: BodyRegion; days: number; from: string[]; exerciseIds: string[] }
  /** The lower back worked hard `days` ago in `from`, and today's `exerciseIds` load it hard again. */
  | { kind: 'spineAfter'; days: number; from: string[]; exerciseIds: string[] }
  /** More than MAX_SPINE_LIFTS lifts loading the lower back hard on one day. */
  | { kind: 'spineStack'; exerciseIds: string[] }
  /** `exerciseId` isolates a region before `before`, a compound it helps: the compound may come out weaker. */
  | { kind: 'isolationFirst'; exerciseId: string; before: string }
  /** A hard overhead press straight after a hard squat or deadlift. */
  | { kind: 'pressAfterSquat'; exerciseId: string; after: string };

/** What the order of a day's exercises may cost (rules 2 to 4, within one day). */
export function dayIssues(exerciseIds: readonly string[], exercises: ReadonlyMap<string, Known>): PairingReason[] {
  const list = exerciseIds.flatMap((id) => {
    const exercise = exercises.get(id);
    return exercise ? [exercise] : [];
  });
  const reasons: PairingReason[] = [];
  const spine = list.filter(isSpineLift);
  if (spine.length > MAX_SPINE_LIFTS) reasons.push({ kind: 'spineStack', exerciseIds: spine.map((e) => e.id) });
  list.forEach((exercise, at) => {
    const before = list.slice(at + 1).find((later) => helps(exercise, later));
    if (before) reasons.push({ kind: 'isolationFirst', exerciseId: exercise.id, before: before.id });
    const previous = list[at - 1];
    if (previous && isHardOverheadPress(exercise) && isHeavyLegLift(previous)) reasons.push({ kind: 'pressAfterSquat', exerciseId: exercise.id, after: previous.id });
  });
  return reasons;
}

/**
 * Why today's exercises may come out weaker, read from the days before. One reason a region, in
 * PAIRED_REGIONS order, and none for exercises an earlier reason already names. Then the lower back:
 * a lift loading it hard under PAIR_REST_DAYS after another, which also keeps such lifts off the day
 * before legs. Then the order within today (dayIssues()). Empty when nothing applies.
 */
export function pairingReasons(
  workouts: readonly RotationWorkout[],
  exercises: ReadonlyMap<string, Known>,
  today: string,
  exerciseIds: readonly string[],
): PairingReason[] {
  const load = chainLoad(workouts, exercises, today);
  const named = new Set<string>();
  const reasons: PairingReason[] = [];
  const recovering = recoveringRegions(load);
  for (const region of PAIRED_REGIONS) {
    const worked = recovering.get(region);
    if (!worked) continue;
    const { days, from } = worked;
    const ids = exerciseIds.filter((id) => {
      const exercise = exercises.get(id);
      return exercise && !named.has(id) && regionsOf(exercise).main.includes(region);
    });
    if (!ids.length) continue;
    ids.forEach((id) => named.add(id));
    reasons.push({ kind: 'recovering', region, days, from: from.slice(0, MAX_FROM), exerciseIds: ids });
  }
  const spineToday = exerciseIds.filter((id) => {
    const exercise = exercises.get(id);
    return exercise && isSpineLift(exercise);
  });
  const spineBefore = spineLoad(workouts, exercises, today);
  if (spineToday.length && spineBefore) reasons.push({ kind: 'spineAfter', ...spineBefore, exerciseIds: spineToday });
  return [...reasons, ...dayIssues(exerciseIds, exercises)];
}

/** The latest lifts loading the lower back hard under PAIR_REST_DAYS before today, if any. */
export function spineLoad(workouts: readonly RotationWorkout[], exercises: ReadonlyMap<string, Known>, today: string): { days: number; from: string[] } | null {
  let found: { days: number; from: string[] } | null = null;
  for (const workout of workouts) {
    const ago = daysBetween(workout.date, today);
    if (ago <= 0 || ago >= PAIR_REST_DAYS) continue;
    const ids = Object.entries(workout.workSets).flatMap(([id, sets]) => {
      const exercise = exercises.get(id);
      return exercise && sets > 0 && isSpineLift(exercise) ? [id] : [];
    });
    if (ids.length && (!found || ago <= found.days)) found = { days: ago, from: ids.slice(0, MAX_FROM) };
  }
  return found;
}

/**
 * For the planner: today's exercises in an order that keeps rule 4, changing as little as it can. An
 * isolation exercise goes after every compound that day that it helps, triceps after the bench press;
 * otherwise the order stays. A hard overhead press straight after a hard squat or deadlift gets
 * something between them: the next exercise after it that doesn't isolate what it uses, or else the one
 * before the squat. Which lifts go first and which sibling to use is the planner's choice.
 */
export function orderForDay(exerciseIds: readonly string[], exercises: ReadonlyMap<string, Known>): string[] {
  const after = (id: string) => {
    const exercise = exercises.get(id);
    if (!exercise) return [];
    return exerciseIds.filter((other) => other !== id && exercises.has(other) && helps(exercise, exercises.get(other)!));
  };
  const left = [...exerciseIds];
  const order: string[] = [];
  while (left.length) {
    // The first exercise whose compounds are all placed. They can't wait on each other: a compound never waits.
    const at = left.findIndex((id) => after(id).every((other) => order.includes(other) || !left.includes(other)));
    order.push(...left.splice(at < 0 ? 0 : at, 1));
  }
  for (let at = 1; at < order.length; at++) {
    const press = exercises.get(order[at]);
    const squat = exercises.get(order[at - 1]);
    if (!press || !squat || !isHardOverheadPress(press) || !isHeavyLegLift(squat)) continue;
    // Something after the press that doesn't isolate what it uses goes between them, or else what came before the squat.
    const later = order.findIndex((id, i) => i > at && !(exercises.has(id) && helps(exercises.get(id)!, press)));
    if (later > 0) order.splice(at, 0, ...order.splice(later, 1));
    else if (at >= 2) order.splice(at - 1, 0, ...order.splice(at - 2, 1));
  }
  return order;
}
