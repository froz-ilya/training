import { difficultyPoints } from '../catalog/difficulty';
import { siblings } from '../catalog/families';
import { dayWork, groupOf, leadingGroup, lightDayWork, ROTATION_GROUPS, type MuscleGroup } from '../catalog/groups';
import { daysBetween } from '../dates';
import type { BodyRegion, Exercise, Joint, Muscle, RegionGoal } from '../types';
import { fitWeek, muscleBudgets, SMALL, workedExercises } from './budget';
import { applyFocus, daysLeftInWeek, focusHistoryDays, focusWeek, heldEnough, lastMainWork, maxWorkoutSets, PLANNED_SETS, trainsShortFocus, weekSets, type FocusHeld, type RegionSets } from './focus';
import { regionsOf } from '../catalog/regions';
import { expectedGapDays } from './frequency';
import { goalsWithPauses, NO_LIMITS, notOffered, unsuggested, type LimitState } from './limits';
import { median } from './position';
import { sometimesState, type SometimesPick } from './sometimes';
import { USUAL_SETS_SESSIONS } from './suggest';
import { replaceAvoided, type StandIn, type StandInCause } from './standIn';
import { chainLoad, PAIR_REST_DAYS, pairingReasons, recoveringRegions, type PairingReason } from './pairing';

/** A finished workout, newest last, as the rotation sees it. */
export interface RotationWorkout {
  id: string;
  date: string;
  exerciseIds: string[];
  /** Work sets per exercise. */
  workSets: Record<string, number>;
  /** Of those, the sets Focus added on top of the usual ones. */
  extra?: Record<string, number>;
  /** Start to finish, when that's known and the workout wasn't left open. */
  minutes?: number;
}

/** Why this type. `types` is what to show, in order: what was just done, then this one. */
export interface TypeReason {
  kind: 'usual' | 'before' | 'longest';
  types: string[];
}

/** Why this variant of the type. Ids are exercises; `after` is the lead of the workout the rotation stands at. */
export interface VariantReason {
  kind: 'alternate' | 'again' | 'afterOneOff';
  after: string;
  lead: string;
}

/** An exercise brought in because a Focus muscle is short this week. */
export interface FocusPick {
  exerciseId: string;
  region: BodyRegion;
  /** Not in the user's history yet, so it came from the catalogue. */
  fresh: boolean;
  /** The filler it took the place of; none when it went on top. */
  replaced?: string;
  /** The muscle both train: why it took that place, rather than to make room. */
  overlap?: BodyRegion;
  /** Light work on a day that isn't the muscle's own, so it's trained twice a week. */
  otherDay?: true;
}

/** One more work set than usual on an exercise already in the plan, for a Focus muscle that's still short. */
export interface FocusExtra {
  exerciseId: string;
  region: BodyRegion;
}

export interface PlannedType {
  key: string;
  exerciseIds: string[];
  /** Null with a single regular type, or when another type was picked. */
  typeReason: TypeReason | null;
  /** The rotation's other types, to switch to: the suggestion first, then the one left longest. */
  otherTypes: string[];
  /** Null with fewer than two regular variants, or when another variant was picked. */
  reason: VariantReason | null;
  /** The leads of the type's other variants, to switch to: the suggestion first. */
  otherLeads: string[];
  /** Fillers taken out because their muscle has had enough this week. */
  leftOut: string[];
  /** Muscles brought in because they're due this week. */
  added: Muscle[];
  focus: FocusPick[];
  /** Exercises that get a set more than usual, at most one each. */
  extraSets: FocusExtra[];
  /** Focus would have added more today, but for its share of the week or the workout's usual length. */
  focusHeld?: FocusHeld;
  /** Exercises in the plan that take the place of an avoided one. */
  standIns: StandIn[];
  /** The exercise marked Sometimes that's in the plan because it's due. */
  sometimes?: SometimesPick;
  /** The muscles usually trained with each type, which are part of what it's called. */
  partners: Record<string, Muscle[]>;
  /** Regular types the rotation skips: a limitation leaves too little of them (`LimitedDay`). */
  skippedTypes: SkippedType[];
  /** This type, lighter today: a limitation took some of it out, and what's left is still worth the trip. */
  lightDay?: Joint;
  /** What a limitation took out of the base workout with no stand-in. */
  limited: LimitedOut[];
  /** Work moved in from a skipped type, planned as usual work. */
  moved: MovedWork[];
  /**
   * Why some of it may come out weaker: a muscle worked hard yesterday, the lower back, or the order
   * (pairing.ts). Only reasons: the type, the exercises and their order stay. Absent when none apply.
   */
  pairing?: PairingReason[];
  /** The types the rotation expects after this one before next Monday, in order. Absent when none. */
  aheadThisWeek?: string[];
}

/** A type the rotation skips for now: rebuilt without what a limitation takes out, too little is left. */
export interface SkippedType {
  key: string;
  /** The joint behind most of what's out. */
  joint: Joint;
}

/** An exercise of a skipped type planned on another day, so its work isn't lost. */
export interface MovedWork {
  exerciseId: string;
  /** The skipped type it comes from. */
  from: string;
}

/** An exercise of the plan's base workout that a limitation took out, with nothing to stand in for it. */
export interface LimitedOut extends StandInCause {
  exerciseId: string;
}

/** Another type or variant than the suggested one, for today only. Unknown ones are ignored. */
export interface NextPick {
  type?: string;
  lead?: string;
}

/** How far back the rotation looks. */
const WINDOW = 30;
const TYPE_LOOKBACK = 10;
const MIN_EXERCISES = 3;
const MAX_EXERCISES = 6;
const ANCHORS = 3;
/** How much of a workout has to match a variant for a lead seen once to be a small change to it. */
const SAME_SHARE = 2 / 3;
const MAX_OTHER_VARIANTS = 4;

/**
 * A day a limitation touches is rebuilt with what's allowed. It stays, as a light day, while it keeps
 * at least MIN_LIGHT_EXERCISES exercises and LIGHT_DAY_SHARE of the type's usual work sets: still
 * worth the trip. Otherwise the rotation skips it, and its leftover work moves into other days, at
 * most MOVED_PER_WORKOUT exercises a workout. Starting values.
 */
export const MIN_LIGHT_EXERCISES = 3;
export const LIGHT_DAY_SHARE = 0.6;
export const MOVED_PER_WORKOUT = 2;

