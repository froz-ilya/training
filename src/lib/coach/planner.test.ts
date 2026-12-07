import { describe, expect, it } from 'vitest';
import { difficultyOf, difficultyPoints } from '../catalog/difficulty';
import { CATALOG } from '../catalog/exercises';
import { stressOn } from '../catalog/joints';
import { BODY_REGIONS, regionsOf, weightOf } from '../catalog/regions';
import { catalogs } from '../i18n/messages';
import { PLAN_MAX_DAYS, PLAN_MINUTES } from '../settings.svelte';
import type { BodyRegion, Exercise, Limitation } from '../types';
import { regionRange } from './balance';
import { minutesPerSet } from './focus';
import { NO_GEAR } from './gym';
import { limitState, NO_LIMITS } from './limits';
import type { RotationWorkout } from './next';
import { isSpineLift, MAX_SPINE_LIFTS } from './pairing';
import {
  CARRY_SHARE,
  DEFAULT_USUAL_POINTS,
  DEFAULT_DAY_SETS,
  fixedSplits,
  lastWeekCarry,
  ownSplit,
  PLAN_SET_MINUTES,
  planMinutesPerSet,
  LENGTH_STEP,
  MAX_LENGTH,
  MAX_SLOT_EXERCISES,
  MAX_SLOTS,
  MIN_LENGTH,
  neighbours,
  planWeek,
  POINTS_ROOM,
  RARE_DAYS,
  replanSlots,
  slotCappedPoints,
  SMALL_REGIONS,
  smallIsolation,
  splitFor,
  TEMPLATES,
  usualPoints,
  weeklyTargets,
  type OpenSlot,
  type PlanItem,
  type PlannedWeek,
  type PlannerInput,
  type PlanOption,
  type PlanSlot,
} from './planner';
import type { Session } from './strength';
import { FIRST_TIME_SETS, MAX_EXERCISE_SETS, MIN_EXERCISE_SETS, SESSION_REGION_SETS } from './volume';

/** All data here is invented. */
const exercises = new Map<string, Exercise>(CATALOG.map((e) => [e.id, e]));
const get = (id: string) => exercises.get(id)!;
/** A Monday. */
const TODAY = '2026-03-23';

const PUSH = ['barbell-bench-press', 'incline-dumbbell-press', 'cable-pushdown', 'lateral-raise'];
const PULL = ['lat-pulldown', 'seated-cable-row', 'dumbbell-curl', 'face-pull'];
const LEGS = ['barbell-squat', 'leg-press', 'lying-leg-curl', 'standing-calf-raise'];
const DATES = ['2026-03-02', '2026-03-04', '2026-03-06', '2026-03-09', '2026-03-11', '2026-03-13', '2026-03-16', '2026-03-18', '2026-03-20'];

function history(days: string[][], sets = 3, dates = DATES): { workouts: RotationWorkout[]; sessions: Map<string, Session[]> } {
  const workouts: RotationWorkout[] = dates.map((date, i) => {
    const ids = days[i % days.length];
    return { id: `w${i}`, date, exerciseIds: ids, workSets: Object.fromEntries(ids.map((id) => [id, sets])), minutes: 50 };
  });
  const sessions = new Map<string, Session[]>();
  for (const w of workouts) {
    for (const [position, id] of w.exerciseIds.entries()) {
      const session: Session = { workoutId: w.id, date: w.date, position: position + 1, sets: Array.from({ length: w.workSets[id] }, () => ({ kind: 'work' as const, weightKg: 40, reps: 10 })) };
      sessions.set(id, [...(sessions.get(id) ?? []), session]);
    }
  }
  return { workouts, sessions };
}

const PPL = history([PUSH, PULL, LEGS]);

function input(over: Partial<PlannerInput> = {}): PlannerInput {
  return {
    today: TODAY,
    exercises,
    workouts: PPL.workouts,
    sessions: PPL.sessions,
    goals: {},
    limits: NO_LIMITS,
    gear: NO_GEAR,
    avoid: new Set(),
    days: { min: 3, max: 3, more: false },
    maxMinutes: 90,
    split: 'auto',
    minutesPerSet: 3,
    usualPoints: 10,
    ...over,
  };
}

const items = (option: PlanOption): PlanItem[] => option.plan.flatMap((slot) => slot.items);
const ids = (option: PlanOption) => items(option).map((item) => item.exerciseId);
const allItems = (week: PlannedWeek) => week.options.flatMap(items);
const kinds = (option: PlanOption) => option.plan.map((slot) => slot.kind);
const mainFor = (item: PlanItem, region: BodyRegion) => regionsOf(get(item.exerciseId)).main.includes(region);
/** A fixed template of `kind`, or one of the user's own types that leads on `group`. */
const isDay = (slot: PlanSlot, kind: 'push' | 'pull' | 'legs') =>
  slot.kind === kind || (kind === 'legs' && slot.kind === 'lower') || (slot.kind === 'own' && !!slot.groups?.includes(({ push: 'chest', pull: 'back', legs: 'legs' } as const)[kind]));
const dayOf = (option: PlanOption, kind: 'push' | 'pull' | 'legs') => option.plan.find((slot) => isDay(slot, kind))!;

describe('weekly targets', () => {
  it('ignored and paused regions need nothing; Focus asks more, Maintain less', () => {
    const targets = new Map(weeklyTargets({ chest: 'focus', lats: 'maintain', biceps: 'ignore' }, new Set<BodyRegion>(['frontDelts'])).map((t) => [t.region, t]));
    expect(targets.get('biceps')!.need).toBe(0);
    expect(targets.get('frontDelts')!.need).toBe(0);
    expect(targets.get('chest')!.need).toBe(12);
    expect(targets.get('lats')!.need).toBe(3);
    expect(targets.get('quads')!.need).toBe(8);
  });

  it('work done this week comes off the need, by region weight', () => {
    const week = new Map<BodyRegion, number>([['chest', 5], ['triceps', 2.5]]);
    const targets = new Map(weeklyTargets({}, new Set(), week).map((t) => [t.region, t.need]));
    expect(targets.get('chest')).toBe(3);
    expect(targets.get('triceps')).toBe(3.5);
    expect(weeklyTargets({}, new Set(), new Map([['chest', 30]])).find((t) => t.region === 'chest')!.need).toBe(0);
  });
});

