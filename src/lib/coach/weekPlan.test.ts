import { describe, expect, it } from 'vitest';
import { difficultyPoints } from '../catalog/difficulty';
import { CATALOG } from '../catalog/exercises';
import { regionsOf } from '../catalog/regions';
import { stressOn } from '../catalog/joints';
import { catalogs } from '../i18n/messages';
import type { BodyRegion, Exercise } from '../types';
import { NO_GEAR } from './gym';
import { limitState, NO_LIMITS } from './limits';
import type { RotationWorkout } from './next';
import { MAX_SLOT_EXERCISES, noOptionFor, planWeek, POINTS_ROOM, slotCappedPoints, smallIsolation, type PlannedWeek, type PlannerInput, type PlanSlot } from './planner';
import { carriedRegions, chosenOption, splitShort, weekState, type DoneWorkout, type WeekPlanInput } from './weekPlan';

/** All data here is invented. */
const exercises = new Map<string, Exercise>(CATALOG.map((e) => [e.id, e]));
const get = (id: string) => exercises.get(id)!;
const PUSH = ['barbell-bench-press', 'incline-dumbbell-press', 'cable-pushdown', 'lateral-raise'];
const PULL = ['lat-pulldown', 'seated-cable-row', 'dumbbell-curl', 'face-pull'];
const LEGS = ['barbell-squat', 'leg-press', 'lying-leg-curl', 'standing-calf-raise'];
const DATES = ['2026-03-02', '2026-03-04', '2026-03-06', '2026-03-09', '2026-03-11', '2026-03-13', '2026-03-16', '2026-03-18', '2026-03-20'];
/** The week of Monday 2026-03-23. */
const MONDAY = '2026-03-23';
const day = (n: number) => `2026-03-${String(23 + n).padStart(2, '0')}`;

const before: RotationWorkout[] = DATES.map((date, i) => {
  const ids = [PUSH, PULL, LEGS][i % 3];
  return { id: `w${i}`, date, exerciseIds: ids, workSets: Object.fromEntries(ids.map((id) => [id, 3])), minutes: 50 };
});

