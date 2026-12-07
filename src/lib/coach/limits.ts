import { JOINTS, jointStress, STRESS_RANK, stressedJoints, stressOn, type Stress } from '../catalog/joints';
import { siblings } from '../catalog/families';
import { BODY_REGIONS, regionsOf } from '../catalog/regions';
import { daysBetween } from '../dates';
import type { BodyRegion, Exercise, ExerciseNote, Joint, LimitChoice, Limitation } from '../types';

/**
 * What limitations do to exercises. Only the user's choices are stored (src/lib/limitations.ts);
 * everything here is worked out when needed, so changing a rule never touches stored data. The
 * stress each exercise puts on a joint comes from src/lib/catalog/joints.ts. Nothing here says what's
 * safe: it follows from the joint and level the user chose, and the user can move any exercise.
 */

/** What a limitation does to one exercise, and why: the stress table (`rule`) or the user's own choice. */
export type LimitEffect = { state: 'pause' | 'careful'; joint: Joint; why: 'rule' | 'user' } | null;

/** Active on `date`: both ends are inclusive, and no end means it goes on. */
export function isActiveOn(limitation: Limitation, date: string): boolean {
  return limitation.from <= date && (limitation.until === undefined || date <= limitation.until);
}

export function activeOn(limitations: Limitation[], date: string): Limitation[] {
  return limitations.filter((l) => isActiveOn(l, date)).sort((a, b) => a.from.localeCompare(b.from));
}

/** One limitation's effect: the user's choice for the exercise, or else the stress on its joint. */
function effectOf(exercise: Pick<Exercise, 'id' | 'muscle' | 'compound'>, limitation: Limitation): LimitEffect {
  const choice = limitation.exercises?.[exercise.id];
  if (choice === 'allowed') return null;
  if (choice) return { state: choice, joint: limitation.joint, why: 'user' };
  const stress = stressOn(exercise, limitation.joint);
  if (stress === 'low') return null;
  const state = limitation.level === 'pause' && stress === 'high' ? 'pause' : 'careful';
  return { state, joint: limitation.joint, why: 'rule' };
}

/**
 * What the `active` limitations do to an exercise. A pause pauses high stress on its joint and asks
 * for care on medium; a careful limitation asks for care on both. The user's choice for the exercise
 * wins on its own limitation. With several, the strongest wins, pause over careful, and on a tie the
 * earliest in `active`.
 */
export function limitEffect(exercise: Pick<Exercise, 'id' | 'muscle' | 'compound'>, active: Limitation[]): LimitEffect {
  let best: LimitEffect = null;
  for (const limitation of active) {
    const effect = effectOf(exercise, limitation);
    if (effect && (!best || (effect.state === 'pause' && best.state === 'careful'))) best = effect;
  }
  return best;
}

/**
 * Regions with nothing left to train them: every exercise that has the region as a main one is
 * paused, or is one a pause won't bring in (`idle`: medium stress the user neither does nor switched
 * on). Their goals pause too, and the body map shows them as paused rather than short.
 */
export function pausedRegions(exercises: Iterable<Exercise>, paused: ReadonlyMap<string, Joint>, idle: ReadonlySet<string> = new Set()): Set<BodyRegion> {
  const list = [...exercises];
  return new Set(
    BODY_REGIONS.filter((region) => {
      const forIt = list.filter((e) => regionsOf(e).main.includes(region));
      return forIt.length > 0 && forIt.every((e) => paused.has(e.id) || idle.has(e.id));
    }),
  );
}

/** Region goals as Focus reads them: a paused region's goal reads as 'ignore'. The stored goals stay. */
export function goalsWithPauses<G extends Partial<Record<BodyRegion, string>>>(goals: G, regions: ReadonlySet<BodyRegion>): G {
  if (!regions.size) return goals;
  return Object.fromEntries(Object.entries(goals).map(([region, goal]) => [region, regions.has(region as BodyRegion) ? 'ignore' : goal])) as G;
}

