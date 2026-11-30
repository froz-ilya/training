import { BODY_REGIONS, CATALOG_REGIONS, MUSCLE_OF, regionsOf, weightOf } from '../catalog/regions';
import type { BodyRegion, Exercise, Muscle } from '../types';
import { effectiveSets, isMeasured, type PriorWork, type SessionSet } from './strength';

/**
 * A muscle that has already worked comes out weaker, which isn't lost strength. This counts the hard
 * sets done earlier in a workout that hit the muscles an exercise needs; position.ts turns the count
 * into an expected loss. Worked out from the stored sets on reading, and never stored.
 */

/** A set in a workout, from the logger, from history or from a plan. `entry` is its exercise card. */
export interface WorkoutRow extends SessionSet {
  exerciseId: string;
  entry: number;
  order?: number;
}

type Worked = Pick<Exercise, 'id' | 'muscle' | 'helpers'>;

/**
 * What a set of `earlier` counts for against `target`, and the muscle it tired: the region both work
 * hardest, at the lesser of their two weights (src/lib/catalog/regions.ts). So the same main region
 * counts in full, and a helper on either side in part: triceps work tires a chest press partly, and
 * only when the press needs the triceps. A shared region counts once, at the most it gives, and on a
 * tie the one `earlier` worked harder names the muscle. A user's own exercise has only its muscle to
 * go by, so the same muscle counts in full, as it always has.
 */
function overlap(target: Worked, earlier: Worked): { weight: number; muscle: Muscle } | null {
  const mine = regionsOf(target);
  const theirs = regionsOf(earlier);
  const guessed = !CATALOG_REGIONS.has(target.id) || !CATALOG_REGIONS.has(earlier.id);
  if (guessed && target.muscle === earlier.muscle && mine.main.length && theirs.main.length) return { weight: 1, muscle: target.muscle };
  let best: { weight: number; region: BodyRegion } | null = null;
  for (const region of BODY_REGIONS) {
    const weight = Math.min(weightOf(mine, region), weightOf(theirs, region));
    if (!weight) continue;
    if (!best || weight > best.weight || (weight === best.weight && weightOf(theirs, region) > weightOf(theirs, best.region))) best = { weight, region };
  }
  return best && { weight: best.weight, muscle: MUSCLE_OF[best.region] };
}

/**
 * The hard sets in `rows` above card `entry` that hit `target`, or null when none did. Warm-ups don't
 * count, nor do ramp-up sets stored as work (see effectiveSets()) or sets with no result. Pass the
 * rows that count for the purpose: only done ones for what has happened, all of them for a plan.
 */
export function priorWork(
  target: Worked,
  rows: WorkoutRow[],
  entry: number,
  exercises: ReadonlyMap<string, Exercise>,
  body: number,
): PriorWork | null {
  const earlier = new Map<string, WorkoutRow[]>();
  const sorted = rows.filter((r) => r.entry < entry).sort((a, b) => a.entry - b.entry || (a.order ?? 0) - (b.order ?? 0));
  for (const row of sorted) earlier.set(row.exerciseId, [...(earlier.get(row.exerciseId) ?? []), row]);

  const perMuscle = new Map<Muscle, number>();
  for (const [id, sets] of earlier) {
    const exercise = exercises.get(id);
    const hit = exercise && overlap(target, exercise);
    if (!hit) continue;
    const hard = effectiveSets(sets, exercise.load, body).filter((s) => s.kind === 'work' && isMeasured(s));
    if (hard.length) perMuscle.set(hit.muscle, (perMuscle.get(hit.muscle) ?? 0) + hard.length * hit.weight);
  }
  if (!perMuscle.size) return null;
  const sets = [...perMuscle.values()].reduce((sum, n) => sum + n, 0);
  const [muscle] = [...perMuscle].reduce((most, next) => (next[1] > most[1] ? next : most));
  return { sets, muscle };
}
