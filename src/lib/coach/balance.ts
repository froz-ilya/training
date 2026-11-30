import { BODY_REGIONS, regionsOf, weightOf, type RegionWeight } from '../catalog/regions';
import { daysBetween } from '../dates';
import type { BodyRegion, Equipment, Exercise, RegionGoal } from '../types';

/**
 * How much each part of the body gets trained, held against a general range. It says what the
 * training looks like, not how the muscles look or how strong they are. Worked out from history each
 * time and never stored, so the ranges can change with no migration.
 */

/** Weeks the average covers, counted back from today. */
const RECENT_WEEKS = 4;
/** With fewer weeks that have a workout, one heavy or light session would set the whole picture. */
const MIN_WEEKS = 2;
const DAYS_IN_WEEK = 7;

export interface SetRange {
  low: number;
  high: number;
}

/**
 * Hard sets a week. Starting values, from the ranges usually given for building muscle: `low` is about
 * where that work starts to be enough, so a modest plan of three workouts a week can reach it, and
 * `high` is about where more stops being of much use. Regions that get plenty from other exercises
 * need less of their own. These are a general guide that suits any user: a goal moves them.
 */
const RANGES: Record<BodyRegion, SetRange> = {
  chest: { low: 8, high: 20 },
  frontDelts: { low: 2, high: 12 },
  sideDelts: { low: 6, high: 20 },
  rearDelts: { low: 4, high: 16 },
  upperBack: { low: 4, high: 16 },
  lats: { low: 8, high: 20 },
  lowerBack: { low: 2, high: 10 },
  biceps: { low: 6, high: 20 },
  triceps: { low: 6, high: 18 },
  forearms: { low: 2, high: 12 },
  abs: { low: 4, high: 16 },
  glutes: { low: 4, high: 16 },
  quads: { low: 8, high: 20 },
  hamstrings: { low: 6, high: 16 },
  calves: { low: 4, high: 16 },
};

/** A focus region asks for more and has more room above it, so extra work on purpose reads as normal. */
const FOCUS_SCALE = 1.5;
/** Holding a muscle takes far less than building it. */
const MAINTAIN_LOW_SCALE = 1 / 3;
const MAINTAIN_HIGH_SCALE = 1 / 2;

/** A region on goal 'rare' keeps the usual range for a session's sets, but no week holds it to it. */
export function regionRange(region: BodyRegion, goal?: RegionGoal): SetRange {
  const { low, high } = RANGES[region];
  if (goal === 'focus') return { low: Math.round(low * FOCUS_SCALE), high: Math.round(high * FOCUS_SCALE) };
  if (goal === 'maintain') return { low: Math.ceil(low * MAINTAIN_LOW_SCALE), high: Math.ceil(high * MAINTAIN_HIGH_SCALE) };
  return { low, high };
}

/** One exercise's part in a region over the recent weeks. */
export interface RegionShare {
  exercise: Exercise;
  /** Work sets, as logged. */
  sets: number;
  /** What each set counts for in the region: 1 when the exercise is for it, less when it only helps. */
  weight: RegionWeight;
}

export interface RegionLoad {
  region: BodyRegion;
  /** Work sets in a week with workouts, whole so it never disagrees with the number shown. */
  perWeek: number;
  /** Biggest part first. */
  shares: RegionShare[];
  /** What else is mainly for this region, varied from the start: none of it is in `shares`. */
  others: Exercise[];
  /** A limitation leaves nothing to train it for now. */
  paused?: boolean;
}

export interface BodyLoad {
  /** Recent weeks with a workout; the weeks without one don't lower the average. */
  weeks: number;
  regions: RegionLoad[];
}

const shareWeight = (share: RegionShare) => share.sets * share.weight;

/**
 * One of each equipment, then a second of each, and so on: the catalogue keeps similar exercises side
 * by side. Within each equipment, what's mainly for fewer muscles comes first, so it's the most direct.
 */
