import { difficultyPoints } from '../catalog/difficulty';
import { BODY_REGIONS, regionsOf, weightOf } from '../catalog/regions';
import { daysBetween, fromISODate, toISODate } from '../dates';
import type { BodyRegion, Exercise, PlanWeek } from '../types';
import { lastMainWork } from './focus';
import type { RotationWorkout } from './next';
import { chainLoad, isSpineLift, MAX_SPINE_LIFTS, PAIR_REST_DAYS, recoveringRegions } from './pairing';
import { firstTimeCredit, MAX_SLOT_EXERCISES, noOptionFor, MINUTES_ROUND, POINTS_ROOM, replanSlots, SHORT_MIN, slotCappedPoints, slotRegions, USERS, worthTheTrip, type PlanItem, type PlannedWeek, type PlannerInput, type PlanSlot } from './planner';
import { weekStart } from './summary';
import { SESSION_REGION_SETS } from './volume';

/**
 * The plan through the week (docs/plan-week.md, phase 5, step 5): which slots are done, which comes
 * next, and how the rest change with what was actually done. Pure: the week's plan comes in already
 * built (`planWeek()`), from what was known on Monday, so its slots don't shift as the week goes.
 * Nothing here is stored but the slot a workout was started from, which is a fact.
 *
 * - A workout started from a slot is that slot. One done by hand (an empty start, or another type) is
 *   matched to the open slot it has most in common with, core before reserve.
 * - The next workout is the first core slot not done, then the reserve.
 * - A missed slot is no debt: when the week has fewer days left than core slots to do, the next
 *   workout takes the missed slots' main lifts in place of its own isolation work, within its limits.
 * - Reserve slots only top up: they keep what the week is still short of, after what's done and the
 *   core slots still to come. Doing more than planned closes them early, and so does a top-up too
 *   small to be worth the trip, while a core slot is still to do. Once the core slots are all done
 *   and the week is still short, a reserve keeps what it still has use for, is filled again for the
 *   rest (`replanSlots()`) and stays, light or not, while it does something for it (`refilled`). A
 *   reserve closed while the week is still short says why (`closedWhy`): no day left, too little until
 *   the core slots are done, or nothing that fits.
 * - Work that wasn't the plan's (a workout done by hand, one past the plan, an exercise the slot didn't
 *   have) rebuilds the core slots still to do from what the week is still short of (`replanSlots()`),
 *   so the targets are met by Sunday where the days and the longest workout allow. What can't be met
 *   is in `short`, and the week says so.
 * - The next workout puts last what's still recovering from yesterday.
 * - A new week is planned afresh: only this week's workouts count against it. What last week left
 *   short comes in through the plan's targets (`RegionTarget.carry`, `lastWeekCarry()` in planner.ts),
 *   and counts here like the rest of the target.
 */

/** A finished workout, with the slot it was started from, if any. */
export interface DoneWorkout extends RotationWorkout {
  slot?: string;
}

export interface WeekPlanInput {
  today: string;
  exercises: ReadonlyMap<string, Exercise>;
  /** This week's plan (`planWeek()`), built from what was known on Monday, with this week's edits. */
  planned: PlannedWeek;
  /** The option the user picked for the week (`PlanWeek`); none = the recommended one. Its edits keep a removed item out of a moved lift too. */
  choice?: Pick<PlanWeek, 'slots' | 'minutes'> & { edits?: PlanWeek['edits'] };
  /** Finished workouts, oldest first: this week's are matched to slots, yesterday's read for recovery. */
  workouts: DoneWorkout[];
  minutesPerSet: number;
  /** The longest a workout may be: a workout taking a missed slot's lifts stays within it. */
  maxMinutes: number;
  usualPoints: number;
  /**
   * The planner input the week's plan was built from (`planWeek()`): with it, work that wasn't the
   * plan's rebuilds the rest of the week. Without it, the slots stay as planned.
   */
  replan?: PlannerInput;
  /** Slots with a workout started from them and not finished yet: never rebuilt while in progress. */
  inProgress?: readonly string[];
}

