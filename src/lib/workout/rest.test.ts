import { describe, expect, it } from 'vitest';
import { REST_LIMIT_MS, restSeconds } from './rest';

const rest = { workoutId: 'w', setId: 's', at: 1_000_000 };

describe('restSeconds', () => {
  it('counts whole seconds since the set', () => {
    expect(restSeconds(rest, rest.at + 100_900)).toBe(100);
  });

  it('shows nothing without a set, after too long, or before it', () => {
    expect(restSeconds(null, rest.at)).toBeNull();
    expect(restSeconds(rest, rest.at + REST_LIMIT_MS + 1)).toBeNull();
    expect(restSeconds(rest, rest.at - 1)).toBeNull();
  });
});
