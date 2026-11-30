import type { BodyWeight } from './types';

/**
 * What the weigh-in log says for a day: the latest weigh-in up to it, or the first one for a day
 * before the log begins. `log` runs oldest first.
 *
 * Kept apart from bodyWeight.ts, which reads and writes the database, so pure modules can use it.
 */
export function weightOn(log: BodyWeight[], date: string): number | undefined {
  let kg = log[0]?.kg;
  for (const entry of log) {
    if (entry.date > date) break;
    kg = entry.kg;
  }
  return kg;
}