describe('last week’s shortfall', () => {
  /** Invented: a workout on `date` of `sets` sets of each of `ids`. */
  const w = (id: string, date: string, ids: string[], sets: number): RotationWorkout => ({ id, date, exerciseIds: ids, workSets: Object.fromEntries(ids.map((x) => [x, sets])) });
  /** One exercise mainly for each region: enough of each meets every region's low. */
  const EVERY = BODY_REGIONS.map((region) => CATALOG.find((e) => regionsOf(e).main.includes(region) && !e.compound)?.id ?? CATALOG.find((e) => regionsOf(e).main.includes(region))!.id);
  const met = (id: string, date: string) => w(id, date, [...new Set(EVERY)], 10);
  /** The week before last: some training, so last week isn't the first back. */
  const before = [w('b1', '2026-03-10', PUSH, 3)];
  const cap = (region: BodyRegion) => Math.floor(regionRange(region).low * CARRY_SHARE);

  it('carries what last calendar week left short, capped at half the low', () => {
    // Invented: last week only 3 sets of bench press, on Tuesday.
    const carry = lastWeekCarry(TODAY, [...before, w('l1', '2026-03-17', ['barbell-bench-press'], 3)], exercises, {});
    expect(carry.get('chest')).toBe(cap('chest'));
    expect(carry.get('quads')).toBe(cap('quads'));
    expect(carry.get('hamstrings')).toBe(cap('hamstrings'));
    for (const [region, sets] of carry) expect(sets).toBeLessThanOrEqual(cap(region));
    // A small shortfall carries whole: 7 sets of chest, low 8, leaves 1.
    expect(lastWeekCarry(TODAY, [...before, w('l2', '2026-03-17', ['barbell-bench-press'], 7)], exercises, {}).get('chest')).toBe(1);
    // A Focus region's low is higher, and so is its cap.
    const focus = lastWeekCarry(TODAY, [...before, w('l3', '2026-03-22', ['lat-pulldown'], 1)], exercises, { chest: 'focus' });
    expect(focus.get('chest')).toBe(Math.floor(regionRange('chest', 'focus').low * CARRY_SHARE));
  });

  it('reads only last week, so a shortfall never chains on', () => {
    // Invented: the week of 03-16 short of everything, the week of 03-23 met. On 03-30 nothing carries.
    const history = [before[0], w('l1', '2026-03-17', ['barbell-bench-press'], 3), met('m1', '2026-03-24')];
    expect(lastWeekCarry('2026-03-30', history, exercises, {}).size).toBe(0);
    // And a week that met its own target but not the carry on top of it carries nothing either.
    const own = [before[0], w('l1', '2026-03-17', ['barbell-bench-press'], 3), w('o1', '2026-03-24', ['barbell-bench-press'], 8)];
    expect(lastWeekCarry('2026-03-23', own, exercises, {}).get('chest')).toBe(cap('chest'));
    expect(lastWeekCarry('2026-03-30', own, exercises, {}).get('chest')).toBeUndefined();
    // Two short weeks in a row: still only the cap, not two weeks' worth.
    const twice = [before[0], w('l1', '2026-03-17', ['lat-pulldown'], 3), w('l2', '2026-03-24', ['lat-pulldown'], 3)];
    expect(lastWeekCarry('2026-03-30', twice, exercises, {}).get('chest')).toBe(cap('chest'));
  });

  it('none for rare, ignored or paused regions, after a week off, or for the first week back', () => {
    const last = [...before, w('l1', '2026-03-17', ['lat-pulldown'], 3)];
    const carry = lastWeekCarry(TODAY, last, exercises, { chest: 'rare', quads: 'ignore' }, new Set<BodyRegion>(['hamstrings']));
    expect(carry.has('chest')).toBe(false);
    expect(carry.has('quads')).toBe(false);
    expect(carry.has('hamstrings')).toBe(false);
    expect(carry.has('calves')).toBe(true);
    // Paused today: no target, so nothing on top of it either.
    const targets = weeklyTargets({}, new Set<BodyRegion>(['calves']), new Map(), carry);
    expect(targets.find((t) => t.region === 'calves')).toEqual({ region: 'calves', need: 0, cap: regionRange('calves').high });
    // No workout last week: a break, the break rules' job.
    expect(lastWeekCarry(TODAY, before, exercises, {}).size).toBe(0);
    // Last week the first with workouts after a week without: a return, not a shortfall.
    expect(lastWeekCarry(TODAY, [w('l1', '2026-03-17', ['lat-pulldown'], 3)], exercises, {}).size).toBe(0);
  });

  it('a week that met its targets changes nothing: Monday’s plan is the same', () => {
    const carry = lastWeekCarry(TODAY, [...PPL.workouts, met('m1', '2026-03-21')], exercises, {});
    expect(carry.size).toBe(0);
    expect(planWeek(input({ carry }))).toEqual(planWeek(input()));
  });

  it('raises what the days try to fill, says why, and never adds a day or reads as not fitting', () => {
    const carry = lastWeekCarry(TODAY, PPL.workouts, exercises, {});
    expect(carry.size).toBeGreaterThan(0);
    const plain = planWeek(input({ days: { min: 3, max: 3, more: true } }));
    const carried = planWeek(input({ days: { min: 3, max: 3, more: true }, carry }));
    for (const [region, sets] of carry) {
      const target = carried.targets.find((t) => t.region === region)!;
      expect(target.carry).toBe(sets);
      expect(target.need).toBe(plain.targets.find((t) => t.region === region)!.need + sets);
    }
    expect(carried.options.map((o) => o.slots)).toEqual(plain.options.map((o) => o.slots));
    expect(carried.recommended).toBe(plain.recommended);
    expect(carried.doesntFit).toEqual(plain.doesntFit);
    const option = carried.options[carried.recommended];
    expect(option.minutes).toBeLessThanOrEqual(90);
    expect(option.short).toEqual(plain.options[plain.recommended].short);
    // More planned for the carried regions, and what's there for it says so.
    const sets = (o: PlanOption, region: BodyRegion) => items(o).reduce((sum, item) => sum + item.sets * weightOf(regionsOf(get(item.exerciseId)), region), 0);
    const more = [...carry.keys()].filter((region) => sets(option, region) > sets(plain.options[plain.recommended], region));
    expect(more.length).toBeGreaterThan(0);
    const marked = items(option).filter((item) => item.carried);
    expect(marked.length).toBeGreaterThan(0);
    for (const item of marked) expect(carry.has(item.carried!)).toBe(true);
    expect(items(plain.options[plain.recommended]).some((item) => item.carried)).toBe(false);
  });

  it('keeps every option within the longest workout and the exercise cap, and leaves avoided ones out', () => {
    const carry = lastWeekCarry(TODAY, PPL.workouts, exercises, {});
    for (const maxMinutes of [45, 60, 90]) {
      const plain = planWeek(input({ maxMinutes }));
      const avoid = new Set([items(plain.options[plain.recommended])[0].exerciseId]);
      const carried = planWeek(input({ maxMinutes, carry, avoid }));
      for (const option of carried.options) {
        for (const slot of option.plan) {
          expect(slot.minutes).toBeLessThanOrEqual(maxMinutes);
          expect(slot.items.length).toBeLessThanOrEqual(MAX_SLOT_EXERCISES);
          for (const item of slot.items) expect(avoid.has(item.exerciseId)).toBe(false);
        }
      }
    }
  });
});

