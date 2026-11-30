import { siblings } from '../catalog/families';
import { regionsOf } from '../catalog/regions';
import { SINGLE_LIMB } from '../catalog/singleLimb';
import type { Exercise, Joint } from '../types';
import { STRESS_RANK, stressOn } from '../catalog/joints';
import { stressRank } from './limits';

/** An exercise planned in place of one the user doesn't want suggested. */
export interface StandIn {
  exerciseId: string;
  /** The avoided exercise it took the place of. */
  instead: string;
  /** Not in the user's history yet, so it came from the catalogue. */
  fresh: boolean;
  /** The joint a limitation spares, when that's why the exercise is out rather than the user's choice. */
  joint?: Joint;
  /** Out only until chest pressing has come back after a shoulder pause. */
  waits?: true;
}

/** Why an exercise is out of the plan for a limitation, for a stand-in's reason. */
export interface StandInCause {
  joint: Joint;
  waits?: true;
}

/**
 * The closest exercise to do in place of `avoided`: same muscle, same kind of lift, same load, and it
 * trains the avoided exercise's first main region. What the user has done (`done`, longest ago first)
 * comes before anything new. Among those, the most shared main regions and then the latest. Among new
 * ones, the most shared, then other equipment, since it may be the equipment that's the trouble, then
 * equipment the user has used. When a limitation took the exercise out (`cause`), less stress on its
 * joint comes straight after the shared regions, both for what was done and for what's new. Then a
 * family sibling (src/lib/catalog/families.ts), the same movement with another grip, comes before
 * anything else. Its single-limb version (src/lib/catalog/singleLimb.ts), or the two-limb one it's the version of, never
 * stands in: it's the same exercise on the same machine, with the same reason to leave it out.
 */
export function findStandIn(
  avoided: Exercise,
  exercises: Map<string, Exercise>,
  avoid: ReadonlySet<string>,
  taken: ReadonlySet<string>,
  done: string[],
  cause?: StandInCause,
  maybe: ReadonlySet<string> = new Set(),
): StandIn | undefined {
  const [first] = rankStandIns(avoided, exercises, avoid, taken, done, 'close', cause?.joint, maybe, true);
  return first && { exerciseId: first.exercise.id, instead: avoided.id, fresh: first.fresh, ...cause };
}

/**
 * Exercises to swap in for `exercise` by hand, best first: the stand-ins `findStandIn()` picks from,
 * then the rest of its family (src/lib/catalog/families.ts), then anything else for the same muscle
 * that trains its first main region, whatever the kind of lift
 * or load, since the user may want a change from it. Last, the same kind of lift for the same muscle,
 * for an exercise with no main region of its own, like the adductor machine. Avoided exercises and the
 * ones in `taken` stay out. Ones the gym may not have (`maybe`, src/lib/coach/gym.ts) come after the
 * others of their kind, and say so. `joints`: what active limitations touch, so among siblings the
 * grip that loads them least comes first; nothing else is reordered by it.
 */
export function replacementOptions(
  exercise: Exercise,
  exercises: Map<string, Exercise>,
  avoid: ReadonlySet<string>,
  taken: ReadonlySet<string>,
  done: string[],
  limit = 4,
  maybe: ReadonlySet<string> = new Set(),
  joints: readonly Joint[] = [],
): { exercise: Exercise; fresh: boolean; maybe?: true }[] {
  const seen = new Set<string>();
  return (['close', 'family', 'region', 'muscle'] as const)
    .flatMap((match) => rankStandIns(exercise, exercises, avoid, taken, done, match, undefined, maybe, false, joints))
    .filter((option) => !seen.has(option.exercise.id) && !!seen.add(option.exercise.id))
    .slice(0, limit)
    .map((option) => (maybe.has(option.exercise.id) ? { ...option, maybe: true as const } : option));
}

