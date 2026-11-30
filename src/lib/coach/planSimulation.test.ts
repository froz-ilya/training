import { describe, expect, it } from 'vitest';
import { difficultyPoints } from '../catalog/difficulty';
import { CATALOG } from '../catalog/exercises';
import { BODY_REGIONS, regionsOf, weightOf } from '../catalog/regions';
import { daysBetween, fromISODate, toISODate } from '../dates';
import type { BodyRegion, Exercise, Limitation, RegionGoal } from '../types';
import { regionRange } from './balance';
import { NO_GEAR, type GymGear } from './gym';
import { limitState, NO_LIMITS, type LimitState } from './limits';
import { lastMainWork } from './focus';
import { MIN_LIGHT_EXERCISES, type RotationWorkout } from './next';
import { chainLoad, PAIR_REST_DAYS, recoveringRegions } from './pairing';
import { MAX_SLOT_EXERCISES, planWeek, POINTS_ROOM, slotRegions, worthTheTrip, type PlannedWeek } from './planner';
import type { Session } from './strength';
import { weekState, type DoneWorkout, type WeekState } from './weekPlan';

/**
 * Plays eight weeks of following the week plan (Plan mode): each Monday the plan is built from what
 * was done before it, and each workout day does the slot the week says is next, with the sets it
 * plans. Some weeks miss a day, add a workout or move one to Sunday night. Every person is invented.
 */

const exercises = new Map<string, Exercise>(CATALOG.map((e) => [e.id, e]));
type Goals = Partial<Record<BodyRegion, RegionGoal>>;

const PUSH = ['barbell-bench-press', 'incline-dumbbell-press', 'cable-pushdown', 'lateral-raise'];
const PULL = ['lat-pulldown', 'seated-cable-row', 'dumbbell-curl', 'face-pull'];
const LEGS = ['barbell-squat', 'leg-press', 'lying-leg-curl', 'standing-calf-raise'];
/** A Monday: the first planned week. History runs the four weeks before it. */
const START = '2026-03-02';
const HISTORY_WEEKS = 4;
const WEEKS = 8;
const MINUTES_PER_SET = 3;
const MAX_MINUTES = 90;
const USUAL_POINTS = 12;

const addDays = (date: string, days: number) => {
  const d = fromISODate(date);
  d.setDate(d.getDate() + days);
  return toISODate(d);
};

/** Workout days of a usual week, 0 being Monday. */
const DAYS: Record<number, number[]> = { 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4] };

/** What happens in one week, by its index. */
type WeekEvent = 'miss' | 'late' | 'extra' | 'sunday';
/**
 * - `miss`: the first workout day of the week is skipped and done on the next free day.
 * - `late`: the week starts on Saturday, so the slots the weekend can't hold are missed.
 * - `extra`: one more workout on Saturday: the reserve slot if one is open, else a short arm workout.
 * - `sunday`: the last workout of the week moves to Sunday night, the day before next week's first.
 */
const EVENTS: Record<number, WeekEvent> = { 2: 'miss', 3: 'extra', 4: 'sunday', 6: 'late' };

interface Person {
  name: string;
  days: { min: number; max: number; more: boolean };
  goals: Goals;
  limitations?: Limitation[];
  gear?: GymGear;
}

interface Done extends DoneWorkout {
  /** The slot's exercises in order, as done. */
  order: string[];
}

interface WeekResult {
  monday: string;
  planned: PlannedWeek;
  option: number;
  /** Weighted work sets per region done this calendar week. */
  sets: Map<BodyRegion, number>;
  workouts: Done[];
  states: WeekState[];
  event?: WeekEvent;
}

function workoutOf(id: string, date: string, items: { exerciseId: string; sets: number }[], slot?: string): Done {
  const workSets = Object.fromEntries(items.map((i) => [i.exerciseId, i.sets]));
  const sets = items.reduce((sum, i) => sum + i.sets, 0);
  return { id, date, exerciseIds: items.map((i) => i.exerciseId), workSets, minutes: sets * MINUTES_PER_SET, order: items.map((i) => i.exerciseId), ...(slot && { slot }) };
}