describe('splits', () => {
  it('has a split for 1 to 6 slots and never 7', () => {
    expect(splitFor(1, 'auto')).toEqual(['full']);
    expect(splitFor(2, 'auto')).toEqual(['full', 'full']);
    expect(splitFor(3, 'fullBody')).toEqual(['full', 'full', 'full']);
    expect(splitFor(3, 'pushPullLegs')).toEqual(['push', 'pull', 'legs']);
    expect(splitFor(4, 'auto')).toEqual(['upper', 'lower', 'upper', 'lower']);
    expect(splitFor(5, 'auto')).toEqual(['upper', 'lower', 'push', 'pull', 'legs']);
    expect(splitFor(6, 'auto')).toEqual(['push', 'pull', 'legs', 'push', 'pull', 'legs']);
    expect(splitFor(7, 'auto')).toHaveLength(6);
    expect(MAX_SLOTS).toBe(PLAN_MAX_DAYS);
    expect(MAX_LENGTH).toBe(PLAN_MINUTES.max);
    expect(MIN_LENGTH).toBe(PLAN_MINUTES.min);
  });

  it("'auto' with 3 is push / pull / legs when the rotation has those days, else full body", () => {
    expect(splitFor(3, 'auto', PPL.workouts, exercises)).toEqual(['push', 'pull', 'legs']);
    const mixed = history([[...PUSH.slice(0, 2), ...PULL.slice(0, 2), LEGS[0]]]);
    expect(splitFor(3, 'auto', mixed.workouts, exercises)).toEqual(['full', 'full', 'full']);
    expect(splitFor(3, 'auto')).toEqual(['full', 'full', 'full']);
  });

  it('legs can take shoulders as a partner; push and pull keep to their chains', () => {
    expect(TEMPLATES.legs.regions).toEqual(expect.arrayContaining(['frontDelts', 'sideDelts', 'rearDelts']));
    expect(TEMPLATES.push.regions).not.toContain('biceps');
    expect(TEMPLATES.pull.regions).not.toContain('triceps');
    const week = planWeek(input({ goals: { sideDelts: 'focus', rearDelts: 'focus' } }));
    const legs = dayOf(week.options[0], 'legs');
    expect(legs.items.some((item) => get(item.exerciseId).muscle === 'shoulders')).toBe(true);
  });

  it('each count in a range gets a split of its own length, every day with work', () => {
    const week = planWeek(input({ days: { min: 1, max: 6, more: false }, goals: { chest: 'focus', lats: 'focus', quads: 'focus' } }));
    const counts = week.options.map((o) => o.slots);
    expect(counts[0]).toBe(1);
    expect([...counts].sort((a, b) => a - b)).toEqual(counts);
    expect(new Set(counts).size).toBe(counts.length);
    expect(Math.max(...counts)).toBeLessThanOrEqual(6);
    for (const option of week.options) {
      expect(option.plan.map((slot) => slot.letter)).toEqual(['A', 'B', 'C', 'D', 'E', 'F'].slice(0, option.slots));
      for (const slot of option.plan) expect(slot.items.length).toBeGreaterThan(0);
    }
    const none = planWeek(input({ workouts: [], sessions: new Map(), days: { min: 1, max: 6, more: false } }));
    // With no history there are no own types: one of the fixed splits for the count.
    for (const option of none.options) expect(fixedSplits(option.slots, 'auto').map((k) => k.join())).toContain(kinds(option).join());
  });

  it("follows the user's own rotation types when they serve the goals as well", () => {
    const option = planWeek(input()).options[0];
    expect(option.plan.map((slot) => slot.kind)).toEqual(['own', 'own', 'own']);
    expect(option.plan.map((slot) => slot.groups)).toEqual([['chest'], ['back'], ['legs']]);
    const own = ownSplit(3, PPL.workouts, exercises, TODAY)!;
    expect(own.map((t) => t.leads)).toEqual([['chest'], ['lats', 'upperBack'], ['quads', 'hamstrings']]);
    expect(ownSplit(2, PPL.workouts, exercises, TODAY)).toBeUndefined();
    expect(ownSplit(6, PPL.workouts, exercises, TODAY)!.map((t) => t.groups)).toEqual([['chest'], ['back'], ['legs'], ['chest'], ['back'], ['legs']]);
  });

  it('the week wraps from four days: the last slot is next to the first', () => {
    expect(neighbours(3, 2)).toEqual([1]);
    expect(neighbours(4, 3)).toEqual([2, 0]);
    expect(neighbours(4, 0)).toEqual([3, 1]);
    expect(neighbours(2, 0)).toEqual([1]);
    expect(neighbours(1, 0)).toEqual([]);
    // Push, pull, legs, push: the last push day runs into next week's first.
    expect(ownSplit(4, PPL.workouts, exercises, TODAY)).toBeUndefined();
    // Full body next to push across the week's end is no candidate either.
    for (const kinds of fixedSplits(4, 'auto')) expect(kinds.includes('full') && kinds.includes('push')).toBe(false);
    // Shoulder pressing on a legs day never runs into a push or upper day, next week's first included.
    for (const pinned of [4, 5, 6]) {
      const week = planWeek(input({ workouts: [], sessions: new Map(), days: { min: 0, max: 0, more: false, pinned }, maxMinutes: 150, goals: { frontDelts: 'focus', triceps: 'focus' } }));
      for (const option of week.options) {
        option.plan.forEach((slot, at) => {
          if (slot.kind !== 'legs') return;
          const pushNear = neighbours(option.plan.length, at).some((i) => ['push', 'upper', 'full'].includes(option.plan[i].kind));
          if (pushNear) expect(slot.items.filter((item) => !item.main && weightOf(regionsOf(get(item.exerciseId)), 'frontDelts') > 0)).toEqual([]);
        });
      }
    }
  });

  it('never two neighbouring days on the same chain from the own types', () => {
    const two = history([PUSH, [...PUSH.slice(0, 2), 'dumbbell-shoulder-press'], LEGS]);
    const own = ownSplit(3, two.workouts, exercises, TODAY);
    if (own) for (let i = 1; i < own.length; i++) expect(own[i].leads.includes('chest') && own[i - 1].leads.includes('chest')).toBe(false);
  });

  it('picks a split with no light core day when a limitation empties one', () => {
    const work = PPL.workouts.flatMap((w) => w.exerciseIds.map((exerciseId) => ({ workoutId: w.id, date: w.date, exerciseId })));
    const limits = limitState([{ id: 'l', joint: 'shoulder', level: 'pause', from: '2026-03-17' }], exercises, TODAY, work);
    const week = planWeek(input({ limits, days: { min: 2, max: 3, more: false }, maxMinutes: 120 }));
    for (const option of week.options) {
      expect(option.plan.filter((slot) => slot.light && slot.core)).toEqual([]);
      expect(option.plan.filter((slot) => isDay(slot, 'push'))).toEqual([]);
    }
  });

  it('a reserve day too light to go for is no day: its work moves to the others, and the count shows once', () => {
    const work = PPL.workouts.flatMap((w) => w.exerciseIds.map((exerciseId) => ({ workoutId: w.id, date: w.date, exerciseId })));
    const limits = limitState([{ id: 'l', joint: 'shoulder', level: 'pause', from: '2026-03-17' }], exercises, TODAY, work);
    for (const maxMinutes of [45, 120]) {
      const week = planWeek(input({ limits, days: { min: 2, max: 4, more: true }, maxMinutes }));
      const counts = week.options.map((o) => o.slots);
      expect(new Set(counts).size).toBe(counts.length);
      for (const option of week.options) {
        expect(option.plan.filter((slot) => slot.light)).toEqual([]);
        const planned = new Set(ids(option));
        for (const item of option.notPlaced ?? []) expect(planned.has(item.exerciseId)).toBe(false);
      }
    }
    // Two pushdowns on a day of their own are folded into the other days.
    const three = planWeek(input({ limits, days: { min: 2, max: 3, more: false }, maxMinutes: 120 }));
    expect(three.options.every((o) => o.plan.every((slot) => slot.items.length >= 3))).toBe(true);
  });

  it('core days are the ones that matter most for the goals; the rest are reserve', () => {
    const week = planWeek(input({ days: { min: 2, max: 3, more: false }, goals: { glutes: 'focus', quads: 'focus' } }));
    const three = week.options.find((o) => o.slots === 3)!;
    expect(three.plan.filter((slot) => slot.core)).toHaveLength(2);
    expect(dayOf(three, 'legs').core).toBe(true);
    expect(three.plan.find((slot) => !slot.core)!.items.every((item) => item.reason.code !== 'focus')).toBe(true);
    const pinned = planWeek(input({ days: { min: 0, max: 0, more: false, pinned: 3 } }));
    for (const option of pinned.options) expect(option.plan.every((slot) => slot.core)).toBe(true);
  });

  it("'more' adds one count only when the range doesn't fit, and never a 7th", () => {
    const fits = planWeek(input({ workouts: [], sessions: new Map(), days: { min: 3, max: 4, more: true }, maxMinutes: 120 }));
    expect(fits.options.some((o) => !o.short.length)).toBe(true);
    expect(Math.max(...fits.options.map((o) => o.slots))).toBeLessThanOrEqual(4);
    const tight = planWeek(input({ days: { min: 2, max: 2, more: true }, maxMinutes: 30 }));
    expect(tight.options[0].short.length).toBeGreaterThan(0);
    expect(tight.options.map((o) => o.slots)).toEqual([2, 3]);
    // Never a 7th; a count whose days can't all be worth the trip in 30 minutes isn't offered at all.
    const six = planWeek(input({ days: { min: 5, max: 6, more: true }, goals: Object.fromEntries(BODY_REGIONS.map((r) => [r, 'focus'])), maxMinutes: 30 }));
    expect(Math.max(...six.options.map((o) => o.slots))).toBeLessThanOrEqual(6);
  });
});

describe('days worth the trip', () => {
  it('keeps the count asked for when no count can make every day worth the trip, never one light day', () => {
    // Invented: days of two exercises, so the usual difficulty holds a day to two; no split passes. Small
    // muscles are left out: their light isolation costs no points, so it would make the days.
    const two = [['barbell-bench-press', 'cable-pushdown'], ['lat-pulldown', 'dumbbell-curl'], ['barbell-squat', 'lying-leg-curl']];
    const workouts: RotationWorkout[] = Array.from({ length: 12 }, (_, i) => ({ id: `t${i}`, date: `2026-02-${String(3 + i * 2).padStart(2, '0')}`, exerciseIds: two[i % 3], workSets: Object.fromEntries(two[i % 3].map((id) => [id, 3])), minutes: 20 }));
    const goals = Object.fromEntries(SMALL_REGIONS.map((region) => [region, 'ignore'])) as PlannerInput['goals'];
    const week = planWeek(input({ workouts, sessions: new Map(), goals, days: { min: 3, max: 3, more: false }, usualPoints: usualPoints(workouts, exercises) }));
    expect(week.daySets).toBe(6);
    expect(week.options.map((o) => o.slots)).toEqual([3]);
  });

  it('reads a normal day from the user’s own workouts only, never the plan’s', () => {
    const plan = (n: number): RotationWorkout => ({ id: `p${n}`, date: TODAY, exerciseIds: ['leg-press'], workSets: { 'leg-press': 30 }, minutes: 90 });
    const own = planWeek(input()).daySets;
    const plans = Array.from({ length: 8 }, (_, n) => plan(n));
    const workouts = [...PPL.workouts, ...plans];
    expect(planWeek(input({ workouts, fromPlan: new Set(plans.map((w) => w.id)) })).daySets).toBe(own);
    expect(planWeek(input({ workouts })).daySets).not.toBe(own);
    expect(planWeek(input({ workouts: plans, fromPlan: new Set(plans.map((w) => w.id)) })).daySets).toBe(DEFAULT_DAY_SETS);
  });
});

