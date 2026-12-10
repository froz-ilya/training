import Dexie from 'dexie';
import type { Workout, WorkoutSet } from '../types';
import { db } from './schema';

/**
 * Every set and every finished workout, read once and shared until one of the two tables is written.
 * With years of history these are the slow reads, and each card on a screen needs them.
 * The rows are shared: never change them in place.
 */
let sets: Promise<WorkoutSet[]> | null = null;
let done: Promise<Workout[]> | null = null;

function forget(table?: string): void {
  if (table === undefined || table === 'sets') sets = null;
  if (table === undefined || table === 'workouts') done = null;
}

// A write from this tab is seen as it's asked for, so a read after it never gets what was there before.
db.use({
  stack: 'dbcore',
  name: 'historyCache',
  create(down) {
    forget();
    return {
      ...down,
      table(name) {
        const table = down.table(name);
        if (name !== 'sets' && name !== 'workouts') return table;
        return {
          ...table,
          mutate(request) {
            forget(name);
            return table.mutate(request);
          },
        };
      },
    };
  },
});
// Another tab's writes arrive this way.
Dexie.on('storagemutated', () => forget());

/** A copy of the cached list. Inside a transaction it reads afresh: what it sees may never be committed. */
function shared<T>(kept: Promise<T[]> | null, read: () => Promise<T[]>, keep: (value: Promise<T[]> | null) => void): Promise<T[]> {
  if (Dexie.currentTransaction) return read();
  if (!kept) {
    kept = read();
    kept.catch(() => keep(null));
    keep(kept);
  }
  return kept.then((rows) => rows.slice());
}

export const allSets = () => shared(sets, () => db.sets.toArray(), (value) => (sets = value));

export const doneWorkouts = () => shared(done, () => db.workouts.where('status').equals('done').toArray(), (value) => (done = value));