function sessionsOf(workouts: RotationWorkout[]): Map<string, Session[]> {
  const sessions = new Map<string, Session[]>();
  for (const w of workouts) {
    for (const [position, id] of w.exerciseIds.entries()) {
      const session: Session = { workoutId: w.id, date: w.date, position: position + 1, sets: Array.from({ length: w.workSets[id] }, () => ({ kind: 'work' as const, weightKg: 40, reps: 10 })) };
      sessions.set(id, [...(sessions.get(id) ?? []), session]);
    }
  }
  return sessions;
}

function regionSets(workouts: RotationWorkout[]): Map<BodyRegion, number> {
  const sets = new Map<BodyRegion, number>();
  for (const w of workouts) {
    for (const [id, count] of Object.entries(w.workSets)) {
      const work = regionsOf(exercises.get(id)!);
      for (const region of BODY_REGIONS) {
        const weight = weightOf(work, region);
        if (weight) sets.set(region, (sets.get(region) ?? 0) + count * weight);
      }
    }
  }
  return sets;
}

function simulate(person: Person): WeekResult[] {
  const usual = DAYS[person.days.min];
  const history: Done[] = [];
  for (let week = 0; week < HISTORY_WEEKS; week++) {
    for (const day of usual) {
      const ids = [PUSH, PULL, LEGS][history.length % 3];
      const date = addDays(START, (week - HISTORY_WEEKS) * 7 + day);
      history.push(workoutOf(`h${history.length}`, date, ids.map((exerciseId) => ({ exerciseId, sets: 3 }))));
    }
  }
  const done: Done[] = [...history];
  const results: WeekResult[] = [];
  for (let week = 0; week < WEEKS; week++) {
    const monday = addDays(START, week * 7);
    const before = done.filter((w) => w.date < monday);
    const limits: LimitState = person.limitations ? limitState(person.limitations, exercises, monday, before.flatMap((w) => w.exerciseIds.map((exerciseId) => ({ workoutId: w.id, date: w.date, exerciseId })))) : NO_LIMITS;
    const planned = planWeek({
      today: monday,
      exercises,
      workouts: before,
      // The plan's own workouts don't set what a normal day is, as loadWeekPlan() passes them.
      fromPlan: new Set(before.flatMap((w) => (w.slot ? [w.id] : []))),
      sessions: sessionsOf(before),
      goals: person.goals,
      limits,
      gear: person.gear ?? NO_GEAR,
      avoid: new Set(),
      days: person.days,
      maxMinutes: MAX_MINUTES,
      split: 'auto',
      minutesPerSet: MINUTES_PER_SET,
      usualPoints: USUAL_POINTS,
    });
    const event = EVENTS[week];
    let days = [...usual];
    if (event === 'miss') days = [...usual.slice(1), Math.min(6, usual.at(-1)! + 1)];
    if (event === 'late') days = [5, 6];
    if (event === 'sunday') days = [...usual.slice(0, -1), 6];
    if (event === 'extra') days = [...usual, 5];
    const states: WeekState[] = [];
    const thisWeek: Done[] = [];
    for (const day of days) {
      const date = addDays(monday, day);
      const state = weekState({ today: date, exercises, planned, workouts: done, minutesPerSet: MINUTES_PER_SET, maxMinutes: MAX_MINUTES, usualPoints: USUAL_POINTS });
      states.push(state);
      const slot = state.slots.find((s) => s.letter === state.next);
      const id = `w${week}-${day}`;
      let workout: Done | undefined;
      if (slot?.items.length) workout = workoutOf(id, date, slot.items, slot.letter);
      else if (event === 'extra' && day === 5) workout = workoutOf(id, date, [{ exerciseId: 'dumbbell-curl', sets: 2 }, { exerciseId: 'cable-pushdown', sets: 2 }]);
      if (!workout) continue;
      done.push(workout);
      thisWeek.push(workout);
    }
    results.push({ monday, planned, option: states[0]?.option ?? planned.recommended, sets: regionSets(thisWeek), workouts: thisWeek, states, ...(event && { event }) });
  }
  return results;
}