describe('options', () => {
  it('a range gives one option per count; the recommended one is the fewest days with nothing short', () => {
    const week = planWeek(input({ days: { min: 2, max: 4, more: false }, maxMinutes: 75 }));
    expect(week.pinned).toBe(false);
    expect(week.options.map((o) => o.slots)).toEqual([2, 3, 4]);
    const first = week.options.findIndex((o) => !o.short.length);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(week.recommended).toBe(first);
    expect(week.doesntFit).toBeUndefined();
  });

  it('every option stays within the longest workout and shows what it needs', () => {
    const week = planWeek(input({ days: { min: 1, max: 4, more: false }, maxMinutes: 45 }));
    for (const option of week.options) {
      expect(option.minutes).toBeLessThanOrEqual(45);
      for (const slot of option.plan) expect(slot.sets * 3).toBeLessThanOrEqual(45);
      if (option.short.length) expect(option.minutesNeeded).toBeGreaterThanOrEqual(option.minutes);
    }
  });

  it('lengthens workouts up to the longest before leaving a goal short', () => {
    const short = planWeek(input({ days: { min: 2, max: 2, more: false }, maxMinutes: 30 })).options[0];
    const long = planWeek(input({ days: { min: 2, max: 2, more: false }, maxMinutes: 120 })).options[0];
    expect(long.minutes).toBeGreaterThan(short.minutes);
    expect(long.minutes).toBe(long.minutesNeeded);
    expect(long.short.reduce((s, x) => s + x.sets, 0)).toBeLessThan(short.short.reduce((s, x) => s + x.sets, 0));
  });

  it('labels follow the fill', () => {
    const week = planWeek(input({ days: { min: 1, max: 4, more: false }, maxMinutes: 120 }));
    for (const option of week.options) {
      const twice = option.label.find((p) => p.code === 'twice');
      const short = option.label.find((p) => p.code === 'short');
      expect(short ? short.regions : []).toEqual(option.short.map((s) => s.region));
      if (option.slots === 1) expect(twice).toBeUndefined();
      if (option.slots === 4) expect(twice && twice.groups).toEqual(['chest', 'back', 'legs']);
      if (!twice && !short) expect(option.label).toEqual([{ code: 'onceEach' }]);
    }
    const one = week.options[0];
    expect(one.label.some((p) => p.code === 'onceEach' || p.code === 'short')).toBe(true);
  });

  it('nothing to plan is no "every muscle once"; options run by day count', () => {
    const none = planWeek(input({ goals: Object.fromEntries(BODY_REGIONS.map((r) => [r, 'ignore'])) }));
    for (const option of none.options) expect(option.label).toEqual([]);
    const week = planWeek(input({ days: { min: 1, max: 6, more: true }, goals: { chest: 'focus' } }));
    const counts = week.options.map((o) => o.slots);
    expect([...counts].sort((a, b) => a - b)).toEqual(counts);
  });

  it('cover says what each region needs, gets and in how many slots', () => {
    const option = planWeek(input()).options[0];
    const chest = option.cover.find((c) => c.region === 'chest')!;
    expect(chest.need).toBe(8);
    expect(chest.planned).toBeGreaterThanOrEqual(8);
    expect(chest.slots).toBe(1);
  });

  it('a pinned count offers lengths at that count, each with its coverage, up to the longest', () => {
    const week = planWeek(input({ days: { min: 2, max: 4, more: true, pinned: 3 }, maxMinutes: 90, goals: { chest: 'focus' } }));
    expect(week.pinned).toBe(true);
    expect(week.options.every((o) => o.slots === 3)).toBe(true);
    expect(week.options.length).toBeGreaterThan(1);
    const minutes = week.options.map((o) => o.minutes);
    expect([...minutes].sort((a, b) => a - b)).toEqual(minutes);
    expect(Math.max(...minutes)).toBeLessThanOrEqual(90);
    for (const option of week.options) expect(option.cover).toHaveLength(BODY_REGIONS.length);
    for (let i = 1; i < week.options.length - 1; i++) expect(week.options[i].minutes - week.options[i - 1].minutes).toBeLessThanOrEqual(LENGTH_STEP);
  });

  it('a pinned count recommends the shortest length that fits', () => {
    const week = planWeek(input({ days: { min: 0, max: 0, more: false, pinned: 4 }, maxMinutes: 120, goals: { lowerBack: 'maintain' } }));
    const fit = week.options.findIndex((o) => !o.short.length);
    expect(fit).toBeGreaterThanOrEqual(0);
    expect(week.recommended).toBe(fit);
  });
});

describe("goals that don't fit", () => {
  const focusAll = { chest: 'focus', lats: 'focus', upperBack: 'focus', quads: 'focus', hamstrings: 'focus', glutes: 'focus', sideDelts: 'focus', biceps: 'focus', triceps: 'focus' } as const;

  it('says what the goals need and offers the levers that help; nothing changes by itself', () => {
    const base = input({ days: { min: 2, max: 2, more: false }, maxMinutes: 45, goals: { ...focusAll } });
    const before = structuredClone({ goals: base.goals, days: base.days, maxMinutes: base.maxMinutes });
    const week = planWeek(base);
    const fit = week.doesntFit!;
    expect(fit).toBeDefined();
    expect(fit.needs.slots).toBe(2);
    expect(fit.needs.minutes).toBeGreaterThan(45);
    expect(fit.trim.length).toBeGreaterThan(0);
    expect(fit.trim).toEqual(week.options[week.recommended].short.map((s) => s.region));
    if (fit.moreDays !== undefined) {
      expect(fit.moreDays).toBeGreaterThan(2);
      expect(fit.moreDays).toBeLessThanOrEqual(MAX_SLOTS);
      expect(planWeek({ ...base, days: { min: 2, max: fit.moreDays, more: false } }).options.at(-1)!.short).toEqual([]);
    }
    if (fit.longer !== undefined) {
      expect(fit.longer % LENGTH_STEP).toBe(0);
      expect(fit.longer).toBeLessThanOrEqual(MAX_LENGTH);
      expect(planWeek({ ...base, maxMinutes: fit.longer }).options[0].short.map((s) => s.region)).toEqual(fit.longerShort ?? []);
    }
    expect(fit.moreDays !== undefined || fit.longer !== undefined).toBe(true);
    expect({ goals: base.goals, days: base.days, maxMinutes: base.maxMinutes }).toEqual(before);
  });

  it('offers more days when longer workouts alone cannot fit what one slot may hold', () => {
    // Chest on Focus needs 12, one push slot holds 8: only another day helps. Legs on Focus too, so a
    // fourth day's lower half has enough of its own to be worth the trip.
    const week = planWeek(input({ split: 'pushPullLegs', days: { min: 3, max: 3, more: false }, maxMinutes: 150, goals: { chest: 'focus', quads: 'focus', hamstrings: 'focus' } }));
    expect(week.doesntFit?.moreDays).toBe(4);
    expect(week.doesntFit?.longer).toBeUndefined();
  });

  it('offers longer workouts whenever they leave less short, saying what stays short; needs reads the same', () => {
    // Chest on Focus needs 12, one push slot holds 8: longer helps up to 8, another day does the rest.
    const base = input({ split: 'pushPullLegs', days: { min: 3, max: 3, more: false }, maxMinutes: 30, goals: { chest: 'focus' } });
    const week = planWeek(base);
    const fit = week.doesntFit!;
    const total = (w: PlannedWeek) => w.options[0].short.reduce((sum, s) => sum + s.sets, 0);
    expect(fit.longer).toBeDefined();
    expect(fit.longer! % LENGTH_STEP).toBe(0);
    expect(fit.longer!).toBeGreaterThan(30);
    const longer = planWeek({ ...base, maxMinutes: fit.longer! });
    expect(total(longer)).toBeLessThan(total(week));
    expect(fit.longerShort).toEqual(longer.options[0].short.map((s) => s.region));
    expect(fit.longerShort).toContain('chest');
    // The shortest such length: one step less leaves more short.
    if (fit.longer! - LENGTH_STEP > 30) expect(total(planWeek({ ...base, maxMinutes: fit.longer! - LENGTH_STEP }))).toBeGreaterThan(total(longer));
    expect(fit.needs).toEqual({ slots: 3, minutes: fit.longer });
    // The option's own card reads the same length.
    expect(week.options[0].longer).toBe(fit.longer);
    expect(week.options[0].longerShort).toEqual(fit.longerShort);
  });

  it('needs reads the length that fits when longer leaves nothing short', () => {
    const base = input({ days: { min: 3, max: 3, more: false }, maxMinutes: 30, goals: { quads: 'focus' } });
    const fit = planWeek(base).doesntFit!;
    expect(fit.longer).toBeDefined();
    expect(fit.longerShort).toBeUndefined();
    expect(fit.needs).toEqual({ slots: 3, minutes: fit.longer });
    expect(planWeek({ ...base, maxMinutes: fit.longer! }).options[0].short).toEqual([]);
  });

  it('an option that covers the goals says no longer length, whatever its free fill takes', () => {
    const week = planWeek(input({ days: { min: 1, max: 3, more: false }, maxMinutes: 60, goals: { chest: 'focus' } }));
    for (const option of week.options) {
      if (!option.short.length) expect(option.longer).toBeUndefined();
      else if (option.longer !== undefined) {
        expect(option.longer).toBeGreaterThan(60);
        const longer = planWeek(input({ days: { min: option.slots, max: option.slots, more: false }, maxMinutes: option.longer, goals: { chest: 'focus' } })).options[0];
        expect(longer.short.reduce((n, s) => n + s.sets, 0)).toBeLessThan(option.short.reduce((n, s) => n + s.sets, 0));
      }
    }
  });

  it('when even 6 days of 150 min leave a shortfall, only trimming is offered', () => {
    // Workouts held to a few points: six days can't all be worth the trip, so five stand in.
    const week = planWeek(input({ days: { min: 6, max: 6, more: true }, maxMinutes: 150, usualPoints: 5, goals: { ...focusAll } }));
    expect(week.options.map((o) => o.slots)).toEqual([5]);
    expect(week.doesntFit).toEqual({ needs: expect.any(Object), trim: expect.arrayContaining(['hamstrings']) });
  });

  it('a pinned count that does not fit offers more days', () => {
    const week = planWeek(input({ days: { min: 0, max: 0, more: false, pinned: 1 }, maxMinutes: 60, goals: { ...focusAll } }));
    expect(week.doesntFit?.needs.slots).toBe(1);
    expect(week.doesntFit?.moreDays).toBeGreaterThan(1);
  });
});