/**
 * Chest presses a shoulder needs after a shoulder pause ends, without pain, before overhead pressing
 * and front-delt raises come back. A starting value: chest pressing already works the front delts a
 * little, so waiting costs them little.
 */
export const SHOULDER_RETURN_SESSIONS = 2;

/** Pressing for the chest, which comes back first. */
export function isChestPress(exercise: Pick<Exercise, 'muscle' | 'compound'>): boolean {
  return exercise.muscle === 'chest' && exercise.compound;
}

/** Overhead pressing and front-delt raises, which wait for chest pressing. */
export function isFrontDeltWork(exercise: Pick<Exercise, 'id' | 'muscle' | 'helpers'>): boolean {
  return exercise.muscle === 'shoulders' && regionsOf(exercise).main.includes('frontDelts');
}

/** A finished work set, as the return rule reads it. */
export interface DoneSet {
  workoutId: string;
  date: string;
  exerciseId: string;
}

/**
 * Exercises still waiting after a shoulder pause ended: the overhead pressing and front-delt raises
 * it paused, until chest pressing has been done `SHOULDER_RETURN_SESSIONS` times since it ended, with
 * no `pain` tag on it. Only the latest ended shoulder pause counts, and none while a shoulder pause is
 * on, since everything it touches is paused then anyway. Someone who never presses for the chest has
 * nothing to wait for, so nothing waits. The user can still add these by hand, and an 'allowed'
 * choice on the limitation means the exercise doesn't wait.
 */
export function shoulderWaiting(
  limitations: Limitation[],
  exercises: Map<string, Exercise>,
  work: DoneSet[],
  notes: Pick<ExerciseNote, 'workoutId' | 'exerciseId' | 'tags'>[],
  today: string,
): Set<string> {
  const shoulder = limitations.filter((l) => l.joint === 'shoulder' && l.level === 'pause');
  if (shoulder.some((l) => isActiveOn(l, today))) return new Set();
  const ended = shoulder.filter((l) => l.until !== undefined && l.until < today).sort((a, b) => a.until!.localeCompare(b.until!)).at(-1);
  if (!ended) return new Set();
  const presses = work.filter((s) => {
    const exercise = exercises.get(s.exerciseId);
    return !!exercise && isChestPress(exercise);
  });
  if (!presses.length) return new Set();
  const pain = new Set(notes.filter((n) => n.tags.includes('pain')).map((n) => `${n.workoutId}:${n.exerciseId}`));
  const clean = new Set(presses.filter((s) => s.date > ended.until! && !pain.has(`${s.workoutId}:${s.exerciseId}`)).map((s) => s.workoutId));
  if (clean.size >= SHOULDER_RETURN_SESSIONS) return new Set();
  return new Set([...exercises.values()].filter((e) => isFrontDeltWork(e) && effectOf(e, ended)?.state === 'pause').map((e) => e.id));
}

/** Everything the limitations do on one day, for the plan, the rotation, Focus and the body map. */
export interface LimitState {
  /** Paused exercises and the joint that pauses each: they act as avoided. */
  paused: Map<string, Joint>;
  /** Careful exercises and their joint: they stay, with no increase. */
  careful: Map<string, Joint>;
  /** Waiting for chest pressing to come back after a shoulder pause: out of the plan for now. */
  waiting: Set<string>;
  /** Regions with nothing left to train them. */
  regions: Set<BodyRegion>;
  /**
   * Medium stress under a pause, with no choice of the user's: careful where it already is in the
   * plan, but never brought in as a stand-in, a replacement, a Focus pick or a Sometimes exercise.
   */
  unoffered: Set<string>;
  /**
   * Of `unoffered`, what the user already does under the pause: done since it began, or in the
   * `IN_USE_DAYS` before. The week plan, made afresh each week, plans these careful, as a History-mode
   * workout that already has one keeps it.
   */
  inUse: Set<string>;
}

