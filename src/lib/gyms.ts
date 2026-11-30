import type { Baseline, Gym, Workout } from './types';

/**
 * Gyms as stored: the user's own facts, nothing worked out. This module reads no database, so the
 * schema upgrade can use it too.
 */

/**
 * A baseline the history importer made for a move to another gym (src/lib/db/historyFile.ts,
 * `gymBaselines()`): one per exercise, with an id built from the date and the exercise. Baselines
 * the user adds on an exercise page are a change of that one machine, with a random id.
 */
export function isGymChange(baseline: Baseline): boolean {
  return typeof baseline.date === 'string' && baseline.id === `gym-${baseline.date}-${baseline.exerciseId}`;
}

/** The id of the gym a move on `date` started. Fixed, so working it out again finds the same gym. */
export const gymIdFrom = (date: string) => `gym-${date}`;

/**
 * A gym for each day the baselines mark a move to another gym, starting that day. Its name is the
 * move's note, the user's own words, or empty. Nothing is read from the gyms already there: the id
 * comes from the date, so a second run gives the same rows and adding them by id adds nothing.
 * The baselines stay as they are.
 */
export function gymsFromBaselines(baselines: Baseline[]): Gym[] {
  const byDay = new Map<string, Baseline[]>();
  for (const b of baselines.filter(isGymChange)) byDay.set(b.date, [...(byDay.get(b.date) ?? []), b]);
  return [...byDay]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([since, moves]) => {
      const named = moves.sort((a, b) => a.id.localeCompare(b.id)).find((b) => typeof b.note === 'string' && b.note.trim());
      return { id: gymIdFrom(since), name: named?.note?.trim() ?? '', since };
    });
}

/**
 * The gym a workout was done at: its `gymId` when that gym exists, else the gym with the latest
 * `since` on or before its date. Undefined is the implicit gym, which covers all history on a
 * device with no gyms and everything before the first one.
 */
export function gymOf(workout: Pick<Workout, 'date' | 'gymId'>, gyms: Gym[]): Gym | undefined {
  const stored = workout.gymId === undefined ? undefined : gyms.find((g) => g.id === workout.gymId);
  if (stored) return stored;
  let found: Gym | undefined;
  for (const gym of gyms) {
    if (gym.since > workout.date) continue;
    if (!found || gym.since > found.since || (gym.since === found.since && gym.id > found.id)) found = gym;
  }
  return found;
}
