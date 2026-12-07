import { difficultyOf, difficultyPoints, type Difficulty } from '../catalog/difficulty';
import { siblings } from '../catalog/families';
import { ANY_DAY_REGIONS, CHAINS, groupOf, ROTATION_GROUPS, type MuscleGroup } from '../catalog/groups';
import { BODY_REGIONS, MUSCLE_OF, regionsOf, weightOf } from '../catalog/regions';
import { SINGLE_LIMB } from '../catalog/singleLimb';
import type { BodyRegion, Exercise, ExerciseSettings, Joint, PlanEdit, PlanLock, PlanSplit } from '../types';
import { regionRange } from './balance';
import { daysBetween, fromISODate, toISODate } from '../dates';
import { minutesPerSet, type RegionGoals, type RegionSets } from './focus';
import type { GymGear } from './gym';
import { notPlanned, type LimitState } from './limits';
import { LIGHT_DAY_SHARE, MIN_LIGHT_EXERCISES, nextVariant, rotationKeys, typeGroups, workoutPoints, type RotationWorkout } from './next';
import { HEAVY_HELPER_SETS, isSpineLift, MAX_SPINE_LIFTS, orderForDay, PAIRED_REGIONS } from './pairing';
import { MAX_WORK_SETS } from './plateau';
import { median } from './position';
import type { Session } from './strength';
import { weekStart } from './summary';
import { derivedSets, firstTimeSets, MIN_EXERCISE_SETS, rangePlace, SESSION_REGION_SETS, setCount, type SetSource } from './volume';

/**
 * The planner (docs/plan-week.md, phase 5): a week of workouts built from the user's goals, the time
 * they have and what they can do, in pure functions. Nothing here is stored: the same inputs always
 * give the same week, so changing a rule needs no migration. It reuses the rules the rest of the coach
 * goes by (ranges, set counts, pairing, limitations, the gym) rather than having its own.
 *
 * It never changes a goal, a day count or the longest workout by itself: when the goals don't fit, it
 * says what's short and what would help, and the user picks.
 */

/** At most this many workouts a week: one day is always a rest day. Same as PLAN_MAX_DAYS. */
export const MAX_SLOTS = 6;
/** Exercises in one workout, at most. */
export const MAX_SLOT_EXERCISES = 6;
/** A workout may be this many difficulty points harder than the user's usual one, as with Focus. */
export const POINTS_ROOM = 1;
/**
 * Regions of small muscles (`SMALL` in budget.ts, with the side and rear delts that join any day): light
 * isolation work for them costs a workout little, so it never counts towards the points cap.
 */
export const SMALL_REGIONS: readonly BodyRegion[] = ['sideDelts', 'rearDelts', 'biceps', 'triceps', 'forearms', 'abs', 'calves'];

/** Light isolation work mainly for small muscles (SMALL_REGIONS): limited by time and the exercise count only. */
export function smallIsolation(exercise: Exercise): boolean {
  const { main } = regionsOf(exercise);
  return !exercise.compound && difficultyOf(exercise) === 'light' && main.length > 0 && main.every((region) => SMALL_REGIONS.includes(region));
}

/** The points an exercise counts towards the cap: none for small-muscle isolation (`smallIsolation()`). */
export const cappedPoints = (exercise: Exercise) => (smallIsolation(exercise) ? 0 : difficultyPoints(exercise));

/** A slot's points that count towards the cap. */
export function slotCappedPoints(items: readonly Pick<PlanItem, 'exerciseId'>[], exercises: ReadonlyMap<string, Exercise>): number {
  return items.reduce((sum, item) => {
    const exercise = exercises.get(item.exerciseId);
    return sum + (exercise ? cappedPoints(exercise) : 0);
  }, 0);
}

/**
 * Days without work for a region on goal 'rare' before the plan brings in one exercise for it, and
 * then only into a slot with time to spare: until then it waits, and it's never counted short.
 */
export const RARE_DAYS = 35;
/**
 * The fixed splits worth trying for a slot count, the usual one (`splitFor()`) first. With 3 slots a
 * `split` other than 'auto' is the only one.
 */
export function fixedSplits(slots: number, split: PlanSplit, workouts: RotationWorkout[] = [], exercises: ReadonlyMap<string, Exercise> = new Map()): FixedKind[][] {
  const n = Math.max(1, Math.min(MAX_SLOTS, Math.round(slots)));
  const usual = splitFor(n, split, workouts, exercises);
  if (n === 3 && split !== 'auto') return [usual];
  const more: Record<number, FixedKind[][]> = {
    1: [],
    2: [['upper', 'lower']],
    3: [['full', 'full', 'full'], ['push', 'pull', 'legs'], ['upper', 'lower', 'full']],
    4: [['push', 'pull', 'legs', 'full']],
    5: [['push', 'pull', 'legs', 'upper', 'lower']],
    6: [['upper', 'lower', 'upper', 'lower', 'upper', 'lower']],
  };
  // From WRAP_SLOTS days, none that would lead on a chain two days running across the week's end.
  const all = [usual, ...more[n].filter((kinds) => n < WRAP_SLOTS || chainsApart(kinds.map(fixedTemplate)))];
  return all.filter((kinds, i) => all.findIndex((other) => other.join() === kinds.join()) === i);
}

/** Regions a rotation group trains at weight 1 on its own day, with the partners of its chain. */
const GROUP_REGIONS: Partial<Record<MuscleGroup, readonly BodyRegion[]>> = {
  chest: ['chest', 'frontDelts', 'triceps'],
  back: ['lats', 'upperBack', 'biceps', 'rearDelts'],
  legs: ['quads', 'hamstrings', 'glutes', 'calves', 'lowerBack'],
  shoulders: ['frontDelts', 'sideDelts', 'rearDelts'],
  arms: ['biceps', 'triceps', 'forearms'],
  core: ['abs'],
};
const GROUP_LEADS: Partial<Record<MuscleGroup, readonly BodyRegion[]>> = {
  chest: ['chest'],
  back: ['lats', 'upperBack'],
  legs: ['quads', 'hamstrings'],
  shoulders: ['frontDelts'],
};
/** How far back the user's own types are read for a split. */
export const OWN_SPLIT_DAYS = 56;

/** A rotation type as a slot template. */
export function ownTemplate(groups: MuscleGroup[]): SlotTemplate {
  const regions = new Set<BodyRegion>([...groups.flatMap((g) => GROUP_REGIONS[g] ?? []), ...ANY]);
  const leadGroups = groups.some((g) => ROTATION_GROUPS.includes(g)) ? groups.filter((g) => ROTATION_GROUPS.includes(g)) : groups;
  return { kind: 'own', groups, regions: [...regions], leads: leadGroups.flatMap((g) => GROUP_LEADS[g] ?? []) };
}

/** The chains a template's main lifts load. */
const leadChains = (template: SlotTemplate) => new Set(template.leads.flatMap((region) => (CHAINS.push.includes(region) ? ['push'] : CHAINS.pull.includes(region) ? ['pull'] : [])));

/**
 * From this many workouts a week the week has fewer rest days than workouts, so some must fall on
 * consecutive days, Sunday's and next Monday's among them: the last slot is then next to the first,
 * as the week repeats. With fewer, every workout can have a rest day after it, the last one included.
 */
export const WRAP_SLOTS = 4;

/** The slots next to `at` in a week of `n`: before and after, across the week's end from WRAP_SLOTS. */
export function neighbours(n: number, at: number): number[] {
  const wrap = n >= WRAP_SLOTS;
  const before = at > 0 ? at - 1 : wrap ? n - 1 : -1;
  const after = at < n - 1 ? at + 1 : wrap ? 0 : -1;
  return [...new Set([before, after])].filter((i) => i >= 0 && i !== at);
}

/** No two neighbouring slots lead on the same chain, across the week's end too (`neighbours()`). */
function chainsApart(templates: SlotTemplate[]): boolean {
  return templates.every((template, at) => {
    const mine = leadChains(template);
    return neighbours(templates.length, at).every((i) => ![...leadChains(templates[i])].some((chain) => mine.has(chain)));
  });
}

/**
 * The user's own split for `slots` days: their regular rotation types (done at least twice in the last
 * OWN_SPLIT_DAYS), in the order they last did them, repeated to fill the days. None when they have
 * more types than days, fewer than two, or when two neighbouring days would lead on the same chain,
 * the week's last and next week's first included from WRAP_SLOTS days.
 */
export function ownSplit(slots: number, workouts: RotationWorkout[], exercises: ReadonlyMap<string, Exercise>, today: string): SlotTemplate[] | undefined {
  const recent = workouts.filter((w) => daysBetween(w.date, today) < OWN_SPLIT_DAYS && daysBetween(w.date, today) >= 0);
  const keys = rotationKeys(recent, exercises as Map<string, Exercise>);
  const seen = new Map<string, number>();
  const last = new Map<string, number>();
  keys.forEach((key, i) => {
    if (!key) return;
    seen.set(key, (seen.get(key) ?? 0) + 1);
    last.set(key, i);
  });
  const types = [...seen].filter(([, n]) => n >= 2).map(([key]) => key).sort((a, b) => last.get(a)! - last.get(b)!);
  if (types.length < 2 || types.length > slots) return undefined;
  const split = Array.from({ length: slots }, (_, i) => ownTemplate(typeGroups(types[i % types.length])));
  return chainsApart(split) ? split : undefined;
}

const fixedTemplate = (kind: FixedKind): SlotTemplate => ({ kind, ...TEMPLATES[kind] });

/** The usual workout's difficulty points with no history: four or five exercises of medium effort. */
export const DEFAULT_USUAL_POINTS = 12;
/** Recent workouts the usual difficulty comes from. */
export const USUAL_POINTS_WORKOUTS = 12;
/** A workout's length is shown rounded up to this many minutes. */
export const MINUTES_ROUND = 5;
/** The longest-workout setting moves in these steps, and its bounds (PLAN_MINUTES). */
export const LENGTH_STEP = 15;
export const MIN_LENGTH = 30;
export const MAX_LENGTH = 150;
/** With a pinned count, this many lengths are offered, a step apart, ending at the longest needed. */
export const LENGTH_OPTIONS = 3;
/** Shortfall under this many sets is rounding, not short. */
export const SHORT_MIN = 1;

/** A fixed template, or `'own'`: one of the user's own rotation types, read from their history. */
export type SlotKind = 'full' | 'upper' | 'lower' | 'push' | 'pull' | 'legs' | 'own';
type FixedKind = Exclude<SlotKind, 'own'>;

/** What a slot may train at weight 1, and the regions its main lifts lead on. */
export interface SlotTemplate {
  kind: SlotKind;
  /** For `'own'`: the type's groups, as the rotation names them. */
  groups?: MuscleGroup[];
  regions: readonly BodyRegion[];
  leads: readonly BodyRegion[];
}

const ANY = ANY_DAY_REGIONS;
const UPPER: readonly BodyRegion[] = ['chest', 'frontDelts', 'sideDelts', 'rearDelts', 'upperBack', 'lats', 'biceps', 'triceps', 'forearms', 'abs'];
const LOWER: readonly BodyRegion[] = ['quads', 'hamstrings', 'glutes', 'calves', 'lowerBack', 'abs', ...ANY];

/**
 * What each kind of slot may train at weight 1, and the regions its main lifts lead on, one compound
 * each. Regions that can join any day (ANY_DAY_REGIONS) are in every slot. Legs take shoulders as a
 * partner: there's no overlap, and pairing still keeps that pressing off a push day's neighbour.
 */
export const TEMPLATES: Readonly<Record<FixedKind, { regions: readonly BodyRegion[]; leads: readonly BodyRegion[] }>> = {
  full: { regions: BODY_REGIONS, leads: ['chest', 'lats', 'quads'] },
  upper: { regions: UPPER, leads: ['chest', 'lats', 'frontDelts'] },
  lower: { regions: LOWER, leads: ['quads', 'hamstrings'] },
  push: { regions: ['chest', 'frontDelts', 'triceps', ...ANY], leads: ['chest', 'frontDelts'] },
  pull: { regions: ['lats', 'upperBack', 'biceps', ...ANY], leads: ['lats', 'upperBack'] },
  legs: { regions: [...LOWER, 'frontDelts'], leads: ['quads', 'hamstrings'] },
};

/** Slot letters: A, B, C… */
export const slotLetter = (index: number) => String.fromCharCode(65 + index);

/**
 * The split for a slot count. 3 slots follow `split`; 'auto' is push / pull / legs when the user's
 * rotation already has chest, back and legs days apart, else full body. Never more than MAX_SLOTS.
 */
export function splitFor(slots: number, split: PlanSplit, workouts: RotationWorkout[] = [], exercises: ReadonlyMap<string, Exercise> = new Map()): FixedKind[] {
  const n = Math.max(1, Math.min(MAX_SLOTS, Math.round(slots)));
  if (n === 1) return ['full'];
  if (n === 2) return ['full', 'full'];
  if (n === 3) return threeSplit(split, workouts, exercises) === 'pushPullLegs' ? ['push', 'pull', 'legs'] : ['full', 'full', 'full'];
  if (n === 4) return ['upper', 'lower', 'upper', 'lower'];
  if (n === 5) return ['upper', 'lower', 'push', 'pull', 'legs'];
  return ['push', 'pull', 'legs', 'push', 'pull', 'legs'];
}