export const NO_LIMITS: LimitState = { paused: new Map(), careful: new Map(), waiting: new Set(), regions: new Set(), unoffered: new Set(), inUse: new Set() };

/**
 * Days before a pause began that still count as doing an exercise under it: someone who did it the
 * month before keeps it, careful, the way the rotation keeps what the last workouts had.
 */
export const IN_USE_DAYS = 28;

/**
 * Medium stress on a pause's joint stays careful in the plan, but it doesn't come in to replace or add
 * to anything unless the user chose careful or allowed for it on that limitation: a medium exercise
 * never brings a paused day back by itself.
 */
export function offeredUnder(exercise: Rated, limitation: Pick<Limitation, 'joint' | 'level' | 'exercises'>): boolean {
  return limitation.level !== 'pause' || limitation.exercises?.[exercise.id] !== undefined || stressOn(exercise, limitation.joint) !== 'medium';
}

/** The limitations' effect on every exercise on `today`, and what waits after a shoulder pause. */
export function limitState(
  limitations: Limitation[],
  exercises: Map<string, Exercise>,
  today: string,
  work: DoneSet[] = [],
  notes: Pick<ExerciseNote, 'workoutId' | 'exerciseId' | 'tags'>[] = [],
): LimitState {
  const active = activeOn(limitations, today);
  const waiting = shoulderWaiting(limitations, exercises, work, notes, today);
  if (!active.length && !waiting.size) return NO_LIMITS;
  const paused = new Map<string, Joint>();
  const careful = new Map<string, Joint>();
  const unoffered = new Set<string>();
  const inUse = new Set<string>();
  const lastDone = new Map<string, string>();
  for (const s of work) if (s.date <= today && (lastDone.get(s.exerciseId) ?? '') < s.date) lastDone.set(s.exerciseId, s.date);
  for (const exercise of exercises.values()) {
    const effect = limitEffect(exercise, active);
    if (effect?.state === 'pause') paused.set(exercise.id, effect.joint);
    else if (effect) careful.set(exercise.id, effect.joint);
    const holding = effect ? active.filter((l) => !offeredUnder(exercise, l)) : [];
    if (!holding.length) continue;
    unoffered.add(exercise.id);
    // Done since the latest pause that holds it began, or in the days just before.
    const since = holding.map((l) => l.from).sort().at(-1)!;
    const last = lastDone.get(exercise.id);
    if (effect?.state === 'careful' && last && daysBetween(last, since) <= IN_USE_DAYS) inUse.add(exercise.id);
  }
  const done = new Set(work.map((s) => s.exerciseId));
  const idle = new Set([...unoffered].filter((id) => !done.has(id)));
  return { paused, careful, waiting, regions: pausedRegions(exercises.values(), paused, idle), unoffered, inUse };
}

/** What the coach never suggests today: avoided, paused or waiting. */
export function unsuggested(avoid: ReadonlySet<string>, limits: LimitState): Set<string> {
  return new Set([...avoid, ...limits.paused.keys(), ...limits.waiting]);
}

/**
 * What the coach never brings in today, to replace or add to the plan: `unsuggested()` and what a
 * pause leaves unoffered. What's already planned stays, careful.
 */
export function notOffered(avoid: ReadonlySet<string>, limits: LimitState): Set<string> {
  return new Set([...unsuggested(avoid, limits), ...limits.unoffered]);
}

/**
 * What the week plan never brings in today: `notOffered()`, less what the user already does under a
 * pause (`inUse`), which it plans careful.
 */
export function notPlanned(avoid: ReadonlySet<string>, limits: LimitState): Set<string> {
  const out = notOffered(avoid, limits);
  for (const id of limits.inUse) if (!avoid.has(id) && !limits.waiting.has(id)) out.delete(id);
  return out;
}

/** How far back the pain hint looks, and how long a dismissed hint stays away. */
export const PAIN_HINT_DAYS = 28;
/** Days with pain on a joint's exercises within that time that make the hint. */
export const PAIN_HINT_DAYS_NEEDED = 2;

