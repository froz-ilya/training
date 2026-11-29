import { JOINTS } from './catalog/joints';
import { isActiveOn } from './coach/limits';
import { fromISODate, toISODate } from './dates';
import { isDay } from './db/safety';
import { db, newId } from './db/schema';
import type { Joint, Limitation } from './types';

/**
 * Stored limitations: what the user set, nothing worked out. What a limitation does to exercises
 * is calculated when needed, so changing those rules never touches this data.
 */

// The rule for which days a limitation covers lives with the other rules, so they never disagree.
export { isActiveOn };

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

/** Where a dismissed pain hint is remembered: joint → the day it was dismissed. */
const PAIN_HINT_KEY = 'limits.painHint';

/** The pain hints the user dismissed. Anything unreadable or unknown is dropped. */
export function readPainHintDismissed(): Partial<Record<Joint, string>> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(PAIN_HINT_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([joint, date]) => (JOINTS as string[]).includes(joint) && isDay(date)));
  } catch {
    return {};
  }
}

/** Remembers that the pain hint for `joint` was dismissed today, so it stays away for a while. */
export function dismissPainHint(joint: Joint, today = toISODate()): void {
  try {
    localStorage.setItem(PAIN_HINT_KEY, JSON.stringify({ ...readPainHintDismissed(), [joint]: today }));
  } catch {
    // Storage can be blocked; the hint then just comes back.
  }
}
