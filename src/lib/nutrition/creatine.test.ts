import { describe, expect, it } from 'vitest';
import type { CreatineDose, CreatineRoutine, CreatineSlot } from '../types';
import { creatineRun, cycleDay, slotToLog, tapSlot } from './creatine';

let next = 0;
const dose = (date: string, slot?: string, grams = 5): CreatineDose => ({ id: `d${next++}`, date, grams, ...(slot ? { slot } : {}) });

const daily: CreatineSlot = { id: 'a', when: 'any', days: 'every', grams: 5 };
const morning: CreatineSlot = { id: 'm', when: 'morning', days: 'every', grams: 5 };
const before: CreatineSlot = { id: 'p', when: 'preWorkout', days: 'workout', grams: 3 };
const routine = (...slots: CreatineSlot[]): CreatineRoutine => ({ slots });

/** Days from `from`, `count` of them in a row. */
function run(from: string, count: number): string[] {
  const start = new Date(`${from}T12:00:00`);
  return Array.from({ length: count }, (_, i) => {
    const day = new Date(start);
    day.setDate(start.getDate() + i);
    return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  });
}

describe('creatineRun: the 28 days', () => {
  it('counts days with any dose, not doses', () => {
    const doses = [dose('2026-06-10'), dose('2026-06-10'), dose('2026-06-10'), dose('2026-06-12')];
    expect(creatineRun(doses, routine(daily), '2026-06-12', false).lastDays).toBe(2);
  });

  it('counts the window ending today, today included, and nothing after today', () => {
    const doses = [dose('2026-06-01'), dose('2026-06-02'), dose('2026-06-28'), dose('2026-06-29')];
    // 28 days ending 2026-06-28 start on 2026-06-01.
    expect(creatineRun(doses, routine(daily), '2026-06-28', false).lastDays).toBe(3);
    expect(creatineRun(doses, routine(daily), '2026-06-29', false).lastDays).toBe(3);
  });
});

describe('creatineRun: since', () => {
  it('starts the run at the first dose after 28 days without one', () => {
    // 2026-05-01, then nothing for 28 days (05-02 … 05-29), then a run from 05-30.
    const doses = [dose('2026-05-01'), ...run('2026-05-30', 10).map((d) => dose(d))];
    expect(creatineRun(doses, routine(daily), '2026-06-08', false).since).toBe('2026-05-30');
  });

  it('keeps the run through a gap shorter than 28 days', () => {
    // 27 days without (05-02 … 05-28).
    const doses = [dose('2026-05-01'), dose('2026-05-29')];
    expect(creatineRun(doses, routine(daily), '2026-05-29', false).since).toBe('2026-05-01');
  });

  it('keeps a run that started in the past when the latest dose is today, past an older gap', () => {
    // An old dose, 30 days without, then a run from 2026-04-01 with gaps under 28 days, up to today.
    const doses = [dose('2026-02-01'), dose('2026-04-01'), dose('2026-04-20'), dose('2026-05-10'), dose('2026-06-01'), dose('2026-06-01')];
    const today = creatineRun(doses, routine(daily), '2026-06-01', false);
    expect(today.since).toBe('2026-04-01');
    expect(today.lastDays).toBe(2); // 05-10 and 06-01
  });

  it('has no run once 28 days have passed without a dose', () => {
    const doses = [dose('2026-05-01')];
    expect(creatineRun(doses, routine(daily), '2026-05-28', false)).toMatchObject({ since: '2026-05-01', lastDays: 1 });
    const after = creatineRun(doses, routine(daily), '2026-05-29', false);
    expect(after.since).toBeUndefined();
    expect(after.lastDays).toBe(0);
  });

  it('has no run with no doses at all', () => {
    expect(creatineRun([], routine(daily), '2026-05-29', false)).toMatchObject({ lastDays: 0, taken: [] });
    expect(creatineRun([], routine(daily), '2026-05-29', false).since).toBeUndefined();
  });
});

