import { describe, expect, it } from 'vitest';
import { mainGroups } from '../catalog/groups';
import { CATALOG } from '../catalog/exercises';
import { rotationKeys, variantLeads, type RotationWorkout } from './next';

/** A small seeded random, so the invented history is the same on every run. */
function random(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

const ADDED_SINCE = ['v-squat'];

/**
 * Invented: a varied history of catalogue exercises, full-body days, splits, arm days and days with a
 * short main lift among more sets of something else, so titles read differently from the rotation.
 */
function inventedHistory(): RotationWorkout[] {
  // The history is drawn from the catalogue as it was when the fingerprints below were taken.
  const catalog = CATALOG.filter((e) => !ADDED_SINCE.includes(e.id));
  const rand = random(7);
  const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)];
  const byMuscle = (muscles: string[]) => catalog.filter((e) => muscles.includes(e.muscle));
  const pools = [
    byMuscle(['chest', 'triceps', 'shoulders']),
    byMuscle(['back', 'biceps']),
    byMuscle(['legs', 'glutes', 'calves', 'abs']),
    byMuscle(['biceps', 'triceps', 'forearms', 'shoulders', 'abs']),
    catalog,
  ];
  const workouts: RotationWorkout[] = [];
  for (let i = 0; i < 160; i++) {
    const pool = i % 7 === 6 ? catalog : pools[i % 3 === 0 && rand() < 0.3 ? 3 : rand() < 0.2 ? 4 : i % 3];
    const ids = new Set<string>();
    const count = 3 + Math.floor(rand() * 5);
    while (ids.size < count) ids.add(pick(pool).id);
    // Now and then a short main lift from anywhere joins the day.
    if (rand() < 0.4) ids.add(pick(byMuscle(['chest', 'back', 'legs'])).id);
    const exerciseIds = [...ids];
    const workSets = Object.fromEntries(exerciseIds.map((id) => [id, 1 + Math.floor(rand() * 5)]));
    const date = new Date(Date.UTC(2025, 0, 1 + i * 2)).toISOString().slice(0, 10);
    workouts.push({ id: `w${i}`, date, exerciseIds, workSets });
  }
  return workouts;
}

describe('titles naming main lifts', () => {
  const exercises = new Map(CATALOG.map((e) => [e.id, e]));
  const history = inventedHistory();

  it('leave the rotation reading the history as before', () => {
    // Taken from the code before titles named every medium or hard chest, back or legs lift.
    const keys = rotationKeys(history, exercises);
    expect(keys.filter(Boolean)).toHaveLength(192);
    expect(hash(keys.join(','))).toBe(1981390815);
    const leads = ['chest', 'back', 'legs'].map((key) => variantLeads(history, key, exercises).join(','));
    expect(hash(leads.join('|'))).toBe(3957602754);
  });

  it('while titles do change on some of those days', () => {
    // The history does reach the new rule: the same code before named 34 of these days differently.
    const titles = history.map((w) => mainGroups(w.exerciseIds.map((id) => ({ exercise: exercises.get(id)!, sets: w.workSets[id] }))).join('+'));
    expect(hash(titles.join(','))).toBe(TITLES_HASH);
  });
});

/** A short fingerprint of a long reading, so the test doesn't carry it in full. */
function hash(text: string): number {
  let h = 5381;
  for (const c of text) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return h;
}

const TITLES_HASH = 684863585;