describe('fill', () => {
  describe('a short region takes sets past what other regions need', () => {
    // Invented: upper and lower days, the small fillers done at 4 sets; chest and delts set aside.
    const UP = ['lat-pulldown', 'seated-cable-row', 'wrist-curl', 'decline-crunch'];
    const LOW = ['leg-press', 'lying-leg-curl', 'back-extension', 'standing-calf-raise'];
    const four = new Set(['wrist-curl', 'back-extension', 'decline-crunch']);
    const workouts: RotationWorkout[] = DATES.map((date, i) => {
      const day = i % 2 ? LOW : UP;
      return { id: `u${i}`, date, exerciseIds: day, workSets: Object.fromEntries(day.map((id) => [id, four.has(id) ? 4 : 3])), minutes: 50 };
    });
    const sessions = new Map<string, Session[]>();
    for (const w of workouts)
      for (const [position, id] of w.exerciseIds.entries())
        sessions.set(id, [...(sessions.get(id) ?? []), { workoutId: w.id, date: w.date, position: position + 1, sets: Array.from({ length: w.workSets[id] }, () => ({ kind: 'work' as const, weightKg: 40, reps: 10 })) }]);
    const goals = { calves: 'maintain', chest: 'ignore', frontDelts: 'ignore', sideDelts: 'ignore', rearDelts: 'ignore' } as const;
    const base = input({ workouts, sessions, goals, days: { min: 3, max: 3, more: false }, maxMinutes: 45, minutesPerSet: 3 });

    it('a Maintain region with no room left gets its exercise from fillers’ spare sets', () => {
      const option = planWeek(base).options[0];
      expect(option.short).toEqual([]);
      expect(ids(option)).toContain('standing-calf-raise');
      const maxSets = Math.floor(45 / 3);
      for (const slot of option.plan) expect(slot.sets).toBeLessThanOrEqual(maxSets);
      const trimmed = items(option).filter((item) => four.has(item.exerciseId) && item.setSource === 'derived');
      expect(trimmed.length).toBeGreaterThan(0);
      for (const item of trimmed) {
        expect(item.sets).toBeGreaterThanOrEqual(MIN_EXERCISE_SETS);
        expect(item.setSource).toBe('derived');
      }
    });

    it('never trims the user’s own set count', () => {
      const settings = new Map([...four].map((id) => [id, { workSets: 4 }]));
      const option = planWeek({ ...base, settings }).options[0];
      const own = items(option).filter((item) => four.has(item.exerciseId));
      expect(own.length).toBeGreaterThan(0);
      for (const item of own) expect(item.setSource).toBe('own');
    });
  });

  const big = planWeek(input({ days: { min: 1, max: 6, more: false }, maxMinutes: 75, goals: { chest: 'focus', quads: 'focus', biceps: 'maintain' } }));

  it('keeps each slot within its limits: sets, exercises, points and the per-region cap', () => {
    for (const option of big.options) {
      for (const slot of option.plan) {
        expect(slot.sets * 3).toBeLessThanOrEqual(75);
        expect(slot.items.length).toBeLessThanOrEqual(MAX_SLOT_EXERCISES);
        expect(slot.points).toBe(slot.items.reduce((sum, item) => sum + difficultyPoints(get(item.exerciseId)), 0));
        // Small-muscle isolation counts nothing towards the cap: time and the exercise count hold it.
        expect(slotCappedPoints(slot.items, exercises)).toBeLessThanOrEqual(10 + POINTS_ROOM);
        expect(slot.sets).toBe(slot.items.reduce((sum, item) => sum + item.sets, 0));
        for (const region of BODY_REGIONS) {
          const sets = slot.items.reduce((sum, item) => sum + item.sets * weightOf(regionsOf(get(item.exerciseId)), region), 0);
          expect(sets).toBeLessThanOrEqual(SESSION_REGION_SETS.high);
        }
      }
    }
  });

  it('every item has a reason, and a reason the interface can say', () => {
    for (const item of allItems(big)) {
      expect(item.reason.code).toBeTruthy();
      const key = item.reason.code === 'short' ? 'planner.reason.short.other' : item.reason.code === 'sometimes' ? 'planner.reason.sometimes' : `planner.reason.${item.reason.code}`;
      expect(catalogs.en[key as keyof typeof catalogs.en]).toBeTruthy();
    }
    for (const code of ['own', 'usual', 'derived', 'first']) expect(catalogs.ru[`planner.sets.${code}` as keyof typeof catalogs.ru]).toBeTruthy();
  });

  it('main lifts lead each slot, compounds before isolation', () => {
    for (const option of big.options) {
      for (const slot of option.plan) {
        if (slot.items.some((item) => item.main)) expect(slot.items[0].main).toBe(true);
        const firstIsolation = slot.items.findIndex((item) => !get(item.exerciseId).compound);
        const lastMain = slot.items.map((item) => item.main).lastIndexOf(true);
        if (firstIsolation >= 0 && lastMain >= 0) expect(lastMain).toBeLessThan(firstIsolation);
      }
    }
  });

  it('prefers what the user has done, with their usual sets; the user’s own count wins', () => {
    const option = planWeek(input({ split: 'pushPullLegs' })).options[0];
    const push = dayOf(option, 'push');
    expect(push.items[0]).toMatchObject({ exerciseId: 'barbell-bench-press', sets: 3, setSource: 'usual', main: true, reason: { code: 'mainLift', region: 'chest' } });
    const own = planWeek(input({ split: 'pushPullLegs', settings: new Map([['barbell-bench-press', { workSets: 4 }]]) }));
    expect(dayOf(own.options[0], 'push').items[0]).toMatchObject({ exerciseId: 'barbell-bench-press', sets: 4, setSource: 'own' });
  });

  it('something new starts with FIRST_TIME_SETS, and the week counts it at the sets worked out from the week, 2 to 4', () => {
    const week = planWeek(input({ workouts: [], sessions: new Map(), split: 'fullBody' }));
    for (const item of allItems(week)) {
      expect(item.setSource).toBe('first');
      expect(item.extraSets).toBeUndefined();
      expect(item.sets).toBeLessThanOrEqual(FIRST_TIME_SETS);
      expect(item.firstTimeOf).toBeGreaterThanOrEqual(item.sets);
      expect(item.firstTimeOf).toBeLessThanOrEqual(MAX_EXERCISE_SETS);
    }
    // Counted at that: the week's cover reads the sets worked out, not the first time's.
    const option = week.options[week.recommended];
    const planned = (region: BodyRegion) => option.cover.find((c) => c.region === region)!.planned;
    const actual = items(option).reduce((sum, item) => sum + item.sets * weightOf(regionsOf(get(item.exerciseId)), 'chest'), 0);
    expect(planned('chest')).toBeGreaterThan(actual);
  });

  it('a first time never changes an exercise the user has done, and a set more never goes on one', () => {
    const fresh = planWeek(input({ workouts: [], sessions: new Map(), split: 'fullBody', goals: Object.fromEntries(BODY_REGIONS.map((r) => [r, 'focus'])) }));
    for (const item of allItems(fresh)) expect(item.extraSets).toBeUndefined();
    // With history, what the user has done keeps its count; only what's new to them is a first time.
    const known = planWeek(input({ split: 'pushPullLegs' }));
    expect(dayOf(known.options[0], 'push').items[0]).toMatchObject({ exerciseId: 'barbell-bench-press', sets: 3, setSource: 'usual' });
    for (const item of allItems(known)) {
      if (item.setSource === 'first') expect(item.sets).toBeLessThanOrEqual(FIRST_TIME_SETS);
      else expect(item.firstTimeOf).toBeUndefined();
    }
  });

  it('never brings in a hard exercise the user has never done', () => {
    const week = planWeek(input({ workouts: [], sessions: new Map(), days: { min: 1, max: 6, more: false } }));
    expect(allItems(week).filter((item) => difficultyOf(get(item.exerciseId)) === 'hard')).toEqual([]);
  });

  it('a set more never goes past MAX_WORK_SETS, on a hard exercise or where the last set drops off', () => {
    const drop = new Set(['lateral-raise', 'lying-leg-curl']);
    const week = planWeek(input({ days: { min: 1, max: 2, more: false }, maxMinutes: 150, lastSetDrop: drop, goals: { sideDelts: 'focus', hamstrings: 'focus' } }));
    for (const item of allItems(week)) {
      if (!item.extraSets) continue;
      expect(item.sets).toBeLessThanOrEqual(5);
      expect(difficultyOf(get(item.exerciseId))).not.toBe('hard');
      expect(drop.has(item.exerciseId)).toBe(false);
    }
  });

  it('at most one lift loading the lower back hard a slot, and none the slot before legs', () => {
    const spine = history([['deadlift', 'barbell-row', 'barbell-squat', 'romanian-deadlift'], PUSH]);
    const week = planWeek(input({ ...spine, days: { min: 1, max: 6, more: false }, maxMinutes: 150, goals: { lowerBack: 'focus', hamstrings: 'focus' } }));
    for (const option of week.options) {
      option.plan.forEach((slot, i) => {
        const lifts = slot.items.filter((item) => isSpineLift(get(item.exerciseId)));
        expect(lifts.length).toBeLessThanOrEqual(MAX_SPINE_LIFTS);
        const next = option.plan[i + 1 < option.plan.length ? i + 1 : option.plan.length >= 4 ? 0 : -1]?.kind;
        if (next === 'legs' || next === 'lower') expect(lifts).toEqual([]);
      });
    }
  });

  it('keeps a chain off a slot whose neighbour works it hard: no curls on the push day next to pull', () => {
    const week = planWeek(input({ days: { min: 5, max: 6, more: false }, maxMinutes: 150, goals: { biceps: 'focus', triceps: 'focus' } }));
    for (const option of week.options) {
      for (const slot of option.plan) {
        if (slot.kind === 'push') expect(slot.items.filter((item) => mainFor(item, 'biceps'))).toEqual([]);
        if (slot.kind === 'pull' || slot.kind === 'lower' || slot.kind === 'legs') expect(slot.items.filter((item) => mainFor(item, 'triceps'))).toEqual([]);
      }
    }
  });

  it('triceps go after the bench press, and front-delt work comes only for a real shortfall', () => {
    const option = planWeek(input({ split: 'pushPullLegs' })).options[0];
    const push = dayOf(option, 'push').items.map((item) => item.exerciseId);
    expect(push.indexOf('cable-pushdown')).toBeGreaterThan(push.indexOf('barbell-bench-press'));
    expect(ids(option).filter((id) => regionsOf(get(id)).main.includes('frontDelts'))).toEqual([]);
  });

  it('is the same every time for the same inputs', () => {
    const a = planWeek(input({ days: { min: 1, max: 6, more: true }, goals: { chest: 'focus' } }));
    const b = planWeek(input({ days: { min: 1, max: 6, more: true }, goals: { chest: 'focus' } }));
    expect(b).toEqual(a);
  });
});