function rankStandIns(
  avoided: Exercise,
  exercises: Map<string, Exercise>,
  avoid: ReadonlySet<string>,
  taken: ReadonlySet<string>,
  done: string[],
  match: 'close' | 'family' | 'region' | 'muscle',
  joint?: Joint,
  maybe: ReadonlySet<string> = new Set(),
  notSingleLimb = false,
  gripJoints: readonly Joint[] = [],
): { exercise: Exercise; fresh: boolean }[] {
  const { main } = regionsOf(avoided);
  const family = siblings(avoided.id);
  const sibling = (e: Exercise) => Number(family.includes(e.id));
  // Among siblings, the grip that loads what a limitation touches least; 0 for everything else, so
  // an exercise with no family ranks as it always did.
  const gripLoad = (e: Exercise) => (family.includes(e.id) ? gripJoints.reduce((sum, j) => sum + STRESS_RANK[stressOn(e, j)], 0) : 0);
  const bySibling = (a: Exercise, b: Exercise) => sibling(b) - sibling(a) || gripLoad(a) - gripLoad(b);
  const likeness = (exercise: Exercise) => regionsOf(exercise).main.filter((region) => main.includes(region)).length;
  const easier = (a: Exercise, b: Exercise) => stressRank(a, joint) - stressRank(b, joint);
  // What the gym is known to have comes before what it may not.
  const unsure = (e: Exercise) => Number(maybe.has(e.id));
  const fits = (e: Exercise) =>
    e.id !== avoided.id &&
    !(notSingleLimb && (SINGLE_LIMB[avoided.id] === e.id || SINGLE_LIMB[e.id] === avoided.id)) &&
    !avoid.has(e.id) &&
    !taken.has(e.id) &&
    (match !== 'family' || family.includes(e.id)) &&
    e.muscle === avoided.muscle &&
    (match === 'region' || match === 'family' || e.compound === avoided.compound) &&
    (match === 'region' || match === 'family' || e.load === avoided.load) &&
    // The first region is what it's mostly for, or a hinge passes for a squat on the glutes they share.
    (match === 'muscle' || regionsOf(e).main.includes(main[0]));

  const doneList = done.flatMap((id) => exercises.get(id) ?? []);
  const tried = doneList.filter(fits).reverse().sort((a, b) => unsure(a) - unsure(b) || likeness(b) - likeness(a) || easier(a, b) || bySibling(a, b));

  const used = new Set(doneList.map((e) => e.equipment));
  const otherGear = (e: Exercise) => Number(e.equipment !== avoided.equipment);
  const usedGear = (e: Exercise) => Number(used.has(e.equipment));
  const untried = [...exercises.values()]
    .filter((e) => fits(e) && !done.includes(e.id))
    .sort((a, b) => unsure(a) - unsure(b) || likeness(b) - likeness(a) || easier(a, b) || bySibling(a, b) || otherGear(b) - otherGear(a) || usedGear(b) - usedGear(a));
  return [...tried.map((exercise) => ({ exercise, fresh: false })), ...untried.map((exercise) => ({ exercise, fresh: true }))];
}

/**
 * `ids` with each avoided exercise swapped for its stand-in, or gone when it has none. `causes` says
 * which of them a limitation took out, and why. `noNew`: what may stay where it is but never stands
 * in, like medium stress under a pause the user didn't switch on (limits.ts); `avoid` by default.
 */
export function replaceAvoided(
  ids: string[],
  exercises: Map<string, Exercise>,
  avoid: ReadonlySet<string>,
  done: string[],
  causes: ReadonlyMap<string, StandInCause> = new Map(),
  maybe: ReadonlySet<string> = new Set(),
  noNew: ReadonlySet<string> = avoid,
): { exerciseIds: string[]; standIns: StandIn[] } {
  const taken = new Set(ids.filter((id) => !avoid.has(id)));
  const standIns: StandIn[] = [];
  const exerciseIds = ids.flatMap((id) => {
    if (!avoid.has(id)) return [id];
    const standIn = findStandIn(exercises.get(id)!, exercises, noNew, taken, done, causes.get(id), maybe);
    if (!standIn) return [];
    taken.add(standIn.exerciseId);
    standIns.push(standIn);
    return [standIn.exerciseId];
  });
  return { exerciseIds, standIns };
}