/** The share of a day's chest, back and legs work that makes it count as that group's workout. */
const TYPE_SHARE = 1 / 3;
/** Between the groups of a type that a habit has joined. */
const TYPE_JOIN = '+';
/** How far back a habit is read, so an old split fades. */
const HABIT_LOOKBACK = 12;
const HABIT_MIN_DAYS = 2;
/** More than this share of the days makes a habit: half is still a coin toss. */
const HABIT_SHARE = 1 / 2;

const isHabit = (days: number, ofDays: number) => days >= HABIT_MIN_DAYS && days / ofDays > HABIT_SHARE;

/** The groups of a rotation type. */
export function typeGroups(key: string): MuscleGroup[] {
  return key.split(TYPE_JOIN) as MuscleGroup[];
}

function exerciseGroup(id: string, exercises: Map<string, Exercise>): MuscleGroup | undefined {
  const muscle = exercises.get(id)?.muscle;
  return muscle && groupOf(muscle);
}

/**
 * What a set counts for in a group its exercise only helps. The rotation reads muscles as the catalogue
 * files them (`Exercise.helpers`), not body regions, so region weights never move a day's type.
 */
const HELPER_SHARE = 0.5;

/**
 * The groups a workout trained, in the order they first appear in it. Helpers count, so a deadlift
 * also trains legs. With none of chest, back and legs: the group it trained most.
 */
function workoutGroups(workout: RotationWorkout, exercises: Map<string, Exercise>): MuscleGroup[] {
  const known = workout.exerciseIds.flatMap((id) => {
    const exercise = exercises.get(id);
    // Focus's extra sets are left out, as the title leaves them out.
    return exercise ? [{ exercise, sets: Math.max(1, (workout.workSets[id] ?? 0) - (workout.extra?.[id] ?? 0)) }] : [];
  });
  // A leg curl on a chest day isn't a leg day: the same reading as the workout's title.
  const done = dayWork(known);
  const totals = new Map<MuscleGroup, number>();
  const add = (muscle: Muscle, sets: number) => {
    const group = groupOf(muscle);
    if (ROTATION_GROUPS.includes(group)) totals.set(group, (totals.get(group) ?? 0) + sets);
  };
  for (const { exercise, sets } of done) {
    add(exercise.muscle, sets);
    for (const helper of exercise.helpers ?? []) add(helper, sets * HELPER_SHARE);
  }
  const all = [...totals.values()].reduce((sum, sets) => sum + sets, 0);
  // Help alone doesn't make a type: dips on an arms day aren't a chest day.
  if (done.some(({ exercise }) => ROTATION_GROUPS.includes(groupOf(exercise.muscle)))) {
    return [...totals].filter(([, sets]) => sets / all >= TYPE_SHARE).map(([group]) => group);
  }
  const leading = leadingGroup(done);
  return leading ? [leading] : [];
}

/**
 * The types each workout counts as. Short of time, people combine two workouts rather than skip one,
 * so a combined day is both of them and not a third type. But groups trained together on most of the
 * days either is trained are one type, because that's how this person splits their week. Only a
 * group's own exercises show that: a deadlift doesn't pair back with legs.
 */
function dayTypes(workouts: RotationWorkout[], exercises: Map<string, Exercise>): string[][] {
  const days = workouts.map((workout) => workoutGroups(workout, exercises));
  const recent = days
    .map((groups, i) => groups.filter((group) => workouts[i].exerciseIds.some((id) => exerciseGroup(id, exercises) === group)))
    .slice(-HABIT_LOOKBACK);
  const together = (a: MuscleGroup, b: MuscleGroup) =>
    isHabit(recent.filter((day) => day.includes(a) && day.includes(b)).length, recent.filter((day) => day.includes(a) || day.includes(b)).length);
  return days.map((groups) => {
    const parts: MuscleGroup[][] = [];
    for (const group of groups) {
      const part = parts.find((joined) => joined.some((other) => together(other, group)));
      if (part) part.push(group);
      else parts.push([group]);
    }
    return parts.map((part) => part.sort((a, b) => ROTATION_GROUPS.indexOf(a) - ROTATION_GROUPS.indexOf(b)).join(TYPE_JOIN));
  });
}

/**
 * The history as the rotation reads it: a combined day is its types in turn, each with that day's
 * date. Half of a joined type on its own is left out: the rotation goes by the split as it is now.
 */
function rotationOrder(workouts: RotationWorkout[], types: string[][]): { keys: string[]; dates: string[] } {
  const joined = [...new Set(types.flat())].filter((key) => key.includes(TYPE_JOIN)).flatMap(typeGroups);
  const keys: string[] = [];
  const dates: string[] = [];
  workouts.forEach((workout, i) => {
    for (const key of types[i].length ? types[i] : ['']) {
      if (joined.includes(key as MuscleGroup)) continue;
      keys.push(key);
      dates.push(workout.date);
    }
  });
  return { keys, dates };
}

/**
 * The rotation types of the workouts focusWeek() reads, as the rotation reads them today. The habit
 * that joins two groups into one type comes from the latest workouts, so it's the same as the plan's.
 */
export function workoutTypes(workouts: RotationWorkout[], exercises: Map<string, Exercise>, today: string): (workout: RotationWorkout) => readonly string[] {
  const recent = workouts.filter((w) => w.exerciseIds.some((id) => exercises.has(id)) && daysBetween(w.date, today) < focusHistoryDays(today));
  const types = dayTypes(recent, exercises);
  const byId = new Map(recent.map((workout, i) => [workout.id, types[i]]));
  return (workout) => byId.get(workout.id) ?? [];
}

/** The rotation's keys: one per type a workout counts as, or '' with no known exercises. */
export function rotationKeys(workouts: RotationWorkout[], exercises: Map<string, Exercise>): string[] {
  return rotationOrder(workouts, dayTypes(workouts, exercises)).keys;
}

/** Keys seen more than once. */
function repeated(keys: string[]): string[] {
  const seen = new Map<string, number>();
  for (const key of keys) if (key) seen.set(key, (seen.get(key) ?? 0) + 1);
  return [...seen].filter(([, n]) => n > 1).map(([key]) => key);
}

/** How often each key came straight after `tail`. */
function countAfter(known: string[], tail: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (let i = tail.length; i < known.length; i++) {
    if (tail.every((key, j) => known[i - tail.length + j] === key)) counts.set(known[i], (counts.get(known[i]) ?? 0) + 1);
  }
  return counts;
}

