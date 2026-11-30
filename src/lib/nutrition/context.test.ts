import { describe, expect, it } from 'vitest';
import type { ExerciseState } from '../coach/status';
import type { ProteinEntry } from '../types';
import {
  creatineWeeks,
  DIP_KEY,
  dipDismissed,
  dotState,
  dismissDip,
  mainLiftStatuses,
  proteinDipNote,
  proteinWeeks,
  type LiftView,
} from './context';

/** Invented data only. Today is a Monday. */
const TODAY = '2026-03-16';
const TARGET = 140;

function day(offset: number): string {
  const d = new Date(2026, 2, 16 + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

let nextId = 0;
const eat = (date: string, grams: number): ProteinEntry => ({ id: `p${nextId++}`, date, grams });

/** Grams eaten on days back from yesterday (1 = yesterday). */
function log(days: Record<number, number>): ProteinEntry[] {
  return Object.entries(days).map(([back, grams]) => eat(day(-Number(back)), grams));
}

const DIPPED: { exerciseId: string; state: ExerciseState }[] = [
  { exerciseId: 'barbell-bench-press', state: 'stalled' },
  { exerciseId: 'barbell-squat', state: 'dropping' },
  { exerciseId: 'barbell-row', state: 'progressing' },
];

/** 6 of 9 logged days under the target. */
const UNDER = log({ 1: 90, 2: 100, 3: 150, 5: 80, 6: 95, 8: 145, 9: 70, 11: 140, 13: 60 });

const note = (over: Partial<Parameters<typeof proteinDipNote>[0]> = {}) =>
  proteinDipNote({ statuses: DIPPED, entries: UNDER, target: TARGET, notes: [], today: TODAY, ...over });

describe('proteinDipNote', () => {
  it('says what was seen when everything holds', () => {
    expect(note()).toEqual({ under: 6, logged: 9, exerciseIds: ['barbell-bench-press', 'barbell-squat'], tags: [] });
  });

  it('says nothing with fewer than 6 logged days', () => {
    expect(note({ entries: log({ 1: 50, 2: 50, 3: 50, 4: 50, 5: 50 }) })).toBeNull();
    expect(note({ entries: log({ 1: 50, 2: 50, 3: 50, 4: 50, 5: 50, 6: 50 }) })).not.toBeNull();
  });

  it('says nothing when a lift is returning from a break', () => {
    expect(note({ statuses: [...DIPPED, { exerciseId: 'leg-press', state: 'returning' }] })).toBeNull();
  });

  it('needs two main lifts that stalled or dropped', () => {
    expect(note({ statuses: DIPPED.slice(1) })).toBeNull();
  });

  it('needs a target', () => {
    expect(note({ target: null })).toBeNull();
    expect(note({ target: () => null })).toBeNull();
  });

  it('needs protein under on at least half of the logged days', () => {
    // 3 under of 7 logged.
    expect(note({ entries: log({ 1: 50, 2: 50, 3: 50, 4: 150, 5: 150, 6: 150, 7: 150 }) })).toBeNull();
    // 4 under of 8: exactly half.
    expect(note({ entries: log({ 1: 50, 2: 50, 3: 50, 4: 50, 5: 150, 6: 150, 7: 150, 8: 150 }) })).toMatchObject({ under: 4, logged: 8 });
  });

  it('never counts a day with nothing logged as under', () => {
    // 6 logged days, 2 of them under; the 8 days without entries count for nothing.
    const entries = log({ 1: 50, 3: 50, 5: 150, 7: 150, 9: 150, 11: 150 });
    expect(note({ entries })).toBeNull();
  });

  it('reads close as not under', () => {
    // 120 g is close to 140 g (at least 80 %).
    expect(note({ entries: log({ 1: 120, 2: 120, 3: 120, 4: 120, 5: 120, 6: 120 }) })).toBeNull();
  });

  it('leaves today out: the day isn’t over', () => {
    const entries = [...log({ 1: 50, 2: 50, 3: 50, 4: 50, 5: 50 }), eat(TODAY, 20)];
    expect(note({ entries })).toBeNull();
  });

  it('names off-day tags from the same days first', () => {
    const notes = [
      { date: day(-2), tags: ['sick'] },
      { date: day(-4), tags: ['tired', 'busyGym'] },
      { date: day(-30), tags: ['poorSleep'] },
    ];
    expect(note({ notes })?.tags).toEqual(['tired', 'sick']);
  });

  it('reads each day at its own target', () => {
    const target = (date: string) => (date < day(-7) ? 100 : 140);
    // 90 g reads as close against 100 g, under against 140 g.
    const entries = log({ 1: 90, 2: 90, 3: 90, 8: 90, 9: 90, 10: 90, 11: 90 });
    expect(note({ entries, target })).toBeNull();
    expect(note({ entries: [...entries, ...log({ 4: 90 })], target })).toMatchObject({ under: 4, logged: 8 });
  });
});

describe('a day’s dot', () => {
  it('reads today as so far until it reaches the target', () => {
    expect(dotState({ date: TODAY, state: 'under' }, TODAY)).toBe('soFar');
    expect(dotState({ date: TODAY, state: 'close' }, TODAY)).toBe('soFar');
    expect(dotState({ date: TODAY, state: 'logged' }, TODAY)).toBe('soFar');
    expect(dotState({ date: TODAY, state: 'reached' }, TODAY)).toBe('reached');
    expect(dotState({ date: TODAY, state: 'none' }, TODAY)).toBe('none');
  });

  it('reads a finished day as it is', () => {
    expect(dotState({ date: day(-1), state: 'under' }, TODAY)).toBe('under');
    expect(dotState({ date: day(-1), state: 'logged' }, TODAY)).toBe('logged');
  });
});

describe('dismissing the note', () => {
  function memory(value?: string) {
    const data = new Map<string, string>(value === undefined ? [] : [[DIP_KEY, value]]);
    return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, v: string) => void data.set(key, v) };
  }

  it('keeps it away for 28 days, then lets it back', () => {
    const store = memory();
    dismissDip(TODAY, store);
    expect(store.getItem(DIP_KEY)).toBe(TODAY);
    expect(dipDismissed(TODAY, store)).toBe(true);
    expect(dipDismissed('2026-04-12', store)).toBe(true);
    expect(dipDismissed('2026-04-13', store)).toBe(false);
  });

  it('reads a bad or missing value as not dismissed', () => {
    expect(dipDismissed(TODAY, memory())).toBe(false);
    expect(dipDismissed(TODAY, memory('yesterday'))).toBe(false);
    expect(dipDismissed(TODAY, memory('{"date":1}'))).toBe(false);
    // A date in the future (a clock set wrong) doesn't hide it for ever.
    expect(dipDismissed(TODAY, memory('2030-01-01'))).toBe(false);
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(dipDismissed(TODAY, throwing)).toBe(false);
    expect(() => dismissDip(TODAY, throwing)).not.toThrow();
    expect(dipDismissed(TODAY, null)).toBe(false);
  });
});

