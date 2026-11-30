import { describe, expect, it } from 'vitest';
import { difficultyPoints } from '../catalog/difficulty';
import { CATALOG } from '../catalog/exercises';
import { BODY_REGIONS, regionsOf, weightOf } from '../catalog/regions';
import { catalogs } from '../i18n/messages';
import type { BodyRegion, Exercise } from '../types';
import { NO_GEAR } from './gym';
import { NO_LIMITS } from './limits';
import type { RotationWorkout } from './next';
import { planWeek, pointsRoomFor, rankForSlot, regionLeads, ROTATE_DAYS, type PlannerInput, type PlanOption, type PlanSlot } from './planner';
import { weekState, type DoneWorkout } from './weekPlan';

/** All data here is invented. */
const exercises = new Map<string, Exercise>(CATALOG.map((e) => [e.id, e]));
const get = (id: string) => exercises.get(id)!;

const PUSH = ['barbell-bench-press', 'incline-dumbbell-press', 'cable-pushdown', 'lateral-raise'];
const PULL_A = ['lat-pulldown', 'seated-cable-row', 'dumbbell-curl', 'face-pull'];
const PULL_B = ['pull-up', 'seated-cable-row', 'dumbbell-curl', 'face-pull'];
const LEGS_A = ['smith-squat', 'lying-leg-curl', 'leg-extension', 'standing-calf-raise'];
const LEGS_B = ['plate-loaded-leg-press', 'seated-leg-curl', 'leg-extension', 'standing-calf-raise'];
/** Push, pull and legs, the pull and legs days alternating their lead: the last legs day led on the leg press. */
const CYCLE = [PUSH, PULL_A, LEGS_A, PUSH, PULL_B, LEGS_B];

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** A Monday. */
const MONDAY = '2026-03-23';

function own(): RotationWorkout[] {
  // Twelve workouts on Mondays, Wednesdays and Fridays of the four weeks before.
  return Array.from({ length: 12 }, (_, i) => {
    const ids = CYCLE[i % CYCLE.length];
    const date = addDays(MONDAY, -28 + Math.floor(i / 3) * 7 + (i % 3) * 2);
    return { id: `own${i}`, date, exerciseIds: ids, workSets: Object.fromEntries(ids.map((id) => [id, 3])), minutes: 50 };
  });
}