/**
 * - `done`: a workout this week did it.
 * - `next`: the next workout.
 * - `open`: still to come this week.
 * - `missed`: the week has no day left for it; its main lifts went into the next workout.
 * - `closed`: a reserve slot with nothing left to top up, or no day left for it.
 */
export type SlotStatus = 'done' | 'next' | 'open' | 'missed' | 'closed';

export interface SlotState extends PlanSlot {
  status: SlotStatus;
  /** The workout that did it. */
  workoutId?: string;
  /** Started from this slot, or matched to it by what it trained. */
  matched?: 'slot' | 'closest';
  /** Rebuilt after work that wasn't the plan's (`replanSlots()`). */
  rebuilt?: true;
  /** A reserve refilled for what's still short once the core slots are done: open while it's short, light or not. */
  refilled?: true;
  /**
   * A reserve closed while the week is still short: no day left for it (`noDay`), too little to go for
   * until the core slots are done (`later`), or nothing that fits what's short (`nothingFits`). None
   * when the week has nothing short: it isn't needed.
   */
  closedWhy?: 'noDay' | 'later' | 'nothingFits';
}

export interface WeekState {
  /** Monday of the week. */
  week: string;
  /** Index of the option the week follows in `planned.options`. */
  option: number;
  slots: SlotState[];
  /** The next workout's letter; none when the week has nothing more, or no day left. */
  next?: string;
  /** Workouts done this week past what the plan has slots for. */
  extra: string[];
  /** Days left this week to train on, today included unless a workout was done today. */
  daysLeft: number;
  /**
   * What the week stays short of, after what's done and what's still to come. `carry`: how much of
   * `sets` is what last week left short (`RegionTarget.carry`); the week's own target is filled first,
   * so what stays short is the carry's before it's the week's own. `lastWeek`: all of it is the
   * carry's. `none`: nothing can be planned for it now (`noOptionFor()`): the gym, the user's choices
   * or a limitation keep every exercise for it out.
   */
  short: { region: BodyRegion; sets: number; carry?: number; lastWeek?: true; none?: true }[];
  /** Work that wasn't the plan's rebuilt the slots still to do (`replanSlots()`). */
  replanned?: true;
}

/** The option the week follows: the one the user picked, else the recommended one. */
export function chosenOption(planned: PlannedWeek, choice?: Pick<PlanWeek, 'slots' | 'minutes'>): number {
  const { options } = planned;
  if (choice?.slots !== undefined) {
    // That count at that length; else the length closest to the one picked (the plan was rebuilt
    // since), ties to the recommended one; with no length, the recommended one if it has that count.
    const at = options.flatMap((o, i) => (o.slots === choice.slots ? [i] : []));
    if (at.includes(planned.recommended) && choice.minutes === undefined) return planned.recommended;
    if (at.length) {
      const away = (i: number) => (choice.minutes === undefined ? 0 : Math.abs(options[i].minutes - choice.minutes));
      return at.reduce((best, i) => (away(i) < away(best) || (away(i) === away(best) && i === planned.recommended) ? i : best));
    }
  } else if (choice?.minutes !== undefined) {
    const length = options.findIndex((o) => o.minutes === choice.minutes);
    if (length >= 0) return length;
  }
  return planned.recommended;
}

const addDays = (date: string, days: number) => {
  const day = fromISODate(date);
  day.setDate(day.getDate() + days);
  return toISODate(day);
};

type Sets = Map<BodyRegion, number>;

function addWork(sets: Sets, exercise: Exercise | undefined, count: number): void {
  if (!exercise || !(count > 0)) return;
  const work = regionsOf(exercise);
  for (const region of BODY_REGIONS) {
    const weight = weightOf(work, region);
    if (weight) sets.set(region, (sets.get(region) ?? 0) + count * weight);
  }
}

const itemSets = (items: PlanItem[], exercises: ReadonlyMap<string, Exercise>): Sets => {
  const sets: Sets = new Map();
  for (const item of items) addWork(sets, exercises.get(item.exerciseId), item.sets);
  return sets;
};

