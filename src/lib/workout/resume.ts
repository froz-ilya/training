/**
 * The phone can close the app while it's hidden and start it again on Today. The screen it was on is
 * remembered, so a workout being logged opens where it was.
 */
const KEY = 'app.lastPath';

export function savePath(path: string): void {
  try {
    localStorage.setItem(KEY, path);
  } catch {
    // Private mode or full storage: a restart opens Today.
  }
}

/** The workout the app was showing when it was last used; null when it was on another screen. */
export function lastWorkoutId(): string | null {
  try {
    return /^\/workout\/([\w-]+)$/.exec(localStorage.getItem(KEY) ?? '')?.[1] ?? null;
  } catch {
    return null;
  }
}