/** What followed the last two keys; if none of `candidates` ever did, what followed the last one. */
function following(known: string[], candidates: string[]): { tail: string[]; counts: Map<string, number> } {
  const pair = known.slice(-2);
  const counts = countAfter(known, pair);
  if (candidates.some((key) => counts.has(key))) return { tail: pair, counts };
  const tail = known.slice(-1);
  return { tail, counts: countAfter(known, tail) };
}

/** Of `candidates`, what has most often come after the latest keys; on a tie, the one left longest. */
function mostFollowing(known: string[], candidates: string[]): string {
  const { counts } = following(known, candidates);
  const lastSeen = (key: string) => known.lastIndexOf(key);
  return [...candidates].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || lastSeen(a) - lastSeen(b))[0];
}

/**
 * The types that can come next: not the latest, not one in `skip`, and no one-offs while there are
 * regular ones.
 */
function keyChoices(known: string[], skip: ReadonlySet<string>): string[] {
  const others = [...new Set(known)].filter((k) => k !== known[known.length - 1] && !skip.has(k));
  // A type done once in this window was a one-off, not part of the rotation.
  const twice = repeated(known);
  const regular = others.filter((k) => twice.includes(k));
  return regular.length ? regular : others;
}

/**
 * The type that usually follows the latest two; on a tie, the one left longest. Types in `skip` are
 * paused, so they never come next: null when nothing else is left.
 */
export function nextKey(keys: string[], skip: ReadonlySet<string> = new Set()): string | null {
  const known = keys.filter(Boolean);
  if (!known.length) return null;
  const choices = keyChoices(known, skip);
  if (choices.length) return mostFollowing(known, choices);
  const latest = known[known.length - 1];
  return skip.has(latest) ? null : latest;
}

/**
 * The types the rotation expects in the rest of the user's usual week after `key`: `next`, what it
 * suggests once `key` is done, and then its usual order. Those before next Monday share this week's
 * Focus share with today (applyFocus()).
 */
function upcomingKeys(keys: string[], key: string, next: string | null, perWeek: number, skip: ReadonlySet<string>): string[] {
  const order = [...keys, key];
  const upcoming: string[] = [];
  for (let type = next; type !== null && upcoming.length < perWeek - 1; type = nextKey(order, skip)) {
    upcoming.push(type);
    order.push(type);
  }
  return upcoming;
}

/** The user's week, so the rotation can catch up with a type that has waited too long. */
export interface RotationPace {
  today: string;
  perWeek: number;
}

/** Types done more than once; one-offs aren't part of the rotation. */
function regularKeys(keys: string[]): string[] {
  const regular = repeated(keys);
  return regular.length ? regular : [...new Set(keys.filter(Boolean))];
}

/** How many types the rotation goes through. */
export function rotationTypeCount(workouts: RotationWorkout[], exercises: Map<string, Exercise>): number {
  const usable = workouts.filter((w) => w.exerciseIds.some((id) => exercises.has(id))).slice(-WINDOW);
  return regularKeys(rotationKeys(usable, exercises)).length;
}

/**
 * The rotation's next type, unless another has clearly been left too long: past its usual wait at
 * this frequency, and by a whole workout's gap more than the rotation's choice. A paused type in
 * `skip` is never overdue, however long it waits.
 */
export function overdueKey(keys: string[], dates: string[], pace: RotationPace, skip: ReadonlySet<string> = new Set()): string | null {
  const pick = nextKey(keys, skip);
  if (pick === null) return null;
  const known = keys.filter(Boolean);
  const latest = known[known.length - 1];
  const regular = regularKeys(keys);
  const waited = (key: string) => daysBetween(dates[keys.lastIndexOf(key)], pace.today);
  const longest = regular.filter((k) => k !== latest && !skip.has(k)).sort((a, b) => waited(b) - waited(a))[0];
  if (longest === undefined || longest === pick) return pick;
  const dueBy = expectedGapDays(pace.perWeek, regular.length);
  const clearly = waited(longest) - waited(pick) >= 7 / Math.max(1, pace.perWeek);
  return waited(longest) >= dueBy && clearly ? longest : pick;
}

/** Why the rotation suggests `key`, told only as far as the user's own history backs it up. */
function typeReason(keys: string[], key: string, skip: ReadonlySet<string>): TypeReason | null {
  if (regularKeys(keys).length < 2) return null;
  const known = keys.filter(Boolean);
  // True only if nothing, one-offs included, has waited longer. A paused type isn't waiting.
  const longest = (): TypeReason | null =>
    known.some((k) => !skip.has(k) && known.lastIndexOf(k) < known.lastIndexOf(key)) ? null : { kind: 'longest', types: [key] };
  // Anything but the usual choice was overdue.
  if (key !== nextKey(keys, skip)) return longest();
  const choices = keyChoices(known, skip);
  const { tail, counts } = following(known, choices);
  const count = counts.get(key) ?? 0;
  if (!count) return longest();
  const mostOften = choices.every((k) => k === key || (counts.get(k) ?? 0) < count);
  return { kind: count > 1 && mostOften ? 'usual' : 'before', types: [...tail, key] };
}

/** The exercise a workout is built around: the first worked one of its type, so a warm-up doesn't count. */
function leadOf(workout: RotationWorkout, key: string, exercises: Map<string, Exercise>): string {
  const main = workedExercises(workout, exercises);
  return main.find((id) => typeGroups(key).includes(groupOf(exercises.get(id)!.muscle))) ?? main[0];
}

/** A workout as a plan for `key` reads it. */
interface TypeWorkout extends RotationWorkout {
  /** It counted for another type too. */
  combined: boolean;
}

/**
 * A type's recent workouts. A combined day gives only this type's part: the other type's exercises
 * go and fillers stay. If nothing of this type's own is there, as when legs came only from a
 * deadlift, the whole day stands, because that's what trained it.
 */
function workoutsOfType(workouts: RotationWorkout[], types: string[][], key: string, exercises: Map<string, Exercise>): TypeWorkout[] {
  const own = typeGroups(key);
  return workouts.flatMap((workout, i) => {
    if (!types[i].includes(key)) return [];
    const others = types[i].filter((type) => type !== key).flatMap(typeGroups);
    const inGroups = (id: string, groups: MuscleGroup[]) => groups.some((group) => group === exerciseGroup(id, exercises));
    const hasOwn = workout.exerciseIds.some((id) => inGroups(id, own));
    const exerciseIds = hasOwn ? workout.exerciseIds.filter((id) => !inGroups(id, others)) : workout.exerciseIds;
    return [{ ...workout, exerciseIds, combined: others.length > 0 }];
  });
}