function plannerInput(over: Partial<PlannerInput> = {}): PlannerInput {
  return {
    today: MONDAY,
    exercises,
    workouts: before,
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

const planned = (over: Partial<PlannerInput> = {}): PlannedWeek => planWeek(plannerInput(over));

const THREE = planned();
/** Two core days and one in reserve. */
const RESERVE = planned({ days: { min: 2, max: 3, more: false } });

/** A finished workout doing what `slot` planned, with its sets. */
function doing(slot: PlanSlot, date: string, id: string, stored?: string): DoneWorkout {
  const workSets = Object.fromEntries(slot.items.map((item) => [item.exerciseId, item.sets]));
  return { id, date, exerciseIds: slot.items.map((item) => item.exerciseId), workSets, ...(stored && { slot: stored }) };
}

function state(today: string, done: DoneWorkout[], over: Partial<WeekPlanInput> = {}) {
  return weekState({ today, exercises, planned: THREE, workouts: [...before, ...done], minutesPerSet: 3, maxMinutes: 90, usualPoints: 10, ...over });
}

const slotsOf = (p: PlannedWeek, n = p.recommended) => p.options[n].plan;
const statuses = (s: ReturnType<typeof weekState>) => s.slots.map((slot) => `${slot.letter}:${slot.status}`);

describe('a rare region through the week', () => {
  it('its now-and-then exercise stays in the slot it was planned in, a reserve day included', () => {
    // Invented: no calf work in the history at all, calves on Rare, other small muscles left out for room.
    const noCalves = before.map((w) => ({ ...w, exerciseIds: w.exerciseIds.filter((id) => id !== 'standing-calf-raise'), workSets: Object.fromEntries(Object.entries(w.workSets).filter(([id]) => id !== 'standing-calf-raise')) }));
    const goals = { calves: 'rare', lats: 'focus', sideDelts: 'ignore', rearDelts: 'ignore', abs: 'ignore', forearms: 'ignore' } as const;
    const seen = new Set<boolean>();
    for (const days of [{ min: 3, max: 3, more: false }, { min: 2, max: 3, more: false }]) {
      const plan = planned({ workouts: noCalves, goals, days });
      const choice = { slots: 3 };
      const slot = plan.options[chosenOption(plan, choice)].plan.find((s) => s.items.some((item) => item.reason.code === 'rare'))!;
      expect(slot).toBeDefined();
      seen.add(slot.core);
      const s = weekState({ today: MONDAY, exercises, planned: plan, choice, workouts: noCalves, minutesPerSet: 3, maxMinutes: 90, usualPoints: 10 });
      const kept = s.slots.find((x) => x.letter === slot.letter)!;
      expect(kept.items.filter((item) => item.reason.code === 'rare').map((item) => item.exerciseId)).toEqual(['standing-calf-raise']);
      expect(s.short.map((x) => x.region)).not.toContain('calves');
    }
    expect(seen).toEqual(new Set([true, false]));
  });
});

describe('last week’s carry in what stays short', () => {
  // Invented: last week left chest 3 and calves 2 short.
  const carry = new Map<BodyRegion, number>([['chest', 3], ['calves', 2]]);
  const stateFor = (maxMinutes: number) => {
    const plan = planned({ carry, maxMinutes });
    return { plan, s: weekState({ today: MONDAY, exercises, planned: plan, workouts: before, minutesPerSet: 3, maxMinutes, usualPoints: 10 }) };
  };

  it('says how much of each short region is the carry’s, which stays short before the week’s own', () => {
    const { plan, s } = stateFor(40);
    for (const entry of s.short) {
      const target = plan.targets.find((t) => t.region === entry.region)!;
      expect(entry.carry ?? 0).toBe(Math.min(entry.sets, target.carry ?? 0));
      expect(!!entry.lastWeek).toBe(entry.carry === entry.sets);
    }
    // Short of both: the week's own part and the carry are told apart.
    const calves = s.short.find((x) => x.region === 'calves')!;
    expect(calves.carry).toBe(2);
    expect(calves.sets).toBeGreaterThan(2);
    // Short only of the carry.
    expect(s.short.find((x) => x.region === 'chest')).toMatchObject({ carry: 2, sets: 2, lastWeek: true });
    // No carry, no `carry`.
    expect(s.short.filter((x) => !carry.has(x.region)).every((x) => x.carry === undefined)).toBe(true);
    expect(splitShort(s.short).lastWeek).toEqual(['chest']);
    expect(splitShort(s.short).own).toContain('calves');
    expect(splitShort(s.short).own).not.toContain('chest');
  });

  it('names a carried region only when the plan added work for its carry', () => {
    // Too little time: the targets carry it, but nothing in the plan is for it, so it's only short.
    const tight = stateFor(40);
    expect(tight.plan.targets.filter((t) => t.carry).map((t) => t.region).sort()).toEqual(['calves', 'chest']);
    expect(carriedRegions(tight.s)).toEqual([]);
    // Room for it: the regions whose carry got planned work.
    const roomy = stateFor(90);
    const regions = carriedRegions(roomy.s);
    expect(regions.length).toBeGreaterThan(0);
    for (const region of regions) expect(roomy.s.slots.some((slot) => slot.items.some((item) => item.carried === region))).toBe(true);
  });
});

describe('through the week', () => {
  it('on Monday with nothing done: every core slot open, the first next', () => {
    const s = state(MONDAY, []);
    expect(s.week).toBe(MONDAY);
    expect(statuses(s)).toEqual(['A:next', 'B:open', 'C:open']);
    expect(s.next).toBe('A');
    expect(s.daysLeft).toBe(7);
    expect(s.extra).toEqual([]);
  });

  it('a workout started from a slot is that slot, whatever it trained', () => {
    const [a, b] = slotsOf(THREE);
    const s = state(day(1), [doing(a, MONDAY, 'x1', 'B')]);
    expect(s.slots[1]).toMatchObject({ status: 'done', workoutId: 'x1', matched: 'slot' });
    expect(s.next).toBe('A');
    expect(b.letter).toBe('B');
  });

  it('a workout done by hand is matched to the open slot it has most in common with', () => {
    const [, b] = slotsOf(THREE);
    // An empty start, then mostly what B plans, in another order and with a set less each.
    const byHand = doing(b, MONDAY, 'x1');
    byHand.workSets = Object.fromEntries(Object.entries(byHand.workSets).map(([id, n]) => [id, Math.max(1, n - 1)]));
    byHand.exerciseIds.reverse();
    const s = state(day(1), [byHand]);
    expect(s.slots[1]).toMatchObject({ status: 'done', workoutId: 'x1', matched: 'closest' });
    expect(s.next).toBe('A');
    // A second like it goes to the closest slot still open, not the done one.
    const again = state(day(2), [byHand, { ...byHand, id: 'x2', date: day(1) }]);
    expect(again.slots.filter((slot) => slot.status === 'done').map((slot) => slot.workoutId).sort()).toEqual(['x1', 'x2']);
  });

  it('a workout with nothing in common with any slot is extra', () => {
    const odd: DoneWorkout = { id: 'x1', date: MONDAY, exerciseIds: ['custom-sled'], workSets: { 'custom-sled': 3 } };
    const s = state(day(1), [odd]);
    expect(s.extra).toEqual(['x1']);
    expect(s.next).toBe('A');
  });

  it('doing more than planned: workouts past the slots are extra, and nothing is next', () => {
    const [a, b, c] = slotsOf(THREE);
    const done = [doing(a, MONDAY, 'x1', 'A'), doing(b, day(1), 'x2', 'B'), doing(c, day(3), 'x3', 'C'), doing(a, day(4), 'x4')];
    const s = state(day(5), done);
    expect(statuses(s)).toEqual(['A:done', 'B:done', 'C:done']);
    expect(s.extra).toEqual(['x4']);
    expect(s.next).toBeUndefined();
  });

  it('a missed slot is no debt: the next workout takes its main lifts in place of its isolation work', () => {
    // Saturday with nothing done: two days left for three core slots.
    const s = state(day(5), []);
    expect(s.daysLeft).toBe(2);
    expect(statuses(s)).toEqual(['A:next', 'B:open', 'C:missed']);
    const next = s.slots[0];
    const moved = next.items.filter((item) => item.reason.code === 'moved');
    expect(moved.length).toBeGreaterThan(0);
    const missedMains = slotsOf(THREE)[2].items.filter((item) => item.main).map((item) => item.exerciseId);
    for (const item of moved) {
      expect(missedMains).toContain(item.exerciseId);
      expect(item.reason).toMatchObject({ code: 'moved', from: 'C' });
      expect(item.main).toBe(true);
    }
    // Within its limits, main lifts first, and no region led twice.
    expect(next.items.length).toBeLessThanOrEqual(MAX_SLOT_EXERCISES);
    expect(next.sets * 3).toBeLessThanOrEqual(90);
    expect(slotCappedPoints(next.items, exercises)).toBeLessThanOrEqual(10 + POINTS_ROOM);
    expect(next.points).toBe(next.items.reduce((sum, item) => sum + difficultyPoints(get(item.exerciseId)), 0));
    const mains = next.items.filter((item) => item.main);
    expect(next.items.slice(0, mains.length)).toEqual(mains);
    const led = mains.map((item) => regionsOf(get(item.exerciseId)).main[0]);
    expect(new Set(led).size).toBe(led.length);
    // What it gave up was isolation work only.
    const kept = new Set(next.items.map((item) => item.exerciseId));
    for (const item of slotsOf(THREE)[0].items) if (item.main) expect(kept.has(item.exerciseId)).toBe(true);
  });

  it('with the last day done, the week has nothing next and the rest is missed', () => {
    const [a] = slotsOf(THREE);
    const s = state(day(6), [doing(a, day(6), 'x1', 'A')]);
    expect(s.daysLeft).toBe(0);
    expect(s.next).toBeUndefined();
    expect(statuses(s)).toEqual(['A:done', 'B:missed', 'C:missed']);
  });

  it('a new week starts clean: last week’s workouts and slots count for nothing', () => {
    const [a, b, c] = slotsOf(THREE);
    const lastWeek = [doing(a, MONDAY, 'x1', 'A'), doing(b, day(2), 'x2', 'B'), doing(c, day(4), 'x3', 'C')];
    const s = state('2026-03-30', lastWeek);
    expect(s.week).toBe('2026-03-30');
    expect(statuses(s)).toEqual(['A:next', 'B:open', 'C:open']);
    expect(s.extra).toEqual([]);
    expect(s.short).toEqual(state(MONDAY, []).short);
  });

  it('reserve slots top up what’s short, and doing more than planned closes them early', () => {
    const choice = { slots: 3 };
    const option = chosenOption(RESERVE, choice);
    const plan = RESERVE.options[option].plan;
    const reserve = plan.find((slot) => !slot.core)!;
    expect(reserve).toBeDefined();
    const open = weekState({ today: MONDAY, exercises, planned: RESERVE, choice, workouts: before, minutesPerSet: 3, maxMinutes: 90, usualPoints: 10 });
    const fresh = open.slots.find((slot) => slot.letter === reserve.letter)!;
    expect(fresh.status).toBe('open');
    for (const item of fresh.items) expect(item.reason.code).toBe('topUp');
    // Only the core days done: the reserve still tops up what they don't train.
    const core = plan.filter((slot) => slot.core);
    const asPlanned = weekState({ today: day(3), exercises, planned: RESERVE, choice, workouts: [...before, ...core.map((slot, i) => doing(slot, day(i), `x${i}`, slot.letter))], minutesPerSet: 3, maxMinutes: 90, usualPoints: 10 });
    expect(asPlanned.next).toBe(reserve.letter);
    // Both core days done with the reserve's work in them too, and more sets of everything: nothing is left to top up.
    const big = (slot: PlanSlot, date: string, id: string): DoneWorkout => {
      const w = doing({ ...slot, items: [...slot.items, ...reserve.items] }, date, id, slot.letter);
      w.workSets = Object.fromEntries(Object.entries(w.workSets).map(([ex, n]) => [ex, n * 2]));
      return w;
    };
    const done = weekState({ today: day(3), exercises, planned: RESERVE, choice, workouts: [...before, ...core.map((slot, i) => big(slot, day(i), `x${i}`))], minutesPerSet: 3, maxMinutes: 90, usualPoints: 10 });
    expect(done.slots.find((slot) => slot.letter === reserve.letter)!.status).toBe('closed');
    expect(done.next).toBeUndefined();
    expect(done.short).toEqual([]);
  });

  it('a reserve the plan offers stays open on Monday when the user’s own days were longer than the max', () => {
    // Invented: own days of 20 sets, now 45 minutes at most (15 sets). The planner read a normal day
    // within that room; so must the week, or the reserve would close before anything is done.
    const long = before.map((w) => ({ ...w, workSets: Object.fromEntries(w.exerciseIds.map((id) => [id, 5])) }));
    const p = planned({ workouts: long, days: { min: 2, max: 3, more: false }, maxMinutes: 45 });
    expect(p.daySets).toBe(20);
    const option = p.options.find((o) => o.plan.some((slot) => !slot.core))!;
    expect(option).toBeDefined();
    const choice = { slots: option.slots, minutes: option.minutes };
    const s = weekState({ today: MONDAY, exercises, planned: p, choice, workouts: long, minutesPerSet: 3, maxMinutes: 45, usualPoints: 10 });
    for (const slot of s.slots) expect(slot.status === 'closed').toBe(false);
  });

  it('the next workout puts what worked hard yesterday last, with why', () => {
    const [a, b] = slotsOf(THREE);
    // Yesterday, started from A, with leg presses on top: the quads are still recovering today.
    const yesterday: DoneWorkout = { ...doing(a, MONDAY, 'x1', 'A') };
    yesterday.workSets = { ...yesterday.workSets, 'leg-press': 4 };
    const s = state(day(1), [yesterday]);
    expect(s.next).toBe('B');
    const next = s.slots[1];
    const recovering = next.items.filter((item) => item.reason.code === 'recovering');
    const rest = next.items.filter((item) => item.reason.code !== 'recovering');
    expect(recovering.length).toBeGreaterThan(0);
    expect(rest.length).toBeGreaterThan(0);
    expect(next.items).toEqual([...rest, ...recovering]);
    for (const item of recovering) {
      expect(item.reason).toMatchObject({ days: 1 });
      expect(regionsOf(get(item.exerciseId)).main).toContain((item.reason as { region: string }).region);
    }
    expect(recovering.map((item) => item.exerciseId)).toContain('barbell-squat');
    expect(new Set(next.items.map((item) => item.exerciseId))).toEqual(new Set(b.items.map((item) => item.exerciseId)));
  });

  it('is the same for the same inputs, whatever order the workouts come in', () => {
    const [a, b] = slotsOf(THREE);
    const done = [doing(a, MONDAY, 'x1'), doing(b, day(1), 'x2')];
    const one = state(day(2), done);
    const two = weekState({ today: day(2), exercises, planned: planned(), workouts: [...done].reverse().concat([...before].reverse()), minutesPerSet: 3, maxMinutes: 90, usualPoints: 10 });
    expect(two).toEqual(one);
  });

  it('follows the option the user picked, else the recommended one', () => {
    expect(chosenOption(RESERVE)).toBe(RESERVE.recommended);
    expect(RESERVE.options[chosenOption(RESERVE, { slots: 3 })].slots).toBe(3);
    expect(chosenOption(RESERVE, { slots: 5 })).toBe(RESERVE.recommended);
    const pinned = planned({ days: { min: 3, max: 3, more: false, pinned: 3 } });
    const shortest = pinned.options[0];
    expect(chosenOption(pinned, { minutes: shortest.minutes })).toBe(0);
  });

  it('a picked count whose length the plan no longer has keeps the closest length, or the recommended one', () => {
    const pinned = planned({ days: { min: 3, max: 3, more: false, pinned: 3 } });
    expect(pinned.options.length).toBeGreaterThan(1);
    expect(chosenOption(pinned, { slots: 3 })).toBe(pinned.recommended);
    expect(chosenOption(pinned, { slots: 3, minutes: pinned.options[0].minutes - 1 })).toBe(0);
    expect(chosenOption(pinned, { slots: 3, minutes: 1000 })).toBe(pinned.options.length - 1);
  });

  it('a missed slot’s main lift counts points as the planner does: small-muscle isolation stays for it', () => {
    // Invented: a usual difficulty of 5, so the next workout's isolation for small muscles is past it in
    // full points, but none of it counts towards the cap (`cappedPoints()`).
    const low = planned({ usualPoints: 5 });
    const s = weekState({ today: day(5), exercises, planned: low, workouts: before, minutesPerSet: 3, maxMinutes: 90, usualPoints: 5 });
    const next = s.slots[0];
    expect(next.items.some((item) => item.reason.code === 'moved')).toBe(true);
    expect(slotCappedPoints(next.items, exercises)).toBeLessThanOrEqual(5 + POINTS_ROOM);
    expect(next.points).toBeGreaterThan(5 + POINTS_ROOM);
    // Only the exercise count made room: one isolation exercise went, the rest stayed.
    const small = slotsOf(low)[0].items.filter((item) => smallIsolation(get(item.exerciseId)));
    const kept = small.filter((item) => next.items.some((i) => i.exerciseId === item.exerciseId));
    expect(next.items).toHaveLength(MAX_SLOT_EXERCISES);
    expect(kept.length).toBe(small.length - 1);
  });

  it('a missed slot’s main lift the user removed from the next slot stays out of it', () => {
    const moved = state(day(5), []).slots[0].items.filter((item) => item.reason.code === 'moved');
    expect(moved.length).toBeGreaterThan(0);
    const edits = moved.map((item) => ({ kind: 'remove' as const, slot: 'A', exerciseId: item.exerciseId }));
    const next = state(day(5), [], { choice: { edits } }).slots[0];
    for (const item of moved) expect(next.items.map((i) => i.exerciseId)).not.toContain(item.exerciseId);
  });

  it('every item has a reason the interface can say, in every language', () => {
    const s = state(day(5), []);
    for (const slot of s.slots) {
      for (const item of slot.items) {
        const code = item.reason.code;
        const key = code === 'short' || code === 'recovering' ? `planner.reason.${code}.other` : code === 'sometimes' ? 'planner.reason.sometimes' : `planner.reason.${code}`;
        for (const lang of ['en', 'de', 'ru'] as const) expect(catalogs[lang][key as keyof typeof catalogs.en]).toBeTruthy();
      }
    }
    for (const status of ['done', 'next', 'missed', 'closed']) expect(catalogs.de[`planner.slot.${status}` as keyof typeof catalogs.de]).toBeTruthy();
  });
});

describe('this week’s edits', () => {
  const base = slotsOf(THREE);
  const filler = (slot: PlanSlot) => slot.items.find((item) => !item.main)!;

  it('a removed item stays out of its slot for the week, and the slot fills around it', () => {
    const out = filler(base[0]);
    const edited = planned({ edits: [{ kind: 'remove', slot: 'A', exerciseId: out.exerciseId }] });
    const a = slotsOf(edited)[0];
    expect(a.items.map((item) => item.exerciseId)).not.toContain(out.exerciseId);
    expect(a.items.length).toBeGreaterThanOrEqual(base[0].items.length - 1);
  });

  it('a swap takes the item’s place with the same sets', () => {
    const out = filler(base[0]);
    const pick = CATALOG.find((e) => !base[0].items.some((item) => item.exerciseId === e.id) && regionsOf(e).main.includes(regionsOf(get(out.exerciseId)).main[0]) && !e.compound)!;
    const edited = planned({ edits: [{ kind: 'swap', slot: 'A', exerciseId: out.exerciseId, with: pick.id }] });
    const item = slotsOf(edited)[0].items.find((i) => i.exerciseId === pick.id)!;
    expect(item).toMatchObject({ sets: out.sets, reason: { code: 'swapped', instead: out.exerciseId } });
    expect(slotsOf(edited)[0].items.map((i) => i.exerciseId)).not.toContain(out.exerciseId);
  });

  it('an add counts like a lock; one that can’t be planned now is held with why', () => {
    const edited = planned({
      edits: [
        { kind: 'add', slot: 'B', exerciseId: 'hammer-curl' },
        { kind: 'add', slot: 'B', exerciseId: 'nothing-like-it' },
      ],
      avoid: new Set(['dips']),
    });
    const b = slotsOf(edited)[1];
    expect(b.items.find((item) => item.exerciseId === 'hammer-curl')?.reason).toEqual({ code: 'added' });
    expect(b.held).toContainEqual({ exerciseId: 'nothing-like-it', why: 'unknown' });
    const avoided = planned({ avoid: new Set(['dips']), edits: [{ kind: 'swap', slot: 'A', exerciseId: filler(base[0]).exerciseId, with: 'dips' }] });
    expect(slotsOf(avoided)[0].held).toContainEqual({ exerciseId: 'dips', why: 'avoided' });
  });

  it('a lock removed for the week stays out that week only', () => {
    const lock = { slot: 'C', exerciseId: 'hammer-curl' };
    const locked = slotsOf(planned({ locks: [lock] }))[2];
    expect(locked.items.find((item) => item.exerciseId === 'hammer-curl')?.reason).toEqual({ code: 'locked' });
    const removed = slotsOf(planned({ locks: [lock], edits: [{ kind: 'remove', ...lock }] }))[2];
    expect(removed.items.map((item) => item.exerciseId)).not.toContain('hammer-curl');
    expect(removed.held).toEqual([]);
  });
});

describe('a reserve once the core days are done', () => {
  const input = plannerInput({ days: { min: 2, max: 3, more: false } });
  const choice = { slots: 3 };
  const plan = RESERVE.options[chosenOption(RESERVE, choice)].plan;
  const reserve = plan.find((slot) => !slot.core)!;
  const core = plan.filter((slot) => slot.core);
  const mainIn = (id: string, regions: string[]) => regionsOf(get(id)).main.some((region) => regions.includes(region));
  /** A core day done from its slot, without what `skip` trains and with `times` the sets of the rest. */
  const did = (slot: PlanSlot, i: number, skip: string[], times: (id: string) => number = () => 1): DoneWorkout => {
    const items = slot.items.filter((item) => !mainIn(item.exerciseId, skip));
    return { id: `r${i}`, date: day(i * 2), exerciseIds: items.map((item) => item.exerciseId), workSets: Object.fromEntries(items.map((item) => [item.exerciseId, item.sets * times(item.exerciseId)])), slot: slot.letter };
  };
  const sunday = (workouts: DoneWorkout[], replan = true) =>
    weekState({ today: day(6), exercises, planned: RESERVE, choice, workouts: [...before, ...workouts], minutesPerSet: 3, maxMinutes: 90, usualPoints: 10, ...(replan && { replan: input }) });

  it('stays open for what’s still short, keeps what it still has use for and is filled for the rest', () => {
    expect(reserve).toBeDefined();
    // Invented: the core days done without their triceps and abs work, the rest of it twice over, so
    // only a little of the reserve's own work is still short.
    const short = ['chest', 'lowerBack', 'calves', 'triceps', 'abs'];
    const done = core.map((slot, i) => did(slot, i, ['triceps', 'abs'], (id) => (mainIn(id, short) ? 1 : 2)));
    // As before, without the refill: too little left to be worth the trip, closed while the week is short.
    const old = sunday(done, false);
    expect(old.slots.find((slot) => slot.letter === reserve.letter)!.status).toBe('closed');
    expect(old.short.map((s) => s.region)).toEqual(expect.arrayContaining(['triceps', 'abs']));

    const s = sunday(done);
    const slot = s.slots.find((x) => x.letter === reserve.letter)!;
    expect(slot.status).toBe('next');
    expect(s.next).toBe(reserve.letter);
    expect(slot.refilled).toBe(true);
    const ids = slot.items.map((item) => item.exerciseId);
    // Monday's reserve items still of use stay.
    for (const item of old.slots.find((x) => x.letter === reserve.letter)!.items) expect(ids).toContain(item.exerciseId);
    expect(ids.some((id) => regionsOf(get(id)).main.includes('triceps'))).toBe(true);
    expect(ids.some((id) => regionsOf(get(id)).main.includes('abs'))).toBe(true);
    expect(slot.items.length).toBeLessThanOrEqual(MAX_SLOT_EXERCISES);
    expect(slot.minutes).toBeLessThanOrEqual(90);
    expect(s.short.map((x) => x.region)).not.toContain('triceps');
    expect(s.short.map((x) => x.region)).not.toContain('abs');
  });

  it('doesn’t keep a Sometimes exercise that is resting', () => {
    const short = ['chest', 'lowerBack', 'calves', 'triceps', 'abs'];
    const done = core.map((slot, i) => did(slot, i, ['triceps', 'abs'], (id) => (mainIn(id, short) ? 1 : 2)));
    const kept = sunday(done).slots.find((x) => x.letter === reserve.letter)!.items.find((item) => mainIn(item.exerciseId, ['triceps']))!;
    expect(kept).toBeDefined();
    // Invented: marked Sometimes mid-week, not due.
    const sometimes = { marked: new Set([kept.exerciseId]), due: [], lastDone: new Map([[kept.exerciseId, day(-3)]]) };
    const s = weekState({ today: day(6), exercises, planned: RESERVE, choice, workouts: [...before, ...done], minutesPerSet: 3, maxMinutes: 90, usualPoints: 10, replan: { ...input, sometimes } });
    const slot = s.slots.find((x) => x.letter === reserve.letter)!;
    expect(slot.items.map((item) => item.exerciseId)).not.toContain(kept.exerciseId);
  });

  it('closes, not needed, when nothing is short', () => {
    // The core days with the reserve's work in them too, twice over.
    const done = core.map((slot, i) => did({ ...slot, items: [...slot.items, ...reserve.items] }, i, [], () => 2));
    const s = sunday(done);
    const slot = s.slots.find((x) => x.letter === reserve.letter)!;
    expect(slot.status).toBe('closed');
    expect(slot.refilled).toBeUndefined();
    expect(s.short).toEqual([]);
  });

  /** Every core day done with all of Monday's work, the reserve's too, twice over, but none for `region`; then `extra`. */
  const allBut = (region: string, extra: DoneWorkout[] = []) => [
    ...core.map((slot, i) => did({ ...slot, items: [...slot.items, ...reserve.items] }, i, [region], () => 2)),
    ...extra,
  ];

  it('stays open, with Start, for a refill as small as one exercise', () => {
    // Invented: all but calves done twice over, then calf raises for all but 2 of the calves' sets.
    const calves = (sets: number): DoneWorkout => ({ id: 'calf', date: day(5), exerciseIds: ['standing-calf-raise'], workSets: { 'standing-calf-raise': sets } });
    const first = sunday(allBut('calves'), false);
    const left = first.short.find((x) => x.region === 'calves')!.sets;
    const s = sunday(allBut('calves', [calves(left - 2)]));
    expect(s.short).toEqual([]);
    const slot = s.slots.find((x) => x.letter === reserve.letter)!;
    expect(slot.status).toBe('next');
    expect(slot.refilled).toBe(true);
    expect(slot.items).toHaveLength(1);
    expect(slot.items[0].sets).toBe(2);
    expect(regionsOf(get(slot.items[0].exerciseId)).main).toContain('calves');
    expect(slot.closedWhy).toBeUndefined();
  });

  it('closes with why, never “not needed”, when the week is short but nothing fits', () => {
    // Invented: no calf work all week, and every calf exercise avoided since.
    const calf = [...exercises.values()].filter((e) => regionsOf(e).main.includes('calves')).map((e) => e.id);
    const done = allBut('calves');
    const s = weekState({ today: day(6), exercises, planned: RESERVE, choice, workouts: [...before, ...done], minutesPerSet: 3, maxMinutes: 90, usualPoints: 10, replan: { ...input, avoid: new Set(calf) } });
    const slot = s.slots.find((x) => x.letter === reserve.letter)!;
    expect(slot.status).toBe('closed');
    expect(slot.closedWhy).toBe('nothingFits');
    expect(s.short.map((x) => x.region)).toContain('calves');
    // With nothing short it's simply not needed.
    const met = sunday(core.map((slot, i) => did({ ...slot, items: [...slot.items, ...reserve.items] }, i, [], () => 2)));
    expect(met.slots.find((x) => x.letter === reserve.letter)!.closedWhy).toBeUndefined();
  });

  it('says it waits for the core days when its top-up is too small for now', () => {
    const done = [did(core[0], 0, ['triceps', 'abs'], () => 2)];
    const s = weekState({ today: day(2), exercises, planned: RESERVE, choice, workouts: [...before, ...done], minutesPerSet: 3, maxMinutes: 90, usualPoints: 10, replan: input });
    const slot = s.slots.find((x) => x.letter === reserve.letter)!;
    expect(s.short.length).toBeGreaterThan(0);
    expect(slot.status).toBe('closed');
    expect(slot.closedWhy).toBe('later');
  });

  it('only tops up, as planned on Monday, while a core day is still to do', () => {
    const done = [did(core[0], 0, ['triceps', 'abs'])];
    const s = weekState({ today: day(2), exercises, planned: RESERVE, choice, workouts: [...before, ...done], minutesPerSet: 3, maxMinutes: 90, usualPoints: 10, replan: input });
    const plain = weekState({ today: day(2), exercises, planned: RESERVE, choice, workouts: [...before, ...done], minutesPerSet: 3, maxMinutes: 90, usualPoints: 10 });
    const slot = s.slots.find((x) => x.letter === reserve.letter)!;
    expect(slot.refilled).toBeUndefined();
    expect(slot).toEqual(plain.slots.find((x) => x.letter === reserve.letter));
    const monday = new Set(reserve.items.map((item) => item.exerciseId));
    for (const item of slot.items) expect(monday.has(item.exerciseId)).toBe(true);
  });
});

describe('a refilled reserve under a shoulder pause, short of triceps', () => {
  // Invented, in the shape of a real week: two core days done without triceps work, a reserve whose
  // kind doesn't train triceps (a back day), Sunday, the shoulder spared.
  const A = ['neutral-grip-dumbbell-press', 'lat-pulldown', 'seated-cable-row', 'cable-pushdown', 'dumbbell-curl', 'crunch'];
  const B = ['leg-press', 'lying-leg-curl', 'standing-calf-raise', 'back-extension', 'face-pull', 'crunch'];
  const history: RotationWorkout[] = ['2026-03-02', '2026-03-04', '2026-03-09', '2026-03-11', '2026-03-16', '2026-03-18'].map((date, i) => {
    const ids = [A, B][i % 2];
    return { id: `h${i}`, date, exerciseIds: ids, workSets: Object.fromEntries(ids.map((id) => [id, 3])), minutes: 50 };
  });
  const work = history.flatMap((w) => Object.keys(w.workSets).map((exerciseId) => ({ exerciseId, workoutId: w.id, date: w.date, kind: 'work' as const, weightKg: 20, reps: 10 })));
  const limits = limitState([{ id: 'l', joint: 'shoulder', level: 'pause', from: '2026-03-17' }], exercises, MONDAY, work as never);
  const input = plannerInput({ workouts: history, limits, days: { min: 2, max: 3, more: false }, minutesPerSet: 4.5 });
  const item = (exerciseId: string, sets: number, main = false) => ({ exerciseId, sets, setSource: 'usual' as const, main, reason: { code: 'topUp' as const, region: regionsOf(get(exerciseId)).main[0] } });
  const slot = (letter: string, kind: PlanSlot['kind'], core: boolean, items: ReturnType<typeof item>[]): PlanSlot => ({ letter, kind, core, items, sets: items.reduce((n, i) => n + i.sets, 0), minutes: 0, points: 0, held: [] });
  const plan = [
    slot('A', 'full', true, [item('lat-pulldown', 3, true), item('leg-press', 3, true), item('dumbbell-curl', 3)]),
    slot('B', 'full', true, [item('seated-cable-row', 3, true), item('lying-leg-curl', 3), item('face-pull', 3)]),
    slot('C', 'pull', false, [item('seated-cable-row', 3, true), item('back-extension', 3), item('standing-calf-raise', 3), item('crunch', 4)]),
  ];
  const base = planWeek(input);
  const week: PlannedWeek = { ...base, options: [{ ...base.options[0], slots: 3, plan }], recommended: 0 };
  const done: DoneWorkout[] = plan.slice(0, 2).map((s, i) => ({ id: `d${i}`, date: day(1 + i * 2), exerciseIds: s.items.map((x) => x.exerciseId), workSets: Object.fromEntries(s.items.map((x) => [x.exerciseId, x.sets])), slot: s.letter }));
  const sunday = (replan: PlannerInput) => weekState({ today: day(6), exercises, planned: week, workouts: [...history, ...done], minutesPerSet: 4.5, maxMinutes: 90, usualPoints: 10, replan });
  const triceps = (id: string) => regionsOf(get(id)).main.includes('triceps');

  it('pushdowns are allowed under the pause: low on the shoulder', () => {
    const allowed = CATALOG.filter((e) => regionsOf(e).main.includes('triceps') && !limits.paused.has(e.id) && !limits.unoffered.has(e.id)).map((e) => e.id);
    expect(allowed).toEqual(expect.arrayContaining(['cable-pushdown', 'rope-pushdown', 'skull-crusher']));
    for (const id of allowed) expect(stressOn(get(id), 'shoulder') === 'low' || work.some((w) => w.exerciseId === id)).toBe(true);
  });

  it('the refill takes triceps work, whatever the reserve’s kind: small muscles join the week’s last chance', () => {
    const s = sunday(input);
    const c = s.slots.find((x) => x.letter === 'C')!;
    expect(c.refilled).toBe(true);
    const added = c.items.filter((i) => triceps(i.exerciseId));
    expect(added.length).toBeGreaterThan(0);
    for (const i of added) expect(limits.paused.has(i.exerciseId) || limits.unoffered.has(i.exerciseId)).toBe(false);
    expect(s.short.map((x) => x.region)).not.toContain('triceps');
  });

  it('says so when nothing for triceps can be planned', () => {
    const out = CATALOG.filter((e) => regionsOf(e).main.includes('triceps')).map((e) => e.id);
    const s = sunday({ ...input, avoid: new Set(out) });
    const row = s.short.find((x) => x.region === 'triceps')!;
    expect(row).toBeDefined();
    expect(row.none).toBe(true);
    expect(noOptionFor({ ...input, avoid: new Set(out) })).toContain('triceps');
    expect(s.short.filter((x) => x.region !== 'triceps').every((x) => !x.none)).toBe(true);
  });
});