function threeSplit(split: PlanSplit, workouts: RotationWorkout[], exercises: ReadonlyMap<string, Exercise>): Exclude<PlanSplit, 'auto'> {
  if (split !== 'auto') return split;
  const keys = rotationKeys(workouts, exercises as Map<string, Exercise>).filter(Boolean);
  const alone = new Set(
    keys.flatMap((key) => {
      const big = typeGroups(key).filter((group) => ROTATION_GROUPS.includes(group));
      return big.length === 1 ? big : [];
    }),
  );
  return ROTATION_GROUPS.every((group) => alone.has(group)) ? 'pushPullLegs' : 'fullBody';
}

/** The usual workout's difficulty points: the median of the recent ones, DEFAULT_USUAL_POINTS with none. */
export function usualPoints(workouts: RotationWorkout[], exercises: Map<string, Exercise>): number {
  const recent = workouts.filter((w) => w.exerciseIds.some((id) => exercises.has(id))).slice(-USUAL_POINTS_WORKOUTS);
  return recent.length ? median(recent.map((w) => workoutPoints(w, exercises))) : DEFAULT_USUAL_POINTS;
}

/**
 * The workouts the user did on their own, not started from a plan slot (`fromPlan`). What the user's
 * habit is (their own types, a normal day's sets, a usual difficulty) reads these only, so the plan's
 * output never feeds back into its own inputs week after week.
 */
export const ownWorkouts = (input: Pick<PlannerInput, 'workouts' | 'fromPlan'>): RotationWorkout[] =>
  input.fromPlan?.size ? input.workouts.filter((w) => !input.fromPlan!.has(w.id)) : input.workouts;

/**
 * The day the user's own types are read back from (OWN_SPLIT_DAYS): today, or with the plan's workouts
 * since, their last own workout, so following the plan for weeks doesn't age their habit away and
 * change the split under them.
 */
function ownUntil(input: Pick<PlannerInput, 'workouts' | 'fromPlan' | 'today'>): string {
  if (!input.fromPlan?.size) return input.today;
  const last = ownWorkouts(input).filter((w) => w.date <= input.today).at(-1)?.date;
  return last ?? input.today;
}

/** A usual workout's work sets with no history: four or five exercises of three sets. */
export const DEFAULT_DAY_SETS = 15;

/**
 * A usual workout's work sets: the median of the user's own recent workouts, the ones not started from
 * a plan slot (`fromPlan`). The plan's workouts don't count, so the reference for a normal day stays
 * where the user's own training put it and never grows with the plan's longer workouts. With none of
 * their own, DEFAULT_DAY_SETS.
 */
export function usualDaySets(workouts: RotationWorkout[], exercises: ReadonlyMap<string, Exercise>, fromPlan: ReadonlySet<string> = new Set()): number {
  const recent = workouts.filter((w) => !fromPlan.has(w.id) && w.exerciseIds.some((id) => exercises.has(id))).slice(-USUAL_POINTS_WORKOUTS);
  const sets = recent.map((w) => Object.values(w.workSets).reduce((sum, n) => sum + n, 0)).filter((n) => n > 0);
  return sets.length ? median(sets) : DEFAULT_DAY_SETS;
}

/**
 * Minutes a work set takes, rest and warm-ups included, as the planner sizes a workout. Imported
 * workouts often have no times or wrong ones, so only workouts that look timed for real count: from
 * PLAN_TIMED_MINUTES.min to .max long with at least PLAN_TIMED_SETS work sets. With fewer than
 * PLAN_TIMED_WORKOUTS of them it's the default, and it's always kept within PLAN_SET_MINUTES.
 */
export const PLAN_SET_MINUTES = { low: 2, high: 4.5, fallback: 3 } as const;
export const PLAN_TIMED_MINUTES = { min: 15, max: 180 } as const;
export const PLAN_TIMED_SETS = 6;
export const PLAN_TIMED_WORKOUTS = 5;

export function planMinutesPerSet(workouts: RotationWorkout[]): number {
  const timed = workouts.filter((w) => {
    const sets = Object.values(w.workSets).reduce((sum, n) => sum + n, 0);
    return w.minutes !== undefined && w.minutes >= PLAN_TIMED_MINUTES.min && w.minutes <= PLAN_TIMED_MINUTES.max && sets >= PLAN_TIMED_SETS;
  });
  if (timed.length < PLAN_TIMED_WORKOUTS) return PLAN_SET_MINUTES.fallback;
  return Math.min(PLAN_SET_MINUTES.high, Math.max(PLAN_SET_MINUTES.low, minutesPerSet(timed)));
}

// ---------- Input and output ----------

export interface PlannerInput {
  today: string;
  /** The catalogue and the user's own exercises, in catalogue order: ties go by it. */
  exercises: ReadonlyMap<string, Exercise>;
  /** Finished workouts, oldest first. */
  workouts: RotationWorkout[];
  /** Ids of those started from a plan slot: they don't set what a normal day is (`usualDaySets()`). */
  fromPlan?: ReadonlySet<string>;
  /** Sessions per exercise at the gym the user trains at now, oldest first: known weights and sets. */
  sessions?: ReadonlyMap<string, Session[]>;
  settings?: ReadonlyMap<string, Pick<ExerciseSettings, 'workSets' | 'goal'>>;
  goals: RegionGoals;
  /** The limitations' effect today (limits.ts, `limitState()`). */
  limits: LimitState;
  /** The gym the user trains at now (gym.ts, `gymGear()`). */
  gear: GymGear;
  /** Avoided exercises. */
  avoid: ReadonlySet<string>;
  /** Exercises marked Sometimes, and which of them are due (sometimes.ts). The rest rest. */
  sometimes?: { marked: ReadonlySet<string>; due: string[]; lastDone: ReadonlyMap<string, string> };
  /** At their machine's cap with no other machine of theirs with room at this gym. */
  capped?: ReadonlySet<string>;
  /** The last set drops off (volume.ts, `readSignals()`): no set more on these. */
  lastSetDrop?: ReadonlySet<string>;
  /** Work already done this week, by region weight (focus.ts, `weekSets()`). */
  week?: RegionSets;
  /** What last calendar week left short, per region (`lastWeekCarry()`): added to this week's target. */
  carry?: RegionSets;
  /** Days a week: a range (`more`: one more when the goals don't fit), or a pinned count. */
  days: { min: number; max: number; more: boolean; pinned?: number };
  /** The longest a workout may be. */
  maxMinutes: number;
  split: PlanSplit;
  locks?: PlanLock[];
  /** This week's changes (`PlanWeek.edits`): removed, swapped and added items. */
  edits?: PlanEdit[];
  /** `planMinutesPerSet()`. */
  minutesPerSet: number;
  /** `usualPoints()`. */
  usualPoints: number;
  /** False: no turns for main lifts or accessories, the user's latest picks first (the fill `fillWeek()` measures variety against). */
  variety?: false;
}

/** Why an item is in the plan, as a message key in planner.ts and its params. */
export type PlanReason =
  | { code: 'mainLift'; region: BodyRegion }
  | { code: 'focus'; region: BodyRegion }
  | { code: 'short'; region: BodyRegion; sets: number }
  | { code: 'topUp'; region: BodyRegion }
  | { code: 'headroom'; instead: string }
  | { code: 'sometimes'; last?: string }
  | { code: 'locked' }
  /** The user added it to this slot for the week. */
  | { code: 'added' }
  /** The user swapped it in for `instead`, with the same sets. */
  | { code: 'swapped'; instead: string }
  /** A main lift from slot `from`, which the week has no day left for (weekPlan.ts). */
  | { code: 'moved'; region: BodyRegion; from: string }
  /** A region on goal 'rare', not trained in RARE_DAYS: its now-and-then exercise. */
  | { code: 'rare'; region: BodyRegion }
  /** Last in the workout: `region` was worked hard `days` ago (weekPlan.ts). */
  | { code: 'recovering'; region: BodyRegion; days: number };

export interface PlanItem {
  exerciseId: string;
  sets: number;
  /** Where the count came from: the user's own, their usual, worked out from the week, or a first time (FIRST_TIME_SETS). */
  setSource: SetSource;
  /**
   * A first time (`setSource` 'first'): the count it would have had otherwise. The week counts it at
   * this (`firstTimeCredit()`): the first time is lighter on purpose, and making the difference up
   * with other work, more days or longer ones would undo that. Its time and the slot's caps go by `sets`.
   */
  firstTimeOf?: number;
  /** Of `sets`, those added as a set more for a short region, and the region. */
  extraSets?: number;
  extraFor?: BodyRegion;
  /** A main lift: the slot is built around it. */
  main: boolean;
  reason: PlanReason;
  /** In for what this region was short last week (`RegionTarget.carry`): this week's own target was met without it. */
  carried?: BodyRegion;
  /** A limitation asks for care on this joint: it stays, with no increase. */
  careful?: Joint;
  /** The gym may not have it. */
  maybe?: true;
}

/** Why a locked exercise is left out this week. */
export type HeldWhy = 'paused' | 'unoffered' | 'waiting' | 'missing' | 'avoided' | 'unknown';

export interface PlanSlot {
  letter: string;
  kind: SlotKind;
  /** For one of the user's own types: its groups. */
  groups?: MuscleGroup[];
  /** Too little of its own work to be worth the trip (MIN_LIGHT_EXERCISES, LIGHT_DAY_SHARE). */
  light?: true;
  /** Within the user's least days; the rest are reserve. */
  core: boolean;
  items: PlanItem[];
  sets: number;
  minutes: number;
  points: number;
  /** Locked exercises that don't fit now, and why. */
  held: { exerciseId: string; why: HeldWhy }[];
}

export interface RegionCover {
  region: BodyRegion;
  /** Sets the week asks for (Step 1). */
  need: number;
  /** Weighted sets the plan gives it. */
  planned: number;
  /** Slots that train it at weight 1. */
  slots: number;
}

export type LabelPart = { code: 'onceEach' } | { code: 'twice'; groups: MuscleGroup[] } | { code: 'short'; regions: BodyRegion[] };

export interface PlanOption {
  slots: number;
  /** Each workout's length: what the plan needs, never past the longest the user set. */
  minutes: number;
  /** What the goals need with no time limit; more than `minutes` when they don't fit. */
  minutesNeeded: number;
  /**
   * For an option with something short: the shortest length past `maxMinutes`, LENGTH_STEP apart up
   * to MAX_LENGTH, that leaves the least short at its day count, when that's less than now
   * (`longerFor()`, the same as the doesn't-fit lever). `longerShort`: what it still leaves short.
   */
  longer?: number;
  longerShort?: BodyRegion[];
  plan: PlanSlot[];
  cover: RegionCover[];
  /** Sets short per region, biggest first. Empty when the goals fit. */
  short: { region: BodyRegion; sets: number }[];
  label: LabelPart[];
  /** Work from a reserve day too light to go for that the other days had no room for. */
  notPlaced?: { exerciseId: string; sets: number }[];
}

export interface DoesntFit {
  /** What the goals need: `slots` workouts of `minutes`. */
  needs: { slots: number; minutes: number };
  /** The fewest days that fit, when some count up to MAX_SLOTS does. */
  moreDays?: number;
  /** The shortest longest workout, LENGTH_STEP apart up to MAX_LENGTH, that leaves the least short, when that's less than now. */
  longer?: number;
  /** What `longer` still leaves short, the furthest short first. */
  longerShort?: BodyRegion[];
  /** Regions to trim, the furthest short first: always offered. */
  trim: BodyRegion[];
}

export interface RegionTarget {
  region: BodyRegion;
  /** Weekly sets still to plan: the range's low for the goal and `carry`, less this week's work. */
  need: number;
  /** Of the target, what last week left short (`lastWeekCarry()`); none when there's no carry. */
  carry?: number;
  /** The range's high: past it, no set more. */
  cap: number;
}

export interface PlannedWeek {
  targets: RegionTarget[];
  /** A normal day's work sets (`usualDaySets()`): what a day worth the trip is measured against. */
  daySets: number;
  /** Regions a limitation leaves nothing to train: no need, never short. */
  paused: BodyRegion[];
  /** A pinned count: options are lengths. Otherwise one per day count. */
  pinned: boolean;
  options: PlanOption[];
  /** Index into `options`. */
  recommended: number;
  doesntFit?: DoesntFit;
}

// ---------- Step 1. Weekly sets per region ----------

/**
 * For each region, the sets to plan this week: the low of its range for its goal (balance.ts) and
 * what last week left short (`carry`), none for an ignored, rare or paused region, less the week's
 * work so far by region weight.
 */
export function weeklyTargets(goals: RegionGoals, paused: ReadonlySet<BodyRegion>, week: RegionSets = new Map(), carry: RegionSets = new Map()): RegionTarget[] {
  return BODY_REGIONS.map((region) => {
    const goal = goals[region];
    const { low, high } = regionRange(region, goal);
    // Rare: no weekly need; `placeRare()` brings it in now and then.
    const none = goal === 'ignore' || goal === 'rare' || paused.has(region);
    const extra = none ? 0 : (carry.get(region) ?? 0);
    return { region, need: none ? 0 : Math.max(0, low + extra - (week.get(region) ?? 0)), cap: high, ...(extra > 0 && { carry: extra }) };
  });
}