/**
 * The muscles outside a type's own groups that most of its recent days trained, most often first:
 * shoulders with legs, say. They're part of that day, not fillers. Cardio is too often a warm-up
 * to say what a day is. Light work for chest, back or legs doesn't make a partner either, just as it
 * doesn't make a type: that's what Focus brings in on another day. Calves can join any day, so they can.
 */
function partnerMuscles(days: RotationWorkout[], key: string, exercises: Map<string, Exercise>): Muscle[] {
  const recent = days.slice(-TYPE_LOOKBACK);
  const counts = new Map<Muscle, number>();
  const counted = (exercise: Exercise) => !lightDayWork(exercise) || SMALL.includes(exercise.muscle);
  for (const day of recent) {
    const worked = workedExercises(day, exercises).map((id) => exercises.get(id)!);
    for (const muscle of new Set(worked.filter(counted).map((exercise) => exercise.muscle))) {
      if (muscle !== 'cardio' && !typeGroups(key).includes(groupOf(muscle))) counts.set(muscle, (counts.get(muscle) ?? 0) + 1);
    }
  }
  return [...counts].filter(([, n]) => isHabit(n, recent.length)).sort((a, b) => b[1] - a[1]).map(([muscle]) => muscle);
}

/** What the user does in this type, or after the main lifts in another: longest ago first. */
function borrowableExercises(workouts: RotationWorkout[], types: string[][], key: string, exercises: Map<string, Exercise>): string[] {
  const lastUsed = new Map<string, string>();
  workouts.forEach((workout, i) => {
    workedExercises(workout, exercises).forEach((id, at) => {
      if (types[i].includes(key) || at >= ANCHORS) lastUsed.set(id, workout.date);
    });
  });
  return [...lastUsed.keys()].sort((a, b) => (lastUsed.get(a) ?? '').localeCompare(lastUsed.get(b) ?? ''));
}

/** What these workouts really worked: longest ago first. */
function doneExercises(workouts: RotationWorkout[], exercises: Map<string, Exercise>): string[] {
  const lastUsed = new Map<string, string>();
  for (const workout of workouts) {
    for (const id of workedExercises(workout, exercises)) lastUsed.set(id, workout.date);
  }
  return [...lastUsed.keys()].sort((a, b) => (lastUsed.get(a) ?? '').localeCompare(lastUsed.get(b) ?? ''));
}

/** What a workout cost, in difficulty points. */
export function workoutPoints(workout: RotationWorkout, exercises: Map<string, Exercise>): number {
  return workedExercises(workout, exercises).reduce((total, id) => total + difficultyPoints(exercises.get(id)!), 0);
}

/**
 * Which variant of a type each workout was, named by its lead. A lead seen once that shares most of
 * its exercises with a regular variant is that variant with a small change: the bench was taken, say.
 * A lead that comes back stays its own variant even with the same exercises, because changing the
 * order on purpose is a plan, and following it does no harm when it isn't.
 */
export function variantLeads(workouts: RotationWorkout[], key: string, exercises: Map<string, Exercise>): string[] {
  const leads = workouts.map((workout) => leadOf(workout, key, exercises));
  const regular = repeated(leads);
  const doneIn = regular.map((lead) => ({ lead, ids: new Set(workouts.flatMap((w, i) => (leads[i] === lead ? w.exerciseIds : []))) }));
  return leads.map((lead, i) => {
    if (regular.includes(lead)) return lead;
    const known = workouts[i].exerciseIds.filter((id) => exercises.has(id));
    const shareOf = (ids: Set<string>) => known.filter((id) => ids.has(id)).length / known.length;
    const closest = doneIn.filter((v) => shareOf(v.ids) >= SAME_SHARE).sort((a, b) => shareOf(b.ids) - shareOf(a.ids))[0];
    return closest?.lead ?? lead;
  });
}

/**
 * The variant that usually follows the latest regular one; on a tie, the one left longest. One-offs
 * are left out of the order. Unlike a type, a variant may follow itself: someone who mostly repeats
 * one variant shouldn't be sent to the other every time. Null until a variant repeats.
 */
export function nextVariant(leads: string[]): string | null {
  const regular = repeated(leads);
  const known = leads.filter((lead) => regular.includes(lead));
  if (!known.length) return null;
  return mostFollowing(known, regular);
}

function variantReason(workouts: RotationWorkout[], leads: string[], lead: string, key: string, exercises: Map<string, Exercise>): VariantReason | null {
  const regular = repeated(leads);
  if (regular.length < 2) return null;
  let at = leads.length - 1;
  while (!regular.includes(leads[at])) at--;
  // A small change counts as its variant, but the reason says what that workout really had.
  const after = leadOf(workouts[at], key, exercises);
  if (lead === leads[at]) return { kind: 'again', after, lead };
  return { kind: at === leads.length - 1 ? 'alternate' : 'afterOneOff', after, lead };
}

/**
 * A variant's reason, told with what really leads today. A stand-in has no habit of coming next, and
 * "after X, X" says nothing, so those go.
 */
function reasonWithLead(reason: VariantReason | null, lead: string | undefined): VariantReason | null {
  if (!reason || lead === reason.lead) return reason;
  return lead === undefined || reason.kind === 'again' || lead === reason.after ? null : { ...reason, lead };
}

/** A type a limitation touches, rebuilt from its latest workout with what's allowed. */
export interface LimitedDay {
  /** The joint behind most of the work sets taken out. */
  joint: Joint;
  /** Still worth the trip, so it stays as a light day. Otherwise the rotation skips it. */
  light: boolean;
  /** The rebuilt day: what's kept and what stands in. A skipped day's leftover moves from here. */
  exerciseIds: string[];
}

/** An exercise's usual work sets in a workout: Focus's extra sets left out, at least one. */
const usualSets = (workout: RotationWorkout, id: string) => Math.max(1, (workout.workSets[id] ?? 0) - (workout.extra?.[id] ?? 0));

/**
 * The types a limitation touches: those whose latest workout (a full one, when there is one) has
 * work on paused exercises. Each is rebuilt: a paused exercise gives way to its stand-in or goes,
 * and everything else stays. It stays as a light day with at least MIN_LIGHT_EXERCISES exercises
 * (or all it had, if fewer) and LIGHT_DAY_SHARE of the type's usual work sets, the median of its
 * recent workouts; a stand-in counts the sets of what it stands in for. What only waits after a
 * shoulder pause touches no type, so the chest day comes back with its presses.
 */
