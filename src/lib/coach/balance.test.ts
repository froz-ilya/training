import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog/exercises';
import type { BodyRegion, Exercise } from '../types';
import { bodyLoad, hasEnoughHistory, keptTrainingUntil, regionRange, regionStatus, type BodyLoad } from './balance';

const TODAY = '2026-03-29';
/** A date that many whole weeks back from today, up to 4. */
const weeksAgo = (weeks: number) => `2026-03-${String(29 - weeks * 7).padStart(2, '0')}`;

const exercises = new Map<string, Exercise>(CATALOG.map((e) => [e.id, e]));
const sets = (exerciseId: string, count: number, date: string) => Array.from({ length: count }, () => ({ exerciseId, date }));

const perWeek = (load: BodyLoad, region: BodyRegion) => load.regions.find((r) => r.region === region)!.perWeek;
const shares = (load: BodyLoad, region: BodyRegion) => load.regions.find((r) => r.region === region)!.shares;
const others = (load: BodyLoad, region: BodyRegion) => load.regions.find((r) => r.region === region)!.others.map((e) => e.id);

describe('keptTrainingUntil', () => {
  const bench = exercises.get('barbell-bench-press')!;
  const from = weeksAgo(4);
  const weekly = (exerciseId: string, count: number) => [3, 2, 1, 0].flatMap((weeks) => sets(exerciseId, count, weeksAgo(weeks)));

  it('finds the last day a similar exercise worked the same muscle', () => {
    expect(keptTrainingUntil(bench, weekly('pec-deck', 3), from, TODAY, exercises)).toBe(TODAY);
  });

  it('ignores the exercise itself', () => {
    expect(keptTrainingUntil(bench, weekly('barbell-bench-press', 3), from, TODAY, exercises)).toBeUndefined();
  });

  it('ignores exercises for other muscles', () => {
    expect(keptTrainingUntil(bench, weekly('lat-pulldown', 6), from, TODAY, exercises)).toBeUndefined();
  });

  it('needs enough work to hold the muscle, not one stray set', () => {
    expect(keptTrainingUntil(bench, sets('pec-deck', 3, weeksAgo(0)), from, TODAY, exercises)).toBeUndefined();
  });

  it('counts a helper for half a set', () => {
    const helper = bench;
    const triceps = { ...helper, id: 'custom-push', muscle: 'triceps' as const, helpers: undefined };
    expect(keptTrainingUntil(triceps, weekly('barbell-bench-press', 3), from, TODAY, exercises)).toBe(undefined);
    expect(keptTrainingUntil(triceps, weekly('barbell-bench-press', 4), from, TODAY, exercises)).toBe(TODAY);
  });

  it('counts a region that only steadies the lift for a quarter of a set', () => {
    // A lower-back exercise holds with a set a week; a bent-over row gives it a quarter of each set.
    const extension = exercises.get('back-extension')!;
    expect(keptTrainingUntil(extension, weekly('barbell-row', 3), from, TODAY, exercises)).toBe(undefined);
    expect(keptTrainingUntil(extension, weekly('barbell-row', 4), from, TODAY, exercises)).toBe(TODAY);
  });

  it('leaves out work before the break began and after today', () => {
    const work = [...sets('pec-deck', 40, from), ...sets('pec-deck', 40, '2026-04-01')];
    expect(keptTrainingUntil(bench, work, from, TODAY, exercises)).toBeUndefined();
  });

  it('has nothing to say for an exercise with no regions', () => {
    const cardio = { ...bench, id: 'custom-run', muscle: 'cardio' as const };
    expect(keptTrainingUntil(cardio, weekly('pec-deck', 6), from, TODAY, exercises)).toBeUndefined();
  });
});