/** The part of a target that's this week's own, without last week's carry. */
export const ownNeed = (target: Pick<RegionTarget, 'need' | 'carry'>) => Math.max(0, target.need - (target.carry ?? 0));

/**
 * At most this share of a region's weekly low comes over from last week: half a week's minimum is
 * enough to make up a missed workout's worth, and the low plus half of it stays inside every goal's
 * range (balance.ts: each high is at least 1.5 times its low), so a carry never asks past the range.
 */
export const CARRY_SHARE = 0.5;

const shiftDays = (date: string, days: number) => {
  const day = fromISODate(date);
  day.setDate(day.getDate() + days);
  return toISODate(day);
};

/**
 * What last calendar week (Monday to Sunday, `weekStart()`) left short, per region: its goal's low
 * less the work done (by region weight, every workout, the plan's and the user's own), whole sets,
 * capped at CARRY_SHARE of the low. It reads last week's own target, never its carry, so a shortfall
 * comes over one week and never builds up. Nothing comes over:
 * - for a region on 'ignore' or 'rare', or one a limitation paused on any day of last week
 *   (`pausedLastWeek`); one paused today has no target at all (`weeklyTargets()`);
 * - when last week had no workout, or the week before it had none either: a break, or the first week
 *   back or at all, isn't a shortfall (the break rules see to the return).
 * Goals are read as they are now. Nothing is stored: it's worked out again from the history.
 */
export function lastWeekCarry(
  today: string,
  workouts: readonly Pick<RotationWorkout, 'date' | 'workSets'>[],
  exercises: ReadonlyMap<string, Exercise>,
  goals: RegionGoals,
  pausedLastWeek: ReadonlySet<BodyRegion> = new Set(),
): RegionSets {
  const carry: RegionSets = new Map();
  const monday = weekStart(today);
  const from = shiftDays(monday, -7);
  const last = workouts.filter((w) => w.date >= from && w.date < monday);
  if (!last.length || !workouts.some((w) => w.date >= shiftDays(from, -7) && w.date < from)) return carry;
  const done: RegionSets = new Map();
  for (const workout of last) {
    for (const [id, sets] of Object.entries(workout.workSets)) {
      const exercise = exercises.get(id);
      if (!exercise || !(sets > 0)) continue;
      const work = regionsOf(exercise);
      for (const region of BODY_REGIONS) {
        const weight = weightOf(work, region);
        if (weight) done.set(region, (done.get(region) ?? 0) + sets * weight);
      }
    }
  }
  for (const region of BODY_REGIONS) {
    const goal = goals[region];
    if (goal === 'ignore' || goal === 'rare' || pausedLastWeek.has(region)) continue;
    const { low } = regionRange(region, goal);
    // Under a set is what helpers' half sets leave over, not short (SHORT_MIN).
    const short = Math.floor(low - (done.get(region) ?? 0) + 1e-9);
    const sets = Math.min(short, Math.floor(low * CARRY_SHARE + 1e-9));
    if (sets >= SHORT_MIN) carry.set(region, sets);
  }
  return carry;
}

// ---------- Step 3. Fill ----------

interface Context {
  input: PlannerInput;
  candidates: Exercise[];
  order: Map<string, number>;
  done: Set<string>;
  lastDone: Map<string, string>;
  excluded: Set<string>;
  marked: Set<string>;
  targets: Map<BodyRegion, RegionTarget>;
  paused: Set<BodyRegion>;
  /** A normal day's work sets (`usualDaySets()`), for days worth the trip. */
  daySets: number;
  /** The big groups of the user's own rotation types, as `signature()` writes them. */
  ownTypes: Set<string>;
  splits: Map<number, { templates: SlotTemplate[]; unlike: number }[]>;
  /** Per slot letter, what the user removed (or swapped out) this week. */
  removed: Map<string, Set<string>>;
  /** `bestOption()` results by count, core and length. */
  best: Map<string, { option: PlanOption; templates: SlotTemplate[]; passes: boolean }>;
  /** `longerFor()` results by count, core and length. */
  longer: Map<string, { minutes: number; short: BodyRegion[] } | undefined>;
  /** Per slot letter, items a rebuild keeps before filling (`replanSlots()`'s `keep`). */
  keep?: ReadonlyMap<string, readonly PlanItem[]>;
}

interface WorkSlot extends PlanSlot {
  template: SlotTemplate;
  regionSets: Map<BodyRegion, number>;
  spine: number;
  maxSets: number;
}

const tierOf = (goal: string | undefined) => (goal === 'focus' ? 0 : goal === 'maintain' ? 2 : 1);
const DIFFICULTY_ORDER: Record<Difficulty, number> = { light: 0, medium: 1, hard: 2 };

function context(input: PlannerInput): Context {
  const { exercises, workouts, limits, gear, avoid } = input;
  const order = new Map([...exercises.keys()].map((id, i) => [id, i]));
  const lastDone = new Map<string, string>();
  for (const w of workouts) for (const [id, n] of Object.entries(w.workSets)) if (n > 0 && exercises.has(id)) lastDone.set(id, w.date);
  for (const [id, sessions] of input.sessions ?? []) {
    const last = sessions.at(-1)?.date;
    if (last && (lastDone.get(id) ?? '') < last) lastDone.set(id, last);
  }
  const done = new Set(lastDone.keys());
  const marked = new Set(input.sometimes?.marked ?? []);
  // Never planned: avoided, paused, waiting, medium stress a pause doesn't offer unless the user
  // already does it (`inUse`), and what the gym lacks.
  const excluded = new Set([...notPlanned(avoid, limits), ...gear.no]);
  const singleLimb = new Set(Object.values(SINGLE_LIMB));
  const candidates = [...exercises.values()].filter((e) => regionsOf(e).main.length && (!singleLimb.has(e.id) || done.has(e.id)));
  // A region with exercises for it, every one of them kept out by a limitation, is paused for the week.
  const limited = notPlanned(new Set(), limits);
  const paused = new Set(limits.regions);
  for (const region of BODY_REGIONS) {
    const forIt = candidates.filter((e) => regionsOf(e).main.includes(region));
    if (forIt.length && forIt.every((e) => limited.has(e.id))) paused.add(region);
  }
  const targets = new Map(weeklyTargets(input.goals, paused, input.week, input.carry).map((t) => [t.region, t]));
  // The user's own types come from their own workouts: the plan's would make its split their habit.
  const until = ownUntil(input);
  const recent = ownWorkouts(input).filter((w) => daysBetween(w.date, until) >= 0 && daysBetween(w.date, until) < OWN_SPLIT_DAYS);
  const ownTypes = new Set(rotationKeys(recent, exercises as Map<string, Exercise>).filter(Boolean).map((key) => typeGroups(key).filter((g) => ROTATION_GROUPS.includes(g)).sort((a, b) => ROTATION_GROUPS.indexOf(a) - ROTATION_GROUPS.indexOf(b)).join('+')));
  const removed = new Map<string, Set<string>>();
  for (const edit of input.edits ?? []) if (edit.kind === 'remove') removed.set(edit.slot, (removed.get(edit.slot) ?? new Set()).add(edit.exerciseId));
  return { input, candidates, order, done, lastDone, excluded, marked, targets, paused, daySets: usualDaySets(workouts, exercises, input.fromPlan), ownTypes, splits: new Map(), removed, best: new Map(), longer: new Map() };
}

function newSlot(template: SlotTemplate, index: number, core: boolean, maxSets: number, letter = slotLetter(index)): WorkSlot {
  return { letter, kind: template.kind, ...(template.groups && { groups: template.groups }), template, core, items: [], sets: 0, minutes: 0, points: 0, held: [], regionSets: new Map(), spine: 0, maxSets };
}

const allows = (slot: WorkSlot, region: BodyRegion) => slot.template.regions.includes(region);
const regionSetsOf = (slot: WorkSlot, region: BodyRegion) => slot.regionSets.get(region) ?? 0;

/** The chain a region pairs in, when pairing watches it. */
function chainOf(region: BodyRegion): readonly BodyRegion[] | undefined {
  if (!PAIRED_REGIONS.includes(region)) return undefined;
  return CHAINS.push.includes(region) ? CHAINS.push : CHAINS.pull.includes(region) ? CHAINS.pull : undefined;
}

const heavyChain = (slot: WorkSlot | undefined, chain: readonly BodyRegion[]) =>
  !!slot && chain.some((region) => PAIRED_REGIONS.includes(region) && regionSetsOf(slot, region) >= HEAVY_HELPER_SETS);

/**
 * Pairing at plan time: work for a chain goes where that chain already works hard (same day), or in a
 * slot whose neighbours don't work it hard. Slots have no weekdays, so neighbours are the slots before
 * and after, across the week's end too (`neighbours()`).
 */
function pairingAllows(slots: WorkSlot[], at: number, exercise: Exercise): boolean {
  const work = regionsOf(exercise);
  const near = neighbours(slots.length, at);
  for (const region of BODY_REGIONS) {
    if (!weightOf(work, region)) continue;
    const chain = chainOf(region);
    if (!chain || heavyChain(slots[at], chain)) continue;
    if (near.some((i) => heavyChain(slots[i], chain))) return false;
  }
  return true;
}

/** A lift loading the lower back hard: at most MAX_SPINE_LIFTS a slot, none the slot before legs. */
function spineAllows(slots: WorkSlot[], at: number, exercise: Exercise): boolean {
  if (!isSpineLift(exercise)) return true;
  const after = at + 1 < slots.length ? at + 1 : slots.length >= WRAP_SLOTS ? 0 : -1;
  const next = after !== at ? slots[after]?.template : undefined;
  const legsNext = !!next && next.kind !== 'full' && next.leads.includes('quads');
  return slots[at].spine < MAX_SPINE_LIFTS && !legsNext;
}

/** The most sets of `exercise` the slot has room for: sets, and each region's per-slot cap. */
function roomFor(slot: WorkSlot, exercise: Exercise): number {
  let room = slot.maxSets - slot.sets;
  const work = regionsOf(exercise);
  for (const region of BODY_REGIONS) {
    const weight = weightOf(work, region);
    if (weight) room = Math.min(room, Math.floor((SESSION_REGION_SETS.high - regionSetsOf(slot, region)) / weight + 1e-9));
  }
  return Math.max(0, room);
}

/** The user took it out of this slot for the week. */
const removedFrom = (ctx: Context, slot: PlanSlot, id: string) => !!ctx.removed.get(slot.letter)?.has(id);

/** Within the usual difficulty plus POINTS_ROOM; small-muscle isolation counts nothing (`cappedPoints()`). */
const pointsAllow = (ctx: Context, slot: WorkSlot, exercise: Exercise) =>
  !cappedPoints(exercise) || slotCappedPoints(slot.items, ctx.input.exercises) + cappedPoints(exercise) <= ctx.input.usualPoints + POINTS_ROOM;

function addSets(slot: WorkSlot, exercise: Exercise, sets: number, remaining: Map<BodyRegion, number>): void {
  const work = regionsOf(exercise);
  slot.sets += sets;
  for (const region of BODY_REGIONS) {
    const weight = weightOf(work, region);
    if (!weight) continue;
    slot.regionSets.set(region, regionSetsOf(slot, region) + sets * weight);
    remaining.set(region, (remaining.get(region) ?? 0) - sets * weight);
  }
}

/** The sets a first time leaves out but the week counts it for (`PlanItem.firstTimeOf`). */
export const firstTimeCredit = (item: Pick<PlanItem, 'sets' | 'firstTimeOf'>) => Math.max(0, (item.firstTimeOf ?? item.sets) - item.sets);

/** Counts `sets` more (or fewer) of `exercise` for the week only: a first time's credit. */
function creditSets(exercise: Exercise, sets: number, remaining: Map<BodyRegion, number>): void {
  if (!sets) return;
  const work = regionsOf(exercise);
  for (const region of BODY_REGIONS) {
    const weight = weightOf(work, region);
    if (weight) remaining.set(region, (remaining.get(region) ?? 0) - sets * weight);
  }
}

function place(ctx: Context, slot: WorkSlot, exercise: Exercise, item: Omit<PlanItem, 'exerciseId' | 'careful' | 'maybe'>, remaining: Map<BodyRegion, number>): void {
  const careful = ctx.input.limits.careful.get(exercise.id);
  slot.items.push({ exerciseId: exercise.id, ...item, ...(careful && { careful }), ...(ctx.input.gear.maybe.has(exercise.id) && { maybe: true as const }) });
  slot.points += difficultyPoints(exercise);
  if (isSpineLift(exercise)) slot.spine++;
  addSets(slot, exercise, item.sets, remaining);
  creditSets(exercise, firstTimeCredit(item), remaining);
}

/** Pick order: done before, at the gym for sure before maybe, then by `then`, then catalogue order. */
function ranked(ctx: Context, list: Exercise[], then: (a: Exercise, b: Exercise) => number): Exercise[] {
  const { done, input, order } = ctx;
  return [...list].sort(
    (a, b) =>
      Number(done.has(b.id)) - Number(done.has(a.id)) ||
      Number(input.gear.maybe.has(a.id)) - Number(input.gear.maybe.has(b.id)) ||
      then(a, b) ||
      order.get(a.id)! - order.get(b.id)!,
  );
}