const workoutSets = (workout: RotationWorkout, exercises: ReadonlyMap<string, Exercise>): Sets => {
  const sets: Sets = new Map();
  for (const [id, count] of Object.entries(workout.workSets)) addWork(sets, exercises.get(id), count);
  return sets;
};

/** What a workout and a slot have in common: weighted sets per region, the lesser of the two. */
function overlap(a: Sets, b: Sets): number {
  let sum = 0;
  for (const [region, sets] of a) sum += Math.min(sets, b.get(region) ?? 0);
  return Math.round(sum * 100) / 100;
}

const roundUp = (n: number, step: number) => Math.ceil(n / step - 1e-9) * step;

/** A slot's totals after its items changed. */
function retotal(slot: SlotState, input: WeekPlanInput): void {
  slot.sets = slot.items.reduce((sum, item) => sum + item.sets, 0);
  slot.points = slot.items.reduce((sum, item) => {
    const exercise = input.exercises.get(item.exerciseId);
    return sum + (exercise ? difficultyPoints(exercise) : 0);
  }, 0);
  slot.minutes = roundUp(slot.sets * input.minutesPerSet, MINUTES_ROUND);
}

/** Matches this week's workouts to slots: the slot they were started from, else the closest open one. */
function match(slots: SlotState[], done: DoneWorkout[], exercises: ReadonlyMap<string, Exercise>): string[] {
  const extra: string[] = [];
  const free = (letter: string) => slots.find((s) => s.letter === letter && s.status !== 'done');
  const byHand: DoneWorkout[] = [];
  for (const workout of done) {
    const slot = workout.slot !== undefined ? free(workout.slot) : undefined;
    if (!slot) {
      byHand.push(workout);
      continue;
    }
    Object.assign(slot, { status: 'done', workoutId: workout.id, matched: 'slot' });
  }
  for (const workout of byHand) {
    const work = workoutSets(workout, exercises);
    let best: { slot: SlotState; score: number } | undefined;
    for (const slot of slots) {
      if (slot.status === 'done') continue;
      const score = overlap(work, itemSets(slot.items, exercises));
      // Ties: core before reserve, then the slot order.
      if (score > 0 && (!best || score > best.score || (score === best.score && slot.core && !best.slot.core))) best = { slot, score };
    }
    if (best) Object.assign(best.slot, { status: 'done', workoutId: workout.id, matched: 'closest' });
    else extra.push(workout.id);
  }
  return extra;
}

/**
 * A missed slot's main lifts go into the next workout in place of its own isolation work, the last
 * first, within its limits: exercises, sets for the longest workout, difficulty points, the per-region
 * cap and lower-back lifts. A lift that doesn't fit even then stays out, and the isolation work stays.
 */
function takeMissed(next: SlotState, missed: SlotState[], input: WeekPlanInput): void {
  const { exercises } = input;
  const maxSets = Math.max(1, Math.floor(input.maxMinutes / input.minutesPerSet + 1e-9));
  const maxPoints = input.usualPoints + POINTS_ROOM;
  const fits = (items: PlanItem[]) => {
    if (items.length > MAX_SLOT_EXERCISES) return false;
    const sets = items.reduce((sum, item) => sum + item.sets, 0);
    // As the planner caps a slot: small-muscle isolation counts no points (`cappedPoints()`).
    const points = slotCappedPoints(items, exercises);
    const spine = items.filter((item) => isSpineLift(exercises.get(item.exerciseId)!)).length;
    const perRegion = [...itemSets(items, exercises).values()].every((n) => n <= SESSION_REGION_SETS.high + 1e-9);
    return sets <= maxSets && points <= maxPoints && spine <= MAX_SPINE_LIFTS && perRegion;
  };
  // What the user took out of the next slot this week stays out, moved or not.
  const removed = new Set((input.choice?.edits ?? []).flatMap((e) => (e.kind === 'remove' && e.slot === next.letter ? [e.exerciseId] : [])));
  for (const slot of missed) {
    for (const item of slot.items) {
      const exercise = exercises.get(item.exerciseId);
      if (!item.main || !exercise || removed.has(item.exerciseId) || next.items.some((i) => i.exerciseId === item.exerciseId)) continue;
      const region = regionsOf(exercise).main[0];
      // A region the next workout already has a main lift for needs no second one.
      if (!region || next.items.some((i) => i.main && regionsOf(exercises.get(i.exerciseId)!).main.includes(region))) continue;
      const moved: PlanItem = { ...item, main: true, reason: { code: 'moved', region, from: slot.letter } };
      let items = [...next.items];
      const lastMain = () => items.reduce((at, i, n) => (i.main ? n : at), -1);
      const withMoved = () => [...items.slice(0, lastMain() + 1), moved, ...items.slice(lastMain() + 1)];
      while (!fits(withMoved())) {
        const at = items.map((i) => !i.main && !USERS.includes(i.reason.code) && i.reason.code !== 'moved').lastIndexOf(true);
        if (at < 0) break;
        items = items.filter((_, n) => n !== at);
      }
      if (fits(withMoved())) next.items = withMoved();
    }
  }
}

