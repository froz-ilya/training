import { describe, expect, it } from 'vitest';
import { workoutMinutes } from './format';
import { clockTime, timeChanges } from './times';

const day = { date: '2026-03-10' };
const local = (d: number, h: number, m: number) => new Date(2026, 2, d, h, m).getTime();

describe('timeChanges', () => {
  it('moves the start and keeps the end', () => {
    const workout = { ...day, startedAt: local(10, 18, 30), finishedAt: local(10, 19, 15) };
    const changes = timeChanges(workout, 'start', '18:05');
    expect(changes).toEqual({ startedAt: local(10, 18, 5), finishedAt: local(10, 19, 15) });
    expect(workoutMinutes(changes)).toBe(70);
  });

  it('reads an end before the start as after midnight', () => {
    const changes = timeChanges({ ...day, startedAt: local(10, 23, 30) }, 'end', '00:20');
    expect(changes.finishedAt).toBe(local(11, 0, 20));
    expect(workoutMinutes(changes)).toBe(50);
  });

  it('sets one time on a workout with none', () => {
    expect(timeChanges(day, 'start', '07:00')).toEqual({ startedAt: local(10, 7, 0) });
    expect(timeChanges(day, 'end', '08:00')).toEqual({ finishedAt: local(10, 8, 0) });
  });

  it('ignores a cleared or broken value', () => {
    expect(timeChanges(day, 'start', '')).toEqual({});
    expect(timeChanges(day, 'end', '25:00')).toEqual({});
  });

  it('writes a time back as the input takes it', () => {
    expect(clockTime(local(10, 7, 5))).toBe('07:05');
    expect(clockTime(undefined)).toBe('');
  });
});