const byRecent = (ctx: Context) => (a: Exercise, b: Exercise) => (ctx.lastDone.get(b.id) ?? '').localeCompare(ctx.lastDone.get(a.id) ?? '');

/** How recently an accessory was done for it to take turns: the user's current exercises, not ones left long ago. */
export const ROTATE_DAYS = 56;

/**
 * Accessories take turns among what the user does now (done in the ROTATE_DAYS before the week): what
 * they did longest ago first, so the same role rotates through their current exercises week by week.
 * Something left longer ago comes after those, the latest first, as without turns: an exercise dropped
 * a year ago doesn't come back by itself, where its first sessions back would be cut for the break.
 * What this week's plan has in another slot already goes after everything else. Catalogue order
 * settles the rest.
 */
const byLeastRecent = (ctx: Context, slots: WorkSlot[]) => {
  const planned = new Set(slots.flatMap((slot) => slot.items.map((item) => item.exerciseId)));
  const last = (e: Exercise) => ctx.lastDone.get(e.id) ?? '';
  const current = (e: Exercise) => last(e) !== '' && daysBetween(last(e), ctx.input.today) <= ROTATE_DAYS;
  const tier = (e: Exercise) => (planned.has(e.id) ? 2 : current(e) ? 0 : 1);
  return (a: Exercise, b: Exercise) => tier(a) - tier(b) || (tier(a) === 0 ? last(a).localeCompare(last(b)) : last(b).localeCompare(last(a)));
};

/** The latest workouts with a lead for a region that the main lifts' turns are read from, as next.ts reads a type's. */
export const LEAD_LOOKBACK = 10;

/**
 * Which compound led `region` in each workout, oldest first: the first compound mainly for it the user
 * did that day. Only those `allowed` count, so an exercise now kept out leaves the turns to the rest.
 */
export function regionLeads(workouts: readonly RotationWorkout[], region: BodyRegion, exercises: ReadonlyMap<string, Exercise>, allowed: (id: string) => boolean = () => true): string[] {
  return workouts.flatMap((workout) => {
    const lead = workout.exerciseIds.find((id) => {
      const exercise = exercises.get(id);
      return !!exercise && (workout.workSets[id] ?? 0) > 0 && exercise.compound && regionsOf(exercise).main.includes(region);
    });
    return lead && allowed(lead) ? [lead] : [];
  });
}

/**
 * The main lift each slot leading on `region` takes, in the week's order: the user's own leads for
 * it, taking turns the way they do (`nextVariant()`, History mode's variant order: what usually
 * follows the latest, the one left longest on a tie). Smith squat and leg press, say, alternate when
 * the user alternates them, and a lead the user mostly repeats stays. None until a lead repeats.
 */
function leadTurns(ctx: Context, slots: WorkSlot[], region: BodyRegion, pool: readonly Exercise[]): Map<number, string> {
  const ids = new Set(pool.filter((e) => ctx.done.has(e.id)).map((e) => e.id));
  const seq = regionLeads(ctx.input.workouts, region, ctx.input.exercises, (id) => ids.has(id)).slice(-LEAD_LOOKBACK);
  const turns = new Map<number, string>();
  for (let at = 0; at < slots.length; at++) {
    if (!slots[at].template.leads.includes(region)) continue;
    const pick = nextVariant(seq);
    if (!pick) break;
    turns.set(at, pick);
    seq.push(pick);
  }
  return turns;
}
const byDifficulty = (a: Exercise, b: Exercise) => DIFFICULTY_ORDER[difficultyOf(a)] - DIFFICULTY_ORDER[difficultyOf(b)];

/**
 * Usable for the plan: not kept out, not Sometimes (that has its own step), and not a hard exercise
 * the user has never done: the planner doesn't bring in a heavy new lift by itself.
 */
const usable = (ctx: Context, exercise: Exercise) =>
  !ctx.excluded.has(exercise.id) && !ctx.marked.has(exercise.id) && (ctx.done.has(exercise.id) || difficultyOf(exercise) !== 'hard');

/**
 * For an exercise with goal 'progress' at its machine's cap: a family sibling, or else another
 * exercise for the same region and of the same kind, that has room, when the gym has one.
 */
function headroom(ctx: Context, exercise: Exercise, pool: Exercise[]): Exercise | undefined {
  const capped = ctx.input.capped;
  if (!capped?.has(exercise.id) || ctx.input.settings?.get(exercise.id)?.goal === 'maintain') return undefined;
  const family = siblings(exercise.id);
  const main = regionsOf(exercise).main[0];
  // The single-limb version is the same machine, with the same cap: never in its place (standIn.ts).
  const sameMachine = (e: Exercise) => SINGLE_LIMB[exercise.id] === e.id || SINGLE_LIMB[e.id] === exercise.id;
  const fits = pool.filter((e) => e.id !== exercise.id && !capped.has(e.id) && !sameMachine(e) && (family.includes(e.id) || (e.compound === exercise.compound && regionsOf(e).main.includes(main))));
  return [...fits].sort((a, b) => Number(family.includes(b.id)) - Number(family.includes(a.id)))[0];
}

/**
 * An exercise's count (setCount()): something the user has never done gets FIRST_TIME_SETS at most;
 * `firstTimeOf` keeps the count it would have had, which the week counts it at.
 */
function setsFor(ctx: Context, exercise: Exercise, derived: number): { sets: number; source: SetSource; firstTimeOf?: number } {
  const count = setCount(ctx.input.settings?.get(exercise.id), ctx.input.sessions?.get(exercise.id) ?? [], derived, !ctx.done.has(exercise.id));
  return count.source === 'first' ? { ...count, firstTimeOf: derived } : count;
}

/** What an item keeps of its count's source (setsFor()); a first time's other count within the `room` it was placed in. */
const sourceOf = (count: { source: SetSource; firstTimeOf?: number }, room = Infinity) => ({
  setSource: count.source,
  ...(count.firstTimeOf !== undefined && { firstTimeOf: Math.min(count.firstTimeOf, Math.max(1, room)) }),
});

/** Slots in an option that may train `region` at weight 1. */
const slotsTraining = (slots: WorkSlot[], region: BodyRegion) => Math.max(1, slots.filter((slot) => allows(slot, region)).length);

/** Tries the ranked `pool` in `slot`; places the first that fits and returns it. */
function tryPlace(
  ctx: Context,
  slots: WorkSlot[],
  at: number,
  pool: Exercise[],
  derived: number,
  remaining: Map<BodyRegion, number>,
  reason: (exercise: Exercise) => PlanReason,
  main: boolean,
): Exercise | undefined {
  const slot = slots[at];
  if (slot.items.length >= MAX_SLOT_EXERCISES) return undefined;
  for (const first of pool) {
    const alt = headroom(ctx, first, pool);
    const exercise = alt ?? first;
    if (slot.items.some((item) => item.exerciseId === exercise.id) || removedFrom(ctx, slot, exercise.id)) continue;
    if (!pointsAllow(ctx, slot, exercise) || !spineAllows(slots, at, exercise) || (!main && !pairingAllows(slots, at, exercise))) continue;
    const count = setsFor(ctx, exercise, derived);
    const sets = Math.min(count.sets, roomFor(slot, exercise));
    if (sets < Math.min(MIN_EXERCISE_SETS, count.sets)) continue;
    place(ctx, slot, exercise, { sets, ...sourceOf(count, roomFor(slot, exercise)), main, reason: alt ? { code: 'headroom', instead: first.id } : reason(exercise) }, remaining);
    return exercise;
  }
  return undefined;
}

/** Why the user's choice of `id` can't be in the plan now, if it can't. */
function heldWhy(ctx: Context, id: string): HeldWhy | undefined {
  const { limits, gear, avoid, exercises } = ctx.input;
  if (!exercises.get(id)) return 'unknown';
  if (limits.paused.has(id)) return 'paused';
  if (limits.waiting.has(id)) return 'waiting';
  if (limits.unoffered.has(id) && !limits.inUse.has(id)) return 'unoffered';
  if (gear.no.has(id)) return 'missing';
  if (avoid.has(id)) return 'avoided';
  return undefined;
}

/**
 * Locks first, then what the user added this week: placed in their slot and never moved. One that
 * doesn't fit now is held, with why. A lock the user removed for the week stays out.
 */
function placeLocks(ctx: Context, slots: WorkSlot[], remaining: Map<BodyRegion, number>): void {
  const chosen = [
    ...(ctx.input.locks ?? []).map((lock) => ({ ...lock, reason: { code: 'locked' } as PlanReason })),
    ...(ctx.input.edits ?? []).flatMap((edit) => (edit.kind === 'add' ? [{ slot: edit.slot, exerciseId: edit.exerciseId, reason: { code: 'added' } as PlanReason }] : [])),
  ];
  for (const lock of chosen) {
    const slot = slots.find((s) => s.letter === lock.slot);
    if (!slot || slot.items.some((item) => item.exerciseId === lock.exerciseId) || removedFrom(ctx, slot, lock.exerciseId)) continue;
    const exercise = ctx.input.exercises.get(lock.exerciseId);
    const why = heldWhy(ctx, lock.exerciseId);
    if (why || !exercise || slot.items.length >= MAX_SLOT_EXERCISES) {
      if (!slot.held.some((h) => h.exerciseId === lock.exerciseId)) slot.held.push({ exerciseId: lock.exerciseId, why: why ?? 'unknown' });
      continue;
    }
    const region = regionsOf(exercise).main[0];
    const derived = region ? derivedSets(ownNeed(ctx.targets.get(region)!), slotsTraining(slots, region), 1) : MIN_EXERCISE_SETS;
    const count = setsFor(ctx, exercise, derived);
    place(ctx, slot, exercise, { sets: count.sets, ...sourceOf(count), main: exercise.compound, reason: lock.reason }, remaining);
  }
}

/**
 * What a rebuild keeps (`replanSlots()`'s `keep`), after the locks and adds: placed as they were, within
 * the slot's room. A swapped item goes in as the exercise it replaced, so the week's swap applies to it
 * as ever; locks and adds are `placeLocks()`'s. What's kept out now, removed, or a Sometimes exercise
 * resting, stays out.
 */
function placeKept(ctx: Context, slots: WorkSlot[], remaining: Map<BodyRegion, number>): void {
  for (const slot of slots) {
    for (const item of ctx.keep?.get(slot.letter) ?? []) {
      const swapped = item.reason.code === 'swapped' ? item.reason.instead : undefined;
      if (!swapped && USERS.includes(item.reason.code)) continue;
      const id = swapped ?? item.exerciseId;
      const exercise = ctx.input.exercises.get(id);
      // A Sometimes exercise not due (done this week, or marked since) rests, as everywhere in the plan.
      const resting = ctx.marked.has(id) && !(ctx.input.sometimes?.due ?? []).includes(id);
      if (!exercise || ctx.excluded.has(id) || resting || slot.items.length >= MAX_SLOT_EXERCISES || slot.items.some((i) => i.exerciseId === id) || removedFrom(ctx, slot, id)) continue;
      const { exerciseId: _, careful: __, maybe: ___, ...rest } = item;
      const sets = Math.min(swapped ? (item.firstTimeOf ?? item.sets) : item.sets, roomFor(slot, exercise));
      if (sets < 1) continue;
      const region = regionsOf(exercise).main[0];
      const kept = swapped ? { sets, setSource: item.setSource === 'first' ? ('derived' as SetSource) : item.setSource, main: item.main, reason: { code: 'topUp', region } as PlanReason } : { ...rest, sets };
      place(ctx, slot, exercise, kept, remaining);
    }
  }
}

/**
 * 6. Swaps: the exercise the user picked takes the item's place in its slot, with the same sets. A
 * swap whose item isn't in the slot any more, or whose pick can't be planned now, is held with why.
 */
function applySwaps(ctx: Context, slots: WorkSlot[], remaining: Map<BodyRegion, number>): void {
  for (const edit of ctx.input.edits ?? []) {
    if (edit.kind !== 'swap') continue;
    const slot = slots.find((s) => s.letter === edit.slot);
    if (!slot) continue;
    const at = slot.items.findIndex((item) => item.exerciseId === edit.exerciseId);
    const exercise = ctx.input.exercises.get(edit.with);
    const why = heldWhy(ctx, edit.with) ?? (at < 0 || slot.items.some((item) => item.exerciseId === edit.with) ? 'unknown' : undefined);
    if (why || !exercise) {
      if (!slot.held.some((h) => h.exerciseId === edit.with)) slot.held.push({ exerciseId: edit.with, why: why ?? 'unknown' });
      continue;
    }
    const out = slot.items[at];
    const outExercise = ctx.input.exercises.get(out.exerciseId)!;
    slot.points -= difficultyPoints(outExercise);
    if (isSpineLift(outExercise)) slot.spine--;
    addSets(slot, outExercise, -out.sets, remaining);
    creditSets(outExercise, -firstTimeCredit(out), remaining);
    slot.items.splice(at, 1);
    const careful = ctx.input.limits.careful.get(exercise.id);
    // Something the user has never done starts with FIRST_TIME_SETS at most, here too.
    const first = !ctx.done.has(exercise.id) && ctx.input.settings?.get(exercise.id)?.workSets === undefined;
    const sets = first ? firstTimeSets(out.sets) : out.sets;
    const item: PlanItem = {
      exerciseId: exercise.id,
      sets,
      setSource: first ? 'first' : out.setSource,
      ...(first && { firstTimeOf: out.firstTimeOf ?? out.sets }),
      main: out.main,
      reason: { code: 'swapped', instead: out.exerciseId },
      ...(careful && { careful }),
      ...(ctx.input.gear.maybe.has(exercise.id) && { maybe: true as const }),
    };
    slot.items.splice(at, 0, item);
    slot.points += difficultyPoints(exercise);
    if (isSpineLift(exercise)) slot.spine++;
    addSets(slot, exercise, sets, remaining);
    creditSets(exercise, firstTimeCredit(item), remaining);
  }
}

