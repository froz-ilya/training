import { gearOf, GEAR_IDS, type GearId } from '../catalog/gear';
import { gymOf } from '../gyms';
import type { Exercise, GearAnswer, Gym, Workout } from '../types';

/**
 * Whether the gym the user trains at has what an exercise needs, all of it worked out from raw
 * facts: what was done there, the checklist answers and the exercises marked "This gym doesn't have
 * it". Nothing here is stored, so the rules can change freely.
 */

export type Availability = 'yes' | 'maybe' | 'no';

/** A finished set, as far as where it was done goes. */
export interface DoneSet {
  exerciseId: string;
  workoutId: string;
}

type WorkoutAt = Pick<Workout, 'date' | 'gymId'>;

/**
 * The workouts done at `gym` since it started. `gym` undefined is the implicit gym (a device with no
 * gyms, or everything before the first one). A workout's gym is `gymOf()`.
 */
export function workoutsAt(gym: Gym | undefined, gyms: Gym[], workouts: ReadonlyMap<string, WorkoutAt>): Set<string> {
  const found = new Set<string>();
  for (const [id, workout] of workouts) if (gymOf(workout, gyms)?.id === gym?.id && (!gym || workout.date >= gym.since)) found.add(id);
  return found;
}

/** The exercises done at `gym` since it started: history is inventory. */
export function doneAt(gym: Gym | undefined, gyms: Gym[], sets: DoneSet[], workouts: ReadonlyMap<string, WorkoutAt>): Set<string> {
  const here = workoutsAt(gym, gyms, workouts);
  return new Set(sets.filter((s) => here.has(s.workoutId)).map((s) => s.exerciseId));
}

/**
 * Gear known from what was done at the gym, with those exercises. What's marked missing there
 * (`missing`) tells nothing: the machine it was done on may be gone.
 */
export function gearFromHistory(done: Iterable<string>, exercises: ReadonlyMap<string, Exercise>, missing: readonly string[] = []): Map<GearId, string[]> {
  const known = new Map<GearId, string[]>();
  for (const id of done) {
    const exercise = exercises.get(id);
    if (missing.includes(id)) continue;
    if (!exercise) continue;
    for (const gear of gearOf(exercise)) known.set(gear, [...(known.get(gear) ?? []), id]);
  }
  return known;
}

/** The gym has a checklist answer for some gear this build knows. */
export function hasGearAnswers(gym: Gym | undefined): boolean {
  return !!gym?.gear && GEAR_IDS.some((id) => gym.gear![id] !== undefined);
}

/**
 * Each gear's answer as the rules read it: the user's own answer, else 'yes' when history shows it,
 * else none (don't know).
 */
export function gearAnswers(gym: Gym | undefined, fromHistory: ReadonlyMap<GearId, unknown>): Partial<Record<GearId, GearAnswer>> {
  const answers: Partial<Record<GearId, GearAnswer>> = {};
  for (const id of GEAR_IDS) {
    const own = gym?.gear?.[id];
    if (own === 'yes' || own === 'no') answers[id] = own;
    else if (fromHistory.has(id)) answers[id] = 'yes';
  }
  return answers;
}

/**
 * Whether `exercise` can be done at `gym`, first match wins: marked missing there → 'no' (the mark is
 * newer than the history it may contradict, and doing it there again clears it: `finishWorkout()`);
 * done there since it started → 'yes'; then its gear: any 'no' → 'no', all 'yes' → 'yes', else 'maybe'. A gym
 * with no checklist answers at all reads the rest as 'yes', so with nothing said the coach works as it
 * did before gyms had equipment. Dumbbell work past `dumbbellMaxKg` is still 'yes': the weight is a
 * question for the suggestion, not for whether the exercise can be done.
 */
export function available(
  exercise: Pick<Exercise, 'id'>,
  gym: Gym | undefined,
  done: ReadonlySet<string>,
  answers: Partial<Record<GearId, GearAnswer>>,
  answered = hasGearAnswers(gym),
): Availability {
  if (gym?.missing?.includes(exercise.id)) return 'no';
  if (done.has(exercise.id)) return 'yes';
  const needs = gearOf(exercise);
  if (needs.some((id) => answers[id] === 'no')) return 'no';
  if (!answered || needs.every((id) => answers[id] === 'yes')) return 'yes';
  return 'maybe';
}

/** What a gym rules out, and what it may not have, for everything that suggests an exercise. */
export interface GymGear {
  /** Known not to be there: never suggested, as if avoided. */
  no: Set<string>;
  /** Not known either way: still suggested, marked "if available", after what's known to be there. */
  maybe: Set<string>;
}

export const NO_GEAR: GymGear = { no: new Set(), maybe: new Set() };

/** Availability of every exercise at `gym`. Empty with nothing said about the gym, as before. */
export function gymGear(exercises: Iterable<Exercise>, gym: Gym | undefined, done: ReadonlySet<string>, catalog: ReadonlyMap<string, Exercise>): GymGear {
  if (!gym || (!hasGearAnswers(gym) && !gym.missing?.length)) return NO_GEAR;
  const answers = gearAnswers(gym, gearFromHistory(done, catalog, gym.missing));
  const answered = hasGearAnswers(gym);
  const result: GymGear = { no: new Set(), maybe: new Set() };
  for (const exercise of exercises) {
    const found = available(exercise, gym, done, answers, answered);
    if (found !== 'yes') result[found].add(exercise.id);
  }
  return result;
}

/**
 * Known not to be at `gym`, as `available()` reads it, for one exercise: marked missing, or (unless
 * done there, `done`) needing gear the user said isn't there.
 */
export function ruledOut(exercise: Pick<Exercise, 'id'>, gym: Gym | undefined, done: ReadonlySet<string> = new Set()): boolean {
  if (gym?.missing?.includes(exercise.id)) return true;
  return !done.has(exercise.id) && gearOf(exercise).some((id) => gym?.gear?.[id] === 'no');
}
