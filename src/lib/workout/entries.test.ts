import { describe, expect, it } from 'vitest';
import { cardKeeper, groupEntries } from './entries';
import type { WorkoutSet } from '../types';

describe('cardKeeper', () => {
  const set = (id: string, entry: number) => ({ id, entry, order: 0, exerciseId: id[0] }) as WorkoutSet;

  it('gives a card the same key after it trades places, and a new one its own', () => {
    const keys = cardKeeper();
    const [a, b] = keys(groupEntries([set('a1', 0), set('b1', 1)]));
    expect(keys(groupEntries([set('a1', 1), set('b1', 0)]))).toEqual([b, a]);
    const added = keys(groupEntries([set('a1', 1), set('b1', 0), set('c1', 2)]));
    expect(new Set(added).size).toBe(3);
  });

  it('keeps the key while the first set is removed and others stay', () => {
    const keys = cardKeeper();
    const [a] = keys(groupEntries([set('a1', 0), { ...set('a2', 0), order: 1 }]));
    expect(keys(groupEntries([{ ...set('a2', 0), order: 1 }]))).toEqual([a]);
  });
});