function mixEquipment(list: Exercise[]): Exercise[] {
  const direct = [...list].sort((a, b) => regionsOf(a).main.length - regionsOf(b).main.length);
  const seen = new Map<Equipment, number>();
  const turns = new Map<Exercise, number>();
  for (const exercise of direct) {
    const turn = seen.get(exercise.equipment) ?? 0;
    seen.set(exercise.equipment, turn + 1);
    turns.set(exercise, turn);
  }
  return direct.sort((a, b) => turns.get(a)! - turns.get(b)!);
}

/** Sets the regions got per week. Weeks run back from today, so the latest week is always a whole one. */
export function bodyLoad(work: { date: string; exerciseId: string }[], workoutDates: string[], exercises: Map<string, Exercise>, today: string): BodyLoad {
  const weekOf = (date: string) => Math.floor(daysBetween(date, today) / DAYS_IN_WEEK);
  const isRecent = (date: string) => daysBetween(date, today) >= 0 && weekOf(date) < RECENT_WEEKS;
  const weeks = new Set(workoutDates.filter(isRecent).map(weekOf)).size;
  const shares = new Map<BodyRegion, Map<string, RegionShare>>(BODY_REGIONS.map((region) => [region, new Map()]));
  for (const { date, exerciseId } of work) {
    const exercise = exercises.get(exerciseId);
    if (!exercise || !isRecent(date)) continue;
    const { weights } = regionsOf(exercise);
    for (const [region, weight] of Object.entries(weights) as [BodyRegion, RegionWeight][]) {
      const own = shares.get(region)!;
      const share = own.get(exerciseId) ?? { exercise, sets: 0, weight };
      share.sets++;
      own.set(exerciseId, share);
    }
  }
  return {
    weeks,
    regions: BODY_REGIONS.map((region) => {
      const list = [...shares.get(region)!.values()].sort((a, b) => shareWeight(b) - shareWeight(a));
      const total = list.reduce((sum, share) => sum + shareWeight(share), 0);
      const others = [...exercises.values()].filter((e) => regionsOf(e).main.includes(region) && !shares.get(region)!.has(e.id));
      return { region, perWeek: weeks ? Math.round(total / weeks) : 0, shares: list, others: mixEquipment(others) };
    }),
  };
}

/**
 * The last day other exercises worked what `target` trains, when they did enough since `from` to keep
 * it trained: what the range calls holding a muscle, per week of that time. A set counts at its
 * exercise's weight for the region, as it does on the map.
 */
export function keptTrainingUntil(
  target: Pick<Exercise, 'id' | 'muscle' | 'helpers'>,
  work: { date: string; exerciseId: string }[],
  from: string,
  today: string,
  exercises: Map<string, Exercise>,
): string | undefined {
  const { main } = regionsOf(target);
  const days = daysBetween(from, today);
  if (!main.length || days <= 0) return undefined;
  let sets = 0;
  let latest: string | undefined;
  for (const { date, exerciseId } of work) {
    const exercise = exercises.get(exerciseId);
    if (!exercise || exerciseId === target.id || date <= from || date > today) continue;
    const regions = regionsOf(exercise);
    const weight = Math.max(0, ...main.map((region) => weightOf(regions, region)));
    if (!weight) continue;
    sets += weight;
    if (!latest || date > latest) latest = date;
  }
  const needed = Math.max(...main.map((region) => regionRange(region, 'maintain').low));
  return (sets * DAYS_IN_WEEK) / days >= needed ? latest : undefined;
}

export function hasEnoughHistory(load: BodyLoad): boolean {
  return load.weeks >= MIN_WEEKS;
}

/** `rare`: trained now and then on purpose, so never held against a weekly range. */
export type RegionStatus = 'less' | 'normal' | 'more' | 'rare' | 'ignored' | 'paused';

/**
 * Where a region stands against its range. One a limitation leaves nothing to train (`paused`, from
 * limits.ts) reads as paused, never short, whatever its goal says.
 */
export function regionStatus({ region, perWeek, paused }: Pick<RegionLoad, 'region' | 'perWeek' | 'paused'>, goal?: RegionGoal): RegionStatus {
  if (paused) return 'paused';
  if (goal === 'ignore') return 'ignored';
  if (goal === 'rare') return 'rare';
  const { low, high } = regionRange(region, goal);
  if (perWeek < low) return 'less';
  return perWeek > high ? 'more' : 'normal';
}
