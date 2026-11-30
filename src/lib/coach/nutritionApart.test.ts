import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/schema';
import { DEFAULT_NUTRITION, settings } from '../settings.svelte';
import type { WorkoutSet } from '../types';
import { loadExerciseView, loadNextWorkout, loadProgress, loadWeek, loadWeekPlan } from './data';

/**
 * Nutrition is shown next to training and never steers it (docs/plan-nutrition.md, N4): no weight,
 * set, Focus pick or rotation choice reads protein or creatine. Invented data only.
 */

describe('the coach’s code', () => {
  const dir = import.meta.dirname;
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));

  it('finds the coach’s modules', () => {
    expect(files).toContain('next.ts');
  });

  it('never imports nutrition or reads its tables or settings', () => {
    const found = files.filter((f) => {
      const text = readFileSync(join(dir, f), 'utf8');
      return /from\s+['"][^'"]*\/nutrition(\/|['"])/.test(text) || /proteinEntries|creatineDoses|db\.foods\b|\.nutrition\b/.test(text);
    });
    expect(found).toEqual([]);
  });
});

describe('with the nutrition tables filled', () => {
  let nextSet = 0;
  const CHEST = ['barbell-bench-press', 'incline-dumbbell-press', 'machine-chest-press', 'pec-deck'];
  const LEGS = ['barbell-squat', 'leg-press', 'lying-leg-curl', 'leg-extension'];
  const saved = { nutrition: settings.nutrition, planMode: settings.planMode };

  async function finished(id: string, date: string, exerciseIds: string[], weightKg: number) {
    await db.workouts.add({ id, date, status: 'done', source: 'app', updatedAt: 1 });
    await db.sets.bulkAdd(
      exerciseIds.map((exerciseId, entry): WorkoutSet => ({ id: `s${nextSet++}`, workoutId: id, exerciseId, date, entry, order: 0, kind: 'work', weightKg, reps: 8, done: true })),
    );
  }

  function daysAgo(n: number): string {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  beforeEach(async () => {
    await db.delete();
    await db.open();
    settings.nutrition = structuredClone(DEFAULT_NUTRITION);
    // Weights that stall and drop, the very case the dip note is about.
    const weights = [60, 62.5, 62.5, 62.5, 60, 60, 57.5, 57.5];
    for (const [i, kg] of weights.entries()) {
      await finished(`l${i}`, daysAgo(40 - i * 5), LEGS, kg + 40);
      await finished(`c${i}`, daysAgo(38 - i * 5), CHEST, kg);
    }
  });

  afterEach(() => {
    settings.nutrition = saved.nutrition;
    settings.planMode = saved.planMode;
  });

  async function outputs() {
    return {
      next: await loadNextWorkout(),
      progress: await loadProgress(),
      bench: await loadExerciseView('barbell-bench-press'),
      week: await loadWeek(),
    };
  }

  async function fill() {
    await db.proteinEntries.bulkAdd(Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, date: daysAgo(i), grams: i % 3 ? 40 : 180 })));
    await db.creatineDoses.bulkAdd(Array.from({ length: 30 }, (_, i) => ({ id: `d${i}`, date: daysAgo(i), grams: 5 })));
    await db.foods.add({ id: 'food-a', name: 'Invented shake', proteinPer100: 80, source: 'own' } as never);
    settings.nutrition = { ...structuredClone(DEFAULT_NUTRITION), protein: true, creatine: true, target: { kind: 'fixed', grams: 200 } };
  }

  it('plans, suggests and reads progress exactly as before in History mode', async () => {
    settings.planMode = 'history';
    const before = await outputs();
    expect(before.next?.exercises.length).toBeGreaterThan(0);
    expect(before.progress.views.length).toBe(8);
    await fill();
    expect(await outputs()).toEqual(before);
  });

  it('plans the week exactly as before in Plan mode', async () => {
    settings.planMode = 'plan';
    const before = { plan: await loadWeekPlan(), next: await loadNextWorkout() };
    expect(before.plan).not.toBeNull();
    await fill();
    expect({ plan: await loadWeekPlan(), next: await loadNextWorkout() }).toEqual(before);
  });
});