describe('creatineRun: due', () => {
  it('has a workout slot due only once a workout has started today', () => {
    const r = routine(morning, before);
    expect(creatineRun([], r, '2026-06-10', false).due.map((s) => s.id)).toEqual(['m']);
    expect(creatineRun([], r, '2026-06-10', true).due.map((s) => s.id)).toEqual(['m', 'p']);
  });

  it('keeps a workout slot already logged today, so its check shows filled', () => {
    const run = creatineRun([dose('2026-06-10', 'p', 3)], routine(morning, before), '2026-06-10', false);
    expect(run.due.map((s) => s.id)).toEqual(['m', 'p']);
    expect(run.open.map((s) => s.id)).toEqual(['m']);
  });

  it('lists today\'s doses as taken and leaves their slots out of open', () => {
    const doses = [dose('2026-06-09', 'm'), dose('2026-06-10', 'm')];
    const today = creatineRun(doses, routine(morning, before), '2026-06-10', true);
    expect(today.taken).toHaveLength(1);
    expect(today.open.map((s) => s.id)).toEqual(['p']);
    expect(today.filled).toEqual({ m: doses[1] });
  });

  it('fills the first open slot with a dose logged by hand, every-day before workout', () => {
    const hand = dose('2026-06-10');
    const today = creatineRun([hand], routine(before, morning), '2026-06-10', true);
    expect(today.filled).toEqual({ m: hand });
    expect(today.open.map((s) => s.id)).toEqual(['p']);
  });

  it('fills at most one slot a hand dose, and skips slots their own dose fills', () => {
    const own = dose('2026-06-10', 'm');
    const hand = dose('2026-06-10');
    const today = creatineRun([hand, own], routine(morning, before), '2026-06-10', true);
    expect(today.filled).toEqual({ m: own, p: hand });
    expect(today.open).toEqual([]);
    expect(creatineRun([dose('2026-06-10')], routine(morning, before), '2026-06-10', true).open.map((s) => s.id)).toEqual(['p']);
  });

  it('reads a dose for a slot the routine no longer has as logged by hand', () => {
    const old = dose('2026-06-10', 'removed-slot');
    const today = creatineRun([old], routine(morning, before), '2026-06-10', true);
    expect(today.filled).toEqual({ m: old });
    expect(today.open.map((s) => s.id)).toEqual(['p']);
    expect(tapSlot(morning, today, '2026-06-10', '09:00')).toEqual({ kind: 'remove', id: old.id });
  });

  it('keeps the pre-workout chip away once a hand dose fills the slot', () => {
    const today = creatineRun([dose('2026-06-10')], routine(before), '2026-06-10', true);
    expect(slotToLog(today, 'preWorkout')).toBeUndefined();
    // Before the workout starts, the slot isn't due and the hand dose fills nothing.
    expect(creatineRun([dose('2026-06-10')], routine(before), '2026-06-10', false)).toMatchObject({ due: [], filled: {} });
  });
});

describe('creatineRun: cycle', () => {
  const cycled = (from: string): CreatineRoutine => ({ slots: [daily], cycle: { onDays: 30, offDays: 30, from } });

  it('counts the day from `from`, which is day 1', () => {
    expect(cycleDay(cycled('2026-01-01').cycle, '2026-01-01')).toEqual({ phase: 'on', day: 1, of: 30 });
    expect(cycleDay(cycled('2026-01-01').cycle, '2026-01-12')).toEqual({ phase: 'on', day: 12, of: 30 });
    expect(cycleDay(cycled('2026-01-01').cycle, '2026-01-30')).toEqual({ phase: 'on', day: 30, of: 30 });
    expect(cycleDay(cycled('2026-01-01').cycle, '2026-01-31')).toEqual({ phase: 'off', day: 1, of: 30 });
    expect(cycleDay(cycled('2026-01-01').cycle, '2026-03-01')).toEqual({ phase: 'off', day: 30, of: 30 });
    expect(cycleDay(cycled('2026-01-01').cycle, '2026-03-02')).toEqual({ phase: 'on', day: 1, of: 30 });
  });

  it('has nothing due during the pause', () => {
    const r = creatineRun([], cycled('2026-01-01'), '2026-02-09', true);
    expect(r.cycle).toEqual({ phase: 'off', day: 10, of: 30 });
    expect(r.due).toEqual([]);
    expect(r.open).toEqual([]);
  });

  it('has the routine due while on', () => {
    const r = creatineRun([], cycled('2026-01-01'), '2026-01-12', false);
    expect(r.cycle).toMatchObject({ phase: 'on', day: 12 });
    expect(r.due.map((s) => s.id)).toEqual(['a']);
  });

  it('hasn\'t started before `from`: the routine is due as without a cycle', () => {
    const r = creatineRun([], cycled('2026-07-01'), '2026-06-20', false);
    expect(r.cycle).toBeUndefined();
    expect(r.due.map((s) => s.id)).toEqual(['a']);
  });

  it('has no cycle when none is set', () => {
    expect(creatineRun([], routine(daily), '2026-06-20', false).cycle).toBeUndefined();
  });
});

describe('a tap', () => {
  it('logs a dose for its slot at the time given', () => {
    expect(tapSlot(before, creatineRun([], routine(before), '2026-06-10', true), '2026-06-10', '17:45')).toEqual({
      kind: 'add',
      dose: { date: '2026-06-10', time: '17:45', grams: 3, slot: 'p' },
    });
  });

  it('removes the slot\'s dose on a second tap, and only today\'s', () => {
    const doses = [dose('2026-06-09', 'm'), dose('2026-06-10', 'm')];
    const r = routine(morning);
    expect(tapSlot(morning, creatineRun(doses, r, '2026-06-10', false), '2026-06-10', '09:00')).toEqual({ kind: 'remove', id: doses[1].id });
    expect(tapSlot(morning, creatineRun(doses.slice(0, 1), r, '2026-06-10', false), '2026-06-10', '09:00').kind).toBe('add');
  });

  it('removes a hand dose that fills the slot on a tap', () => {
    const hand = dose('2026-06-10');
    expect(tapSlot(morning, creatineRun([hand], routine(morning), '2026-06-10', false), '2026-06-10', '09:00')).toEqual({ kind: 'remove', id: hand.id });
  });

  it('picks the open slot the logger chip logs', () => {
    const r = routine(morning, before);
    const run = creatineRun([], r, '2026-06-10', true);
    expect(slotToLog(run, 'preWorkout')?.id).toBe('p');
    expect(slotToLog(run)?.id).toBe('m');
    const done = creatineRun([dose('2026-06-10', 'p', 3)], r, '2026-06-10', true);
    expect(slotToLog(done, 'preWorkout')).toBeUndefined();
  });
});
