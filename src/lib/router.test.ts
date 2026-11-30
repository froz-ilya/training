import { describe, expect, it } from 'vitest';
import { isKnownRoute, isTabRoot } from './router.svelte';

describe('routes', () => {
  it('knows every page', () => {
    for (const path of ['/', '/history', '/progress', '/body', '/settings', '/exercises', '/body/weight', '/import', '/workout/a1', '/group/back', '/exercise/custom-a', '/week', '/plan-setup', '/nutrition', '/nutrition-settings']) {
      expect(isKnownRoute(path), path).toBe(true);
    }
  });

  it('treats anything else as a bad link', () => {
    for (const path of ['/nope', '/constructor', '/workout', '/workout/', '/workout/a1/b2', '/history/', '/history/a1', '/import/a1', '/week/a1', '/nutrition/a1', '/body/', '/body/a1', '/body/weight/a1', '/exercises/a1']) {
      expect(isKnownRoute(path), path).toBe(false);
      expect(isTabRoot(path), path).toBe(false);
    }
  });

  it('has five tabs, with Body and without the catalogue', () => {
    for (const path of ['/', '/history', '/progress', '/body', '/settings']) expect(isTabRoot(path), path).toBe(true);
    for (const path of ['/exercises', '/body/weight', '/nutrition', '/nutrition-settings']) expect(isTabRoot(path), path).toBe(false);
  });
});