/**
 * A joint to offer a limitation for: `pain` was tagged on exercises with high or medium stress on it
 * on 2 different days within 28. Tags carry no joint, so it comes from the exercise, and one that
 * stresses two joints counts for both. A joint with an active limitation, or a hint the user dismissed
 * in the last 28 days (`dismissed`: joint → date), doesn't count. The joint with the most days wins,
 * in `JOINTS` order on a tie. Null when there's none.
 */
export function painHint(
  notes: Pick<ExerciseNote, 'exerciseId' | 'date' | 'tags'>[],
  exercises: Map<string, Exercise>,
  active: Limitation[],
  today: string,
  dismissed: Partial<Record<Joint, string>> = {},
): Joint | null {
  const recent = (date: string) => {
    const days = daysBetween(date, today);
    return days >= 0 && days < PAIN_HINT_DAYS;
  };
  const days = new Map<Joint, Set<string>>();
  for (const note of notes) {
    const exercise = exercises.get(note.exerciseId);
    if (!exercise || !note.tags.includes('pain') || !recent(note.date)) continue;
    for (const joint of stressedJoints(exercise, 'medium')) days.set(joint, (days.get(joint) ?? new Set()).add(note.date));
  }
  const open = (joint: Joint) =>
    (days.get(joint)?.size ?? 0) >= PAIN_HINT_DAYS_NEEDED &&
    !active.some((l) => l.joint === joint && isActiveOn(l, today)) &&
    !(dismissed[joint] && recent(dismissed[joint]!));
  return JOINTS.filter(open).sort((a, b) => days.get(b)!.size - days.get(a)!.size)[0] ?? null;
}

/** For a stand-in: lower stress on the paused joint first. */
export function stressRank(exercise: Pick<Exercise, 'id' | 'muscle' | 'compound'>, joint: Joint | undefined): number {
  if (!joint) return 0;
  return STRESS_RANK[stressOn(exercise, joint)];
}

// ---------- The limitation sheet ----------

type Rated = Pick<Exercise, 'id' | 'muscle' | 'compound'>;

/** What a limitation's own rule does to an exercise, before any choice of the user's. */
export function ruleChoice(exercise: Rated, limitation: Pick<Limitation, 'joint' | 'level'>): LimitChoice {
  const stress = stressOn(exercise, limitation.joint);
  if (stress === 'low') return 'allowed';
  return limitation.level === 'pause' && stress === 'high' ? 'pause' : 'careful';
}

/** What a limitation does to an exercise: the user's choice, or else its rule. */
export function choiceOf(exercise: Rated, limitation: Pick<Limitation, 'joint' | 'level' | 'exercises'>): LimitChoice {
  return limitation.exercises?.[exercise.id] ?? ruleChoice(exercise, limitation);
}

/**
 * The user's choices with `choice` for `exercise`. A choice the rule would make anyway isn't kept, so
 * the record only holds the user's exceptions and a later change of level still applies to the rest.
 */
export function withChoice(
  limitation: Pick<Limitation, 'joint' | 'level' | 'exercises'>,
  exercise: Rated,
  choice: LimitChoice,
): Record<string, LimitChoice> | undefined {
  const { [exercise.id]: _, ...rest } = limitation.exercises ?? {};
  // Careful on medium stress under a pause is what the rule does too, but chosen, it also lets the
  // exercise stand in for a paused one (`offeredUnder()`), so it's kept.
  const offers = choice === 'careful' && limitation.level === 'pause' && stressOn(exercise, limitation.joint) === 'medium';
  const next = choice === ruleChoice(exercise, limitation) && !offers ? rest : { ...rest, [exercise.id]: choice };
  return Object.keys(next).length ? next : undefined;
}

/** One exercise in the sheet's preview. */
export interface PreviewItem<E extends Rated = Exercise> {
  exercise: E;
  choice: LimitChoice;
  /** How much it loads the joint, for its reason. */
  stress: Stress;
  /** The user moved it, so it isn't where the rule puts it. */
  own: boolean;
}

