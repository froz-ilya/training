import { fromISODate, toISODate } from './dates';
import { db, newId } from './db/schema';
import type { Limitation } from './types';

/**
 * Stored limitations: what the user set, nothing worked out. What a limitation does to exercises
 * is calculated when needed, so changing those rules never touches this data.
 */

/** Active on `date`: both ends are inclusive, and no end means it goes on. */
export function isActiveOn(limitation: Limitation, date: string): boolean {
  return limitation.from <= date && (limitation.until === undefined || date <= limitation.until);
}

/** The limitations active on `date` (today by default), earliest start first. */
export async function activeLimitations(date = toISODate()): Promise<Limitation[]> {
  const all = await db.limitations.toArray();
  return all.filter((l) => isActiveOn(l, date)).sort((a, b) => a.from.localeCompare(b.from));
}

/** Adds a limitation, or saves changes to one. Returns its id. */
export async function saveLimitation(limitation: Omit<Limitation, 'id'> & { id?: string }): Promise<string> {
  const row = { ...limitation, id: limitation.id ?? newId() };
  await db.limitations.put(row);
  return row.id;
}

/**
 * Ends a limitation as of yesterday, so it no longer applies today. One that only starts today or
 * later never applied, so ending it removes it. The caller asks the user first.
 */
export async function endLimitation(id: string, today = toISODate()): Promise<void> {
  const yesterday = fromISODate(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const until = toISODate(yesterday);
  await db.transaction('rw', db.limitations, async () => {
    const row = await db.limitations.get(id);
    if (!row) return;
    if (row.from > until) await db.limitations.delete(id);
    else if (row.until === undefined || row.until > until) await db.limitations.put({ ...row, until });
  });
}

/** Deletes a limitation for good. The caller asks the user first. */
export function deleteLimitation(id: string): Promise<void> {
  return db.limitations.delete(id);
}