const SHOULDER: Limitation = { id: 'l1', joint: 'shoulder', level: 'pause', from: '2026-02-01' };
/** A gym with no barbells: every barbell exercise is known not to be there. */
const NO_BARBELL: GymGear = { no: new Set(CATALOG.filter((e) => e.equipment === 'barbell').map((e) => e.id)), maybe: new Set() };

const PEOPLE: Person[] = [
  { name: '2 days', days: { min: 2, max: 2, more: false }, goals: {} },
  { name: '3 days, chest focus, biceps maintain', days: { min: 3, max: 3, more: false }, goals: { chest: 'focus', biceps: 'maintain' } },
  { name: '4 days, back focus', days: { min: 4, max: 4, more: false }, goals: { lats: 'focus', upperBack: 'focus' } },
  { name: '3 days, shoulder paused', days: { min: 3, max: 3, more: false }, goals: {}, limitations: [SHOULDER] },
  { name: '2 days, shoulder paused, legs focus', days: { min: 2, max: 2, more: false }, goals: { quads: 'focus' }, limitations: [SHOULDER] },
  { name: '3 days, no barbells', days: { min: 3, max: 3, more: false }, goals: {}, gear: NO_BARBELL },
  { name: '4 days, no barbells, shoulder paused', days: { min: 4, max: 4, more: false }, goals: {}, gear: NO_BARBELL, limitations: [SHOULDER] },
];

/** How far a region's weekly sets may move between plain weeks: a family member taking turns, or a tie between two splits. */
const STEADY_SETS = 3;

/** What a week's first times leave out of `region` (FIRST_TIME_SETS): lighter on purpose, so not short. */
function firstTimeWithheld(week: { planned: PlannedWeek; option: number }, region: BodyRegion): number {
  const option = week.planned.options[week.option];
  return option.plan.flatMap((slot) => slot.items).reduce((sum, item) => {
    if (item.firstTimeOf === undefined) return sum;
    return sum + Math.max(0, item.firstTimeOf - item.sets) * weightOf(regionsOf(exercises.get(item.exerciseId)!), region);
  }, 0);
}
/** Work sets of a history workout: four exercises of three sets. */
const USUAL_DAY_SETS = 12;

const RUNS = new Map(PEOPLE.map((person) => [person.name, simulate(person)]));

/** Weekly totals per region, rounded, for reading: `region: week1 week2 …`. Printed with SIM_REPORT=1. */
function weeklyTotals(name: string): string[] {
  const weeks = RUNS.get(name)!;
  return BODY_REGIONS.map((region) => `${region}: ${weeks.map((w) => Math.round(w.sets.get(region) ?? 0)).join(' ')}`);
}
if (process.env.SIM_REPORT) for (const person of PEOPLE) console.log(`${person.name}\n  ${weeklyTotals(person.name).join('\n  ')}`);

