import { describe, expect, it } from 'vitest';
import { DEFAULT_PLAN } from '../settings.svelte';
import type { PlanSettings } from '../types';
import type { PlannedWeek, PlanOption, PlanSlot } from './planner';
import { canStart, coverBars, fitLevers, optionNeeds, isEmptyWeek, isLocked, nextSlot, slotCount, slotSets, toggleLock, upNextSlot } from './planView';
import type { SlotState, WeekState } from './weekPlan';

// Invented options and plans: only the fields these functions read matter.
const slot = (letter: string, items: PlanSlot['items'] = []): PlanSlot => ({ letter, kind: 'full', core: true, items, sets: 0, minutes: 0, points: 0, held: [] });
const item = (exerciseId: string): PlanSlot['items'][number] => ({ exerciseId, sets: 3, setSource: 'derived', main: false, reason: { code: 'locked' } });

const option = (over: Partial<PlanOption> = {}): PlanOption => ({
  slots: 3,
  minutes: 60,
  minutesNeeded: 60,
  plan: [slot('A', [item('x')])],
  cover: [],
  short: [],
  label: [],
  ...over,
});

const week = (options: PlanOption[]): PlannedWeek => ({ targets: [], daySets: 15, paused: [], pinned: false, options, recommended: 0 });

describe('coverBars', () => {
  it('shows short regions first, met ones after, and paused ones last as a pause, never short', () => {
    const bars = coverBars(
      option({
        cover: [
          { region: 'chest', need: 10, planned: 10, slots: 2 },
          { region: 'lats', need: 10, planned: 6, slots: 1 },
          { region: 'biceps', need: 0, planned: 2, slots: 0 },
          { region: 'quads', need: 8, planned: 0, slots: 0 },
        ],
        short: [{ region: 'lats', sets: 4 }],
      }),
      ['quads'],
    );
    expect(bars.map((b) => [b.region, b.state])).toEqual([
      ['lats', 'short'],
      ['chest', 'met'],
      ['quads', 'paused'],
    ]);
    expect(bars[0]).toMatchObject({ short: 4, fill: 0.6 });
    expect(bars[1].fill).toBe(1);
  });

  it('reads under a set short as met', () => {
    const [bar] = coverBars(option({ cover: [{ region: 'chest', need: 10, planned: 9.5, slots: 2 }], short: [{ region: 'chest', sets: 0.5 }] }), []);
    expect(bar).toMatchObject({ state: 'met', short: 0 });
  });
});

describe('isEmptyWeek', () => {
  it('is empty when no option has an exercise', () => {
    expect(isEmptyWeek(week([option({ plan: [slot('A'), slot('B')] })]))).toBe(true);
    expect(isEmptyWeek(week([]))).toBe(true);
    expect(isEmptyWeek(week([option()]))).toBe(false);
  });
});

describe('optionNeeds', () => {
  it('shows the lever’s length only for an option that is short and that a longer max helps', () => {
    // Covers everything: nothing shown, whatever the free fill would take.
    expect(optionNeeds(option({ minutes: 60, minutesNeeded: 85 }))).toBeUndefined();
    const short = [{ region: 'calves' as const, sets: 2 }];
    expect(optionNeeds(option({ minutes: 60, minutesNeeded: 85, short, longer: 75 }))).toBe(75);
    expect(optionNeeds(option({ minutes: 60, minutesNeeded: 85, short, longer: 105, longerShort: ['calves'] }))).toBe(105);
    // Short, but no longer max helps.
    expect(optionNeeds(option({ minutes: 60, minutesNeeded: 85, short }))).toBeUndefined();
  });
});

describe('fitLevers', () => {
  const plan = (over: Partial<PlanSettings> = {}): PlanSettings => ({ ...structuredClone(DEFAULT_PLAN), ...over });

  it('raises the range’s high, or the pinned count, and keeps everything else', () => {
    const range = fitLevers({ needs: { slots: 4, minutes: 90 }, moreDays: 4, longer: 90, trim: ['chest'] }, plan({ days: { min: 2, max: 3, more: false }, maxMinutes: 60 }), 2);
    expect(range.moreDays).toEqual({ days: 4, patch: { days: { min: 2, max: 4, more: false } } });
    expect(range.longer).toEqual({ minutes: 90, short: [], patch: { maxMinutes: 90 } });
    expect(fitLevers({ needs: { slots: 3, minutes: 90 }, longer: 90, longerShort: ['calves'], trim: ['calves'] }, plan({ maxMinutes: 60 }), 3).longer?.short).toEqual(['calves']);
    expect(range.trim).toEqual(['chest']);
    const pinned = fitLevers({ needs: { slots: 4, minutes: 90 }, moreDays: 4, trim: [] }, plan({ pinned: 3 }), 3);
    expect(pinned.moreDays?.patch).toEqual({ pinned: 4 });
    expect(pinned.longer).toBeUndefined();
  });

  it('turns days from history into a range starting at the usual week', () => {
    const levers = fitLevers({ needs: { slots: 4, minutes: 60 }, moreDays: 4, trim: [] }, plan({ days: { min: 0, max: 0, more: true } }), 3);
    expect(levers.moreDays?.patch).toEqual({ days: { min: 3, max: 4, more: true } });
  });

  it('offers only trimming when nothing else helps, and never past 6 days', () => {
    const levers = fitLevers({ needs: { slots: 6, minutes: 150 }, moreDays: 7, longer: 60, trim: ['lats'] }, plan({ maxMinutes: 75 }), 3);
    expect(levers.moreDays).toBeUndefined();
    expect(levers.longer).toBeUndefined();
    expect(levers.trim).toEqual(['lats']);
  });
});