describe('other exercises for a region', () => {
  const date = weeksAgo(0);

  it('offers what is mainly for the region, leaving out helpers', () => {
    const load = bodyLoad([], [], exercises, TODAY);
    expect(others(load, 'chest')).toContain('pec-deck');
    expect(others(load, 'chest')).not.toContain('close-grip-bench-press');
  });

  it('leaves out what the region already gets, and only that', () => {
    const load = bodyLoad(sets('pec-deck', 3, date), [date], exercises, TODAY);
    expect(others(load, 'chest')).not.toContain('pec-deck');
    expect(others(load, 'chest')).toContain('barbell-bench-press');
  });

  it('starts with one of each equipment, so a short list shows the variety', () => {
    const load = bodyLoad([], [], exercises, TODAY);
    const lats = load.regions.find((r) => r.region === 'lats')!.others;
    const kinds = new Set(lats.map((e) => e.equipment));
    expect(new Set(lats.slice(0, kinds.size).map((e) => e.equipment))).toEqual(kinds);
  });

  it('puts the most direct exercise of each equipment first', () => {
    const glutes = others(bodyLoad([], [], exercises, TODAY), 'glutes');
    expect(glutes[0]).toBe('hip-thrust');
    expect(glutes.indexOf('hip-thrust')).toBeLessThan(glutes.indexOf('deadlift'));
  });

  it('includes a user’s own exercise', () => {
    const own = { ...exercises.get('pec-deck')!, id: 'custom-chest' };
    const load = bodyLoad([], [], new Map([...exercises, [own.id, own]]), TODAY);
    expect(others(load, 'chest')).toContain('custom-chest');
  });
});

describe('bodyLoad', () => {
  it('counts a set in full for the main region and as half for a helper', () => {
    const date = weeksAgo(0);
    const load = bodyLoad(sets('barbell-bench-press', 8, date), [date], exercises, TODAY);
    expect(perWeek(load, 'chest')).toBe(8);
    expect(perWeek(load, 'triceps')).toBe(4);
    expect(perWeek(load, 'frontDelts')).toBe(4);
    expect(perWeek(load, 'lats')).toBe(0);
  });

  it('averages over the weeks with workouts, so a week off doesn’t lower it', () => {
    const first = weeksAgo(0);
    const second = weeksAgo(2);
    const load = bodyLoad([...sets('pec-deck', 10, first), ...sets('pec-deck', 6, second)], [first, second], exercises, TODAY);
    expect(load.weeks).toBe(2);
    expect(perWeek(load, 'chest')).toBe(8);
  });

  it('counts a week whose workout trained something else', () => {
    const first = weeksAgo(0);
    const second = weeksAgo(1);
    const load = bodyLoad(sets('pec-deck', 10, first), [first, second], exercises, TODAY);
    expect(perWeek(load, 'chest')).toBe(5);
  });

  it('leaves out anything older than four weeks, and anything dated ahead', () => {
    const recent = weeksAgo(3);
    const old = weeksAgo(4);
    const load = bodyLoad(
      [...sets('pec-deck', 8, recent), ...sets('pec-deck', 20, old), ...sets('pec-deck', 20, '2026-04-02')],
      [recent, old, '2026-04-02'],
      exercises,
      TODAY,
    );
    expect(load.weeks).toBe(1);
    expect(perWeek(load, 'chest')).toBe(8);
  });

  it('skips exercises that no longer exist, and cardio', () => {
    const date = weeksAgo(0);
    const load = bodyLoad([...sets('gone', 5, date), ...sets('treadmill', 5, date)], [date], exercises, TODAY);
    expect(load.regions.every((r) => r.perWeek === 0)).toBe(true);
  });

  it('rounds to a whole number of sets', () => {
    const date = weeksAgo(0);
    const load = bodyLoad(sets('barbell-bench-press', 7, date), [date], exercises, TODAY);
    expect(perWeek(load, 'triceps')).toBe(4);
  });

  it('is empty with no workouts', () => {
    const load = bodyLoad([], [], exercises, TODAY);
    expect(load.weeks).toBe(0);
    expect(load.regions.every((r) => r.perWeek === 0 && !r.shares.length)).toBe(true);
  });

  it('lists what a region’s sets came from, biggest part first', () => {
    const date = weeksAgo(0);
    const work = [...sets('barbell-bench-press', 6, date), ...sets('cable-pushdown', 4, date)];
    const list = shares(bodyLoad(work, [date], exercises, TODAY), 'triceps');
    expect(list.map((s) => [s.exercise.id, s.sets, s.weight])).toEqual([
      ['cable-pushdown', 4, 1],
      ['barbell-bench-press', 6, 0.5],
    ]);
  });

  it('counts each region at the exercise’s weight for it', () => {
    const date = weeksAgo(0);
    const load = bodyLoad(sets('barbell-row', 8, date), [date], exercises, TODAY);
    expect(perWeek(load, 'lats')).toBe(8);
    expect(perWeek(load, 'upperBack')).toBe(8);
    expect(perWeek(load, 'biceps')).toBe(4);
    expect(perWeek(load, 'rearDelts')).toBe(4);
    expect(perWeek(load, 'lowerBack')).toBe(2);
    expect(shares(load, 'lowerBack').map((s) => s.weight)).toEqual([0.25]);
  });

  it('counts a barbell squat for the lower back at a quarter, and a leg press not at all', () => {
    const date = weeksAgo(0);
    const load = bodyLoad([...sets('barbell-squat', 8, date), ...sets('leg-press', 8, date)], [date], exercises, TODAY);
    expect(perWeek(load, 'lowerBack')).toBe(2);
    expect(perWeek(load, 'quads')).toBe(16);
  });

  it('ranks a region’s parts by weighted sets', () => {
    const date = weeksAgo(0);
    const work = [...sets('back-extension', 2, date), ...sets('barbell-row', 6, date)];
    expect(shares(bodyLoad(work, [date], exercises, TODAY), 'lowerBack').map((s) => s.exercise.id)).toEqual(['back-extension', 'barbell-row']);
  });
});

