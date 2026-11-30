import { describe, expect, it } from 'vitest';
import { gymOf, gymsFromBaselines, isGymChange } from './gyms';
import type { Baseline, Gym } from './types';

const move = (date: string, exerciseId: string, note?: string): Baseline => ({ id: `gym-${date}-${exerciseId}`, exerciseId, date, ...(note ? { note } : {}) });

describe('gymsFromBaselines', () => {
  it('makes one gym a day of moves, from that day, named by the note', () => {
    const baselines = [move('2026-05-01', 'leg-press'), move('2026-02-01', 'leg-press', ' Club '), move('2026-02-01', 'seated-cable-row', 'Club')];
    expect(gymsFromBaselines(baselines)).toEqual([
      { id: 'gym-2026-02-01', name: 'Club', since: '2026-02-01' },
      { id: 'gym-2026-05-01', name: '', since: '2026-05-01' },
    ]);
  });

  it('leaves out a baseline the user added for one machine', () => {
    const own: Baseline = { id: '3f6c-uuid', exerciseId: 'leg-press', date: '2026-02-01', note: 'New gym' };
    expect(isGymChange(own)).toBe(false);
    expect(gymsFromBaselines([own, { ...move('2026-02-01', 'leg-press'), exerciseId: 'hack-squat' }])).toEqual([]);
  });

  it('gives the same gyms every time, and leaves the baselines as they were', () => {
    const baselines = [move('2026-02-01', 'seated-cable-row', 'B'), move('2026-02-01', 'leg-press', 'A')];
    const copy = structuredClone(baselines);
    expect(gymsFromBaselines(baselines)).toEqual(gymsFromBaselines([...baselines].reverse()));
    expect(gymsFromBaselines(baselines)[0].name).toBe('A');
    expect(baselines).toEqual(copy);
  });
});

describe('gymOf', () => {
  const gyms: Gym[] = [
    { id: 'b', name: 'B', since: '2026-03-01' },
    { id: 'a', name: 'A', since: '2026-01-01' },
  ];

  it('goes by date: the latest gym started on or before the workout', () => {
    expect(gymOf({ date: '2026-02-15' }, gyms)?.id).toBe('a');
    expect(gymOf({ date: '2026-03-01' }, gyms)?.id).toBe('b');
    expect(gymOf({ date: '2026-09-01' }, gyms)?.id).toBe('b');
  });

  it('is the implicit gym before the first gym, or with none', () => {
    expect(gymOf({ date: '2025-12-31' }, gyms)).toBeUndefined();
    expect(gymOf({ date: '2026-02-15' }, [])).toBeUndefined();
  });

  it('takes the workout’s own gym, and goes by date when that gym is gone', () => {
    expect(gymOf({ date: '2026-09-01', gymId: 'a' }, gyms)?.id).toBe('a');
    expect(gymOf({ date: '2026-09-01', gymId: 'gone' }, gyms)?.id).toBe('b');
  });
});