/** 1. Main lifts: one compound per region each slot leads on, core slots first. */
function placeMainLifts(ctx: Context, slots: WorkSlot[], remaining: Map<BodyRegion, number>, rotate: boolean): void {
  const used = new Map<BodyRegion, Set<string>>();
  const turns = new Map<BodyRegion, Map<number, string>>();
  const order = [...slots.keys()].sort((a, b) => Number(slots[b].core) - Number(slots[a].core) || a - b);
  for (const at of order) {
    for (const region of slots[at].template.leads) {
      // Nothing left to do for it, front delts after chest pressing say: no lift of its own.
      if ((remaining.get(region) ?? 0) + 1e-9 < SHORT_MIN) continue;
      if (slots[at].items.some((item) => regionsOf(ctx.input.exercises.get(item.exerciseId)!).main.includes(region))) continue;
      const pool = ranked(
        ctx,
        ctx.candidates.filter((e) => e.compound && usable(ctx, e) && regionsOf(e).main.includes(region)),
        (a, b) => (ctx.done.has(a.id) ? byRecent(ctx)(a, b) : byDifficulty(a, b)),
      );
      if (!turns.has(region)) turns.set(region, rotate ? leadTurns(ctx, slots, region, pool) : new Map());
      // The user's own leads take turns; then another slot's lift for the region goes later, when the
      // user has done something else for it.
      const taken = used.get(region) ?? new Set();
      const turn = pool.find((e) => e.id === turns.get(region)!.get(at) && !taken.has(e.id));
      const fresh = pool.filter((e) => e !== turn && !taken.has(e.id) && ctx.done.has(e.id));
      const list = [...(turn ? [turn] : []), ...fresh, ...pool.filter((e) => e !== turn && !fresh.includes(e))];
      // Main lifts are sized for the week's own target: last week's carry comes as added work (`fillDeficits()`).
      const derived = derivedSets(ownNeed(ctx.targets.get(region)!), slotsTraining(slots, region), 1);
      const placed = tryPlace(ctx, slots, at, list, derived, remaining, () => ({ code: 'mainLift', region }), true);
      if (placed) used.set(region, taken.add(placed.id));
    }
  }
}

/**
 * The region to fill next: Focus first, then normal, then Maintain; within a tier the furthest short.
 * The week's own targets come first: what's left of a region only for last week's carry comes after
 * every region still short of its own.
 */
function nextRegion(ctx: Context, remaining: Map<BodyRegion, number>, given: Set<BodyRegion>): BodyRegion | undefined {
  const open = BODY_REGIONS.filter((region) => !given.has(region) && ctx.targets.get(region)!.need > 0 && (remaining.get(region) ?? 0) + 1e-9 >= SHORT_MIN);
  const frontLast = (region: BodyRegion) => Number(region === 'frontDelts');
  const own = (region: BodyRegion) => remaining.get(region)! - (ctx.targets.get(region)!.carry ?? 0);
  const carryOnly = (region: BodyRegion) => Number(own(region) + 1e-9 < SHORT_MIN);
  const left = (region: BodyRegion) => (carryOnly(region) ? remaining.get(region)! : own(region));
  return open.sort(
    (a, b) =>
      carryOnly(a) - carryOnly(b) ||
      tierOf(ctx.input.goals[a]) - tierOf(ctx.input.goals[b]) ||
      frontLast(a) - frontLast(b) ||
      left(b) - left(a) ||
      BODY_REGIONS.indexOf(a) - BODY_REGIONS.indexOf(b),
  )[0];
}

/** Weighted sets planned for a region across the week. */
const plannedFor = (slots: WorkSlot[], region: BodyRegion) => slots.reduce((sum, slot) => sum + regionSetsOf(slot, region), 0);

/** A set more on an exercise mainly for `region`, when the slot has six already. */
function setMore(ctx: Context, slots: WorkSlot[], at: number, region: BodyRegion, remaining: Map<BodyRegion, number>): boolean {
  const slot = slots[at];
  const target = ctx.targets.get(region)!;
  const range = regionRange(region, ctx.input.goals[region]);
  if (rangePlace(plannedFor(slots, region) + (ctx.input.week?.get(region) ?? 0), range) === 'high') return false;
  for (const item of slot.items) {
    const exercise = ctx.input.exercises.get(item.exerciseId)!;
    if (!regionsOf(exercise).main.includes(region) || item.sets >= MAX_WORK_SETS || difficultyOf(exercise) === 'hard') continue;
    // Never on a first time: that's for finding a working weight (FIRST_TIME_SETS).
    if (item.setSource === 'first' || ctx.input.lastSetDrop?.has(exercise.id) || ctx.input.limits.careful.has(exercise.id) || roomFor(slot, exercise) < 1) continue;
    if (target.need <= 0) continue;
    item.sets++;
    item.extraSets = (item.extraSets ?? 0) + 1;
    item.extraFor = region;
    addSets(slot, exercise, 1, remaining);
    return true;
  }
  return false;
}

/**
 * 2. Deficits: an isolation exercise for the region furthest short, in the first slot it fits, core
 * slots first: a reserve only gets what they can't take, even by trimming spare sets (`withSpare()`).
 * `spread`: every region still short of its own target first gets one chance at a core slot, in the
 * same order, before any region gets a second exercise. Otherwise a big region's later fillers take
 * the core slots' places (MAX_SLOT_EXERCISES) and leave the small muscles and the lower back to a
 * reserve the user may skip. Then the regions fill as without it.
 */
function fillDeficits(ctx: Context, slots: WorkSlot[], remaining: Map<BodyRegion, number>, rotate: boolean, spread: boolean): void {
  if (spread) {
    const tried = new Set<BodyRegion>();
    for (;;) {
      const region = nextRegion(ctx, remaining, tried);
      if (!region) break;
      tried.add(region);
      // Last week's carry comes after the week's own needs: not here.
      if (remaining.get(region)! - (ctx.targets.get(region)!.carry ?? 0) + 1e-9 < SHORT_MIN) continue;
      // A main lift (or the user's choice) in a core slot is the region's first exercise already.
      const inCore = slots.some((slot) => slot.core && slot.items.some((item) => regionsOf(ctx.input.exercises.get(item.exerciseId)!).main.includes(region)));
      if (inCore) continue;
      fillRegion(ctx, slots, region, remaining, rotate, true);
    }
  }
  const given = new Set<BodyRegion>();
  for (;;) {
    const region = nextRegion(ctx, remaining, given);
    if (!region) return;
    if (!fillRegion(ctx, slots, region, remaining, rotate, false)) given.add(region);
  }
}

/** One exercise (or a set more) for `region`: core slots first, a reserve only for what they can't take. `coreOnly`: no reserve. */
function fillRegion(ctx: Context, slots: WorkSlot[], region: BodyRegion, remaining: Map<BodyRegion, number>, rotate: boolean, coreOnly: boolean): boolean {
  {
    const pool = ranked(
      ctx,
      ctx.candidates.filter((e) => usable(ctx, e) && regionsOf(e).main.includes(region)),
      (a, b) => byDifficulty(a, b) || (rotate ? byLeastRecent(ctx, slots) : byRecent(ctx))(a, b),
    );
    const short = Math.floor(remaining.get(region)! + 1e-9);
    const goal = ctx.input.goals[region];
    // The week's own target is met: what comes now is for last week's carry, and says so.
    const carry = ctx.targets.get(region)!.carry ?? 0;
    const forLastWeek = carry > 0 && remaining.get(region)! - carry + 1e-9 < SHORT_MIN;
    let placed = false;
    // Core slots first, the lightest first, so the week's workouts come out about as long as each other.
    // A slot with something for it already comes after the rest, so the work spreads over the week.
    const hasOwn = (at: number) => slots[at].items.some((item) => !item.main && regionsOf(ctx.input.exercises.get(item.exerciseId)!).main.includes(region));
    // Then the most time to spare (the fewest sets): the short day of a week of long ones takes the calf
    // raise, say, whose light isolation costs no points (`cappedPoints()`), only time.
    const order = [...slots.keys()].sort(
      (a, b) => Number(slots[b].core) - Number(slots[a].core) || Number(hasOwn(a)) - Number(hasOwn(b)) || slots[a].sets - slots[b].sets || a - b,
    );
    // A core slot's first chance takes small muscles (the arms too) whatever its kind, as a reserve
    // refilled at the week's end does (`replanSlots()`): pairing still keeps them off a day beside their chain's.
    const fits = (at: number) => (allows(slots[at], region) || (coreOnly && SMALL_REGIONS.includes(region))) && regionSetsOf(slots[at], region) + 1 <= SESSION_REGION_SETS.high;
    const attempt = (at: number): boolean => {
      const before = new Map(slots[at].items.map((item) => [item, item.sets]));
      const done = attemptIn(at);
      if (done && forLastWeek) {
        for (const item of slots[at].items) {
          const was = before.get(item);
          if (was === undefined || (item.sets > was && item.extraFor === region)) item.carried = region;
        }
      }
      return done;
    };
    const attemptIn = (at: number): boolean => {
      const helperWork = 0;
      const sharing = 1 + slots[at].items.filter((item) => regionsOf(ctx.input.exercises.get(item.exerciseId)!).main.includes(region)).length;
      const derived = derivedSets(remaining.get(region)!, 1, sharing, helperWork);
      const reason = (): PlanReason =>
        !slots[at].core ? { code: 'topUp', region } : goal === 'focus' ? { code: 'focus', region } : { code: 'short', region, sets: short };
      return (
        !!tryPlace(ctx, slots, at, pool.filter((e) => !slots[at].items.some((item) => item.exerciseId === e.id)), derived, remaining, reason, false) ||
        (slots[at].items.length >= MAX_SLOT_EXERCISES && setMore(ctx, slots, at, region, remaining))
      );
    };
    // No slot had room: sets past what other regions need make room, in the same slot order. Core
    // slots make room before a reserve is tried at all.
    for (const core of coreOnly ? [true] : [true, false]) {
      const these = order.filter((at) => slots[at].core === core);
      for (const at of these) {
        if (placed) break;
        if (fits(at)) placed = attempt(at);
      }
      for (const at of these) {
        if (placed) break;
        if (fits(at) && slots[at].items.length < MAX_SLOT_EXERCISES) placed = withSpare(ctx, slots[at], remaining, () => attempt(at));
      }
    }
    return placed;
  }
}

/**
 * Sets of a filler past what every region it trains still needs, down to MIN_EXERCISE_SETS: a region
 * still short may have them. Never the user's own count, a main lift, a set more, or what the user chose.
 */
function spareSets(ctx: Context, item: PlanItem, remaining: Map<BodyRegion, number>): number {
  if (item.main || item.extraSets || item.setSource === 'own' || USERS.includes(item.reason.code) || item.reason.code === 'sometimes') return 0;
  const work = regionsOf(ctx.input.exercises.get(item.exerciseId)!);
  let spare = item.sets - MIN_EXERCISE_SETS;
  for (const region of BODY_REGIONS) {
    const weight = weightOf(work, region);
    if (weight && ctx.targets.get(region)!.need > 0) spare = Math.min(spare, Math.floor(-(remaining.get(region) ?? 0) / weight + 1e-9));
  }
  return Math.max(0, spare);
}

/**
 * Makes room for MIN_EXERCISE_SETS in `slot` from its fillers' spare sets, the most spare first, and
 * runs `place`. When that places nothing, or there isn't enough spare, the slot is left as it was.
 * A trimmed filler's count is then worked out from the week.
 */
function withSpare(ctx: Context, slot: WorkSlot, remaining: Map<BodyRegion, number>, place: () => boolean): boolean {
  let lacking = MIN_EXERCISE_SETS - (slot.maxSets - slot.sets);
  if (lacking <= 0) return false;
  const spare = slot.items.map((item) => ({ item, spare: spareSets(ctx, item, remaining) })).filter((s) => s.spare > 0).sort((a, b) => b.spare - a.spare);
  if (spare.reduce((sum, s) => sum + s.spare, 0) < lacking) return false;
  const trimmed: { item: PlanItem; sets: number; source: SetSource }[] = [];
  for (const { item, spare: n } of spare) {
    if (lacking <= 0) break;
    const cut = Math.min(n, lacking);
    trimmed.push({ item, sets: cut, source: item.setSource });
    item.sets -= cut;
    item.setSource = 'derived';
    addSets(slot, ctx.input.exercises.get(item.exerciseId)!, -cut, remaining);
    lacking -= cut;
  }
  if (place()) return true;
  for (const { item, sets, source } of trimmed) {
    item.sets += sets;
    item.setSource = source;
    addSets(slot, ctx.input.exercises.get(item.exerciseId)!, sets, remaining);
  }
  return false;
}

