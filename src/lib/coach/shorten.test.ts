import { describe, expect, it } from 'vitest';
import { shorten, type ShortenEntry } from './shorten';

const entry = (name: string, compound: boolean, count: number, done = 0): ShortenEntry => ({
  compound,
  sets: Array.from({ length: count }, (_, i) => ({ id: `${name}${i}`, kind: 'work', done: i < done })),
});

describe('shorten', () => {
  const day = () => [entry('a', true, 4), entry('b', false, 3), entry('c', false, 3)];

  it('leaves a workout that fits', () => {
    expect(shorten(day(), 30, 3)).toEqual({ remove: [], dropped: 0, minutes: 30, fits: true });
  });

  it('trims the other lifts before dropping any, the last first', () => {
    expect(shorten(day(), 27, 3).remove).toEqual(['c2']);
    expect(shorten(day(), 24, 3).remove.sort()).toEqual(['b2', 'c2']);
  });

  it('drops the last other lift before touching a main one', () => {
    const result = shorten(day(), 18, 3);
    expect(result.dropped).toBe(1);
    expect(result.remove.sort()).toEqual(['b2', 'c0', 'c1', 'c2']);
  });

  it('keeps one exercise however short the time', () => {
    const result = shorten(day(), 3, 3);
    expect(result.dropped).toBe(2);
    expect(result.remove.filter((id) => id.startsWith('a')).sort()).toEqual(['a2', 'a3']);
  });

  it('gives trimmed sets back when a dropped exercise leaves room, and says when it can’t fit', () => {
    const result = shorten([entry('a', true, 2), entry('b', false, 3), entry('c', false, 3)], 15, 3);
    expect(result.dropped).toBe(1);
    expect(result.remove).not.toContain('b2');
    expect(shorten([entry('a', true, 2, 1), entry('b', false, 2, 1)], 3, 3)).toMatchObject({ fits: false });
    expect(shorten([entry('a', true, 3, 1), entry('b', true, 3, 1)], 3, 3).fits).toBe(false);
  });

  it('never removes a done set or a started exercise', () => {
    const result = shorten([entry('a', true, 3, 1), entry('b', false, 4, 3)], 3, 3);
    expect(result.dropped).toBe(0);
    expect(result.remove.sort()).toEqual(['a2', 'b3']);
  });

  it('takes warm-ups only with their exercise, and extra sets first', () => {
    const b = entry('b', false, 3);
    b.sets.unshift({ id: 'w', kind: 'warmup', done: false });
    b.sets[3].extra = true;
    expect(shorten([entry('a', true, 3), b], 15, 3).remove).toEqual(['b2']);
    expect(shorten([entry('a', true, 3), b], 9, 3).remove).toContain('w');
  });
});
