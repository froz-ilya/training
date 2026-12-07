import { describe, expect, it } from 'vitest';
import { regionWeek, weekGlance, weekStrip } from './week';
import type { SlotState, WeekState } from './weekPlan';

describe('weekStrip', () => {
  it('runs Monday to Sunday of today’s week, with the days trained and today', () => {
    // A Wednesday; the Sunday before and the Monday after belong to other weeks.
    const strip = weekStrip('2026-03-04', ['2026-03-01', '2026-03-02', '2026-03-04', '2026-03-09']);
    expect(strip.map((d) => d.date)).toEqual(['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07', '2026-03-08']);
    expect(strip.filter((d) => d.trained).map((d) => d.date)).toEqual(['2026-03-02', '2026-03-04']);
    expect(strip.filter((d) => d.today).map((d) => d.date)).toEqual(['2026-03-04']);
    expect(strip.filter((d) => d.ahead).map((d) => d.date)).toEqual(['2026-03-05', '2026-03-06', '2026-03-07', '2026-03-08']);
  });

  it('starts afresh on Monday and ends on Sunday', () => {
    expect(weekStrip('2026-03-09', ['2026-03-08'])[0]).toEqual({ date: '2026-03-09', trained: false, today: true, ahead: false });
    expect(weekStrip('2026-03-08', ['2026-03-08']).at(-1)).toEqual({ date: '2026-03-08', trained: true, today: true, ahead: false });
  });

  it('crosses a month and the change to summer time', () => {
    expect(weekStrip('2026-03-31', []).map((d) => d.date)).toEqual(['2026-03-30', '2026-03-31', '2026-04-01', '2026-04-02', '2026-04-03', '2026-04-04', '2026-04-05']);
    expect(weekStrip('2026-10-25', []).map((d) => d.date)[0]).toBe('2026-10-19');
  });
});

describe('regionWeek', () => {
  const week = new Map([
    ['chest', 5],
    ['triceps', 2.5],
    ['quads', 30],
    ['biceps', 6],
  ] as const);

  it('reads each region against the range for its goal', () => {
    const rows = regionWeek(week, { chest: 'focus' }, new Set());
    const chest = rows.find((r) => r.region === 'chest')!;
    expect(chest).toEqual({ region: 'chest', sets: 5, range: { low: 12, high: 30 }, goal: 'focus', state: 'short', short: 7 });
    expect(rows.find((r) => r.region === 'triceps')).toMatchObject({ state: 'short', short: 4 });
    expect(rows.find((r) => r.region === 'biceps')).toMatchObject({ state: 'within', short: 0 });
    expect(rows.find((r) => r.region === 'quads')).toMatchObject({ state: 'over', short: 0 });
  });

  it('puts Focus first and leaves ignored regions out', () => {
    const rows = regionWeek(week, { calves: 'focus', chest: 'ignore' }, new Set());
    expect(rows[0].region).toBe('calves');
    expect(rows.some((r) => r.region === 'chest')).toBe(false);
    expect(rows).toHaveLength(14);
  });

  it('reads a paused region as paused, never short', () => {
    const chest = regionWeek(week, { chest: 'focus' }, new Set(['chest']))[0];
    expect(chest).toMatchObject({ region: 'chest', state: 'paused', short: 0 });
  });

  it('reads a rare region as rare, never short or over', () => {
    expect(regionWeek(new Map([['calves', 0]]), { calves: 'rare' }, new Set()).find((r) => r.region === 'calves')).toMatchObject({ goal: 'rare', state: 'rare', short: 0 });
    expect(regionWeek(new Map([['calves', 40]]), { calves: 'rare' }, new Set()).find((r) => r.region === 'calves')).toMatchObject({ state: 'rare', short: 0 });
  });

  it('uses Maintain’s lower range', () => {
    expect(regionWeek(new Map([['lats', 3]]), { lats: 'maintain' }, new Set()).find((r) => r.region === 'lats')).toMatchObject({ range: { low: 3, high: 10 }, state: 'within' });
  });
});

describe('weekGlance', () => {
  // A Wednesday; invented workouts. Two on Monday count as two, as the next-workout card counts them.
  const today = '2026-03-04';
  const dates = ['2026-03-01', '2026-03-02', '2026-03-02', '2026-03-04'];
  const slot = (letter: string, status: SlotState['status'], core = true) => ({ letter, core, status }) as SlotState;

  it('counts Plan mode against the core slots and leaves closed slots out', () => {
    const plan: Pick<WeekState, 'slots' | 'short'> = {
      slots: [slot('A', 'done'), slot('B', 'done'), slot('C', 'next'), slot('D', 'missed'), slot('E', 'open', false), slot('F', 'closed', false)],
      short: [{ region: 'biceps', sets: 3 }, { region: 'calves', sets: 2, lastWeek: true }],
    };
    const glance = weekGlance(today, dates, { plan });
    expect(glance.progress).toMatchObject({ done: 3, total: 4 });
    expect(glance.slots).toEqual([
      { letter: 'A', core: true, status: 'done' },
      { letter: 'B', core: true, status: 'done' },
      { letter: 'C', core: true, status: 'next' },
      { letter: 'D', core: true, status: 'missed' },
      { letter: 'E', core: false, status: 'open' },
    ]);
    // Calves are short only of last week's carry: said apart, never as this week's own.
    expect(glance.short).toEqual(['biceps']);
    expect(glance.lastWeek).toEqual(['calves']);
    expect(glance.strip.filter((d) => d.trained).map((d) => d.date)).toEqual(['2026-03-02', '2026-03-04']);
  });

  it('counts History mode against the usual week and names only Focus regions that are short', () => {
    const regions = regionWeek(new Map([['chest', 4], ['biceps', 12], ['triceps', 0]]), { chest: 'focus', biceps: 'focus', calves: 'focus' }, new Set(['calves']));
    const glance = weekGlance(today, dates, { perWeek: 4, regions });
    expect(glance.progress).toMatchObject({ done: 3, total: 4 });
    expect(glance.slots).toEqual([]);
    // Triceps is short but not a Focus goal; calves is paused, so never short.
    expect(glance.short).toEqual(['chest']);
    expect(glance.lastWeek).toEqual([]);
  });

  it('reads an empty plan week as a plain count', () => {
    expect(weekGlance(today, [], { plan: { slots: [], short: [] } }).progress).toMatchObject({ done: 0, total: 0 });
  });
});