describe('what may be planned', () => {
  const shoulder = (exercises?: Limitation['exercises']): Limitation => ({ id: 'l1', joint: 'shoulder', level: 'pause', from: '2026-03-17', ...(exercises && { exercises }) });
  const work = PPL.workouts.flatMap((w) => w.exerciseIds.map((exerciseId) => ({ workoutId: w.id, date: w.date, exerciseId })));

  it('a shoulder pause plans no chest presses unless allowed, and still plans triceps', () => {
    const limits = limitState([shoulder()], exercises, TODAY, work);
    const week = planWeek(input({ limits, days: { min: 2, max: 4, more: false } }));
    for (const item of allItems(week)) {
      expect(limits.paused.has(item.exerciseId)).toBe(false);
      // Medium stress the user already does under the pause stays, careful; nothing new comes in.
      if (limits.unoffered.has(item.exerciseId)) expect(limits.inUse.has(item.exerciseId) && item.careful === 'shoulder').toBe(true);
      expect(get(item.exerciseId).muscle === 'chest' && get(item.exerciseId).compound).toBe(false);
    }
    expect(week.paused).toContain('chest');
    expect(week.targets.find((t) => t.region === 'chest')!.need).toBe(0);
    expect(week.options.flatMap((o) => o.short.map((s) => s.region))).not.toContain('chest');
    expect(allItems(week).some((item) => item.exerciseId === 'cable-pushdown')).toBe(true);
  });

  it('a press the user allowed or keeps careful comes back, careful ones marked', () => {
    const limits = limitState([shoulder({ 'dumbbell-floor-press': 'careful' })], exercises, TODAY, work);
    const week = planWeek(input({ limits }));
    const press = allItems(week).find((item) => item.exerciseId === 'dumbbell-floor-press');
    expect(press).toMatchObject({ careful: 'shoulder' });
    expect(week.paused).not.toContain('chest');
    for (const item of allItems(week)) if (stressOn(get(item.exerciseId), 'shoulder') === 'high') expect(item.exerciseId).toBe('never');
  });

  it('never plans what the gym lacks or the user avoids; maybe is marked and comes after yes', () => {
    const gear = { no: new Set(['lat-pulldown', 'leg-press']), maybe: new Set(['seated-cable-row']) };
    const week = planWeek(input({ gear, avoid: new Set(['face-pull']), days: { min: 1, max: 6, more: false } }));
    const planned = new Set(allItems(week).map((item) => item.exerciseId));
    for (const id of ['lat-pulldown', 'leg-press', 'face-pull']) expect(planned.has(id)).toBe(false);
    for (const item of allItems(week)) if (item.exerciseId === 'seated-cable-row') expect(item.maybe).toBe(true);
  });

  it('a machine at its cap gives way to a sibling with room when the goal is progress', () => {
    const both = history([PUSH, ['lat-pulldown', 'close-grip-pulldown', 'seated-cable-row', 'dumbbell-curl'], LEGS]);
    const capped = new Set(['lat-pulldown']);
    const option = planWeek(input({ ...both, capped, split: 'pushPullLegs' })).options[0];
    const pull = dayOf(option, 'pull');
    expect(pull.items.map((item) => item.exerciseId)).not.toContain('lat-pulldown');
    expect(pull.items.find((item) => item.exerciseId === 'close-grip-pulldown')?.reason).toEqual({ code: 'headroom', instead: 'lat-pulldown' });
    const holding = planWeek(input({ ...both, capped, settings: new Map([['lat-pulldown', { goal: 'maintain' }]]) })).options[0];
    expect(ids(holding)).toContain('lat-pulldown');
  });

  it('the single-limb version of a capped machine never takes its place: same machine, same cap', () => {
    const legs = history([PUSH, PULL, ['barbell-squat', 'leg-press', 'lying-leg-curl', 'single-leg-lying-curl']]);
    const capped = new Set(['lying-leg-curl']);
    const week = planWeek(input({ ...legs, capped, goals: { hamstrings: 'focus' }, days: { min: 2, max: 4, more: false } }));
    const headroom = allItems(week).filter((item) => item.reason.code === 'headroom');
    expect(headroom.length).toBeGreaterThan(0);
    for (const item of headroom) expect(item.exerciseId).not.toBe('single-leg-lying-curl');
  });

  it('a due Sometimes exercise comes once a week; a resting one stays out', () => {
    const sometimes = { marked: new Set(['hip-thrust', 'leg-extension']), due: ['hip-thrust'], lastDone: new Map([['hip-thrust', '2026-02-01']]) };
    const week = planWeek(input({ sometimes, days: { min: 3, max: 4, more: false } }));
    for (const option of week.options) {
      const hip = items(option).filter((item) => item.exerciseId === 'hip-thrust');
      expect(hip).toHaveLength(1);
      expect(hip[0].reason).toEqual({ code: 'sometimes', last: '2026-02-01' });
      expect(ids(option)).not.toContain('leg-extension');
    }
  });

  it('a lock goes in its slot first; one a limitation pauses is held with why', () => {
    const locks = [{ slot: 'B', exerciseId: 'hammer-curl' }, { slot: 'A', exerciseId: 'overhead-press' }];
    const limits = limitState([shoulder()], exercises, TODAY, work);
    const option = planWeek(input({ locks, limits })).options[0];
    const b = option.plan.find((slot: PlanSlot) => slot.letter === 'B')!;
    expect(b.items.find((item) => item.exerciseId === 'hammer-curl')?.reason).toEqual({ code: 'locked' });
    const a = option.plan.find((slot: PlanSlot) => slot.letter === 'A')!;
    expect(a.held).toEqual([{ exerciseId: 'overhead-press', why: 'paused' }]);
    expect(ids(option)).not.toContain('overhead-press');
  });
});