/** Reasons for what the user chose: nothing else takes their place. */
export const USERS: readonly PlanReason['code'][] = ['locked', 'added', 'swapped'];

/** 4. Sometimes: one due exercise a week, in a slot that trains its muscle, in place of a filler for it, or on top. */
function placeSometimes(ctx: Context, slots: WorkSlot[], remaining: Map<BodyRegion, number>): void {
  const due = ctx.input.sometimes?.due ?? [];
  for (const id of due) {
    const exercise = ctx.input.exercises.get(id);
    if (!exercise || ctx.excluded.has(id)) continue;
    const main = regionsOf(exercise).main;
    for (let at = 0; at < slots.length; at++) {
      const slot = slots[at];
      if (!main.some((region) => allows(slot, region)) || slot.items.some((item) => item.exerciseId === id) || removedFrom(ctx, slot, id)) continue;
      if (!spineAllows(slots, at, exercise)) continue;
      // A filler for the same region, else the last one for the same group (glutes and legs, say).
      const fillers = slot.items.map((item, i) => ({ item, i, other: ctx.input.exercises.get(item.exerciseId)! })).filter(({ item }) => !item.main && !USERS.includes(item.reason.code));
      const sameRegion = fillers.find(({ other }) => regionsOf(other).main.some((region) => main.includes(region)));
      const sameGroup = fillers.filter(({ other }) => groupOf(other.muscle) === groupOf(exercise.muscle)).at(-1);
      const replace = (sameRegion ?? sameGroup)?.i ?? -1;
      const reason: PlanReason = { code: 'sometimes', ...(ctx.input.sometimes!.lastDone.get(id) && { last: ctx.input.sometimes!.lastDone.get(id) }) };
      if (replace >= 0) {
        const [out] = slot.items.splice(replace, 1);
        const outExercise = ctx.input.exercises.get(out.exerciseId)!;
        slot.points -= difficultyPoints(outExercise);
        addSets(slot, outExercise, -out.sets, remaining);
        creditSets(outExercise, -firstTimeCredit(out), remaining);
        const count = setsFor(ctx, exercise, out.sets);
        place(ctx, slot, exercise, { sets: Math.min(count.sets, Math.max(1, roomFor(slot, exercise))), ...sourceOf(count, roomFor(slot, exercise)), main: false, reason }, remaining);
        return;
      }
      if (slot.items.length < MAX_SLOT_EXERCISES && roomFor(slot, exercise) >= MIN_EXERCISE_SETS) {
        const region = main[0];
        const count = setsFor(ctx, exercise, derivedSets(Math.max(0, remaining.get(region) ?? 0), 1, 1));
        place(ctx, slot, exercise, { sets: Math.min(count.sets, roomFor(slot, exercise)), ...sourceOf(count, roomFor(slot, exercise)), main: false, reason }, remaining);
        return;
      }
    }
  }
}

/** The last day `region` had work from an exercise mainly for it, or none. */
function lastTrained(ctx: Context, region: BodyRegion): string | undefined {
  let last: string | undefined;
  for (const [id, date] of ctx.lastDone) {
    const exercise = ctx.input.exercises.get(id);
    if (exercise && regionsOf(exercise).main.includes(region) && (!last || date > last)) last = date;
  }
  return last;
}

/** Regions on goal 'rare' due for their now-and-then exercise: nothing for them in RARE_DAYS, this week included. */
export function rareDue(ctx: Pick<Context, 'input' | 'lastDone' | 'paused'>, region: BodyRegion): boolean {
  if (ctx.input.goals[region] !== 'rare' || ctx.paused.has(region) || (ctx.input.week?.get(region) ?? 0) >= SHORT_MIN) return false;
  const last = lastTrained(ctx as Context, region);
  return !last || daysBetween(last, ctx.input.today) >= RARE_DAYS;
}

/**
 * Rare regions: one exercise each once it's due (`rareDue()`), mainly for it, in a slot that trains it
 * and has time to spare within the longest workout (`maxMinutes`), the most spare first. With no room,
 * it waits: never a longer workout or a dropped exercise for it. Its sets don't count towards what the
 * goals need (`needed()`), so it never makes a week's workouts longer than they'd be without it.
 */
function placeRare(ctx: Context, slots: WorkSlot[], remaining: Map<BodyRegion, number>): void {
  const limit = maxSetsIn(Math.max(MIN_LENGTH, Math.min(MAX_LENGTH, ctx.input.maxMinutes)), ctx.input.minutesPerSet);
  for (const region of BODY_REGIONS) {
    if (!rareDue(ctx, region)) continue;
    if (slots.some((slot) => slot.items.some((item) => regionsOf(ctx.input.exercises.get(item.exerciseId)!).main.includes(region)))) continue;
    const pool = ranked(
      ctx,
      ctx.candidates.filter((e) => usable(ctx, e) && regionsOf(e).main.includes(region)),
      (a, b) => byDifficulty(a, b) || byRecent(ctx)(a, b),
    );
    const derived = derivedSets(regionRange(region).low, 1, 1);
    const order = [...slots.keys()].filter((at) => allows(slots[at], region)).sort((a, b) => slots[a].sets - slots[b].sets || a - b);
    for (const at of order) {
      const slot = slots[at];
      const own = slot.maxSets;
      slot.maxSets = Math.min(own, limit);
      const placed = tryPlace(ctx, slots, at, pool, derived, remaining, () => ({ code: 'rare', region }), false);
      slot.maxSets = own;
      if (placed) break;
    }
  }
}

/** Order in a slot: main lifts as the template leads, then compounds, then isolation; then pairing's rule 4. */
function orderSlot(ctx: Context, slot: WorkSlot): void {
  const exercises = ctx.input.exercises;
  const rank = (item: PlanItem) => {
    const exercise = exercises.get(item.exerciseId)!;
    if (item.main) {
      const lead = slot.template.leads.findIndex((region) => regionsOf(exercise).main.includes(region));
      return lead < 0 ? 0 : lead;
    }
    return exercise.compound ? 10 : 20;
  };
  const sorted = slot.items.map((item, i) => ({ item, i })).sort((a, b) => rank(a.item) - rank(b.item) || a.i - b.i);
  const ids = orderForDay(
    sorted.map(({ item }) => item.exerciseId),
    exercises,
  );
  const byId = new Map(slot.items.map((item) => [item.exerciseId, item]));
  slot.items = ids.map((id) => byId.get(id)!);
}

interface Fill {
  slots: PlanSlot[];
  remaining: Map<BodyRegion, number>;
}

/** What a goal weighs when choosing core days and splits: Focus most, Maintain least. */
const GOAL_WEIGHT = (goal: string | undefined) => (goal === 'focus' ? 2 : goal === 'maintain' ? 0.5 : 1);
/** Regions a slot is for: its template's, less what joins any day (all of the big ones for full body). */
const ownRegions = (template: SlotTemplate) => template.regions.filter((region) => !ANY_DAY_REGIONS.includes(region));

/**
 * How much a slot matters for the goals: the goal-weighted need of the regions it's for, each shared
 * by the slots that train it. The most important ones are core; the rest are reserve.
 */
function importance(ctx: Context, templates: SlotTemplate[], at: number): number {
  return ownRegions(templates[at]).reduce((sum, region) => {
    const sharing = templates.filter((t) => ownRegions(t).includes(region)).length;
    return sum + (GOAL_WEIGHT(ctx.input.goals[region]) * ownNeed(ctx.targets.get(region)!)) / sharing;
  }, 0);
}

/**
 * One fill of `templates`, each slot within `maxSets` work sets. The `core` most important slots are
 * core. `fixed`: the slots' own letters and core flags, for the rest of a week rebuilt (`replanSlots()`).
 *
 * Variety never costs the goals: the main lifts' turns and the accessories' rotation stand only when
 * they leave the week no further short (goal-weighted) and no more days light than the user's latest
 * picks would (`fillOnce(…, false)`, the fill before rotation). Otherwise that fill stands.
 */
function fillWeek(ctx: Context, templates: SlotTemplate[], core: number, maxSets: number, fixed?: { letters: string[]; core: boolean[] }): Fill {
  const plain = fillOnce(ctx, templates, core, maxSets, fixed, false);
  if (ctx.input.variety === false) return plain;
  const rotated = fillOnce(ctx, templates, core, maxSets, fixed, true);
  return costsMore(ctx, rotated, plain) ? plain : rotated;
}

/** Goal-weighted sets a fill leaves short, as options are costed. */
const fillCost = (ctx: Context, fill: Fill) => shortOf(ctx, fill.remaining, true).reduce((sum, s) => sum + s.sets * GOAL_WEIGHT(ctx.input.goals[s.region]), 0);
const lightDays = (fill: Fill) => fill.slots.filter((slot) => slot.light).length;
/** `fill` leaves the week further short (goal-weighted) or more days light than `than`. */
const costsMore = (ctx: Context, fill: Fill, than: Fill) => fillCost(ctx, fill) > fillCost(ctx, than) + 1e-9 || lightDays(fill) > lightDays(than);

/**
 * `fillWeek()`'s fill, with the variety of `rotate` or the user's latest picks first. With a reserve
 * in the week, the core slots take one exercise for every short region before any region a second
 * (`fillDeficits()`), so a skipped reserve leaves less short; that fill stands unless it costs the
 * whole week's goals, as variety's does.
 */
function fillOnce(ctx: Context, templates: SlotTemplate[], core: number, maxSets: number, fixed: { letters: string[]; core: boolean[] } | undefined, rotate: boolean): Fill {
  const plain = fillWith(ctx, templates, core, maxSets, fixed, rotate, false);
  if (!plain.slots.some((slot) => slot.core) || plain.slots.every((slot) => slot.core)) return plain;
  const spread = fillWith(ctx, templates, core, maxSets, fixed, rotate, true);
  return costsMore(ctx, spread, plain) ? plain : spread;
}

function fillWith(ctx: Context, templates: SlotTemplate[], core: number, maxSets: number, fixed: { letters: string[]; core: boolean[] } | undefined, rotate: boolean, spread: boolean): Fill {
  const rank = [...templates.keys()].sort((a, b) => importance(ctx, templates, b) - importance(ctx, templates, a) || a - b);
  const isCore = new Set(rank.slice(0, core));
  const slots = templates.map((template, i) => newSlot(template, i, fixed ? fixed.core[i] : isCore.has(i), maxSets, fixed?.letters[i]));
  const remaining = new Map([...ctx.targets.values()].map((t) => [t.region, t.need]));
  placeLocks(ctx, slots, remaining);
  placeKept(ctx, slots, remaining);
  placeMainLifts(ctx, slots, remaining, rotate);
  fillDeficits(ctx, slots, remaining, rotate, spread);
  placeSometimes(ctx, slots, remaining);
  placeRare(ctx, slots, remaining);
  applySwaps(ctx, slots, remaining);
  for (const slot of slots) {
    orderSlot(ctx, slot);
    slot.minutes = roundUp(slot.sets * ctx.input.minutesPerSet, MINUTES_ROUND);
    if (!worthTheTrip(slot.items, ownRegions(slot.template), Math.min(ctx.daySets, slot.maxSets), ctx.input.exercises)) slot.light = true;
  }
  return { slots: slots.map(({ regionSets: _, spine: __, maxSets: ___, template: ____, ...slot }) => slot), remaining };
}

/**
 * Worth the trip, as a limitation's light day reads it (next.ts): at least MIN_LIGHT_EXERCISES
 * exercises for what the slot is for (`own`), with at least LIGHT_DAY_SHARE of a normal day's work
 * sets on them (`normal`: `PlannedWeek.daySets`, within the slot's room). A first time counts at the
 * sets it would have had (`firstTimeOf`): a week of new exercises isn't a week of light days.
 */
export function worthTheTrip(items: readonly Pick<PlanItem, 'exerciseId' | 'sets' | 'firstTimeOf'>[], own: readonly BodyRegion[], normal: number, exercises: ReadonlyMap<string, Exercise>): boolean {
  const mine = items.filter((item) => {
    const exercise = exercises.get(item.exerciseId);
    return !!exercise && regionsOf(exercise).main.some((region) => own.includes(region));
  });
  const sets = mine.reduce((sum, item) => sum + item.sets + firstTimeCredit(item), 0);
  return mine.length >= MIN_LIGHT_EXERCISES && sets + 1e-9 >= LIGHT_DAY_SHARE * normal;
}

/** The regions a planned slot is for, from its kind (and its groups, for one of the user's own types). */
export function slotRegions(slot: Pick<PlanSlot, 'kind' | 'groups'>): BodyRegion[] {
  return ownRegions(slot.kind === 'own' ? ownTemplate(slot.groups ?? []) : fixedTemplate(slot.kind));
}

