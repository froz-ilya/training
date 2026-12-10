import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { createWorkout } from './db/repo';
import { recall, remember } from './screenCache';

describe('screen cache', () => {
  it('gives back what was shown until something is written', async () => {
    remember('screen', 'shown');
    expect(recall('screen')).toBe('shown');
    await createWorkout();
    await vi.waitFor(() => expect(recall('screen')).toBeUndefined());
  });
});