function limitedDays(
  usable: RotationWorkout[],
  types: string[][],
  keys: string[],
  exercises: Map<string, Exercise>,
  paused: ReadonlyMap<string, Joint>,
  avoid: ReadonlySet<string>,
  done: string[],
  causes: ReadonlyMap<string, StandInCause>,
  noNew: ReadonlySet<string> = avoid,
): Map<string, LimitedDay> {
  const found = new Map<string, LimitedDay>();
  if (!paused.size) return found;
  for (const key of new Set(keys.filter(Boolean))) {
    const ofType = workoutsOfType(usable, types, key, exercises);
    const full = ofType.filter((w) => !w.combined);
    const days = full.length ? full : ofType;
    const latest = days.at(-1);
    if (!latest) continue;
    const ids = workedExercises(latest, exercises);
    const byJoint = new Map<Joint, number>();
    for (const id of ids) {
      const joint = paused.get(id);
      if (joint) byJoint.set(joint, (byJoint.get(joint) ?? 0) + usualSets(latest, id));
    }
    if (!byJoint.size) continue;
    const { exerciseIds, standIns } = replaceAvoided(ids, exercises, avoid, done, causes, new Set(), noNew);
    const kept = exerciseIds.reduce((sum, id) => sum + usualSets(latest, standIns.find((s) => s.exerciseId === id)?.instead ?? id), 0);
    const usual = median(days.slice(-TYPE_LOOKBACK).map((w) => workedExercises(w, exercises).reduce((sum, id) => sum + usualSets(w, id), 0)));
    const light = exerciseIds.length >= Math.min(MIN_LIGHT_EXERCISES, ids.length) && kept >= LIGHT_DAY_SHARE * usual;
    found.set(key, { joint: [...byJoint].sort((a, b) => b[1] - a[1])[0][0], light, exerciseIds });
  }
  return found;
}

/** The types `limitedDays()` leaves too little of: the rotation skips them, and they're never overdue. */
function skippedKeys(days: ReadonlyMap<string, LimitedDay>): Set<string> {
  return new Set([...days].filter(([, day]) => !day.light).map(([key]) => key));
}

/**
 * The next workout from the user's own rotation: the type's next variant, with the main lifts of
 * that variant's last workout kept and the remaining slots rotating through what they've done for it
 * recently. Same muscle first, then whatever was done longest ago. Those slots then fit the user's
 * week, which needs `pace` for today's date, and so do `goals`: see focus.ts. `pick` swaps the
 * suggested type or variant for another, and everything else then works the same. Exercises in
 * `avoid` are never planned: a stand-in takes their place, or they go. The rotation still reads them,
 * because a day's type is a fact of the past. A variant with nothing left gives way to another of its
 * type, and a suggested type with nothing left to the next in `otherTypes` that has something, with no
 * `typeReason`, since that isn't why the rotation chose it. `otherTypes` leaves out what has nothing
 * left. Null with no history, when nothing can be planned, or when a type picked has nothing left.
 * Exercises in `sometimes` rest until they're due, and then come in whatever the rotation has
 * forgotten, which needs `pace` too: see sometimes.ts. One that leads its variant stays.
 * `limits` (limits.ts) adds what a limitation pauses, and what waits after a shoulder pause, to what's
 * avoided, with the joint on each stand-in. A day it touches is rebuilt (`limitedDays()`): it stays
 * as a light day while that's worth the trip, and otherwise the rotation skips it, never overdue and
 * left out of `otherTypes`, though a type picked by hand is still planned. A skipped day's leftover
 * work moves into the other days (`moved`). Goals for regions it leaves nothing to train read as
 * 'ignore'. `maybe` holds what the gym may not have (src/lib/coach/gym.ts):
 * a stand-in or a new Focus pick takes what it's known to have first.
 */
export function planNextType(
  workouts: RotationWorkout[],
  exercises: Map<string, Exercise>,
  pace?: RotationPace,
  pick: NextPick = {},
  goals: Partial<Record<BodyRegion, RegionGoal>> = {},
  avoided: ReadonlySet<string> = new Set(),
  sometimes: ReadonlySet<string> = new Set(),
  limits: LimitState = NO_LIMITS,
  maybe: ReadonlySet<string> = new Set(),
  focusPicks = true,
): PlannedType | null {
  const avoid = unsuggested(avoided, limits);
  const focusGoals = goalsWithPauses(goals, limits.regions);
  const plan = (choice: NextPick) => planType(workouts, exercises, pace, choice, focusGoals, avoid, sometimes, limits, maybe, focusPicks);
  if (!avoid.size) return plan(pick);

  const planned = (choice: NextPick): PlannedType | null => {
    const base = plan(choice);
    if (!base || base.exerciseIds.length) return base;
    return base.otherLeads.map((lead) => plan({ type: base.key, lead })).find((other) => other?.exerciseIds.length) ?? null;
  };
  // The card keeps a lead chip's `lead` without a type, so it has to reach the type the chip was on.
  const elsewhere = () => (plan(pick)?.otherTypes ?? []).map((type) => planned({ type, lead: pick.lead })).find(Boolean) ?? null;
  const found = planned(pick) ?? (pick.type ? null : elsewhere());
  return found && { ...found, otherTypes: found.otherTypes.filter((type) => planned({ type })) };
}

/** Why each exercise a limitation takes out is out: its joint, and whether it only waits. */
function limitCauses(limits: LimitState): Map<string, StandInCause> {
  return new Map<string, StandInCause>([
    ...[...limits.paused].map(([id, joint]): [string, StandInCause] => [id, { joint }]),
    ...[...limits.waiting].map((id): [string, StandInCause] => [id, { joint: 'shoulder', waits: true }]),
  ]);
}

/**
 * The rotation's regular types that `limits` skip, as planNextType reads them, with the muscles each
 * is named after. For the card when every type is skipped and the rotation suggests nothing.
 */