/**
 * What a limitation does to the exercises the user does (`done`, in their order): everything that
 * loads its joint at all, by the table or the fallback for the user's own, and anything the user
 * moved. Exercises the table leaves at nothing on the joint aren't listed: they aren't touched.
 */
export function limitationPreview<E extends Rated>(limitation: Pick<Limitation, 'joint' | 'level' | 'exercises'>, done: E[]): PreviewItem<E>[] {
  return done.flatMap((exercise) => {
    const own = limitation.exercises?.[exercise.id] !== undefined && limitation.exercises[exercise.id] !== ruleChoice(exercise, limitation);
    const listed = jointStress(exercise)[limitation.joint] !== undefined;
    if (!listed && !own) return [];
    return [{ exercise, choice: choiceOf(exercise, limitation), stress: stressOn(exercise, limitation.joint), own }];
  });
}

/**
 * Regions this limitation would leave with nothing to train them, on top of what the `others` active
 * on `date` already pause. The limitation is read as active, so a later start shows what it will do.
 * `done`: the exercises the user does, which stay in the plan careful even when a pause won't bring
 * them in.
 */
export function regionsPausedBy(
  limitation: Limitation,
  others: Limitation[],
  exercises: Map<string, Exercise>,
  date: string,
  done: ReadonlySet<string> = new Set(),
): BodyRegion[] {
  const rest = activeOn(others.filter((l) => l.id !== limitation.id), date);
  const pausedWith = (list: Limitation[]) => {
    const paused = new Map<string, Joint>();
    const idle = new Set<string>();
    for (const exercise of exercises.values()) {
      const effect = limitEffect(exercise, list);
      if (effect?.state === 'pause') paused.set(exercise.id, effect.joint);
      else if (effect && !done.has(exercise.id) && !list.every((l) => offeredUnder(exercise, l))) idle.add(exercise.id);
    }
    return pausedRegions(exercises.values(), paused, idle);
  };
  const before = pausedWith(rest);
  const after = pausedWith([...rest, { ...limitation, from: date, until: undefined }]);
  return BODY_REGIONS.filter((region) => after.has(region) && !before.has(region));
}

/** An exercise a pause could offer in place of a paused one, if the user switches it on. */
export interface OfferItem<E extends Exercise = Exercise> {
  exercise: E;
  /** The user chose careful or allowed for it, so it may stand in. */
  offered: boolean;
}

/**
 * For a pause: the medium-stress exercises that could stand in for what it pauses among `done` (same
 * muscle, kind of lift and load, and they train its first main region), the paused exercise's family
 * first. They aren't offered unless the user switches them on, which keeps them careful.
 */
export function offerPreview<E extends Exercise>(limitation: Pick<Limitation, 'joint' | 'level' | 'exercises'>, done: E[], exercises: Map<string, E>): OfferItem<E>[] {
  if (limitation.level !== 'pause') return [];
  const found = new Map<string, E>();
  for (const out of done) {
    if (choiceOf(out, limitation) !== 'pause') continue;
    const main = regionsOf(out).main[0];
    if (!main) continue;
    const fits = (e: E) =>
      e.id !== out.id &&
      e.muscle === out.muscle &&
      e.compound === out.compound &&
      e.load === out.load &&
      stressOn(e, limitation.joint) === 'medium' &&
      regionsOf(e).main.includes(main);
    const family = siblings(out.id);
    const list = [...exercises.values()].filter(fits).sort((a, b) => Number(family.includes(b.id)) - Number(family.includes(a.id)));
    for (const e of list) if (!found.has(e.id)) found.set(e.id, e);
  }
  return [...found.values()].map((exercise) => {
    const choice = limitation.exercises?.[exercise.id];
    return { exercise, offered: choice === 'careful' || choice === 'allowed' };
  });
}
