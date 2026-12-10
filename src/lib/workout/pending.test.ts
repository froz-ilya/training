import { describe, expect, it } from 'vitest';
import type { WorkoutSet } from '../types';
import { stillPending, withPending } from './pending';

const set = (id: string, changes: Partial<WorkoutSet> = {}): WorkoutSet => ({
  id, workoutId: 'w', exerciseId: 'leg-press', date: '2026-03-10', entry: 0, order: 0, kind: 'work', weightKg: 40, reps: 10, done: false, ...changes,
});
const card = (...sets: WorkoutSet[]) => ({ entry: { entry: 0, exerciseId: 'leg-press', sets } });

describe('pending set changes', () => {
  it('shows a change at once and leaves other cards alone', () => {
    const cards = [card(set('a')), card(set('b'))];
    const shown = withPending(cards, { a: { weightKg: 45 } });
    expect(shown[0].entry.sets[0].weightKg).toBe(45);
    expect(shown[1]).toBe(cards[1]);
  });

  it('lasts until the stored set has every changed value', () => {
    const pending = { a: { weightKg: 45, done: true }, gone: { done: true } };
    expect(stillPending(pending, [set('a', { weightKg: 45 })])).toEqual({ a: pending.a });
    expect(stillPending(pending, [set('a', { weightKg: 45, done: true })])).toEqual({});
  });

  it('sees a cleared value as stored', () => {
    expect(stillPending({ a: { failure: undefined } }, [set('a')])).toEqual({});
  });
});