const roundUp = (n: number, step: number) => Math.ceil(n / step - 1e-9) * step;

// ---------- Step 4. Options ----------

/**
 * Sets short per region. `withCarry`: last week's carry counts too, as the fill weighs it; without, only
 * the week's own targets, so the carry never adds a day, lengthens a lever or reads as the goals not
 * fitting: it only raises what the chosen days try to fill.
 */
function shortOf(ctx: Context, remaining: Map<BodyRegion, number>, withCarry = false): PlanOption['short'] {
  return BODY_REGIONS.flatMap((region) => {
    const target = ctx.targets.get(region)!;
    // Under a set is what helpers' half sets leave over, not short.
    const sets = Math.floor((remaining.get(region) ?? 0) - (withCarry ? 0 : (target.carry ?? 0)) + 1e-9);
    return target.need > 0 && sets >= SHORT_MIN ? [{ region, sets }] : [];
  }).sort((a, b) => b.sets - a.sets || BODY_REGIONS.indexOf(a.region) - BODY_REGIONS.indexOf(b.region));
}

const BIG_GROUPS: readonly MuscleGroup[] = ROTATION_GROUPS;

function optionOf(ctx: Context, fill: Fill, minutesNeeded: number): PlanOption {
  const exercises = ctx.input.exercises;
  const mains = (slot: PlanSlot) => new Set(slot.items.flatMap((item) => regionsOf(exercises.get(item.exerciseId)!).main));
  const slotMains = fill.slots.map(mains);
  // Against the week's own targets, as `short` is: the carry is on top.
  const cover: RegionCover[] = BODY_REGIONS.map((region) => {
    const target = ctx.targets.get(region)!;
    const need = ownNeed(target);
    return { region, need, planned: Math.round((target.need - (fill.remaining.get(region) ?? 0)) * 100) / 100, slots: slotMains.filter((set) => set.has(region)).length };
  });
  const short = shortOf(ctx, fill.remaining);
  // Calves join any day: they don't make a legs day.
  const big = (region: BodyRegion) => !ANY_DAY_REGIONS.includes(region);
  const twice = BIG_GROUPS.filter((group) => slotMains.filter((set) => [...set].some((region) => big(region) && groupOf(MUSCLE_OF[region]) === group)).length >= 2);
  const label: LabelPart[] = [];
  if (twice.length) label.push({ code: 'twice', groups: [...twice] });
  else if (cover.some((c) => c.need) && cover.every((c) => !c.need || c.slots >= 1)) label.push({ code: 'onceEach' });
  if (short.length) label.push({ code: 'short', regions: short.map((s) => s.region) });
  const longest = Math.max(0, ...fill.slots.map((slot) => slot.minutes));
  return { slots: fill.slots.length, minutes: longest, minutesNeeded, plan: fill.slots, cover, short, label };
}

const shortTotal = (option: PlanOption) => option.short.reduce((sum, s) => sum + s.sets, 0);
const maxSetsIn = (minutes: number, perSet: number) => Math.max(1, Math.floor(minutes / perSet + 1e-9));

/** A light day costs a split as much as this many sets short. */
export const LIGHT_DAY_COST = 8;

/** The big groups a template's main lifts are for, as a rotation type would name them. */
function signature(template: SlotTemplate): string {
  return ROTATION_GROUPS.filter((group) => template.leads.some((region) => groupOf(MUSCLE_OF[region]) === group)).join('+');
}

/** The splits to try for `n` slots, each with how unlike the user's own types it is. */
function candidates(ctx: Context, n: number): { templates: SlotTemplate[]; unlike: number }[] {
  const cached = ctx.splits.get(n);
  if (cached) return cached;
  const { split, exercises } = ctx.input;
  const workouts = ownWorkouts(ctx.input);
  const today = ownUntil(ctx.input);
  const own = split === 'auto' || n !== 3 ? ownSplit(n, workouts, exercises, today) : undefined;
  const list = [...(own ? [own] : []), ...fixedSplits(n, split, workouts, exercises).map((kinds) => kinds.map(fixedTemplate))];
  const result = list.map((templates) => ({ templates, unlike: templates.filter((t) => !ctx.ownTypes.has(signature(t))).length }));
  ctx.splits.set(n, result);
  return result;
}

/** The fill with no time limit, and how long its longest workout is. */
function needed(ctx: Context, templates: SlotTemplate[], core: number): { fill: Fill; minutes: number } {
  const fill = fillWeek(ctx, templates, core, Infinity);
  // A rare region's exercise only takes time to spare: it never sets how long the goals need.
  const sets = Math.max(0, ...fill.slots.map((slot) => slot.sets - slot.items.reduce((sum, item) => sum + (item.reason.code === 'rare' ? item.sets : 0), 0)));
  return { fill, minutes: roundUp(sets * ctx.input.minutesPerSet, MINUTES_ROUND) };
}

/**
 * `templates` as long as the goals need, up to `limit` minutes. A reserve day that isn't worth the
 * trip isn't a day: the week is filled again without it, so its work goes into the other days where
 * it fits, and what doesn't is `notPlaced`. The option then has fewer days. A core day that isn't
 * worth the trip stays `light` here: `bestOption()` rejects the split for it.
 */
function optionWith(ctx: Context, templates: SlotTemplate[], core: number, limit: number): PlanOption {
  let list = templates;
  let option = fillOption(ctx, list, core, limit);
  const dropped: PlanItem[] = [];
  for (;;) {
    // One day at a time, the one with the least work first: the others may take its work and pass.
    const light = option.plan.flatMap((slot, i) => (slot.light && !slot.core ? [i] : []));
    if (!light.length || list.length <= 1) break;
    const drop = light.reduce((at, i) => (option.plan[i].sets < option.plan[at].sets ? i : at));
    dropped.push(...option.plan[drop].items);
    list = list.filter((_, i) => i !== drop);
    option = fillOption(ctx, list, Math.min(core, list.length), limit);
  }
  const planned = new Set(option.plan.flatMap((slot) => slot.items.map((item) => item.exerciseId)));
  const notPlaced = dropped.filter((item) => !planned.has(item.exerciseId)).map(({ exerciseId, sets }) => ({ exerciseId, sets }));
  return notPlaced.length ? { ...option, notPlaced } : option;
}

function fillOption(ctx: Context, templates: SlotTemplate[], core: number, limit: number): PlanOption {
  const free = needed(ctx, templates, core);
  const capped = () => optionOf(ctx, fillWeek(ctx, templates, core, maxSetsIn(limit, ctx.input.minutesPerSet)), free.minutes);
  if (free.minutes > limit) return capped();
  const option = optionOf(ctx, free.fill, free.minutes);
  // With no limit the work can pile onto some days and leave another light; filled within the
  // longest workout it spreads, so that fill stands in when it keeps every day worth the trip.
  if (option.plan.some((slot) => slot.light)) {
    const spread = capped();
    if (!spread.plan.some((slot) => slot.light)) return spread;
  }
  return option;
}

/** What an option costs the goals: goal-weighted sets short, and LIGHT_DAY_COST a light day kept (see bestOption()). */
function cost(ctx: Context, option: PlanOption): number {
  const short = option.short.reduce((sum, s) => sum + s.sets * GOAL_WEIGHT(ctx.input.goals[s.region]), 0);
  return short + LIGHT_DAY_COST * option.plan.filter((slot) => slot.light).length;
}

/**
 * Every day worth the trip. A day the user made light by removing its exercises this week doesn't
 * reject the split: it stays, with its note on План недели.
 */
const allWorthIt = (ctx: Context, option: PlanOption) => option.plan.every((slot) => !slot.light || ctx.removed.has(slot.letter));

/**
 * `n` workouts up to `limit` minutes, in the split that serves the goals best. A split with a day that
 * isn't worth the trip is rejected (the owner's rule: never a trip to the gym for one exercise); when
 * no split for `n` passes, `n` isn't offered and the best of fewer days that passes stands in. When no
 * count passes at all, `n` stays, its light days costed. Among those that pass: the least cost, the
 * most like the user's own types, the usual split. Returns the templates
 * too, so a pinned count's shorter lengths keep the same split.
 */
function bestOption(ctx: Context, n: number, core: number, limit: number): { option: PlanOption; templates: SlotTemplate[]; passes: boolean } {
  const key = `${n}/${core}/${limit}`;
  const cached = ctx.best.get(key);
  if (cached) return cached;
  let best: { option: PlanOption; templates: SlotTemplate[]; passes: boolean; cost: number; unlike: number } | undefined;
  for (const { templates, unlike } of candidates(ctx, n)) {
    const option = optionWith(ctx, templates, core, limit);
    const passes = allWorthIt(ctx, option);
    const c = Math.round(cost(ctx, option) * 100) / 100;
    const better = !best || (passes && !best.passes) || (passes === best.passes && (c < best.cost || (c === best.cost && unlike < best.unlike)));
    if (better) best = { option, templates, passes, cost: c, unlike };
  }
  // Fewer days stand in only when they pass. When no count does (days the user's own usual difficulty
  // can't fill with enough exercises), the count asked for stays, its light days costed: never a
  // week cut to one light day.
  let result: { option: PlanOption; templates: SlotTemplate[]; passes: boolean } = best!;
  if (!best!.passes && n > 1) {
    const fewer = bestOption(ctx, n - 1, Math.min(core, n - 1), limit);
    if (fewer.passes) result = fewer;
  }
  ctx.best.set(key, result);
  return result;
}

const optionFor = (ctx: Context, n: number, core: number, limit: number) => bestOption(ctx, n, core, limit).option;

/** The day counts a range offers. */
function counts(days: PlannerInput['days']): number[] {
  const min = Math.max(1, Math.min(MAX_SLOTS, days.min || days.max || 1));
  const max = Math.max(min, Math.min(MAX_SLOTS, days.max || min));
  return Array.from({ length: max - min + 1 }, (_, i) => min + i);
}

/**
 * The week's options. A range gives one per day count, and with `more` one count past it when none
 * in the range meets the goals. A pinned count gives lengths at that count, LENGTH_STEP apart, up to
 * the longest the goals need within `maxMinutes`. Each option lengthens its workouts up to
 * `maxMinutes` before leaving a goal short. Recommended: the fewest days (or shortest workouts) with
 * nothing short, else the least short, ties to fewer days (or shorter). When nothing fits, `doesntFit`
 * says what the goals need and what would help; nothing changes until the user picks.
 */
export function planWeek(input: PlannerInput): PlannedWeek {
  if (input.carry?.size) return withCarry(input);
  const ctx = context(input);
  const maxMinutes = Math.max(MIN_LENGTH, Math.min(MAX_LENGTH, input.maxMinutes));
  const pinned = input.days.pinned !== undefined ? Math.max(1, Math.min(MAX_SLOTS, Math.round(input.days.pinned))) : undefined;
  const options: PlanOption[] = [];
  // The count and core days each option was asked for: one that folded into fewer days is still read
  // at that count by the levers, so "longer" says what the planner would really give.
  const asked = new Map<PlanOption, { n: number; core: number }>();
  let tried: number;
  if (pinned !== undefined) {
    tried = pinned;
    const chosen = bestOption(ctx, pinned, pinned, maxMinutes);
    const free = needed(ctx, chosen.templates, pinned);
    const top = free.minutes <= maxMinutes ? free.minutes : maxMinutes;
    const topStep = Math.max(MIN_LENGTH, roundUp(top, LENGTH_STEP));
    const lengths = Array.from({ length: LENGTH_OPTIONS - 1 }, (_, i) => topStep - (LENGTH_OPTIONS - 1 - i) * LENGTH_STEP).filter((m) => m >= MIN_LENGTH && m < top);
    // A length whose days aren't all worth the trip folds into fewer days: not offered at this count.
    for (const length of lengths) {
      const option = optionWith(ctx, chosen.templates, pinned, length);
      if (option.slots === chosen.option.slots) {
        options.push(option);
        optionLimit.set(option, length);
      }
    }
    options.push(chosen.option);
    optionLimit.set(chosen.option, maxMinutes);
    for (const option of options) asked.set(option, { n: pinned, core: pinned });
  } else {
    const range = counts(input.days);
    const core = range[0];
    // A count whose extra day was too light to go for comes back with fewer days: shown once.
    const add = (n: number) => {
      const option = optionFor(ctx, n, core, maxMinutes);
      if (options.some((o) => o.slots === option.slots)) return;
      options.push(option);
      optionLimit.set(option, maxMinutes);
      asked.set(option, { n, core });
    };
    for (const n of range) add(n);
    tried = range[range.length - 1];
    if (input.days.more && !options.some((o) => !o.short.length) && tried < MAX_SLOTS) {
      tried++;
      add(tried);
    }
    // A count that folded into a smaller one not in the range comes in its place by day count.
    options.sort((a, b) => a.slots - b.slots);
  }
  // What each short option would need, read the same way as the doesn't-fit lever.
  for (const option of options) {
    if (!option.short.length) continue;
    const { n, core } = asked.get(option)!;
    const longer = longerFor(ctx, n, core, maxMinutes);
    if (longer) {
      option.longer = longer.minutes;
      if (longer.short.length) option.longerShort = longer.short;
    }
  }
  const fits = options.findIndex((o) => !o.short.length);
  const recommended =
    fits >= 0 ? fits : options.reduce((best, o, i) => (shortTotal(o) < shortTotal(options[best]) ? i : best), 0);
  const result: PlannedWeek = {
    targets: [...ctx.targets.values()],
    daySets: ctx.daySets,
    paused: BODY_REGIONS.filter((region) => ctx.paused.has(region)),
    pinned: pinned !== undefined,
    options,
    recommended,
  };
  if (fits < 0) result.doesntFit = doesntFit(ctx, tried, asked.get(options[recommended])!.core, maxMinutes, options[recommended]);
  return result;
}

