import type { Joint } from '../types';

/**
 * The limitation sheet lives once in App.svelte, so the start screen, Settings, the pain hint and an
 * exercise's page all open the same one.
 *
 *   openLimitation();                     // a new one
 *   openLimitation({ joint: 'shoulder' }); // a new one for this joint
 *   openLimitation({ id });                // edit a stored one
 */
export const limitSheet = $state({
  open: false,
  id: undefined as string | undefined,
  joint: undefined as Joint | undefined,
  /** Bumped on every open, so the sheet starts again from what's stored. */
  opened: 0,
});

export function openLimitation(options: { id?: string; joint?: Joint } = {}): void {
  limitSheet.id = options.id;
  limitSheet.joint = options.joint;
  limitSheet.opened++;
  limitSheet.open = true;
}