describe('medium stress the user already does under a pause', () => {
  // Invented: pull-ups and a neutral-grip pulldown take turns as the pull day's lead, all of it during
  // a shoulder pause that began on the first of these days.
  const PULL_A = ['pull-up', 'seated-cable-row', 'dumbbell-curl'];
  const PULL_B = ['neutral-grip-pulldown', 'seated-cable-row', 'hammer-curl'];
  const LEG_DAY = ['leg-press', 'lying-leg-curl', 'seated-calf-raise'];
  const own = history([PULL_A, LEG_DAY, PULL_B, LEG_DAY]);
  const workOf = (workouts: RotationWorkout[]) => workouts.flatMap((w) => w.exerciseIds.map((exerciseId) => ({ workoutId: w.id, date: w.date, exerciseId })));
  const pause = (from: string, choices?: Limitation['exercises']): Limitation => ({ id: 'l', joint: 'shoulder', level: 'pause', from, ...(choices && { exercises: choices }) });
  const plan = (limits: ReturnType<typeof limitState>, over: Partial<PlannerInput> = {}) =>
    planWeek(input({ ...own, limits, days: { min: 4, max: 4, more: false }, maxMinutes: 90, ...over }));

  it('a pull-up done weekly under the pause is planned careful, taking turns with the pulldown as lead', () => {
    const limits = limitState([pause(DATES[0])], exercises, TODAY, workOf(own.workouts));
    expect(limits.unoffered.has('pull-up')).toBe(true);
    expect(limits.inUse.has('pull-up')).toBe(true);
    const option = plan(limits).options[0];
    const pullUps = items(option).filter((item) => item.exerciseId === 'pull-up');
    expect(pullUps.length).toBeGreaterThan(0);
    for (const item of pullUps) expect(item).toMatchObject({ careful: 'shoulder', main: true });
    // The leads alternate the way the user alternates them: the pull-up one day, the pulldown the other.
    const leads = option.plan.flatMap((slot) => slot.items.filter((item) => item.main && mainFor(item, 'lats')).map((item) => item.exerciseId));
    expect(new Set(leads)).toEqual(new Set(['pull-up', 'neutral-grip-pulldown']));
  });

  it('medium work never done under the pause stays out; high stress stays out too', () => {
    const limits = limitState([pause(DATES[0])], exercises, TODAY, workOf(own.workouts));
    const planned = new Set(allItems(plan(limits, { goals: { lats: 'focus', rearDelts: 'focus' } })).map((item) => item.exerciseId));
    for (const id of ['lat-pulldown', 'chin-up', 'face-pull', 'straight-arm-pulldown']) {
      expect(limits.inUse.has(id)).toBe(false);
      expect(planned.has(id)).toBe(false);
    }
    for (const id of planned) expect(stressOn(get(id), 'shoulder')).not.toBe('high');
  });

  it('done only well before the pause began is new work: it stays out', () => {
    // The last pull-up is on 20 March: a pause from more than IN_USE_DAYS later finds it new.
    const limits = limitState([pause('2026-04-20')], exercises, '2026-04-27', workOf(own.workouts));
    expect(limits.unoffered.has('pull-up')).toBe(true);
    expect(limits.inUse.has('pull-up')).toBe(false);
    expect(allItems(plan(limits, { today: '2026-04-27' })).some((item) => item.exerciseId === 'pull-up')).toBe(false);
    // Within IN_USE_DAYS before the pause, it's still what the user does: kept, careful.
    const recent = limitState([pause('2026-04-10')], exercises, '2026-04-27', workOf(own.workouts));
    expect(recent.inUse.has('pull-up')).toBe(true);
  });

  it('a hand-added exercise: careful ones the user does are planned, new medium work is held with why', () => {
    const limits = limitState([pause(DATES[0])], exercises, TODAY, workOf(own.workouts));
    const edits = [
      { kind: 'add' as const, slot: 'A', exerciseId: 'pull-up' },
      { kind: 'add' as const, slot: 'A', exerciseId: 'chin-up' },
      { kind: 'add' as const, slot: 'A', exerciseId: 'overhead-press' },
    ];
    const option = plan(limits, { edits }).options[0];
    const a = option.plan.find((slot) => slot.letter === 'A')!;
    expect(a.items.find((item) => item.exerciseId === 'pull-up')).toMatchObject({ careful: 'shoulder' });
    expect(a.held).toEqual([
      { exerciseId: 'chin-up', why: 'unoffered' },
      { exerciseId: 'overhead-press', why: 'paused' },
    ]);
    for (const lang of ['en', 'de', 'ru'] as const) expect(catalogs[lang]['planner.held.unoffered']).toBeTruthy();
  });
});

describe('small muscles and the points cap', () => {
  it('light isolation for small muscles counts no points; everything else does', () => {
    for (const id of ['standing-calf-raise', 'lateral-raise', 'dumbbell-curl', 'cable-pushdown', 'crunch']) expect(smallIsolation(get(id))).toBe(true);
    for (const id of ['lying-leg-curl', 'leg-press', 'barbell-bench-press', 'lat-pulldown']) expect(smallIsolation(get(id))).toBe(false);
    expect(SMALL_REGIONS).not.toContain('frontDelts');
  });

  it('the calf raise goes on the day with the most time to spare, past the usual points', () => {
    // Invented: workouts already at the usual difficulty, so a calf raise would have gone over it.
    const others = { sideDelts: 'ignore', rearDelts: 'ignore', abs: 'ignore', forearms: 'ignore', biceps: 'ignore', triceps: 'ignore' } as const;
    const week = planWeek(input({ usualPoints: 5, goals: { ...others, calves: 'maintain' } }));
    for (const option of week.options) {
      expect(option.short.map((s) => s.region)).not.toContain('calves');
      const at = option.plan.findIndex((slot) => slot.items.some((item) => regionsOf(get(item.exerciseId)).main.includes('calves')));
      expect(at).toBeGreaterThanOrEqual(0);
      const slot = option.plan[at];
      const calf = slot.items.find((item) => regionsOf(get(item.exerciseId)).main.includes('calves'))!;
      expect(smallIsolation(get(calf.exerciseId))).toBe(true);
      expect(slot.points).toBeGreaterThan(5 + POINTS_ROOM);
      // The day with the most time to spare: without it, no other day is shorter.
      for (const other of option.plan) if (other !== slot) expect(slot.sets - calf.sets).toBeLessThanOrEqual(other.sets);
    }
  });

  it('the points cap still holds for medium and hard work, and time and the exercise count hold the rest', () => {
    const week = planWeek(input({ usualPoints: 7, maxMinutes: 60, goals: { calves: 'focus', abs: 'focus', sideDelts: 'focus', chest: 'focus' } }));
    for (const option of week.options) {
      for (const slot of option.plan) {
        expect(slotCappedPoints(slot.items, exercises)).toBeLessThanOrEqual(7 + POINTS_ROOM);
        expect(slot.sets * 3).toBeLessThanOrEqual(60);
        expect(slot.items.length).toBeLessThanOrEqual(MAX_SLOT_EXERCISES);
      }
    }
  });
});