/** The longest workout each option was filled within. */
const optionLimit = new WeakMap<PlanOption, number>();

/**
 * The week with last week's carry (`PlannerInput.carry`): days, split, lengths, levers and the
 * recommendation come from the week's own targets, as with no carry; each option's days are then
 * filled again with the carry on top, within the same longest workout. The carry only raises what
 * those days try to fill: never a day more, a longer lever, or a goal that reads as not fitting. A
 * fill that would leave the week's own targets further short, or a day more light, isn't taken.
 */
function withCarry(input: PlannerInput): PlannedWeek {
  const { carry: _, ...own } = input;
  const plain = planWeek(own);
  const ctx = context(input);
  const options = plain.options.map((option) => {
    if (!option.plan.length) return option;
    const limit = optionLimit.get(option) ?? Math.max(MIN_LENGTH, Math.min(MAX_LENGTH, input.maxMinutes));
    const templates = option.plan.map((slot) => (slot.kind === 'own' ? ownTemplate(slot.groups ?? []) : fixedTemplate(slot.kind)));
    const fixed = { letters: option.plan.map((slot) => slot.letter), core: option.plan.map((slot) => slot.core) };
    const fill = fillWeek(ctx, templates, option.plan.length, maxSetsIn(limit, input.minutesPerSet), fixed);
    const next = optionOf(ctx, fill, option.minutesNeeded);
    const light = (o: PlanOption) => o.plan.filter((slot) => slot.light).length;
    if (cost(ctx, next) > cost(ctx, option) + 1e-9 || light(next) > light(option)) return option;
    const { plan, cover, short, label, minutes } = next;
    return { ...option, plan, cover, short, label, minutes };
  });
  return { ...plain, targets: [...ctx.targets.values()], options };
}

/**
 * What the goals need, and the levers that would help: more days, longer workouts, trimming. Longer
 * is the shortest length up to MAX_LENGTH, LENGTH_STEP apart, that leaves the least short at the same
 * count, when that's less than now; `longerShort` is what it still leaves short. `needs` reads from
 * the same: that count and length, else the days that fit at `maxMinutes`.
 */
function doesntFit(ctx: Context, tried: number, core: number, maxMinutes: number, best: PlanOption): DoesntFit {
  const fit: DoesntFit = { needs: { slots: tried, minutes: maxMinutes }, trim: best.short.map((s) => s.region) };
  for (let n = tried + 1; n <= MAX_SLOTS; n++) {
    // Every one of the `n` days counted on, so none folds away as a light reserve.
    const option = optionFor(ctx, n, n, maxMinutes);
    // Allowing `n` days fits, even when a light extra day folds away and fewer are used.
    if (!option.short.length) {
      fit.moreDays = n;
      fit.needs = { slots: n, minutes: option.minutes };
      break;
    }
  }
  const longer = longerFor(ctx, tried, core, maxMinutes);
  if (longer) {
    fit.longer = longer.minutes;
    if (longer.short.length) fit.longerShort = longer.short;
    fit.needs = { slots: tried, minutes: longer.minutes };
  }
  return fit;
}

/**
 * The shortest length past `maxMinutes`, LENGTH_STEP apart up to MAX_LENGTH, that leaves the least
 * short with `n` workouts (`core` of them core), when that's less short than at `maxMinutes`; with
 * what it still leaves short. Cached per count and core.
 */
function longerFor(ctx: Context, n: number, core: number, maxMinutes: number): { minutes: number; short: BodyRegion[] } | undefined {
  const key = `${n}/${core}/${maxMinutes}`;
  if (ctx.longer.has(key)) return ctx.longer.get(key);
  let best = shortTotal(optionFor(ctx, n, core, maxMinutes));
  let found: { minutes: number; short: BodyRegion[] } | undefined;
  for (let minutes = roundUp(maxMinutes + 1, LENGTH_STEP); minutes <= MAX_LENGTH && best > 0; minutes += LENGTH_STEP) {
    const option = optionFor(ctx, n, core, minutes);
    if (shortTotal(option) < best) {
      best = shortTotal(option);
      found = { minutes, short: option.short.map((s) => s.region) };
    }
  }
  ctx.longer.set(key, found);
  return found;
}

// ---------- Through the week: the rest rebuilt ----------

/** A slot still to do this week, as `replanSlots()` rebuilds it. */
export type OpenSlot = Pick<PlanSlot, 'letter' | 'kind' | 'groups' | 'core'>;

export interface Replanned {
  /** The slots rebuilt, in the order given, with their letters. */
  slots: PlanSlot[];
  /** Letters of slots left with too little to be worth the trip: their work went into the others. */
  closed: string[];
}

/**
 * The rest of the week rebuilt after work that wasn't the plan's (weekPlan.ts): the open slots filled
 * again, the same kinds and letters, from what the week is still short of. `input` is the week's
 * planner input with this week's work in `week` (done sets by region weight) and this week's workouts
 * added to `workouts`, so the main lifts' turns and the accessories' rotation go on from them. Each
 * slot within `maxMinutes`, pairing between the open slots as at plan time, the user's locks and this
 * week's edits placed as ever. A slot that isn't worth the trip (`worthTheTrip()`, against `daySets`,
 * Monday's normal day) is closed and the others filled again without it, when they take its work
 * with nothing more left short; otherwise it stays, `light`. What fits nowhere stays short, and the
 * caller says so. `keep`: per letter, items placed first as they were (a reserve's still useful ones):
 * a reserve refilled once the core slots are done, the week's last chance, so small muscles
 * (SMALL_REGIONS, the arms too) may join it whatever its kind.
 */
export function replanSlots(input: PlannerInput, open: readonly OpenSlot[], daySets: number, keep?: ReadonlyMap<string, readonly PlanItem[]>): Replanned {
  const ctx = context(input);
  ctx.daySets = daySets;
  if (keep) ctx.keep = keep;
  const maxSets = maxSetsIn(Math.max(MIN_LENGTH, Math.min(MAX_LENGTH, input.maxMinutes)), input.minutesPerSet);
  const fill = (list: readonly OpenSlot[]): Fill => {
    if (!list.length) return { slots: [], remaining: new Map([...ctx.targets.values()].map((t) => [t.region, t.need])) };
    const templates = list.map((slot) => {
      const template = slot.kind === 'own' ? ownTemplate(slot.groups ?? []) : fixedTemplate(slot.kind);
      return keep ? { ...template, regions: [...new Set([...template.regions, ...SMALL_REGIONS])] } : template;
    });
    return fillWeek(ctx, templates, list.length, maxSets, { letters: list.map((slot) => slot.letter), core: list.map((slot) => slot.core) });
  };
  const shortCost = (f: Fill) => fillCost(ctx, f);
  let list = [...open];
  let current = fill(list);
  const closed: string[] = [];
  for (;;) {
    // A day the user's own removals made light, or one with their own choices in it, stays, as at plan time.
    const light = current.slots.flatMap((slot, i) => (slot.light && !ctx.removed.has(slot.letter) && !slot.items.some((item) => USERS.includes(item.reason.code)) ? [i] : []));
    if (!light.length) break;
    const drop = light.reduce((at, i) => (current.slots[i].sets < current.slots[at].sets ? i : at));
    const rest = list.filter((_, i) => i !== drop);
    const without = fill(rest);
    // Closed only when the other days take its work: a light day that's all the week has left for
    // something (the back's main lifts, say) stays, light, rather than leave it short.
    if (shortCost(without) > shortCost(current) + 1e-9) break;
    closed.push(list[drop].letter);
    list = rest;
    current = without;
  }
  return { slots: current.slots, closed };
}

/**
 * Regions the week asks for that nothing can be planned for now: every exercise mainly for them is
 * kept out (the gym, avoided, a limitation's medium work never offered, a hard one never done, a
 * Sometimes exercise resting). Those stay short whatever the days, and the week says why.
 */
export function noOptionFor(input: PlannerInput): BodyRegion[] {
  const ctx = context(input);
  const due = new Set(input.sometimes?.due ?? []);
  return BODY_REGIONS.filter((region) => ctx.targets.get(region)!.need > 0 && !ctx.candidates.some((e) => regionsOf(e).main.includes(region) && (usable(ctx, e) || (!ctx.excluded.has(e.id) && due.has(e.id)))));
}

// ---------- Replace, ranked by the week ----------

/**
 * How an exercise in a slot's place would do for what that slot's item was meant to cover this week:
 * - `covers`: as much as the item did; `sets` weighted sets for `region`, the item's main one;
 * - `short`: `region` gets at least a set less than the item gave it (the furthest short);
 * - `harder`: covers it, but the slot would be past its usual difficulty (`POINTS_ROOM`).
 */
export type ReplaceFit = { code: 'covers'; region: BodyRegion; sets: number } | { code: 'short'; region: BodyRegion; sets: number } | { code: 'harder'; region: BodyRegion; sets: number };

/** What a slot's item was meant to give: its sets, per region by weight, only where the week asks for some. */
function meantFor(exercise: Exercise, sets: number, needs?: ReadonlyMap<BodyRegion, number>): Map<BodyRegion, number> {
  const work = regionsOf(exercise);
  const meant = new Map<BodyRegion, number>();
  for (const region of BODY_REGIONS) {
    const weight = weightOf(work, region);
    if (weight && (!needs || (needs.get(region) ?? 0) > 0)) meant.set(region, sets * weight);
  }
  return meant;
}

/**
 * Options to replace a slot's item, ranked by how well each covers what the item was meant to give
 * this week: the weighted sets it gives the item's regions (only those the week asks for, `needs`),
 * each up to what the item gave, at the item's sets. Then those that keep the slot within its usual
 * difficulty (`pointsRoom`: the points the slot has left for this place). The incoming order (the
 * plan's stand-ins, the same muscle and region, the same kind of lift) breaks ties. Every option gets
 * its line (`ReplaceFit`). What limitations and the gym keep out never comes in: the caller's list
 * leaves it out already.
 */
export function rankForSlot<T extends { exercise: Exercise }>(
  options: readonly T[],
  item: { exercise: Exercise; sets: number },
  needs: ReadonlyMap<BodyRegion, number> | undefined,
  pointsRoom: number,
): (T & { fit: ReplaceFit })[] {
  const meant = meantFor(item.exercise, item.sets, needs);
  // With nothing the week asks for, the item's own regions.
  const target = meant.size ? meant : meantFor(item.exercise, item.sets);
  // The region the item is mostly for: its first main one, when the week asks for it.
  const first = regionsOf(item.exercise).main[0];
  const mainRegion = first && target.has(first) ? first : ([...target].sort((a, b) => b[1] - a[1] || BODY_REGIONS.indexOf(a[0]) - BODY_REGIONS.indexOf(b[0]))[0]?.[0] ?? first);
  const scored = options.map((option, i) => {
    const work = regionsOf(option.exercise);
    let covered = 0;
    let lack: { region: BodyRegion; sets: number } | undefined;
    for (const [region, sets] of target) {
      const got = item.sets * weightOf(work, region);
      covered += Math.min(sets, got);
      const gap = sets - got;
      // The furthest short; on a tie, what the item was more for.
      const further = !lack || gap > lack.sets + 1e-9 || (Math.abs(gap - lack.sets) < 1e-9 && sets > target.get(lack.region)! + 1e-9);
      if (gap + 1e-9 >= SHORT_MIN && further) lack = { region, sets: gap };
    }
    if (lack) lack.sets = Math.floor(lack.sets + 1e-9);
    const fits = cappedPoints(option.exercise) <= pointsRoom;
    const gives = Math.round(item.sets * weightOf(work, mainRegion) * 2) / 2;
    const fit: ReplaceFit = lack ? { code: 'short', ...lack } : fits ? { code: 'covers', region: mainRegion, sets: gives } : { code: 'harder', region: mainRegion, sets: gives };
    return { option: { ...option, fit }, covered: Math.round(covered * 4) / 4, fits, i };
  });
  scored.sort((a, b) => b.covered - a.covered || Number(b.fits) - Number(a.fits) || a.i - b.i);
  return scored.map((s) => s.option);
}

/**
 * The difficulty points a slot has left for one exercise in `exercise`'s place, as the planner allows a
 * slot (`POINTS_ROOM`): small-muscle isolation counts nothing (`cappedPoints()`).
 */
export function pointsRoomFor(slot: { items: readonly Pick<PlanItem, 'exerciseId'>[] }, exercise: Exercise, usual: number, exercises: ReadonlyMap<string, Exercise>): number {
  return usual + POINTS_ROOM - (slotCappedPoints(slot.items, exercises) - cappedPoints(exercise));
}
