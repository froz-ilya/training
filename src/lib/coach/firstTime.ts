import { gripOf, siblings } from '../catalog/families';
import { daysBetween } from '../dates';
import { splitsByGym } from '../machines';
import type { Exercise, ExerciseSettings, WorkoutSet } from '../types';
import { bodyKg, isMeasured, leadSet, repRange, typicalGap, weightAtReps, weightStep, type Session } from './strength';
import { breakShare, type SetPlan, type Suggestion } from './suggest';

/** A done set, as the coach reads every exercise's work. */
export type DoneSet = Pick<WorkoutSet, 'exerciseId' | 'workoutId' | 'date' | 'kind' | 'weightKg' | 'reps' | 'seconds' | 'failure' | 'level'> &
  Partial<Pick<WorkoutSet, 'entry' | 'order' | 'machineId'>>;

export interface FirstTimeOptions {
  today: string;
  /** Work sets for the first time: setCount()'s, which is FIRST_TIME_SETS at most unless the user set their own. */
  count: number;
  setting?: ExerciseSettings;
  /** The target machine's heaviest weight: nothing is planned above it. */
  maxKg?: number;
  /** The user's body weight, for a bodyweight exercise's added weight. */
  body?: number;
  /**
   * Whether a sibling's set was at the gym the exercise is done at now. Read only for machines, cables
   * and Smith machines (`splitsByGym()`): free weights are the same at every gym.
   */
  atGym?: (set: DoneSet) => boolean;
}

/**
 * The family sibling (src/lib/catalog/families.ts) an exercise's first time can start from, its
 * latest session and the dates it was done on. Only one with the same equipment and load, so a
 * dumbbell press starts from another dumbbell press and never from a barbell or a machine, and a
 * plate-loaded machine only from another plate-loaded one. With several, the one done most recently;
 * on the same day, the session with more work sets, then the lower id.
 */
export function startingSibling(
  exercise: Exercise,
  work: readonly DoneSet[],
  exercises: Map<string, Exercise>,
  atGym?: (set: DoneSet) => boolean,
): { exercise: Exercise; session: Session; dates: string[] } | null {
  const plates = (id: string) => gripOf(id) === 'plateLoaded';
  const ids = new Set(
    siblings(exercise.id).filter((id) => {
      const other = exercises.get(id);
      return !!other && other.equipment === exercise.equipment && other.load === exercise.load && plates(id) === plates(exercise.id);
    }),
  );
  if (!ids.size) return null;
  const byGym = splitsByGym(exercise) && atGym;
  const usable = work.filter((s) => ids.has(s.exerciseId) && s.kind === 'work' && isMeasured(s) && (!byGym || byGym(s)));
  const sessions = new Map<string, DoneSet[]>();
  for (const set of usable) {
    const key = `${set.exerciseId}\u0000${set.workoutId}`;
    const list = sessions.get(key);
    if (list) list.push(set);
    else sessions.set(key, [set]);
  }
  const [best] = [...sessions.values()].sort(
    (a, b) =>
      b[0].date.localeCompare(a[0].date) ||
      b.length - a.length ||
      a[0].exerciseId.localeCompare(b[0].exerciseId) ||
      a[0].workoutId.localeCompare(b[0].workoutId),
  );
  if (!best) return null;
  const { workoutId, exerciseId, date } = best[0];
  const sets = [...best]
    .sort((a, b) => (a.entry ?? 0) - (b.entry ?? 0) || (a.order ?? 0) - (b.order ?? 0))
    .map((s) => ({ kind: s.kind, weightKg: s.weightKg, reps: s.reps, seconds: s.seconds, level: s.level }));
  const dates = [...new Set(usable.filter((s) => s.exerciseId === exerciseId).map((s) => s.date))].sort();
  return { exercise: exercises.get(exerciseId)!, session: { workoutId, date, position: 1, sets }, dates };
}

/**
 * A first time of an exercise never done on any machine, from a family sibling's latest session: its
 * lead work weight, never more. Time away cuts it as a break would (BREAKS in suggest.ts, rounded down
 * to the weight step), and the machine's cap holds it. Reps as the sibling did them, kept within the
 * exercise's range as after a break: below it, the range's low at the weight that gives the same
 * estimate there (weightAtReps(), rounded down to a step), for `count` work sets, no warm-ups and no failure mark. It's a starting point for
 * finding a working weight, and the reason says so. Null when no sibling fits, or the sibling's sets
 * have a level (levels mean nothing across exercises): then nothing is guessed, as before.
 */
export function firstTimeStart(exercise: Exercise, work: readonly DoneSet[], exercises: Map<string, Exercise>, options: FirstTimeOptions): Suggestion | null {
  const { today, count, setting, maxKg, atGym, body } = options;
  const sibling = startingSibling(exercise, work, exercises, atGym);
  const lead = sibling && leadSet(sibling.session);
  if (!sibling || !lead || lead.level !== undefined) return null;
  const { low, high } = repRange(exercise, setting);
  const days = daysBetween(sibling.session.date, today);
  const share = breakShare(days, typicalGap(sibling.dates)) ?? 1;
  let weightKg = lead.weightKg;
  const step = weightStep(exercise, [sibling.session], setting);
  if (share < 1 && weightKg > 0) {
    weightKg = Math.max(0, Math.round(Math.floor((weightKg * share) / step + 1e-9) * step * 1000) / 1000);
  }
  const timed = exercise.load === 'time';
  // Reps below the range come up to its low at the same effort, so the weight goes down with them;
  // with no lighter weight to load, the reps go up at this one, as before.
  const lighter = !timed && lead.reps < low ? weightAtReps({ ...lead, weightKg }, low, exercise.load, bodyKg(body), step) : null;
  if (lighter !== null) weightKg = lighter;
  if (maxKg !== undefined && maxKg > 0) weightKg = Math.min(weightKg, maxKg);
  const reps = timed ? 0 : Math.min(Math.max(lead.reps, low), high);
  const seconds = timed ? (lead.seconds ?? 0) : undefined;
  const set: SetPlan = { kind: 'work', weightKg, reps, ...(seconds !== undefined && { seconds }) };
  return {
    weightKg,
    reps,
    ...(seconds !== undefined && { seconds }),
    sets: Array.from({ length: Math.max(1, Math.round(count)) }, () => ({ ...set })),
    reason: 'sibling',
    params: {
      weightKg: lead.weightKg,
      reps: lead.reps,
      seconds: lead.seconds ?? 0,
      target: timed ? (seconds ?? 0) : reps,
      low,
      high,
      days,
      load: exercise.load,
      sibling: sibling.exercise,
      ...(maxKg !== undefined && maxKg > 0 && weightKg === maxKg && maxKg < lead.weightKg && { maxKg }),
    },
  };
}