describe('core days before the reserve', () => {
  // Invented: two core full-body days and one in reserve, rebuilt as the week's plan would be.
  const open: OpenSlot[] = [
    { letter: 'A', kind: 'full', core: true },
    { letter: 'B', kind: 'full', core: true },
    { letter: 'C', kind: 'full', core: false },
  ];
  const SMALL_SHORT: BodyRegion[] = ['triceps', 'calves', 'lowerBack'];
  const forRegion = (slot: PlanSlot, region: BodyRegion) => slot.items.filter((item) => mainFor(item, region));
  const slot = (slots: PlanSlot[], letter: string) => slots.find((s) => s.letter === letter);

  it('the core days take triceps, calves and lower back when they have room', () => {
    // Everything else at Maintain or ignored, so the core days have time and places to spare.
    const goals = {
      chest: 'maintain', lats: 'maintain', upperBack: 'maintain', quads: 'maintain', hamstrings: 'maintain', glutes: 'maintain',
      frontDelts: 'ignore', sideDelts: 'ignore', rearDelts: 'ignore', biceps: 'ignore', forearms: 'ignore', abs: 'ignore',
    } as const;
    const { slots } = replanSlots(input({ goals }), open, DEFAULT_DAY_SETS);
    const core = slots.filter((s) => s.core);
    expect(core.map((s) => s.letter)).toEqual(['A', 'B']);
    for (const region of SMALL_SHORT) {
      expect(core.some((s) => forRegion(s, region).length > 0)).toBe(true);
      const reserve = slot(slots, 'C');
      if (reserve) expect(forRegion(reserve, region)).toEqual([]);
    }
    for (const s of core) {
      expect(s.items.length).toBeLessThanOrEqual(MAX_SLOT_EXERCISES);
      expect(s.sets * 3).toBeLessThanOrEqual(90);
    }
  });

  it('the reserve takes them when the core days are full', () => {
    // The user's own six exercises locked into each core day: no place left there.
    const big = ['barbell-bench-press', 'lat-pulldown', 'barbell-squat', 'seated-cable-row', 'leg-press', 'lying-leg-curl'];
    const other = ['pull-up', 'leg-extension', 'seated-leg-curl', 'straight-arm-pulldown', 'hip-thrust', 'chest-supported-row'];
    for (const id of [...big, ...other]) expect(regionsOf(get(id)).main.some((region) => SMALL_SHORT.includes(region))).toBe(false);
    const locks = [...big.map((exerciseId) => ({ slot: 'A', exerciseId })), ...other.map((exerciseId) => ({ slot: 'B', exerciseId }))];
    // The other small muscles ignored, so the reserve has places for these three.
    const goals = { sideDelts: 'ignore', rearDelts: 'ignore', biceps: 'ignore', forearms: 'ignore', abs: 'ignore' } as const;
    const { slots } = replanSlots(input({ locks, goals, maxMinutes: 150 }), open, DEFAULT_DAY_SETS);
    for (const letter of ['A', 'B']) {
      const s = slot(slots, letter)!;
      expect(s.items.length).toBe(MAX_SLOT_EXERCISES);
      for (const region of SMALL_SHORT) expect(forRegion(s, region)).toEqual([]);
    }
    const reserve = slot(slots, 'C')!;
    for (const region of SMALL_SHORT) {
      const items = forRegion(reserve, region);
      expect(items.length).toBeGreaterThan(0);
      expect(items.every((item) => item.reason.code === 'topUp')).toBe(true);
    }
  });

  it('every short region gets a core place before any region a second filler there', () => {
    // The usual week: the core days fill to six exercises, so a region's second filler would take a
    // small muscle's only place in them and leave it to the reserve.
    const { slots } = replanSlots(input(), open, DEFAULT_DAY_SETS);
    const core = slots.filter((s) => s.core);
    const reserve = slot(slots, 'C');
    const reserveOnly = BODY_REGIONS.filter((region) => !!reserve && forRegion(reserve, region).length > 0 && core.every((s) => forRegion(s, region).length === 0));
    if (reserveOnly.length) {
      for (const s of core) expect(s.items.length).toBe(MAX_SLOT_EXERCISES);
      // No region has a filler on both core days while another has nothing there.
      const coreDaysWithFiller = (region: BodyRegion) => core.filter((s) => s.items.some((item) => !item.main && mainFor(item, region))).length;
      for (const region of BODY_REGIONS) expect(coreDaysWithFiller(region)).toBeLessThanOrEqual(1);
    }
    expect(core.some((s) => forRegion(s, 'calves').length > 0)).toBe(true);
  });

  it('the arms join a core day of another kind rather than wait for a reserve push day', () => {
    // Invented: pull and legs are core, push is the reserve; only the reserve's kind trains the triceps.
    const ppl: OpenSlot[] = [
      { letter: 'A', kind: 'pull', core: true },
      { letter: 'B', kind: 'legs', core: true },
      { letter: 'C', kind: 'push', core: false },
    ];
    // Triceps at Focus, so the reserve stays worth the trip with or without them: a fill that leaves
    // a day light isn't taken (see fillOnce()).
    const goals = { triceps: 'focus', sideDelts: 'ignore', rearDelts: 'ignore', biceps: 'ignore', forearms: 'ignore', abs: 'ignore' } as const;
    const { slots } = replanSlots(input({ goals }), ppl, DEFAULT_DAY_SETS);
    const core = slots.filter((s) => s.core);
    for (const region of SMALL_SHORT) expect(core.some((s) => forRegion(s, region).length > 0)).toBe(true);
    // Pairing still holds: not on the legs day beside the push day.
    expect(forRegion(slot(slots, 'B')!, 'triceps')).toEqual([]);
  });
});

describe('a rare region', () => {
  // Invented: legs days with no calf work, the last calf raise long ago.
  const LEGS_NO_CALVES = ['barbell-squat', 'leg-press', 'lying-leg-curl', 'leg-extension'];
  const base = history([PUSH, PULL, LEGS_NO_CALVES]);
  const calvesAgo = (days: number) => {
    const date = new Date(`${TODAY}T12:00:00`);
    date.setDate(date.getDate() - days);
    const day = date.toISOString().slice(0, 10);
    const workouts: RotationWorkout[] = [{ id: 'old', date: day, exerciseIds: ['standing-calf-raise'], workSets: { 'standing-calf-raise': 3 } }, ...base.workouts];
    const sessions = new Map(base.sessions);
    sessions.set('standing-calf-raise', [{ workoutId: 'old', date: day, position: 1, sets: [1, 2, 3].map(() => ({ kind: 'work' as const, weightKg: 40, reps: 12 })) }]);
    return { workouts, sessions };
  };
  // Other small muscles left out, so the days have room in exercises (MAX_SLOT_EXERCISES).
  const others = { sideDelts: 'ignore', rearDelts: 'ignore', abs: 'ignore', forearms: 'ignore' } as const;
  const calfItems = (option: PlanOption) => items(option).filter((item) => regionsOf(get(item.exerciseId)).main.includes('calves'));

  it('needs nothing a week and is never short', () => {
    expect(weeklyTargets({ calves: 'rare' }, new Set()).find((t) => t.region === 'calves')).toEqual({ region: 'calves', need: 0, cap: 16 });
    const week = planWeek(input({ goals: { calves: 'rare' }, ...calvesAgo(10) }));
    for (const option of week.options) {
      expect(calfItems(option)).toEqual([]);
      expect(option.short.map((s) => s.region)).not.toContain('calves');
    }
    expect(week.doesntFit?.trim ?? []).not.toContain('calves');
  });

  it(`brings in one exercise for it once it has had RARE_DAYS without, on the day with the most time to spare`, () => {
    const week = planWeek(input({ goals: { ...others, calves: 'rare' }, ...calvesAgo(RARE_DAYS) }));
    for (const option of week.options) {
      const calf = calfItems(option);
      expect(calf).toHaveLength(1);
      expect(calf[0].reason).toEqual({ code: 'rare', region: 'calves' });
      expect(calf[0].exerciseId).toBe('standing-calf-raise');
      const slot = option.plan.find((s) => s.items.includes(calf[0]))!;
      for (const other of option.plan) if (other !== slot) expect(slot.sets - calf[0].sets).toBeLessThanOrEqual(other.sets);
      expect(slot.sets * 3).toBeLessThanOrEqual(90);
    }
    expect(catalogs.ru['planner.reason.rare']).toBeTruthy();
    // One day earlier it still waits.
    expect(planWeek(input({ goals: { ...others, calves: 'rare' }, ...calvesAgo(RARE_DAYS - 1) })).options.flatMap(calfItems)).toEqual([]);
  });

  it('only takes time to spare: with none it waits, and it never makes the goals need longer workouts', () => {
    const due = calvesAgo(RARE_DAYS + 10);
    const goals = { chest: 'focus', lats: 'focus', quads: 'focus', hamstrings: 'focus', calves: 'rare' } as const;
    const full = planWeek(input({ ...due, goals, maxMinutes: 30 }));
    for (const option of full.options) expect(calfItems(option)).toEqual([]);
    const roomy = planWeek(input({ ...due, goals: { ...others, calves: 'rare' }, maxMinutes: 150 }));
    const without = planWeek(input({ ...due, goals: { ...others, calves: 'ignore' }, maxMinutes: 150 }));
    expect(roomy.options.map((o) => o.minutesNeeded)).toEqual(without.options.map((o) => o.minutesNeeded));
    expect(roomy.options.flatMap(calfItems)).not.toEqual([]);
  });

  it('this week’s calf work counts as trained', () => {
    const week = planWeek(input({ goals: { calves: 'rare' }, ...calvesAgo(RARE_DAYS + 10), week: new Map([['calves', 3]]) }));
    expect(week.options.flatMap(calfItems)).toEqual([]);
  });
});

describe('inputs from history', () => {
  it('usual points are the median of recent workouts, with a default for none', () => {
    expect(usualPoints([], exercises)).toBe(DEFAULT_USUAL_POINTS);
    const points = PUSH.reduce((sum, id) => sum + difficultyPoints(get(id)), 0);
    expect(usualPoints(history([PUSH]).workouts, exercises)).toBe(points);
  });

  it('the planner reads minutes a set only from workouts that look timed, within a sane band', () => {
    const timed = (minutes: number, sets = 12): RotationWorkout => ({ id: `t${minutes}-${sets}`, date: '2026-03-02', exerciseIds: ['leg-press'], workSets: { 'leg-press': sets }, minutes });
    expect(planMinutesPerSet([])).toBe(PLAN_SET_MINUTES.fallback);
    // Too few timed workouts: the default.
    expect(planMinutesPerSet([timed(36), timed(36)])).toBe(PLAN_SET_MINUTES.fallback);
    expect(planMinutesPerSet(Array.from({ length: 5 }, () => timed(36)))).toBe(3);
    // Left open, cut short, or too few sets to say: not read.
    expect(planMinutesPerSet([...Array.from({ length: 5 }, () => timed(36)), timed(400), timed(10), timed(170, 2)])).toBe(3);
    // Kept within the band either way.
    expect(planMinutesPerSet(Array.from({ length: 5 }, () => timed(170, 12)))).toBe(PLAN_SET_MINUTES.high);
    expect(planMinutesPerSet(Array.from({ length: 5 }, () => timed(15, 12)))).toBe(PLAN_SET_MINUTES.low);
  });

  it('minutes a set come from timed workouts, 3 with none', () => {
    expect(minutesPerSet([])).toBe(3);
    expect(minutesPerSet(PPL.workouts)).toBe(50 / 12);
  });
});
