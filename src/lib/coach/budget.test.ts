import { describe, expect, it } from 'vitest';
import type { Exercise } from '../types';
import { daysBetween } from '../dates';
import { fitWeek, muscleBudgets, type WeekPlan } from './budget';
import { planNextType, type RotationWorkout } from './next';
import { weekStart } from './summary';

const ex = (id: string, muscle: Exercise['muscle']): Exercise => ({
  id,
  names: { en: id, de: id, ru: id },
  muscle,
  equipment: 'barbell',
  load: 'weight',
  compound: true,
});

const exercises = new Map(
  [
    ...['flat', 'inclineDb', 'flyes', 'cable', 'dips'].map((id) => ex(id, 'chest')),
    ...['row', 'pull', 'pulldown'].map((id) => ex(id, 'back')),
    ex('wrist', 'forearms'),
    ex('hammer', 'biceps'),
    ex('crunch', 'abs'),
    ex('legRaise', 'abs'),
  ].map((e) => [e.id, e]),
);

const MAIN = ['flat', 'inclineDb', 'flyes'];
const BACK = ['row', 'pull', 'pulldown'];
const MONDAY = '2026-03-02';
const WEDNESDAY = '2026-03-04';
const SUNDAY = '2026-03-08';

function daysBefore(today: string, days: number): string {
  const d = new Date(`${today}T12:00:00`);
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The day `weekday` (0 Monday, 6 Sunday) of the calendar week `week` weeks before `today`'s. */
const dayOf = (today: string, week: number, weekday: number) => daysBefore(weekStart(today), 7 * week - weekday);

const at = (date: string, exerciseIds: string[]): RotationWorkout => ({ id: date, date, exerciseIds, workSets: Object.fromEntries(exerciseIds.map((id) => [id, 3])) });

/**
 * Chest on Monday and back on Tuesday of each calendar week, for `count` weeks back from `today`'s.
 * Week 0 is this week, and back comes last.
 */
function weeksTo(today: string, count: number, chest: (week: number) => string[], back: (week: number) => string[] = () => BACK): RotationWorkout[] {
  const list: RotationWorkout[] = [];
  for (let week = count - 1; week >= 0; week--) list.push(at(dayOf(today, week, 0), chest(week)), at(dayOf(today, week, 1), back(week)));
  return list;
}

const WEEKS = 8;
/** On every other chest day, week 0 included: a filler, since half the days isn't a habit. */
const everyOther = (week: number) => (week % 2 ? [] : ['wrist']);

describe.each([
  ['a Wednesday', WEDNESDAY],
  ['a Sunday', SUNDAY],
])('weekly budget, today %s', (_, TODAY) => {
  const pace = { today: TODAY, perWeek: 2 };
  const weeks = (count: number, chest: (week: number) => string[], back?: (week: number) => string[]) => weeksTo(TODAY, count, chest, back);

  it('swaps a filler already done this week for one that is due', () => {
    const plan = planNextType(weeks(WEEKS, (w) => [...MAIN, w % 2 ? 'crunch' : 'wrist']), exercises, pace)!;
    expect(plan.key).toBe('chest');
    expect(plan.exerciseIds).toEqual([...MAIN, 'crunch']);
    expect(plan.leftOut).toEqual(['wrist']);
    expect(plan.added).toEqual(['abs']);
  });

  it('swaps for the same pool without calling it due when the muscle is only under its count', () => {
    const plan = planNextType(weeks(WEEKS, (w) => [...MAIN, w % 2 ? 'cable' : 'wrist']), exercises, pace)!;
    expect(plan.exerciseIds).toEqual([...MAIN, 'cable']);
    expect(plan.leftOut).toEqual(['wrist']);
    expect(plan.added).toEqual([]);
  });

  it('leaves the slot out when nothing can take it', () => {
    const plan = planNextType(weeks(WEEKS, (w) => [...MAIN, 'cable', ...everyOther(w)]), exercises, pace)!;
    expect(plan.exerciseIds).toEqual([...MAIN, 'cable']);
    expect(plan.leftOut).toEqual(['wrist']);
    expect(plan.added).toEqual([]);
  });

  it('never goes under the minimum', () => {
    const list = weeks(
      WEEKS,
      (w) => (w === 0 ? ['flat', 'inclineDb'] : ['flat', 'inclineDb', 'wrist']),
      (w) => (w === 0 ? [...BACK, 'wrist'] : BACK),
    );
    const plan = planNextType(list, exercises, pace)!;
    expect(plan.exerciseIds).toEqual(['flat', 'inclineDb', 'wrist']);
    expect(plan.leftOut).toEqual([]);
  });

  it('never removes a main lift', () => {
    const plan = planNextType(weeks(WEEKS, () => ['flat', 'wrist', 'inclineDb', 'flyes']), exercises, pace)!;
    expect(plan.exerciseIds).toEqual(['flat', 'wrist', 'inclineDb', 'flyes']);
    expect(plan.leftOut).toEqual([]);
  });

  it('never limits the type’s own muscle', () => {
    const plan = planNextType(weeks(WEEKS, () => [...MAIN, 'cable', 'dips']), exercises, pace)!;
    expect(plan.exerciseIds).toEqual([...MAIN, 'cable', 'dips']);
    expect(plan.leftOut).toEqual([]);
  });

  it('brings in a due small muscle that the user does as a filler elsewhere', () => {
    const list = weeks(WEEKS, (w) => [...MAIN, ...everyOther(w)], (w) => (w % 2 ? [...BACK, 'crunch'] : BACK));
    const plan = planNextType(list, exercises, pace)!;
    expect(plan.exerciseIds).toEqual([...MAIN, 'crunch']);
    expect(plan.leftOut).toEqual(['wrist']);
    expect(plan.added).toEqual(['abs']);
  });

  it('chooses the exercise used longest ago', () => {
    const back = (w: number) => (w % 2 ? [...BACK, w % 4 === 1 ? 'crunch' : 'legRaise'] : BACK);
    const plan = planNextType(weeks(WEEKS, (w) => [...MAIN, ...everyOther(w)], back), exercises, pace)!;
    expect(plan.exerciseIds).toEqual([...MAIN, 'legRaise']);
  });

  it('does not borrow what the user only does as a main lift elsewhere', () => {
    const list = weeks(WEEKS, (w) => [...MAIN, ...everyOther(w)], (w) => (w % 2 ? ['row', 'crunch', 'pull', 'pulldown'] : BACK));
    const plan = planNextType(list, exercises, pace)!;
    expect(plan.exerciseIds).toEqual(MAIN);
    expect(plan.added).toEqual([]);
  });

  it('adds nothing when there is no free slot', () => {
    const list = weeks(WEEKS, () => [...MAIN, 'cable'], (w) => (w === 0 ? BACK : [...BACK, 'crunch']));
    const plan = planNextType(list, exercises, pace)!;
    expect(plan.exerciseIds).toEqual([...MAIN, 'cable']);
    expect(plan.added).toEqual([]);
  });

  it('changes nothing with little history', () => {
    const plan = planNextType(weeks(3, () => [...MAIN, 'wrist']), exercises, pace)!;
    expect(plan.exerciseIds).toEqual([...MAIN, 'wrist']);
    expect(plan.leftOut).toEqual([]);
    expect(plan.added).toEqual([]);
  });

  it('changes nothing for a muscle without a rhythm of its own', () => {
    const plan = planNextType(weeks(WEEKS, (w) => (w === 0 || w === 5 ? [...MAIN, 'wrist'] : [...MAIN, 'cable'])), exercises, pace)!;
    expect(plan.exerciseIds).toContain('wrist');
    expect(plan.leftOut).toEqual([]);
  });

  it('changes nothing without today’s date', () => {
    const plan = planNextType(weeks(WEEKS, () => [...MAIN, 'wrist']), exercises)!;
    expect(plan.exerciseIds).toEqual([...MAIN, 'wrist']);
    expect(plan.leftOut).toEqual([]);
  });

  it('respects the budget after a switch to another type', () => {
    const list = weeks(WEEKS, () => MAIN, (w) => [...BACK, ...everyOther(w)]);
    expect(planNextType(list, exercises, pace)?.key).toBe('chest');
    const plan = planNextType(list, exercises, pace, { type: 'back' })!;
    expect(plan.exerciseIds).toEqual(BACK);
    expect(plan.leftOut).toEqual(['wrist']);
  });

  it('can take a plan down to the minimum', () => {
    const plan = planNextType(weeks(WEEKS, (w) => [...MAIN, ...everyOther(w)]), exercises, pace)!;
    expect(plan.exerciseIds).toEqual(MAIN);
    expect(plan.leftOut).toEqual(['wrist']);
  });

  it('keeps what a type’s days usually train, however soon that day comes round', () => {
    const plan = planNextType(weeks(WEEKS, () => [...MAIN, 'cable', 'wrist']), exercises, pace)!;
    expect(plan.exerciseIds).toEqual([...MAIN, 'cable', 'wrist']);
    expect(plan.leftOut).toEqual([]);
  });

  it('leaves that out too when other days had its week’s worth', () => {
    const list = weeks(WEEKS, () => [...MAIN, 'wrist'], (w) => (w === 0 ? [...BACK, 'wrist'] : BACK));
    const plan = planNextType(list, exercises, pace)!;
    expect(plan.exerciseIds).toEqual(MAIN);
    expect(plan.leftOut).toEqual(['wrist']);
  });

  it('does not bring in a muscle that has its own day elsewhere', () => {
    const list = weeks(WEEKS, (w) => [...MAIN, ...everyOther(w)], (w) => (w === 0 ? BACK : [...BACK, 'crunch']));
    const plan = planNextType(list, exercises, pace)!;
    expect(plan.exerciseIds).toEqual(MAIN);
    expect(plan.added).toEqual([]);
  });

  describe('usual count', () => {
    it('is the median of the trained calendar weeks, without this week', () => {
      const list = weeks(WEEKS, (w) => (w === 0 ? [...MAIN, 'crunch', 'legRaise', 'crunch'] : w === 3 ? [...MAIN, 'crunch', 'legRaise'] : [...MAIN, 'crunch']));
      // Abs last came on this week's chest day, Monday.
      expect(muscleBudgets(list, exercises, TODAY).get('abs')).toEqual({ usual: 1, done: 3, sinceLast: daysBetween(weekStart(TODAY), TODAY) });
    });

    it('skips weeks with no workouts', () => {
      const list = weeks(4, () => [...MAIN, 'crunch']).map((w, i) => (i < 4 ? { ...w, date: daysBefore(w.date, 70) } : w));
      const more = weeks(6, () => [...MAIN, 'crunch']).slice(0, 4).map((w) => ({ ...w, id: `old-${w.id}`, date: daysBefore(w.date, 119) }));
      expect(muscleBudgets([...more, ...list], exercises, TODAY).get('abs')?.usual).toBe(1);
    });

    it('counts only exercises with work sets', () => {
      const list = weeks(WEEKS, () => [...MAIN, 'crunch']).map((w) => ({ ...w, workSets: { flat: 3 } }));
      expect(muscleBudgets(list, exercises, TODAY).has('abs')).toBe(false);
    });

    it('has no rule at all with too few trained weeks', () => {
      expect(muscleBudgets(weeks(4, () => [...MAIN, 'crunch']), exercises, TODAY).size).toBe(0);
      expect(muscleBudgets(weeks(5, () => [...MAIN, 'crunch']), exercises, TODAY).size).toBeGreaterThan(0);
    });
  });
});

describe('the calendar week', () => {
  /** Chest on Tuesday with a wrist curl and back on Thursday, in the 6 weeks before today's. */
  const before = (today: string): RotationWorkout[] =>
    [6, 5, 4, 3, 2, 1].flatMap((week) => [at(dayOf(today, week, 1), [...MAIN, 'wrist']), at(dayOf(today, week, 3), BACK)]);
  // Sunday, the last day of the week before Monday's.
  const sunday = at(daysBefore(MONDAY, 1), [...BACK, 'wrist']);

  it('counts a workout on Sunday night in its own week, by the day it started', () => {
    const list = [...before(MONDAY), sunday];
    expect(muscleBudgets(list, exercises, sunday.date).get('forearms')?.done).toBe(2);
    expect(planNextType(list, exercises, { today: sunday.date, perWeek: 2 })?.leftOut).toEqual(['wrist']);
  });

  it('starts empty on Monday, after a full Sunday', () => {
    const list = [...before(MONDAY), sunday];
    expect(muscleBudgets(list, exercises, MONDAY).get('forearms')?.done).toBe(0);
    const plan = planNextType(list, exercises, { today: MONDAY, perWeek: 2 })!;
    expect(plan.exerciseIds).toContain('wrist');
    expect(plan.leftOut).toEqual([]);
  });

  it('counts Monday to today, whatever the weekday', () => {
    const list = [...before(SUNDAY), at(dayOf(SUNDAY, 0, 1), [...MAIN, 'wrist']), at(dayOf(SUNDAY, 0, 3), [...BACK, 'wrist'])];
    expect(muscleBudgets(list, exercises, dayOf(SUNDAY, 0, 0)).get('forearms')?.done).toBe(0);
    expect(muscleBudgets(list, exercises, dayOf(SUNDAY, 0, 2)).get('forearms')?.done).toBe(1);
    expect(muscleBudgets(list, exercises, SUNDAY).get('forearms')?.done).toBe(2);
    expect(muscleBudgets(list, exercises, daysBefore(SUNDAY, -1)).get('forearms')?.done).toBe(0);
  });

  describe('a small muscle borrowed from another day', () => {
    // Abs as a filler on every other back day, so a chest day with a free slot can borrow them when they're due.
    const history = (today: string, lastBack: number) =>
      [8, 7, 6, 5, 4, 3, 2, 1].flatMap((week) => [
        at(dayOf(today, week, 0), MAIN),
        at(dayOf(today, week, week === 1 ? lastBack : 2), week % 2 ? [...BACK, 'crunch'] : BACK),
      ]);
    const chestDay: WeekPlan = { exerciseIds: MAIN, anchors: MAIN, groups: ['chest'], partners: [], elsewhere: [], size: 4, min: 3, pool: [], borrowable: ['crunch'] };

    it('comes in when it’s due and rested', () => {
      const fit = fitWeek(chestDay, muscleBudgets(history(MONDAY, 2), exercises, MONDAY), exercises);
      expect(fit.exerciseIds).toEqual([...MAIN, 'crunch']);
      expect(fit.added).toEqual(['abs']);
    });

    it('isn’t brought in on Monday when it was trained on Sunday, though a new week has begun', () => {
      const list = history(MONDAY, 6);
      const budgets = muscleBudgets(list, exercises, MONDAY);
      expect(budgets.get('abs')).toMatchObject({ done: 0, sinceLast: 1 });
      expect(fitWeek(chestDay, budgets, exercises).exerciseIds).toEqual(MAIN);
      // After a day's rest it can come.
      const tuesday = daysBefore(MONDAY, -1);
      expect(fitWeek(chestDay, muscleBudgets(list, exercises, tuesday), exercises).exerciseIds).toEqual([...MAIN, 'crunch']);
    });
  });
});