/**
 * Work this week that wasn't the plan's: a workout matched by what it trained or past the plan, or one
 * started from a slot with an exercise the slot didn't have (a replacement, something added). What the
 * slot had when the workout was started counts as the plan's too (`asStarted`: a missed slot's lift
 * moved into it, `takeMissed()`).
 */
export function offPlan(
  slots: readonly SlotState[],
  done: readonly DoneWorkout[],
  exercises: ReadonlyMap<string, Exercise>,
  asStarted: (workout: DoneWorkout) => ReadonlySet<string> = () => new Set(),
): boolean {
  return done.some((workout) => {
    const slot = slots.find((s) => s.workoutId === workout.id);
    if (!slot || slot.matched !== 'slot') return true;
    const planned = new Set(slot.items.map((item) => item.exerciseId));
    const off = (id: string) => !planned.has(id);
    const extra = Object.entries(workout.workSets).filter(([id, n]) => n > 0 && exercises.has(id) && off(id));
    if (!extra.length) return false;
    const started = asStarted(workout);
    return extra.some(([id]) => !started.has(id));
  });
}

/**
 * The slots still to do, rebuilt from what the week is still short of after what's done
 * (`replanSlots()`): within the longest workout, each worth the trip, locks and this week's edits
 * kept. A Sometimes exercise done this week isn't due again. A slot left with too little is closed.
 * `keep`: per letter, items placed first as they were (a reserve's still useful ones).
 */
function replanRest(rest: SlotState[], done: DoneWorkout[], doneWork: Sets, input: WeekPlanInput, keep?: ReadonlyMap<string, readonly PlanItem[]>): void {
  const base = input.replan!;
  const doneIds = new Set(done.flatMap((w) => Object.entries(w.workSets).flatMap(([id, n]) => (n > 0 ? [id] : []))));
  const known = new Set(base.workouts.map((w) => w.id));
  const plannerInput: PlannerInput = {
    ...base,
    today: input.today,
    workouts: [...base.workouts, ...done.filter((w) => !known.has(w.id))],
    week: doneWork,
    ...(base.sometimes && { sometimes: { ...base.sometimes, due: base.sometimes.due.filter((id) => !doneIds.has(id)) } }),
    maxMinutes: input.maxMinutes,
  };
  const { slots, closed } = replanSlots(plannerInput, rest, input.planned.daySets, keep);
  for (const slot of rest) {
    const rebuilt = slots.find((s) => s.letter === slot.letter);
    if (rebuilt) {
      slot.rebuilt = true;
      slot.items = rebuilt.items;
      slot.held = rebuilt.held;
      if (rebuilt.light) slot.light = true;
      else delete slot.light;
    }
    if (closed.includes(slot.letter)) Object.assign(slot, { status: 'closed', items: [] });
  }
}