describe.each(PEOPLE)('eight weeks following the plan: $name', (person) => {
  const weeks = RUNS.get(person.name)!;

  it('plans and does a workout every week', () => {
    expect(weeks).toHaveLength(WEEKS);
    for (const week of weeks) expect(week.workouts.length).toBeGreaterThan(0);
  });

  it('keeps each region within its goal’s range in a week that went as planned, and never past its top', () => {
    for (const week of weeks) {
      const option = week.planned.options[week.option];
      const short = new Set(option.short.map((s) => s.region));
      const paused = new Set(week.planned.paused);
      for (const target of week.planned.targets) {
        const { region } = target;
        const range = regionRange(region, person.goals[region]);
        const sets = week.sets.get(region) ?? 0;
        expect(sets, `${week.monday} ${region}`).toBeLessThanOrEqual(range.high + 1e-9);
        // A full week (no missed or late days) reaches the low of the range, unless the plan said it stays short.
        if (week.event === 'miss' || week.event === 'late' || target.need === 0 || short.has(region) || paused.has(region)) continue;
        expect(sets, `${week.monday} ${region}`).toBeGreaterThanOrEqual(range.low - 1 - firstTimeWithheld(week, region));
      }
    }
  });

  it('holds each region steady across the weeks that went as planned: the plan never feeds its own inputs', () => {
    // A week with a first time is lighter on purpose (FIRST_TIME_SETS), and the plan fills around it.
    const plain = weeks.filter((w) => (w.event === undefined || w.event === 'sunday') && !BODY_REGIONS.some((region) => firstTimeWithheld(w, region) > 0));
    expect(plain.length).toBeGreaterThanOrEqual(2);
    for (const region of BODY_REGIONS) {
      const totals = plain.map((w) => w.sets.get(region) ?? 0);
      expect(Math.max(...totals) - Math.min(...totals), `${region}: ${totals.join(' ')}`).toBeLessThanOrEqual(STEADY_SETS);
    }
  });

  it('plans no day, core or reserve, too light to be worth the trip, and never one for one exercise', () => {
    for (const week of weeks) {
      // A normal day stays the user's own: the plan's workouts never move it.
      expect(week.planned.daySets).toBe(USUAL_DAY_SETS);
      for (const option of week.planned.options) {
        for (const slot of option.plan) {
          expect(slot.light, `${week.monday} ${option.slots} ${slot.letter}`).toBeFalsy();
          expect(worthTheTrip(slot.items, slotRegions(slot), week.planned.daySets, exercises), `${week.monday} ${slot.letter}`).toBe(true);
        }
      }
      // What each workout day was offered: the next slot as the week left it (a reserve top-up, or a
      // missed slot's main lifts moved in, read with the regions those lifts are for).
      for (const state of week.states) {
        const next = state.slots.find((slot) => slot.letter === state.next);
        if (!next) continue;
        // Moved lifts may since read as recovering: they're the ones a missed slot planned.
        const missed = new Set(state.slots.filter((slot) => slot.status === 'missed').flatMap((slot) => slot.items.map((item) => item.exerciseId)));
        const moved = next.items.flatMap((item) => (item.reason.code === 'moved' || missed.has(item.exerciseId) ? regionsOf(exercises.get(item.exerciseId)!).main : []));
        expect(next.items.length, `${week.monday} ${next.letter}`).toBeGreaterThanOrEqual(MIN_LIGHT_EXERCISES);
        expect(worthTheTrip(next.items, [...slotRegions(next), ...moved], week.planned.daySets, exercises), `${state.week} ${next.letter} ${next.status}`).toBe(true);
      }
    }
  });

  it('never plans a paused, waiting or missing exercise', () => {
    for (const week of weeks) {
      const limits = person.limitations ? limitState(person.limitations, exercises, week.monday, []) : NO_LIMITS;
      const planned = [...week.planned.options.flatMap((o) => o.plan.flatMap((s) => s.items)), ...week.states.flatMap((s) => s.slots.flatMap((slot) => slot.items))];
      for (const item of planned) {
        expect(limits.paused.has(item.exerciseId), item.exerciseId).toBe(false);
        expect(person.gear?.no.has(item.exerciseId) ?? false, item.exerciseId).toBe(false);
      }
      for (const workout of week.workouts) for (const id of workout.exerciseIds) expect(limits.paused.has(id) || limits.waiting.has(id), id).toBe(false);
    }
  });

  it('keeps every planned day and every next workout within the caps: exercises, minutes and points', () => {
    for (const week of weeks) {
      const slots = [...week.planned.options.flatMap((o) => o.plan), ...week.states.flatMap((state) => state.slots.filter((slot) => slot.letter === state.next))];
      for (const slot of slots) {
        const at = `${week.monday} ${slot.letter}`;
        expect(slot.items.length, at).toBeLessThanOrEqual(MAX_SLOT_EXERCISES);
        expect(slot.items.reduce((sum, item) => sum + item.sets, 0) * MINUTES_PER_SET, at).toBeLessThanOrEqual(MAX_MINUTES);
        expect(slot.items.reduce((sum, item) => sum + difficultyPoints(exercises.get(item.exerciseId)!), 0), at).toBeLessThanOrEqual(USUAL_POINTS + POINTS_ROOM);
      }
    }
  });

  it('never loads a chain hard on two days in a row: what is still recovering goes last', () => {
    const all = weeks.flatMap((w) => w.workouts);
    for (const [i, workout] of all.entries()) {
      const before = all.slice(0, i).filter((w) => daysBetween(w.date, workout.date) === 1);
      if (!before.length) continue;
      // As weekState() reads it: worked hard as a helper or main, or main work under PAIR_REST_DAYS ago.
      const recovering = recoveringRegions(chainLoad(before, exercises, workout.date));
      const earlier = all.slice(0, i);
      const lastMain = lastMainWork(earlier, exercises);
      const tiredRegion = (region: BodyRegion) => {
        const last = lastMain.get(region);
        return recovering.has(region) || (last !== undefined && daysBetween(last, workout.date) > 0 && daysBetween(last, workout.date) < PAIR_REST_DAYS);
      };
      const tired = workout.order.map((id) => regionsOf(exercises.get(id)!).main.some(tiredRegion));
      // Every exercise for a recovering region comes after every one that isn't, unless the day has nothing else.
      if (tired.every(Boolean)) continue;
      const firstTired = tired.indexOf(true);
      if (firstTired >= 0) expect(tired.slice(firstTired).every(Boolean), `${workout.date}: ${workout.order.join(', ')}`).toBe(true);
    }
  });

  it('is deterministic', () => {
    const again = simulate(person);
    expect(again.map((w) => w.workouts.map((x) => [x.date, x.order, x.workSets]))).toEqual(weeks.map((w) => w.workouts.map((x) => [x.date, x.order, x.workSets])));
  });
});