describe('slotSets', () => {
  const warm = { kind: 'warmup' as const, weightKg: 20, reps: 10 };
  const work = (weightKg: number) => ({ kind: 'work' as const, weightKg, reps: 8 });

  it('keeps warm-ups and resizes the work sets to the plan’s count', () => {
    expect(slotSets([warm, work(50), work(52)], 4)).toEqual([warm, work(50), work(52), work(52), work(52)]);
    expect(slotSets([warm, work(50), work(52), work(54)], 2)).toEqual([warm, work(50), work(52)]);
  });

  it('marks the last sets a set more and drops an old mark', () => {
    const sets = slotSets([{ ...work(50), extra: true }, work(52)], 3, 1);
    expect(sets.map((s) => s.extra ?? false)).toEqual([false, false, true]);
  });

  it('starts something new with empty sets', () => {
    expect(slotSets([], 3)).toEqual([0, 1, 2].map(() => ({ kind: 'work', weightKg: 0, reps: 0 })));
  });
});

describe('locks and slots', () => {
  it('toggles a lock in one slot only', () => {
    const locks = toggleLock([], 'A', 'x');
    expect(isLocked(locks, 'A', 'x')).toBe(true);
    expect(isLocked(locks, 'B', 'x')).toBe(false);
    expect(toggleLock(toggleLock(locks, 'B', 'x'), 'A', 'x')).toEqual([{ slot: 'B', exerciseId: 'x' }]);
  });

  it('finds the next slot, and only next or open slots start', () => {
    const state = (statuses: SlotState['status'][], next?: string): WeekState => ({
      week: '2026-03-02',
      option: 0,
      slots: statuses.map((status, i) => ({ ...slot(String.fromCharCode(65 + i)), status })),
      next,
      extra: [],
      daysLeft: 3,
      short: [],
    });
    const s = state(['done', 'next', 'open', 'closed'], 'B');
    expect(nextSlot(s)?.letter).toBe('B');
    expect(nextSlot(state(['done'], undefined))).toBeUndefined();
    expect(s.slots.map(canStart)).toEqual([false, true, true, false]);
  });

  it('offers the next slot, or the first other one with something to do when the next is empty', () => {
    const state = (slots: SlotState[], next?: string): WeekState => ({ week: '2026-03-02', option: 0, slots, next, extra: [], daysLeft: 3, short: [] });
    const full = (letter: string, status: SlotState['status']): SlotState => ({ ...slot(letter, [item('x')]), status });
    expect(upNextSlot(state([full('A', 'done'), full('B', 'next'), full('C', 'open')], 'B'))?.letter).toBe('B');
    expect(upNextSlot(state([full('A', 'done'), { ...slot('B'), status: 'next' }, full('C', 'closed'), full('D', 'open')], 'B'))?.letter).toBe('D');
    expect(upNextSlot(state([full('A', 'done'), full('B', 'missed')]))).toBeUndefined();
  });
});

describe('slotCount', () => {
  it('keeps the plan’s count and set more when the coach doesn’t ease off', () => {
    expect(slotCount({ sets: 4, extraSets: 1 }, 3, false, true)).toEqual({ count: 4, extra: 1 });
  });

  it('holds to the coach’s fewer sets after a break or on pain, with no set more', () => {
    expect(slotCount({ sets: 4, extraSets: 1 }, 2, true, false)).toEqual({ count: 2, extra: 0 });
    expect(slotCount({ sets: 3 }, 2, true, false)).toEqual({ count: 2, extra: 0 });
    // Easing off never adds sets the plan didn't have.
    expect(slotCount({ sets: 2 }, 4, true, false)).toEqual({ count: 2, extra: 0 });
  });

  it('drops the set more where the coach wouldn’t add one today', () => {
    expect(slotCount({ sets: 4, extraSets: 1 }, 3, false, false)).toEqual({ count: 3, extra: 0 });
  });

  it('goes by the plan with no suggestion', () => {
    expect(slotCount({ sets: 3 }, undefined, false, false)).toEqual({ count: 3, extra: 0 });
  });
});
