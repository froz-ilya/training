/**
 * When the last set was checked off in the workout being logged, for the rest line. It lives only in
 * localStorage, so it survives a reload but is never part of the user's history.
 */
const KEY = 'workout.rest';

/** Longer ago than this isn't a rest between sets any more. */
export const REST_LIMIT_MS = 30 * 60 * 1000;

export interface Rest {
  workoutId: string;
  setId: string;
  at: number;
}

export function readRest(workoutId: string): Rest | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Rest> | null;
    if (saved?.workoutId !== workoutId || typeof saved.setId !== 'string' || !Number.isFinite(saved.at)) return null;
    return { workoutId, setId: saved.setId, at: saved.at! };
  } catch {
    return null;
  }
}

export function writeRest(rest: Rest | null): void {
  try {
    if (rest) localStorage.setItem(KEY, JSON.stringify(rest));
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode or full storage: the line just doesn't survive a reload.
  }
}

/** Seconds of rest so far; null when there's nothing worth showing. */
export function restSeconds(rest: Rest | null, now: number): number | null {
  if (!rest) return null;
  const ms = now - rest.at;
  return ms >= 0 && ms <= REST_LIMIT_MS ? Math.floor(ms / 1000) : null;
}