/** What's still recovering from the last PAIR_REST_DAYS goes last in the next workout, with why. */
function recoveringLast(next: SlotState, before: DoneWorkout[], input: WeekPlanInput): void {
  const { exercises, today } = input;
  const load = recoveringRegions(chainLoad(before, exercises, today));
  const lastMain = lastMainWork(before, exercises as Map<string, Exercise>);
  const recovering = (region: BodyRegion): number | undefined => {
    const heavy = load.get(region)?.days;
    if (heavy !== undefined) return heavy;
    const last = lastMain.get(region);
    const days = last === undefined ? undefined : daysBetween(last, today);
    return days !== undefined && days > 0 && days < PAIR_REST_DAYS ? days : undefined;
  };
  const stay: PlanItem[] = [];
  const last: PlanItem[] = [];
  for (const item of next.items) {
    const exercise = exercises.get(item.exerciseId);
    const region = exercise && regionsOf(exercise).main.find((r) => recovering(r) !== undefined);
    if (!region) stay.push(item);
    else last.push(USERS.includes(item.reason.code) ? item : { ...item, reason: { code: 'recovering', region, days: recovering(region)! } });
  }
  // Only when something else can go first: a day of nothing but recovering work keeps its order.
  if (stay.length && last.length) next.items = [...stay, ...last];
}

/**
 * Where the week stands: each slot done or not, the next one, and the rest as the week's actual work
 * leaves them. Deterministic: the same inputs give the same state, whatever order they came in.
 */
export function weekState(input: WeekPlanInput): WeekState {
  return stateOf(input, new Map());
}