export function skippedRotation(
  workouts: RotationWorkout[],
  exercises: Map<string, Exercise>,
  avoided: ReadonlySet<string>,
  limits: LimitState,
): (SkippedType & { partners: Muscle[] })[] {
  const usable = workouts.filter((w) => w.exerciseIds.some((id) => exercises.has(id))).slice(-WINDOW);
  if (!usable.length || !limits.paused.size) return [];
  const types = dayTypes(usable, exercises);
  const { keys } = rotationOrder(usable, types);
  const days = limitedDays(
    usable,
    types,
    keys,
    exercises,
    limits.paused,
    unsuggested(avoided, limits),
    doneExercises(workouts, exercises),
    limitCauses(limits),
    notOffered(avoided, limits),
  );
  return regularKeys(keys).flatMap((key) => {
    const day = days.get(key);
    return day && !day.light ? [{ key, joint: day.joint, partners: partnerMuscles(workoutsOfType(usable, types, key, exercises), key, exercises) }] : [];
  });
}

/** The plan for `pick`, as planNextType describes it. No exercises in it means `avoid` left none. */
function planType(
  workouts: RotationWorkout[],
  exercises: Map<string, Exercise>,
  pace: RotationPace | undefined,
  pick: NextPick,
  goals: Partial<Record<BodyRegion, RegionGoal>>,
  avoid: ReadonlySet<string>,
  sometimes: ReadonlySet<string>,
  limits: LimitState,
  maybe: ReadonlySet<string>,
  focusPicks: boolean,
): PlannedType | null {
  const usable = workouts.filter((w) => w.exerciseIds.some((id) => exercises.has(id))).slice(-WINDOW);
  if (!usable.length) return null;
  const types = dayTypes(usable, exercises);
  const { keys, dates } = rotationOrder(usable, types);
  const everDone = doneExercises(workouts, exercises);
  const causes = limitCauses(limits);
  // What may stay in the plan but never comes in to replace or add: medium stress under a pause.
  const noNew = new Set([...avoid, ...limits.unoffered]);
  const days = limitedDays(usable, types, keys, exercises, limits.paused, avoid, everDone, causes, noNew);
  const skip = skippedKeys(days);
  const suggestedKey = pace ? overdueKey(keys, dates, pace, skip) : nextKey(keys, skip);
  const picked = pick.type && keys.includes(pick.type) ? pick.type : null;
  // With every type skipped, the rotation suggests nothing, but a type picked by hand is still planned.
  const key = picked ?? suggestedKey;
  if (key === null) return null;

  const ofType = workoutsOfType(usable, types, key, exercises).slice(-TYPE_LOOKBACK);
  const leads = variantLeads(ofType, key, exercises);
  const suggested = nextVariant(leads) ?? leads[leads.length - 1];
  const variant = pick.lead && leads.includes(pick.lead) ? pick.lead : suggested;

  const scope = ofType.filter((_, i) => leads[i] === variant);
  // A small change can swap the lead for a day, so the plan comes from a workout with the real one.
  const own = scope.filter((w) => leadOf(w, key, exercises) === variant);
  // A combined day was cut short, so a full workout of the type makes the better base.
  const full = own.filter((w) => !w.combined);
  const latest = full.length ? full[full.length - 1] : own[own.length - 1];
  const { exerciseIds: base, standIns } = replaceAvoided(latest.exerciseIds.filter((id) => exercises.has(id)), exercises, avoid, everDone, causes, maybe, noNew);
  const limited = latest.exerciseIds.flatMap((id): LimitedOut[] => {
    const cause = causes.get(id);
    return cause && exercises.has(id) && !standIns.some((s) => s.instead === id) ? [{ exerciseId: id, ...cause }] : [];
  });
  const { due, resting, lastDone } = pace ? sometimesState(workouts, exercises, sometimes, noNew, pace.today) : { due: [], resting: new Set<string>(), lastDone: new Map<string, string>() };
  const unplanned = new Set([...avoid, ...resting]);
  // The plan copies the last workout, so without this one done once would be there every time.
  const known = base.filter((id) => !resting.has(id) || id === variant);
  const leadIn = (list: StandIn[]) => (avoid.has(variant) ? list.find((s) => s.instead === variant)?.exerciseId : variant);
  const sizes = scope.map((w) => w.exerciseIds.length).sort((a, b) => a - b);
  const size = Math.min(MAX_EXERCISES, Math.max(MIN_EXERCISES, sizes[Math.floor(sizes.length / 2)]));

  const kept = known.slice(0, Math.min(ANCHORS, known.length));
  const lastUsed = new Map<string, string>();
  for (const workout of scope) for (const id of workout.exerciseIds) lastUsed.set(id, workout.date);
  // A stand-in has its slot already, so it can't also rotate into another one.
  const open = (id: string) => !unplanned.has(id) && !standIns.some((s) => s.exerciseId === id);
  const pool = [...lastUsed.keys()]
    .filter((id) => exercises.has(id) && open(id) && !kept.includes(id) && (!known.includes(id) || lastUsed.get(id) !== latest.date))
    .sort((a, b) => (lastUsed.get(a) ?? '').localeCompare(lastUsed.get(b) ?? ''));

  // How often the variant has done an exercise lately: what's done least is the least settled part of
  // it, as a Focus pick or something added by hand once. A stand-in counts as what it stands in for.
  const timesDone = (id: string) => {
    const was = standIns.find((s) => s.exerciseId === id)?.instead ?? id;
    return scope.filter((w) => w.exerciseIds.includes(was)).length;
  };
  /** Of `ids`, the positions to cut first: done least often, the later one on a tie. */
  const cutOrder = (ids: string[]) => ids.map((id, at) => ({ at, times: timesDone(id) })).sort((a, b) => a.times - b.times || b.at - a.at).map(({ at }) => at);
  // A last workout longer than usual loses what the variant has done least, not what came last, so an
  // exercise new to it in the middle, like a Focus pick after the main lifts, doesn't push a usual one
  // off the end. The main lifts are never cut. What's cut stays at hand in case a slot comes up short.
  const slots = known.slice(kept.length);
  const cut = new Set(cutOrder(slots).slice(0, Math.max(0, slots.length - (size - kept.length))));
  const chosen = [...kept];
  for (const id of [...slots.filter((_, at) => !cut.has(at)), ...slots.filter((_, at) => cut.has(at))]) {
    if (chosen.length >= size) break;
    const muscle = exercises.get(id)?.muscle;
    // Another grip of the same movement (src/lib/catalog/families.ts) first, then any of the muscle.
    const free = (p: string) => !chosen.includes(p) && exercises.get(p)?.muscle === muscle;
    const swap = pool.find((p) => free(p) && siblings(id).includes(p)) ?? pool.find(free);
    // A combined day can leave a slot's own exercise in the pool, and an earlier slot may have taken it.
    const next = swap ?? id;
    if (!chosen.includes(next)) chosen.push(next);
  }
  const topUp = (ids: string[]) => {
    for (const id of ids) {
      if (chosen.length >= size) break;
      if (!chosen.includes(id)) chosen.push(id);
    }
  };
  // A shorter last workout than usual: top up from the pool.
  topUp(pool);
  // A resting exercise leaves a slot, and the swaps above may have used the pool up.
  if (known.length < base.length) topUp(known);

  const partners: Record<string, Muscle[]> = {};
  for (const type of new Set(keys.filter(Boolean))) partners[type] = partnerMuscles(workoutsOfType(usable, types, type, exercises), type, exercises);
  const dayPartners = partners[key] ?? [];

  // A day that skipped a partner shouldn't teach the plan to skip it too. This goes by the variant:
  // one that never has the partner is meant that way.
  const muscleOf = (id: string) => exercises.get(id)?.muscle;
  const usedInVariant = [...scope].reverse().flatMap((w) => w.exerciseIds).filter((id) => !unplanned.has(id));
  for (const muscle of partnerMuscles(scope, key, exercises)) {
    const id = usedInVariant.find((candidate) => muscleOf(candidate) === muscle);
    if (id === undefined || chosen.some((c) => muscleOf(c) === muscle)) continue;
    const fillers = chosen.flatMap((c, at) => (kept.includes(c) || dayPartners.includes(muscleOf(c)!) ? [] : [at]));
    // The filler it replaces is cut the same way: what the variant has done least.
    if (chosen.length >= size && fillers.length) chosen[fillers[cutOrder(fillers.map((at) => chosen[at]))[0]]] = id;
    else if (chosen.length < MAX_EXERCISES) chosen.push(id);
  }

  const onOwnDays = new Set(ofType.map((w) => w.id));
  const lead = leadIn(standIns);
  const anchors = [...new Set(lead === undefined ? kept : [...kept, lead])];
  const active = pace ? goals : {};
  const week = pace ? weekSets(workouts, exercises, pace.today) : new Map<BodyRegion, number>();
  const fit = fitWeek(
    {
      exerciseIds: chosen,
      anchors,
      groups: typeGroups(key),
      partners: dayPartners,
      elsewhere: Object.entries(partners).flatMap(([type, muscles]) => (type === key ? [] : muscles)),
      size,
      min: MIN_EXERCISES,
      pool,
      borrowable: borrowableExercises(usable, types, key, exercises).filter((id) => !unplanned.has(id) && !noNew.has(id)),
      enough: (id) => heldEnough(exercises.get(id)!, active, week),
      needed: (id) => trainsShortFocus(exercises.get(id)!, active, week),
    },
    pace ? muscleBudgets(workouts, exercises, pace.today, (workout, muscle) => onOwnDays.has(workout.id) && dayPartners.includes(muscle)) : new Map(),
    exercises,
  );
  const recent = doneExercises(usable, exercises);
  // What the rotation would suggest once this workout is done, so a muscle isn't worked the day before its own.
  const afterKey = pace ? overdueKey([...keys, key], [...dates, pace.today], pace, skip) : nextKey([...keys, key], skip);
  // An exercise is planned with its usual sets, as its suggestion counts them: Focus's extra sets left out.
  const setCounts = new Map<string, number[]>();
  for (const workout of usable) {
    for (const [id, sets] of Object.entries(workout.workSets)) {
      const usual = sets - (workout.extra?.[id] ?? 0);
      if (usual > 0) setCounts.set(id, [...(setCounts.get(id) ?? []), usual]);
    }
  }
  const setsOf = (id: string) => {
    const counts = setCounts.get(id)?.slice(-USUAL_SETS_SESSIONS);
    return counts ? Math.max(1, Math.round(median(counts))) : PLANNED_SETS;
  };
  const hasFocus = Object.values(active).includes('focus');
  // When each type ahead comes: its last workout and then the rotation's usual wait at the user's pace,
  // and never before the workouts ahead of it.
  const typeGap = pace ? expectedGapDays(pace.perWeek, regularKeys(keys).length) : 0;
  const lastOf = (type: string) => (type === key ? pace!.today : dates[keys.lastIndexOf(type)]);
  const ahead = pace
    ? upcomingKeys(keys, key, afterKey, pace.perWeek, skip).map((type, i) => ({
        type,
        groups: typeGroups(type),
        partners: partners[type] ?? [],
        days: Math.max(i + 1, Math.round(typeGap - daysBetween(lastOf(type), pace.today))),
      }))
    : undefined;
  const upcoming = ahead?.map(({ type, ...day }) => day);
  // What the types still to come this week bring, as their last workout did: Focus looks to the end of
  // the week when it orders its muscles, not only at the days of it gone so far.
  const laterThisWeek: RegionSets = new Map();
  for (const { type, days } of ahead ?? []) {
    if (days > daysLeftInWeek(pace!.today)) continue;
    const last = workoutsOfType(usable, types, type, exercises).at(-1);
    if (!last) continue;
    const own = { ...last, workSets: Object.fromEntries(last.exerciseIds.map((id) => [id, last.workSets[id] ?? 0])) };
    for (const [region, sets] of weekSets([own], exercises, last.date)) laterThisWeek.set(region, (laterThisWeek.get(region) ?? 0) + sets);
  }
  // A skipped type's leftover is plain work wherever it's done, never what Focus added.
  const leftover = new Set([...skip].flatMap((type) => days.get(type)?.exerciseIds ?? []));
  const share = pace && hasFocus ? focusWeek(workouts, exercises, active, pace.today, workoutTypes(workouts, exercises, pace.today), leftover) : undefined;
  const focus = applyFocus(
    {
      exerciseIds: fit.exerciseIds,
      anchors,
      groups: typeGroups(key),
      partners: dayPartners,
      leftOut: fit.leftOut,
      max: MAX_EXERCISES,
      recent,
      older: everDone.filter((id) => !recent.includes(id)),
      usualPoints: median(scope.map((workout) => workoutPoints(workout, exercises))),
      avoid: new Set([...unplanned, ...noNew]),
      maybe,
      due,
      lastDone,
      full: (id) => heldEnough(exercises.get(id)!, active, week) || fit.reached(exercises.get(id)!.muscle),
      today: pace?.today,
      lastMain: pace ? lastMainWork(workouts, exercises) : undefined,
      recovering: pace ? new Set(recoveringRegions(chainLoad(workouts, exercises, pace.today)).keys()) : undefined,
      nextGroups: afterKey === null ? undefined : typeGroups(afterKey),
      nextPartners: afterKey === null ? undefined : partners[afterKey],
      upcoming,
      laterThisWeek,
      setsOf,
      week: share,
      maxSets: hasFocus ? maxWorkoutSets(usable, ofType.filter((w) => !w.combined)) : undefined,
      picks: focusPicks,
    },
    active,
    week,
    exercises,
  );

  const moved = pace && !skip.has(key) ? movedWork() : [];
  /**
   * A skipped type's leftover work, on top of today's plan: plain planned work. Each exercise moves
   * once in the rotation's usual wait for a type, so it's done about as often as on its own day. Not
   * the day after its muscle's last main work; chest, back and legs work only light, so it never makes
   * today's type, and not while that muscle recovers (pairing.ts) or the day before a type that trains
   * it. Small muscles go anywhere, as long as the rotation still reads today as its type. Today stays within the workout's usual length, as Focus's limit
   * reads it, and takes at most MOVED_PER_WORKOUT. The longest skipped type first, its order kept.
   */
  function movedWork(): MovedWork[] {
    const today = pace!.today;
    const list: MovedWork[] = [];
    const taken = new Set(focus.exerciseIds);
    const lastMain = lastMainWork(workouts, exercises);
    const recovering = new Set(recoveringRegions(chainLoad(workouts, exercises, today)).keys());
    const lastDone = new Map<string, string>();
    for (const workout of workouts) for (const id of workedExercises(workout, exercises)) if ((lastDone.get(id) ?? '') < workout.date) lastDone.set(id, workout.date);
    const limit = maxWorkoutSets(usable, ofType.filter((w) => !w.combined));
    let total = focus.exerciseIds.reduce((sum, id) => sum + setsOf(id), 0) + focus.extra.length;
    const nextGroups = afterKey === null ? [] : typeGroups(afterKey);
    // The rotation reads the day as it would without it: a calf raise on a shoulders day doesn't make it a legs day.
    const reading = (ids: string[]) =>
      workoutGroups({ id: '', date: today, exerciseIds: ids, workSets: Object.fromEntries(ids.map((id) => [id, setsOf(id)])) }, exercises).sort().join();
    const asPlanned = reading(focus.exerciseIds);
    const fits = (id: string) => {
      const exercise = exercises.get(id);
      if (!exercise || taken.has(id) || unplanned.has(id)) return false;
      const since = (date: string | undefined) => (date === undefined ? Infinity : daysBetween(date, today));
      if (since(lastDone.get(id)) < typeGap) return false;
      const main = regionsOf(exercise).main;
      if (main.some((region) => since(lastMain.get(region)) < PAIR_REST_DAYS)) return false;
      if (SMALL.includes(exercise.muscle)) return true;
      if (main.some((region) => recovering.has(region))) return false;
      const group = groupOf(exercise.muscle);
      return !ROTATION_GROUPS.includes(group) || (lightDayWork(exercise) && !nextGroups.includes(group));
    };
    const order = [...skip].sort((a, b) => keys.lastIndexOf(a) - keys.lastIndexOf(b));
    for (const from of order) {
      for (const id of days.get(from)?.exerciseIds ?? []) {
        if (list.length >= MOVED_PER_WORKOUT || !fits(id)) continue;
        if (limit !== undefined && total + setsOf(id) > limit) continue;
        if (reading([...focus.exerciseIds, ...list.map((m) => m.exerciseId), id]) !== asPlanned) continue;
        total += setsOf(id);
        taken.add(id);
        list.push({ exerciseId: id, from });
      }
    }
    return list;
  }

  const regular = repeated(leads);
  const newestFirst = [...leads].reverse();
  const otherLeads = [...new Set([suggested, ...newestFirst.filter((l) => regular.includes(l)), ...newestFirst])]
    .filter((l) => l !== variant && l !== lead && !avoid.has(l))
    .slice(0, MAX_OTHER_VARIANTS);
  const leftLongest = regularKeys(keys)
    .filter((k) => !skip.has(k))
    .sort((a, b) => keys.lastIndexOf(a) - keys.lastIndexOf(b));
  // As with `added`: what fitting the week or a focus took out isn't there to report.
  const inPlan = standIns.filter((s) => focus.exerciseIds.includes(s.exerciseId));
  // A new stand-in was never the user's own, so its going is no news to them.
  const isNew = (id: string) => standIns.some((s) => s.fresh && s.exerciseId === id);
  const back = focus.sometimes;
  const pairing = pace ? pairingReasons(workouts, exercises, pace.today, [...focus.exerciseIds, ...moved.map((m) => m.exerciseId)]) : [];
  const later = (ahead ?? []).filter(({ days }) => days <= daysLeftInWeek(pace!.today)).map(({ type }) => type);
  return {
    ...(pairing.length && { pairing }),
    ...(later.length && { aheadThisWeek: later }),
    key,
    exerciseIds: [...focus.exerciseIds, ...moved.map((m) => m.exerciseId)],
    // What came back for being due is in the plan after all.
    leftOut: fit.leftOut.filter((id) => !isNew(id) && !focus.exerciseIds.includes(id)),
    // A focus can take the slot of what was added, and then it isn't there to report.
    added: fit.added.filter((muscle) => focus.exerciseIds.some((id) => exercises.get(id)?.muscle === muscle)),
    focus: focus.picks.map(({ replaced, overlap, ...focusPick }) => (replaced && !isNew(replaced) ? { ...focusPick, replaced, overlap } : focusPick)),
    extraSets: focus.extra,
    ...(focus.held && { focusHeld: focus.held }),
    standIns: inPlan,
    sometimes: back?.replaced && isNew(back.replaced) ? { exerciseId: back.exerciseId, last: back.last } : back,
    partners,
    typeReason: key === suggestedKey ? typeReason(keys, key, skip) : null,
    otherTypes: [...new Set([...(suggestedKey === null ? [] : [suggestedKey]), ...leftLongest])].filter((k) => k !== key),
    skippedTypes: regularKeys(keys).flatMap((k) => (skip.has(k) ? [{ key: k, joint: days.get(k)!.joint }] : [])),
    ...(days.get(key)?.light && { lightDay: days.get(key)!.joint }),
    limited,
    moved,
    reason: variant === suggested ? reasonWithLead(variantReason(ofType, leads, variant, key, exercises), leadIn(inPlan)) : null,
    otherLeads,
  };
}