function input(workouts: RotationWorkout[], today: string, fromPlan: Set<string>, over: Partial<PlannerInput> = {}): PlannerInput {
  return {
    today,
    exercises,
    workouts,
    fromPlan,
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

const recommended = (input: PlannerInput): PlanOption => {
  const week = planWeek(input);
  return week.options[week.recommended];
};

/** The slot's work as a finished workout on `date`, started from it. */
function doing(slot: PlanSlot, date: string, id: string): DoneWorkout {
  return { id, date, slot: slot.letter, exerciseIds: slot.items.map((item) => item.exerciseId), workSets: Object.fromEntries(slot.items.map((item) => [item.exerciseId, item.sets])) };
}

/** Follows the plan for `weeks` weeks, a slot every other day from Monday; each week's plan as built on its Monday. */
function follow(weeks: number, over: Partial<PlannerInput> = {}): PlanOption[] {
  const history = own();
  const fromPlan = new Set<string>();
  const plans: PlanOption[] = [];
  for (let w = 0; w < weeks; w++) {
    const monday = addDays(MONDAY, w * 7);
    const option = recommended(input([...history], monday, new Set(fromPlan), over));
    plans.push(option);
    option.plan.forEach((slot, i) => {
      const workout = doing(slot, addDays(monday, i * 2), `p${w}-${slot.letter}`);
      history.push(workout);
      fromPlan.add(workout.id);
    });
  }
  return plans;
}

const mainFor = (slot: PlanSlot, region: BodyRegion) => slot.items.find((item) => item.main && regionsOf(get(item.exerciseId)).main.includes(region))?.exerciseId;
const slotFor = (option: PlanOption, region: BodyRegion) => option.plan.find((slot) => slot.items.some((item) => item.main && regionsOf(get(item.exerciseId)).main.includes(region)))!;

describe('plan mode rotates the user’s own exercises', () => {
  it('reads the lead for a region from each workout, oldest first', () => {
    expect(regionLeads(own(), 'quads', exercises)).toEqual(['smith-squat', 'plate-loaded-leg-press', 'smith-squat', 'plate-loaded-leg-press']);
    expect(regionLeads(own(), 'lats', exercises).slice(0, 2)).toEqual(['lat-pulldown', 'pull-up']);
    // Something kept out leaves the turns to the rest.
    expect(regionLeads(own(), 'quads', exercises, (id) => id !== 'smith-squat')).toEqual(['plate-loaded-leg-press', 'plate-loaded-leg-press']);
  });

  it('alternates main lifts week by week the way the user alternates them, and keeps the coverage', () => {
    const weeks = follow(3);
    const quads = weeks.map((option) => mainFor(slotFor(option, 'quads'), 'quads'));
    const lats = weeks.map((option) => mainFor(slotFor(option, 'lats'), 'lats'));
    // The last legs day led on the leg press, so the Smith squat comes next, then they take turns.
    expect(quads).toEqual(['smith-squat', 'plate-loaded-leg-press', 'smith-squat']);
    expect(new Set(lats).size).toBe(2);
    expect(lats[0]).not.toBe(lats[1]);
    expect(lats[0]).toBe(lats[2]);
    // Each week covers what the first did: rotation only swaps exercises with the same coverage.
    for (const option of weeks) expect(option.short).toEqual(weeks[0].short);
    for (const option of weeks) expect(option.slots).toBe(weeks[0].slots);
  });

  it('a lead the user mostly repeats stays', () => {
    const history = own().map((w) => (w.exerciseIds.includes('plate-loaded-leg-press') ? { ...w, exerciseIds: LEGS_A, workSets: Object.fromEntries(LEGS_A.map((id) => [id, 3])) } : w));
    const option = recommended(input(history, MONDAY, new Set()));
    expect(mainFor(slotFor(option, 'quads'), 'quads')).toBe('smith-squat');
  });

  it('rotates accessories by what was done longest ago', () => {
    const weeks = follow(3);
    const curls = weeks.map((option) => option.plan.flatMap((slot) => slot.items).find((item) => regionsOf(get(item.exerciseId)).main.includes('hamstrings') && !item.main)?.exerciseId);
    // The seated curl was done last (with the leg press), so the lying curl comes first; then turns.
    expect(curls).toEqual(['lying-leg-curl', 'seated-leg-curl', 'lying-leg-curl']);
  });

  it('never brings in an avoided or resting Sometimes exercise to take a turn', () => {
    const avoided = follow(2, { avoid: new Set(['smith-squat']) }).map((option) => mainFor(slotFor(option, 'quads'), 'quads'));
    expect(avoided).toEqual(['plate-loaded-leg-press', 'plate-loaded-leg-press']);
    const resting = follow(2, { sometimes: { marked: new Set(['smith-squat']), due: [], lastDone: new Map() } }).map((option) => mainFor(slotFor(option, 'quads'), 'quads'));
    expect(resting).not.toContain('smith-squat');
  });

  it('never leaves the week further short than without turns', () => {
    // Invented weeks with goals, limits on time and days: turns only ever swap in what covers as much.
    const cost = (option: PlanOption) => option.short.reduce((sum, s) => sum + s.sets, 0);
    const cases: Partial<PlannerInput>[] = [
      {},
      { maxMinutes: 45 },
      { maxMinutes: 60, days: { min: 2, max: 2, more: false } },
      { goals: { quads: 'focus', biceps: 'focus' }, maxMinutes: 60 },
      { goals: { calves: 'maintain', chest: 'focus' }, days: { min: 2, max: 3, more: false }, maxMinutes: 120, usualPoints: 8.5 },
      { usualPoints: 6, maxMinutes: 75 },
    ];
    for (const over of cases) {
      for (let w = 0; w < 3; w++) {
        const history = own();
        const monday = addDays(MONDAY, w * 7);
        const turns = planWeek(input(history, monday, new Set(), over));
        const plain = planWeek(input(history, monday, new Set(), { ...over, variety: false }));
        expect(turns.options.map((o) => o.slots)).toEqual(plain.options.map((o) => o.slots));
        turns.options.forEach((option, i) => {
          expect(cost(option)).toBeLessThanOrEqual(cost(plain.options[i]));
          expect(option.plan.filter((slot) => slot.light).length).toBeLessThanOrEqual(plain.options[i].plan.filter((slot) => slot.light).length);
        });
      }
    }
  });

  it('an accessory left long ago doesn’t take a turn', () => {
    // Hammer curls a year ago, dumbbell curls every pull day since: the dumbbell curl stays.
    const old = addDays(MONDAY, -365);
    const history = [{ id: 'old', date: old, exerciseIds: ['hammer-curl'], workSets: { 'hammer-curl': 3 } }, ...own()];
    const curls = (option: PlanOption) => option.plan.flatMap((slot) => slot.items).filter((item) => regionsOf(get(item.exerciseId)).main.includes('biceps')).map((item) => item.exerciseId);
    expect(curls(recommended(input(history, MONDAY, new Set())))).not.toContain('hammer-curl');
    // Done within ROTATE_DAYS, it takes its turn.
    const recent = [{ id: 'old', date: addDays(MONDAY, -(ROTATE_DAYS - 7)), exerciseIds: ['hammer-curl'], workSets: { 'hammer-curl': 3 } }, ...own()].sort((a, b) => a.date.localeCompare(b.date));
    expect(curls(recommended(input(recent, MONDAY, new Set())))).toContain('hammer-curl');
  });

  it('keeps the plan built on Monday through the week', () => {
    const history = own();
    const monday = recommended(input(history, MONDAY, new Set()));
    // Built again later in the week from the same Monday inputs: the same slots.
    expect(recommended(input(history, MONDAY, new Set()))).toEqual(monday);
  });
});

describe('Replace ranked by what the slot was meant to cover this week', () => {
  const needs = new Map<BodyRegion, number>(BODY_REGIONS.map((region) => [region, 8]));
  const option = (id: string) => ({ exercise: get(id), fresh: false });

  it('puts first what covers the item’s regions by weight, with a line for each', () => {
    const item = { exercise: get('romanian-deadlift'), sets: 3 };
    const ranked = rankForSlot([option('lying-leg-curl'), option('hip-thrust'), option('deadlift')], item, needs, 20);
    expect(ranked.map((o) => o.exercise.id)).toEqual(['deadlift', 'hip-thrust', 'lying-leg-curl']);
    expect(ranked[0].fit).toEqual({ code: 'covers', region: 'hamstrings', sets: 3 });
    // A hip thrust gives the hamstrings half: a set and a half short of what the deadlift gave.
    expect(ranked[1].fit).toEqual({ code: 'short', region: 'hamstrings', sets: 1 });
    expect(ranked[2].fit).toMatchObject({ code: 'short', region: 'glutes', sets: 3 });
  });

  it('counts only the regions the week asks for', () => {
    const item = { exercise: get('romanian-deadlift'), sets: 3 };
    const noHamstrings = new Map(needs).set('hamstrings', 0).set('lowerBack', 0);
    const ranked = rankForSlot([option('lying-leg-curl'), option('hip-thrust')], item, noHamstrings, 20);
    expect(ranked.map((o) => o.exercise.id)).toEqual(['hip-thrust', 'lying-leg-curl']);
    expect(ranked[0].fit).toEqual({ code: 'covers', region: 'glutes', sets: 3 });
  });

  it('on equal coverage, what keeps the day within its usual difficulty first, then the incoming order', () => {
    const item = { exercise: get('smith-squat'), sets: 3 };
    const room = difficultyPoints(get('leg-press'));
    const ranked = rankForSlot([option('front-squat'), option('leg-press'), option('hack-squat')], item, needs, room);
    expect(ranked.map((o) => o.exercise.id)).toEqual(['leg-press', 'hack-squat', 'front-squat']);
    expect(ranked[2].fit.code).toBe('harder');
    // With room for it, the incoming order stands.
    expect(rankForSlot([option('front-squat'), option('leg-press')], item, needs, 20).map((o) => o.exercise.id)).toEqual(['front-squat', 'leg-press']);
  });

  it('reads the room as the planner does: small-muscle isolation costs none of it', () => {
    // Invented: a slot of two main lifts and three isolation exercises for small muscles, at a usual 4.
    const items = ['barbell-bench-press', 'lat-pulldown', 'lateral-raise', 'dumbbell-curl', 'crunch'].map((exerciseId) => ({ exerciseId }));
    // Replacing the curl leaves the bench and pulldown's 4 points against 5: room for 1.
    expect(pointsRoomFor({ items }, get('dumbbell-curl'), 4, exercises)).toBe(1);
    // Replacing the pulldown frees its 2.
    expect(pointsRoomFor({ items }, get('lat-pulldown'), 4, exercises)).toBe(3);
    // With no room left, a curl still fits and a light compound doesn't.
    const item = { exercise: get('dumbbell-curl'), sets: 3 };
    const ranked = rankForSlot([option('hammer-curl'), option('cable-curl')], item, needs, 0);
    expect(ranked.map((o) => o.fit.code)).toEqual(['covers', 'covers']);
    expect(rankForSlot([option('leg-extension')], { exercise: get('leg-press'), sets: 3 }, needs, 0)[0].fit.code).not.toBe('covers');
  });

  it('has its lines in all three languages', () => {
    for (const lang of ['en', 'de', 'ru'] as const) {
      const catalog = catalogs[lang] as Record<string, string>;
      for (const key of ['planner.replace.covers.other', 'planner.replace.short', 'planner.replace.harder', 'planner.replanned', 'planner.replannedShort']) expect(catalog[key]).toBeTruthy();
    }
    expect((catalogs.ru as Record<string, string>)['planner.replace.covers.few']).toBeTruthy();
  });
});

describe('work off the plan rebuilds the rest of the week', () => {
  const history = own();
  const base = input(history, MONDAY, new Set());
  const planned = planWeek(base);
  const option = planned.options[planned.recommended];
  const state = (done: DoneWorkout[], today: string, over: Partial<PlannerInput> = {}, replan = true) =>
    weekState({
      today,
      exercises,
      planned,
      workouts: [...history, ...done],
      minutesPerSet: 3,
      maxMinutes: over.maxMinutes ?? 90,
      usualPoints: 10,
      ...(replan && { replan: { ...base, ...over } }),
    });
  const regionIn = (slots: readonly Pick<PlanSlot, 'items'>[], region: BodyRegion) =>
    slots.reduce((sum, slot) => sum + slot.items.reduce((n, item) => n + item.sets * weightOf(regionsOf(get(item.exerciseId)), region), 0), 0);

  it('a week that goes as planned keeps Monday’s slots', () => {
    const [a, b, c] = option.plan;
    const s = state([doing(a, MONDAY, 'x1')], addDays(MONDAY, 1));
    expect(s.replanned).toBeUndefined();
    // The next one only puts last what's recovering; the one after is Monday's as it was.
    const sorted = (items: PlanSlot['items']) => items.map((item) => `${item.exerciseId}×${item.sets}`).sort();
    expect(sorted(s.slots[1].items)).toEqual(sorted(b.items));
    expect(s.slots[2].items).toEqual(c.items);
    expect(s.slots.some((slot) => slot.rebuilt)).toBe(false);
  });

  it('an exercise added to a slot rebuilds the slots still to do, and the targets are still met by Sunday', () => {
    const [a] = option.plan;
    const extra = doing(a, MONDAY, 'x1');
    extra.exerciseIds.push('dumbbell-curl', 'hammer-curl');
    extra.workSets['dumbbell-curl'] = 4;
    extra.workSets['hammer-curl'] = 3;
    const s = state([extra], addDays(MONDAY, 1));
    expect(s.replanned).toBe(true);
    expect(s.short).toEqual([]);
    const rest = s.slots.filter((slot) => slot.status !== 'done');
    const before = option.plan.filter((slot) => slot.letter !== a.letter);
    // The biceps work done on Monday comes off what the rest of the week plans for them.
    expect(regionIn(rest, 'biceps')).toBeLessThan(regionIn(before, 'biceps'));
    // The main lifts stay.
    for (const region of ['lats', 'quads'] as const) expect(regionIn(rest, region)).toBeGreaterThan(0);
    // Each rebuilt slot within the longest workout; one left light keeps its main lifts rather than leave them short.
    for (const slot of rest) {
      expect(slot.rebuilt).toBe(true);
      expect(slot.sets * 3).toBeLessThanOrEqual(90);
    }
  });

  it('says plainly what stays short when the rest can’t make it up', () => {
    // A workout by hand of arms only, matched to a slot it doesn't do: that slot's main work has no other day.
    const arms: DoneWorkout = { id: 'x1', date: MONDAY, exerciseIds: ['dumbbell-curl', 'cable-pushdown'], workSets: { 'dumbbell-curl': 4, 'cable-pushdown': 4 } };
    const s = state([arms], addDays(MONDAY, 1));
    expect(s.replanned).toBe(true);
    expect(s.short.length).toBeGreaterThan(0);
    const done = s.slots.find((slot) => slot.workoutId === 'x1')!;
    const lead = done.items.find((item) => item.main)!;
    expect(s.short.map((x) => x.region)).toContain(regionsOf(get(lead.exerciseId)).main[0]);
  });

  it('keeps what the user locked in a rebuilt slot', () => {
    const [a, b] = option.plan;
    const lock = { slot: b.letter, exerciseId: 'hammer-curl' };
    const extra = doing(a, MONDAY, 'x1');
    extra.exerciseIds.push('cable-curl');
    extra.workSets['cable-curl'] = 3;
    const s = weekState({
      today: addDays(MONDAY, 1),
      exercises,
      planned: planWeek({ ...base, locks: [lock] }),
      workouts: [...history, extra],
      minutesPerSet: 3,
      maxMinutes: 90,
      usualPoints: 10,
      replan: { ...base, locks: [lock] },
    });
    expect(s.replanned).toBe(true);
    expect(s.slots.find((slot) => slot.letter === b.letter)!.items.find((item) => item.exerciseId === 'hammer-curl')?.reason.code).toBe('locked');
  });

  it('a lift moved in from a missed slot is the plan’s: doing it rebuilds nothing', () => {
    // Nothing done until Saturday: two days for three slots, so the last is missed and its lifts move into the next.
    const saturday = addDays(MONDAY, 5);
    const before = state([], saturday);
    const next = before.slots.find((slot) => slot.status === 'next')!;
    expect(next.items.some((item) => item.reason.code === 'moved')).toBe(true);
    const after = state([doing(next, saturday, 'x1')], saturday);
    expect(after.replanned).toBeUndefined();
    // Something the slot didn't have, even then, is work off the plan.
    const added = doing(next, saturday, 'x1');
    added.exerciseIds.push('hammer-curl');
    added.workSets['hammer-curl'] = 3;
    expect(state([added], saturday).replanned).toBe(true);
  });

  it('never rebuilds a slot in progress, and counts its work as to come', () => {
    const [a, b, c] = option.plan;
    const extra = doing(a, MONDAY, 'x1');
    extra.exerciseIds.push('dumbbell-curl', 'hammer-curl');
    extra.workSets['dumbbell-curl'] = 4;
    extra.workSets['hammer-curl'] = 3;
    const today = addDays(MONDAY, 1);
    const s = weekState({ today, exercises, planned, workouts: [...history, extra], minutesPerSet: 3, maxMinutes: 90, usualPoints: 10, replan: base, inProgress: [b.letter] });
    expect(s.replanned).toBe(true);
    const going = s.slots.find((slot) => slot.letter === b.letter)!;
    expect(going.rebuilt).toBeUndefined();
    expect(going.items.map((item) => item.exerciseId).sort()).toEqual(b.items.map((item) => item.exerciseId).sort());
    expect(s.slots.find((slot) => slot.letter === c.letter)!.rebuilt).toBe(true);
  });

  it('settles: following the rebuilt week changes nothing more, and past days stay as done', () => {
    const [a] = option.plan;
    const extra = doing(a, MONDAY, 'x1');
    extra.exerciseIds.push('dumbbell-curl', 'hammer-curl');
    extra.workSets['dumbbell-curl'] = 4;
    extra.workSets['hammer-curl'] = 3;
    const done: DoneWorkout[] = [extra];
    let day = 1;
    let s = state(done, addDays(MONDAY, day));
    expect(s.replanned).toBe(true);
    for (;;) {
      const slot = s.slots.find((x) => x.status === 'next');
      if (!slot) break;
      const shown = s.slots.filter((x) => x.status !== 'done' && x !== slot).map((x) => ({ letter: x.letter, status: x.status, items: x.items }));
      day += 2;
      done.push(doing(slot, addDays(MONDAY, day), `x${day}`));
      const later = state(done, addDays(MONDAY, day));
      // What's done stays done, with the workout it was.
      for (const w of done) expect(later.slots.some((x) => x.workoutId === w.id && x.status === 'done')).toBe(true);
      // The slots still to do are what the rebuild showed the day before.
      const still = later.slots.filter((x) => x.status !== 'done').map((x) => ({ letter: x.letter, status: x.status, items: x.items }));
      for (const x of still.filter((x) => x.status === 'open' || x.status === 'next')) {
        const was = shown.find((y) => y.letter === x.letter)!;
        expect(x.items.map((i) => `${i.exerciseId}×${i.sets}`).sort()).toEqual(was.items.map((i) => `${i.exerciseId}×${i.sets}`).sort());
      }
      s = later;
    }
    expect(s.short).toEqual([]);
  });

  it('without the planner input the slots stay as planned, as before', () => {
    const [a, b] = option.plan;
    const extra = doing(a, MONDAY, 'x1');
    extra.exerciseIds.push('dumbbell-curl');
    extra.workSets['dumbbell-curl'] = 4;
    const s = state([extra], addDays(MONDAY, 1), {}, false);
    expect(s.replanned).toBeUndefined();
    const sorted = (items: PlanSlot['items']) => items.map((item) => `${item.exerciseId}×${item.sets}`).sort();
    expect(sorted(s.slots[1].items)).toEqual(sorted(b.items));
  });
});