describe('main lifts', () => {
  const view = (id: string, compound: boolean, last: string, state: ExerciseState = 'stalled', maybeMachineChange = false): LiftView => ({
    exercise: { id, compound, equipment: 'barbell' },
    status: { state, maybeMachineChange },
    sessions: [{ date: '2026-01-01' }, { date: last }],
  });

  it('takes recent compound lifts, not isolation, old ones or a possible machine change', () => {
    const views = [
      view('barbell-bench-press', true, day(-3)),
      view('cable-crossover', false, day(-3)),
      view('barbell-squat', true, day(-40)),
      view('barbell-row', true, day(-2), 'dropping', true),
      view('leg-press', true, day(-10), 'returning'),
    ];
    expect(mainLiftStatuses(views, TODAY)).toEqual([
      { exerciseId: 'barbell-bench-press', state: 'stalled' },
      { exerciseId: 'leg-press', state: 'returning' },
    ]);
  });
});

describe('weeks for Progress', () => {
  it('averages logged days only, and leaves a week with nothing logged empty, never 0', () => {
    const entries = [eat(day(-7), 100), eat(day(-6), 140), eat(day(-6), 20), eat(TODAY, 30)];
    const weeks = proteinWeeks(entries, TARGET, TODAY);
    expect(weeks).toHaveLength(8);
    // Today is Monday and unfinished: this week has no finished day yet.
    expect(weeks[7]).toEqual({ week: TODAY, average: null, logged: 0, target: null, soFar: true });
    expect(weeks[6]).toEqual({ week: day(-7), average: 130, logged: 2, target: TARGET, soFar: false });
    expect(weeks[5]).toEqual({ week: day(-14), average: null, logged: 0, target: null, soFar: false });
  });

  it('reads this week from the days before today only', () => {
    const wednesday = day(2);
    const entries = [eat(TODAY, 100), eat(day(1), 140), eat(wednesday, 10)];
    expect(proteinWeeks(entries, TARGET, wednesday)[7]).toEqual({ week: TODAY, average: 120, logged: 2, target: TARGET, soFar: true });
  });

  it('counts creatine days a week', () => {
    const doses = [{ date: day(-7) }, { date: day(-7) }, { date: day(-5) }, { date: TODAY }];
    const weeks = creatineWeeks(doses, TODAY);
    expect(weeks.map((w) => w.days)).toEqual([0, 0, 0, 0, 0, 0, 2, 1]);
  });
});