describe('hasEnoughHistory', () => {
  it('needs workouts in two of the recent weeks', () => {
    expect(hasEnoughHistory({ weeks: 1, regions: [] })).toBe(false);
    expect(hasEnoughHistory({ weeks: 2, regions: [] })).toBe(true);
  });
});

describe('regionStatus', () => {
  const { low, high } = regionRange('chest');

  it('reads the ends of the range as normal', () => {
    expect(regionStatus({ region: 'chest', perWeek: low })).toBe('normal');
    expect(regionStatus({ region: 'chest', perWeek: high })).toBe('normal');
  });

  it('reads a rare region as rare whatever its sets: never less', () => {
    expect(regionStatus({ region: 'calves', perWeek: 0 }, 'rare')).toBe('rare');
    expect(regionStatus({ region: 'calves', perWeek: 40 }, 'rare')).toBe('rare');
    expect(regionStatus({ region: 'calves', perWeek: 0, paused: true }, 'rare')).toBe('paused');
  });

  it('reads anything outside the range as less or more', () => {
    expect(regionStatus({ region: 'chest', perWeek: low - 1 })).toBe('less');
    expect(regionStatus({ region: 'chest', perWeek: high + 1 })).toBe('more');
    expect(regionStatus({ region: 'chest', perWeek: 0 })).toBe('less');
  });

  it('takes extra work on a focus region as normal', () => {
    expect(regionStatus({ region: 'chest', perWeek: high + 1 }, 'focus')).toBe('normal');
  });

  it('asks more of a focus region', () => {
    expect(regionStatus({ region: 'chest', perWeek: low }, 'focus')).toBe('less');
  });

  it('asks less of a region being maintained', () => {
    expect(regionStatus({ region: 'chest', perWeek: low - 1 }, 'maintain')).toBe('normal');
    expect(regionRange('chest', 'maintain').low).toBeGreaterThan(0);
    expect(regionRange('chest', 'maintain').high).toBeLessThan(high);
  });

  it('takes an ignored region out of the picture', () => {
    expect(regionStatus({ region: 'chest', perWeek: 0 }, 'ignore')).toBe('ignored');
  });

  it('never gives a range that can’t be met', () => {
    for (const region of ['forearms', 'lowerBack', 'frontDelts'] as const) {
      for (const goal of [undefined, 'focus', 'maintain'] as const) {
        const range = regionRange(region, goal);
        expect(range.low).toBeGreaterThan(0);
        expect(range.high).toBeGreaterThan(range.low);
      }
    }
  });
});