/** `weekState()`, with each done workout's slot as it was started (`asStarted`), read once a call. */
function stateOf(input: WeekPlanInput, started: Map<string, PlanItem[]>): WeekState {
  const { today, exercises, planned } = input;
  const week = weekStart(today);
  const option = chosenOption(planned, input.choice);
  const plan = planned.options[option]?.plan ?? [];
  const slots: SlotState[] = plan.map((slot) => ({ ...slot, items: slot.items.map((item) => ({ ...item })), held: [...slot.held], status: 'open' }));
  const sorted = [...input.workouts].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const done = sorted.filter((w) => w.date >= week && w.date <= today);
  const extra = match(slots, done, exercises);

  const sunday = addDays(week, 6);
  const daysLeft = Math.max(0, daysBetween(today, sunday) + 1 - (done.some((w) => w.date === today) ? 1 : 0));

  // Core slots still to do, in the week's order: as many as there are days, and the rest are missed.
  const openCore = slots.filter((s) => s.status === 'open' && s.core);
  const missed = openCore.slice(daysLeft);
  for (const slot of missed) slot.status = 'missed';
  const doneWork: Sets = new Map();
  for (const workout of done) for (const [region, sets] of workoutSets(workout, exercises)) doneWork.set(region, (doneWork.get(region) ?? 0) + sets);
  // Work that wasn't the plan's: the core slots still to do are rebuilt from what's still short, which
  // takes in what a missed slot would have done too. Otherwise they stay as planned on Monday.
  const ahead = openCore.slice(0, daysLeft);
  // A slot in progress is never rebuilt: its work is to come as it was started.
  const going = ahead.filter((slot) => input.inProgress?.includes(slot.letter));
  const rest = ahead.filter((slot) => !going.includes(slot));
  // The slot as it stood when the workout was started from it, before anything after it was done:
  // with a missed slot's lifts moved in, or as the rest of the week was rebuilt.
  const asStarted = (workout: DoneWorkout): PlanItem[] => {
    let items = started.get(workout.id);
    if (!items) {
      const { inProgress: _, ...then } = input;
      items = stateOf({ ...then, today: workout.date, workouts: sorted.slice(0, sorted.indexOf(workout)) }, started).slots.find((slot) => slot.letter === workout.slot)?.items ?? [];
      started.set(workout.id, items);
    }
    return items;
  };
  const replanned = !!input.replan && rest.length > 0 && offPlan(slots, done, exercises, (workout) => new Set(asStarted(workout).map((item) => item.exerciseId)));
  // Once rebuilt, a first time done as started counts at the sets it would have had, as the plan
  // that started it counted it.
  const doneCredit: Sets = new Map();
  if (replanned) {
    for (const workout of done) {
      if (slots.find((slot) => slot.workoutId === workout.id)?.matched !== 'slot') continue;
      for (const item of asStarted(workout)) {
        const did = workout.workSets[item.exerciseId] ?? 0;
        if (did > 0 && item.firstTimeOf !== undefined) addWork(doneCredit, exercises.get(item.exerciseId), Math.max(0, item.firstTimeOf - Math.max(did, item.sets)));
      }
    }
    const coming = new Map(doneWork);
    for (const [region, sets] of doneCredit) coming.set(region, (coming.get(region) ?? 0) + sets);
    for (const slot of going) for (const [region, sets] of itemSets(slot.items, exercises)) coming.set(region, (coming.get(region) ?? 0) + sets);
    replanRest(rest, done, coming, input);
  }
  const next = ahead.find((slot) => slot.status === 'open');
  if (next && missed.length && !replanned) takeMissed(next, missed, input);

  // Reserve slots top up what the week is still short of, after what's done and the core still to come.
  const toCome: Sets = new Map();
  const count = (items: PlanItem[]) => {
    for (const [region, sets] of itemSets(items, exercises)) toCome.set(region, (toCome.get(region) ?? 0) + sets);
  };
  for (const slot of slots) if (slot.core && (slot.status === 'open' || slot === next)) count(slot.items);
  const need = new Map(planned.targets.map((t) => [t.region, t.need]));
  // What the core slots' first times leave out counts as planned: lighter on purpose, not short (planner.ts).
  const credit: Sets = new Map();
  for (const slot of slots) if (slot.core && !(replanned && slot.status === 'done')) for (const item of slot.items) addWork(credit, exercises.get(item.exerciseId), firstTimeCredit(item));
  for (const [region, sets] of doneCredit) credit.set(region, (credit.get(region) ?? 0) + sets);
  const left = (region: BodyRegion) => (need.get(region) ?? 0) - (doneWork.get(region) ?? 0) - (toCome.get(region) ?? 0) - (credit.get(region) ?? 0);
  let daysForReserve = daysLeft - slots.filter((s) => s.core && s.status === 'open').length;
  // As the planner read it: a normal day's sets, within the room of the week's longest planned workout,
  // so a reserve the plan offered isn't closed before anything is done.
  const longest = planned.options[option]?.minutes ?? 0;
  const normal = Math.min(planned.daySets, Math.max(1, Math.floor(longest / input.minutesPerSet + 1e-9)));
  /** Monday's items a reserve still has use for: the user's own choices, what's still short, a rare region's. */
  const stillUseful = (slot: SlotState): PlanItem[] => {
    const kept: PlanItem[] = [];
    for (const item of slot.items) {
      const exercise = exercises.get(item.exerciseId);
      const short = exercise && regionsOf(exercise).main.find((region) => need.get(region)! > 0 && left(region) + 1e-9 >= SHORT_MIN);
      if (USERS.includes(item.reason.code)) kept.push(item);
      else if (short) kept.push({ ...item, reason: { code: 'topUp', region: short } });
      // A rare region's now-and-then exercise stays while the week hasn't trained it: it never makes the trip by itself.
      else if (item.reason.code === 'rare' && (doneWork.get(item.reason.region) ?? 0) < SHORT_MIN) kept.push(item);
      else continue;
      count([kept[kept.length - 1]]);
    }
    return kept;
  };
  // Every core slot done and the week still short: the reserves are all it has left. They keep what
  // they still have use for and are filled again for the rest (`replanSlots()`), and one stays while
  // it does something for it, light or not.
  const reserves = slots.filter((slot) => !slot.core && slot.status === 'open');
  if (input.replan && reserves.length && daysForReserve > 0 && !slots.some((s) => s.core && s.status === 'open') && BODY_REGIONS.some((region) => need.get(region)! > 0 && left(region) + 1e-9 >= SHORT_MIN)) {
    const keep = new Map(reserves.map((slot) => [slot.letter, stillUseful(slot)]));
    toCome.clear();
    const had = new Map(doneWork);
    for (const [region, sets] of credit) had.set(region, (had.get(region) ?? 0) + sets);
    replanRest(reserves, done, had, input, keep);
    for (const slot of reserves) {
      if (slot.status === 'open') slot.refilled = true;
      // Filled again and still closed: nothing it could have takes anything off what's short.
      else slot.closedWhy = 'nothingFits';
    }
  }
  for (const slot of slots) {
    if (slot.core || slot.status !== 'open') continue;
    if (slot.refilled) {
      if (daysForReserve-- <= 0) Object.assign(slot, { status: 'closed', closedWhy: 'noDay' });
      else count(slot.items);
      continue;
    }
    const before = new Map(toCome);
    const kept = stillUseful(slot);
    slot.items = kept;
    // What's left must still be worth the trip, against the week's longest planned workout.
    const worth = kept.some((item) => USERS.includes(item.reason.code)) || worthTheTrip(kept, slotRegions(slot), normal, exercises);
    if (!kept.length || !worth || daysForReserve <= 0) {
      slot.status = 'closed';
      slot.closedWhy = daysForReserve <= 0 ? 'noDay' : slots.some((s) => s.core && s.status === 'open') ? 'later' : 'nothingFits';
      // A closed slot's work isn't to come.
      toCome.clear();
      for (const [region, sets] of before) toCome.set(region, sets);
    } else daysForReserve--;
  }

  const first = next ?? (daysLeft > 0 ? slots.find((s) => s.status === 'open') : undefined);
  if (first) {
    first.status = 'next';
    recoveringLast(first, sorted.filter((w) => w.date < today), input);
  }
  for (const slot of slots) if (slot.status !== 'done') retotal(slot, input);

  const carry = new Map(planned.targets.map((t) => [t.region, t.carry ?? 0]));
  const short: WeekState['short'] = BODY_REGIONS.flatMap((region) => {
    const sets = Math.floor(left(region) + 1e-9);
    const carried = Math.min(sets, carry.get(region)!);
    return need.get(region)! > 0 && sets >= SHORT_MIN ? [{ region, sets, ...(carried > 0 && { carry: carried }), ...(sets <= carried && { lastWeek: true as const }) }] : [];
  }).sort((a, b) => b.sets - a.sets || BODY_REGIONS.indexOf(a.region) - BODY_REGIONS.indexOf(b.region));
  if (short.length && input.replan) {
    const none = new Set(noOptionFor({ ...input.replan, today }));
    for (const entry of short) if (none.has(entry.region)) entry.none = true;
  }
  // Closed with nothing short: simply not needed this week.
  if (!short.length) for (const slot of slots) delete slot.closedWhy;
  return { week, option, slots, ...(first && { next: first.letter }), extra, daysLeft, short, ...(replanned && { replanned: true as const }) };
}

/**
 * What the week stays short of (`WeekState.short`), split so the carry is never passed off as this
 * week's own: `own` has the regions still short of this week's own target, `lastWeek` the ones short
 * only of what last week left (`lastWeek`).
 */
export function splitShort(short: WeekState['short']): { own: BodyRegion[]; lastWeek: BodyRegion[] } {
  return { own: short.filter((s) => !s.lastWeek).map((s) => s.region), lastWeek: short.filter((s) => s.lastWeek).map((s) => s.region) };
}

/**
 * Regions the plan actually added work for last week's carry (`PlanItem.carried`) in a slot that isn't
 * closed. A region whose target has a carry the plan found no room for isn't one: it shows as short.
 */
export function carriedRegions(state: Pick<WeekState, 'slots'>): BodyRegion[] {
  return [...new Set(state.slots.flatMap((slot) => (slot.status === 'closed' ? [] : slot.items.flatMap((item) => (item.carried ? [item.carried] : [])))))];
}