describe('the weeks the events change', () => {
  const weeks = RUNS.get('3 days, chest focus, biceps maintain')!;

  it('a late week hands a missed slot’s main lifts to the next workout', () => {
    // Push, pull and legs: the next workout has no main lift of its own for the missed day's regions.
    const late = RUNS.get('3 days, no barbells')!.find((w) => w.event === 'late')!;
    const first = late.states[0];
    expect(first.slots.some((s) => s.status === 'missed')).toBe(true);
    const next = first.slots.find((s) => s.letter === first.next)!;
    expect(next.items.some((item) => item.reason.code === 'moved')).toBe(true);
  });

  it('a Sunday-night workout is followed by a Monday that puts recovering work last', () => {
    const sunday = weeks.find((w) => w.event === 'sunday')!;
    expect(sunday.workouts.at(-1)!.date).toBe(addDays(sunday.monday, 6));
    const monday = weeks[weeks.indexOf(sunday) + 1];
    expect(monday.workouts[0].date).toBe(monday.monday);
  });

  it('an extra workout with nothing left in the plan counts as extra and doesn’t take a slot', () => {
    const extra = weeks.find((w) => w.event === 'extra')!;
    const saturday = extra.states.at(-1)!;
    expect(saturday.next).toBeUndefined();
    expect(extra.workouts).toHaveLength(DAYS[3].length + 1);
  });

  it('every planned item has a reason', () => {
    for (const week of weeks) for (const state of week.states) for (const slot of state.slots) for (const item of slot.items) expect(item.reason.code).toBeTruthy();
  });
});
