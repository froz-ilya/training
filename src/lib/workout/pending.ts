import type { WorkoutSet } from '../types';
import type { Entry } from './entries';

/**
 * Changes to sets the screen shows before the database has them, by set id. A write can wait behind
 * a long read, and a tap mustn't.
 */
export type PendingSets = Record<string, Partial<WorkoutSet>>;

/** The cards with the pending changes in; a card with none stays the same object. */
export function withPending<T extends { entry: Entry }>(cards: T[], pending: PendingSets): T[] {
  return cards.map((card) => {
    if (!card.entry.sets.some((s) => pending[s.id])) return card;
    return { ...card, entry: { ...card.entry, sets: card.entry.sets.map((s) => (pending[s.id] ? { ...s, ...pending[s.id] } : s)) } };
  });
}

/** What the database still has to catch up on: a change it now shows, or on a set that's gone, is dropped. */
export function stillPending(pending: PendingSets, stored: WorkoutSet[]): PendingSets {
  const byId = new Map(stored.map((s) => [s.id, s]));
  const left = Object.entries(pending).filter(([id, changes]) => {
    const set = byId.get(id);
    return !!set && Object.entries(changes).some(([key, value]) => set[key as keyof WorkoutSet] !== value);
  });
  return Object.fromEntries(left);
}
