import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { exportBackup, restoreBackup } from './db/backup';
import { SAFETY_DB_NAME } from './db/safety';
import { db, DB_NAME } from './db/schema';
import { DEFAULT_NUTRITION, DEFAULT_PLAN, defaultMode, defaultSettings, loadSettings, normalizeNutrition, normalizePlan, normalizeSettings, saveSettings, settings } from './settings.svelte';
import type { NutritionSettings, PlanSettings, Settings } from './types';

beforeEach(async () => {
  db.close({ disableAutoOpen: false });
  await Dexie.delete(DB_NAME);
  await Dexie.delete(SAFETY_DB_NAME);
  Object.assign(settings, structuredClone(defaultSettings));
  await loadSettings();
});

/** A row as a build from before modes saved it: no `planMode`, no `plan`. */
function oldRow(goals: Settings['regionGoals'] = {}): Record<string, unknown> {
  const { planMode: _, plan: __, ...row } = defaultSettings;
  return { ...row, regionGoals: goals };
}

describe('normalizePlan', () => {
  it('reads a missing or broken plan as the default', () => {
    for (const value of [undefined, null, 'plan', 3, []]) expect(normalizePlan(value)).toEqual(DEFAULT_PLAN);
  });

  it('keeps a partial plan’s fields and fills the rest', () => {
    expect(normalizePlan({ maxMinutes: 90 })).toEqual({ ...DEFAULT_PLAN, maxMinutes: 90 });
    expect(normalizePlan({ days: { min: 2, max: 4 } })).toEqual({ ...DEFAULT_PLAN, days: { min: 2, max: 4, more: false } });
  });

  it('reads a full plan as it was saved', () => {
    const plan: PlanSettings = { days: { min: 3, max: 5, more: true }, pinned: 4, maxMinutes: 75, split: 'pushPullLegs', locks: [{ slot: 'B', exerciseId: 'deadlift' }] };
    expect(normalizePlan(plan)).toEqual(plan);
  });

  it.each([
    [20, 30],
    [160, 150],
    [70, 75],
    [30, 30],
    [150, 150],
    ['60', 60],
    [Number.NaN, 60],
  ])('reads maxMinutes %s as %s', (maxMinutes, expected) => {
    expect(normalizePlan({ maxMinutes }).maxMinutes).toBe(expected);
  });

  it.each([
    [{ min: 0, max: 7 }],
    [{ min: 4, max: 2 }],
    [{ min: -1, max: 3 }],
    [{ min: 2.5, max: 3 }],
    [{ min: '2', max: 3 }],
  ])('reads days %o as the default range', (days) => {
    expect(normalizePlan({ days }).days).toEqual(DEFAULT_PLAN.days);
  });

  it('reads `more` as true only when it is', () => {
    expect(normalizePlan({ days: { min: 1, max: 3, more: 'yes' } }).days).toEqual({ min: 1, max: 3, more: false });
    expect(normalizePlan({ days: { min: 9, max: 9, more: true } }).days).toEqual({ min: 0, max: 0, more: true });
  });

  it.each([0, 7, 2.5, '3', null])('drops pinned %s, back to the range', (pinned) => {
    expect(normalizePlan({ pinned, days: { min: 2, max: 3 } })).not.toHaveProperty('pinned');
  });

  it('keeps pinned from 1 to 6', () => {
    expect(normalizePlan({ pinned: 1 }).pinned).toBe(1);
    expect(normalizePlan({ pinned: 6 }).pinned).toBe(6);
  });

  it('reads an unknown split as auto', () => {
    expect(normalizePlan({ split: 'broSplit' }).split).toBe('auto');
    expect(normalizePlan({ split: 'fullBody' }).split).toBe('fullBody');
  });

  it('keeps locks with a slot letter and a text id', () => {
    const locks = [{ slot: 'A', exerciseId: 'squat' }, { slot: 'AB', exerciseId: 'squat' }, { slot: 'b', exerciseId: 'squat' }, { slot: 'C', exerciseId: '' }, { slot: 'D' }, null, 'E'];
    expect(normalizePlan({ locks }).locks).toEqual([{ slot: 'A', exerciseId: 'squat' }]);
    expect(normalizePlan({ locks: 'A' }).locks).toEqual([]);
  });

  it('keeps fields it doesn’t know', () => {
    expect(normalizePlan({ later: 1 })).toEqual({ ...DEFAULT_PLAN, later: 1 });
  });

  it('never shares the default object', () => {
    const plan = normalizePlan(undefined);
    plan.locks.push({ slot: 'A', exerciseId: 'squat' });
    expect(DEFAULT_PLAN.locks).toEqual([]);
  });
});

describe('normalizeNutrition', () => {
  it('reads missing or broken nutrition settings as the default', () => {
    for (const value of [undefined, null, 'on', 3, []]) expect(normalizeNutrition(value)).toEqual(DEFAULT_NUTRITION);
    expect(normalizeSettings(oldRow()).nutrition).toEqual(DEFAULT_NUTRITION);
  });

  it('keeps a partial nutrition’s fields and fills the rest', () => {
    expect(normalizeNutrition({ protein: true, quick: [5, 15, 25] })).toEqual({ ...DEFAULT_NUTRITION, protein: true, quick: [5, 15, 25] });
    expect(normalizeSettings({ ...oldRow(), nutrition: { creatine: true } } as never).nutrition).toEqual({ ...DEFAULT_NUTRITION, creatine: true });
  });

  it('reads full settings as they were saved, with fields it doesn’t know', () => {
    const nutrition: NutritionSettings = {
      protein: true,
      creatine: true,
      target: { kind: 'perKg', gPerKg: 2 },
      quick: [10, 25, 50],
      creatineRoutine: {
        slots: [
          { id: 'a', when: 'morning', days: 'every', grams: 5, remindAt: '07:45' },
          { id: 'b', when: 'preWorkout', days: 'workout', grams: 3 },
        ],
        cycle: { onDays: 30, offDays: 30, from: '2026-03-01' },
      },
      onlineLookup: true,
    };
    expect(normalizeNutrition(nutrition)).toEqual(nutrition);
    expect(normalizeNutrition({ ...nutrition, later: 1 })).toEqual({ ...nutrition, later: 1 });
  });

  it('reads switches as on only when they are true', () => {
    expect(normalizeNutrition({ protein: 'yes', creatine: 1, onlineLookup: 'true' })).toEqual(DEFAULT_NUTRITION);
  });

  it.each([
    [{ kind: 'perKg', gPerKg: 4 }],
    [{ kind: 'perKg', gPerKg: 0.4 }],
    [{ kind: 'perKg', gPerKg: '1.8' }],
    [{ kind: 'fixed', grams: 1000 }],
    [{ kind: 'fixed', grams: 5 }],
    [{ kind: 'lean', grams: 120 }],
    [{ gPerKg: 1.8 }],
    ['fixed'],
  ])('reads the target %o as the default', (target) => {
    expect(normalizeNutrition({ target }).target).toEqual(DEFAULT_NUTRITION.target);
  });

  it('keeps a target within bounds, g/kg rounded to 0.1, and only its own fields', () => {
    expect(normalizeNutrition({ target: { kind: 'perKg', gPerKg: 1.84 } }).target).toEqual({ kind: 'perKg', gPerKg: 1.8 });
    expect(normalizeNutrition({ target: { kind: 'perKg', gPerKg: 3 } }).target).toEqual({ kind: 'perKg', gPerKg: 3 });
    expect(normalizeNutrition({ target: { kind: 'fixed', grams: 400, gPerKg: 2 } }).target).toEqual({ kind: 'fixed', grams: 400 });
    expect(normalizeNutrition({ target: { kind: 'fixed', grams: 10 } }).target).toEqual({ kind: 'fixed', grams: 10 });
  });

  it('reads a quick chip that isn’t a whole 1–100 as its default', () => {
    expect(normalizeNutrition({ quick: [0, 20, 30] }).quick).toEqual([10, 20, 30]);
    expect(normalizeNutrition({ quick: [15, 101, 2.5] }).quick).toEqual([15, 20, 30]);
    expect(normalizeNutrition({ quick: [100] }).quick).toEqual([100, 20, 30]);
    expect(normalizeNutrition({ quick: '10,20,30' }).quick).toEqual([10, 20, 30]);
  });

  it('drops a creatine slot it can’t read, and a reminder that isn’t a time', () => {
    const slots = [
      { id: 'a', when: 'morning', days: 'every', grams: 5, remindAt: '25:00', later: 1 },
      { id: '', when: 'any', days: 'every', grams: 5 },
      { id: 'c', when: 'lunch', days: 'every', grams: 5 },
      { id: 'd', when: 'any', days: 'weekends', grams: 5 },
      { id: 'e', when: 'any', days: 'every', grams: 0 },
      { id: 'f', when: 'any', days: 'every', grams: 11 },
      'g',
      { id: 'h', when: 'evening', days: 'workout', grams: 10, remindAt: '21:30' },
    ];
    expect(normalizeNutrition({ creatineRoutine: { slots } }).creatineRoutine).toEqual({
      slots: [
        { id: 'a', when: 'morning', days: 'every', grams: 5, later: 1 },
        { id: 'h', when: 'evening', days: 'workout', grams: 10, remindAt: '21:30' },
      ],
    });
  });

  it('keeps the first slot of an id and drops a later one, so a dose’s slot names one slot', () => {
    const slots = [
      { id: 'a', when: 'morning', days: 'every', grams: 5 },
      { id: 'b', when: 'preWorkout', days: 'workout', grams: 3 },
      { id: 'a', when: 'evening', days: 'every', grams: 5 },
    ];
    expect(normalizeNutrition({ creatineRoutine: { slots } }).creatineRoutine.slots).toEqual(slots.slice(0, 2));
    // A bad slot doesn't take an id from a good one after it.
    const bad = [{ id: 'a', when: 'lunch', days: 'every', grams: 5 }, slots[0]];
    expect(normalizeNutrition({ creatineRoutine: { slots: bad } }).creatineRoutine.slots).toEqual([slots[0]]);
  });

  it('reads a routine with no slots it can read as the default', () => {
    for (const creatineRoutine of [undefined, {}, { slots: [] }, { slots: [{ id: 'a', when: 'any', days: 'every', grams: 20 }] }]) {
      expect(normalizeNutrition({ creatineRoutine }).creatineRoutine).toEqual(DEFAULT_NUTRITION.creatineRoutine);
    }
  });

  it.each([
    [{ onDays: 0, offDays: 30, from: '2026-03-01' }],
    [{ onDays: 30, offDays: 181, from: '2026-03-01' }],
    [{ onDays: 30.5, offDays: 30, from: '2026-03-01' }],
    [{ onDays: 30, offDays: 30, from: '2026-02-30' }],
    [{ onDays: 30, offDays: 30 }],
    ['30/30'],
  ])('drops the cycle %o', (cycle) => {
    const slots = DEFAULT_NUTRITION.creatineRoutine.slots;
    expect(normalizeNutrition({ creatineRoutine: { slots, cycle } }).creatineRoutine).toEqual({ slots });
  });

  it('never shares the default object', () => {
    const nutrition = normalizeNutrition(undefined);
    nutrition.quick[0] = 50;
    nutrition.creatineRoutine.slots.push({ id: 'b', when: 'evening', days: 'every', grams: 5 });
    expect(DEFAULT_NUTRITION.quick).toEqual([10, 20, 30]);
    expect(DEFAULT_NUTRITION.creatineRoutine.slots).toHaveLength(1);
    expect(normalizeNutrition({ creatineRoutine: {} }).creatineRoutine.slots).not.toBe(DEFAULT_NUTRITION.creatineRoutine.slots);
  });
});

describe('the mode', () => {
  it('starts in Plan mode with a Focus goal, else in History mode', () => {
    expect(defaultMode({})).toBe('history');
    expect(defaultMode({ chest: 'maintain', calves: 'ignore' })).toBe('history');
    expect(defaultMode({ chest: 'maintain', biceps: 'focus' })).toBe('plan');
  });

  it('derives a missing mode from the row’s own goals', () => {
    expect(normalizeSettings(oldRow({ lats: 'focus' }) as Partial<Settings>).planMode).toBe('plan');
    expect(normalizeSettings(oldRow({ lats: 'maintain' }) as Partial<Settings>).planMode).toBe('history');
    expect(normalizeSettings(null).planMode).toBe('history');
  });

  it('reads an unknown mode as the goals give it', () => {
    expect(normalizeSettings({ ...oldRow({ quads: 'focus' }), planMode: 'coach' } as unknown as Partial<Settings>).planMode).toBe('plan');
  });

  it('keeps a stored mode whatever the goals', () => {
    expect(normalizeSettings({ ...defaultSettings, regionGoals: { chest: 'focus' }, planMode: 'history' }).planMode).toBe('history');
    expect(normalizeSettings({ ...defaultSettings, regionGoals: {}, planMode: 'plan' }).planMode).toBe('plan');
  });

  it('writes nothing on load; the first save stores the mode from the goals before the change', async () => {
    await db.settings.put(oldRow({ chest: 'maintain' }) as never);
    await loadSettings();
    expect(settings.planMode).toBe('history');
    expect(await db.settings.get('main')).toEqual(oldRow({ chest: 'maintain' }));
    settings.regionGoals = { chest: 'focus' };
    await saveSettings();
    await loadSettings();
    expect(settings.planMode).toBe('history');
    expect(await db.settings.get('main')).toMatchObject({ planMode: 'history', regionGoals: { chest: 'focus' } });
  });

  it('keeps a Rare goal, and drops a goal this build doesn’t know, as builds before Rare drop it', () => {
    expect(normalizeSettings({ ...defaultSettings, regionGoals: { calves: 'rare', chest: 'focus' } }).regionGoals).toEqual({ calves: 'rare', chest: 'focus' });
    // An older cached build meeting 'rare' is this build meeting a goal from a newer one: no goal, nothing else lost.
    const newer = normalizeSettings({ ...defaultSettings, regionGoals: { calves: 'someday', chest: 'focus' } } as unknown as Partial<Settings>);
    expect(newer.regionGoals).toEqual({ chest: 'focus' });
    expect(newer.planMode).toBe('history');
    expect(defaultMode({ calves: 'rare' })).toBe('history');
  });

  it('keeps Plan mode when the last Focus goal goes', async () => {
    await db.settings.put(oldRow({ chest: 'focus' }) as never);
    await loadSettings();
    expect(settings.planMode).toBe('plan');
    settings.regionGoals = {};
    await saveSettings();
    await loadSettings();
    expect(settings.planMode).toBe('plan');
    expect((await db.settings.get('main'))?.planMode).toBe('plan');
  });

  it('stores the mode with any other first save', async () => {
    await db.settings.put(oldRow({ lats: 'focus' }) as never);
    await loadSettings();
    settings.backupEvery = 3;
    await saveSettings();
    expect((await db.settings.get('main'))?.planMode).toBe('plan');
  });

  it('leaves an unknown stored mode in the row for the build that wrote it', async () => {
    await db.settings.put({ ...oldRow({ chest: 'focus' }), planMode: 'coach' } as never);
    await loadSettings();
    expect(settings.planMode).toBe('plan');
    expect((await db.settings.get('main'))?.planMode).toBe('coach');
  });

  it('starts a device with no settings in History mode, with the default plan', async () => {
    await loadSettings();
    expect(settings.planMode).toBe('history');
    expect(settings.plan).toEqual(DEFAULT_PLAN);
    expect(await db.settings.get('main')).toBeUndefined();
  });

  it('leaves the plan as it was when the mode switches', async () => {
    const plan: PlanSettings = { days: { min: 2, max: 4, more: true }, pinned: 3, maxMinutes: 90, split: 'fullBody', locks: [{ slot: 'A', exerciseId: 'squat' }] };
    await db.settings.put({ ...defaultSettings, planMode: 'plan', plan });
    await loadSettings();
    settings.planMode = 'history';
    await saveSettings();
    settings.planMode = 'plan';
    await saveSettings();
    expect((await db.settings.get('main'))?.plan).toEqual(plan);
  });
});

describe('plan settings in backups', () => {
  const workout = { id: 'w1', date: '2026-02-03', status: 'done', source: 'app', updatedAt: 1 };

  it('survive a round trip', async () => {
    const plan: PlanSettings = { days: { min: 3, max: 4, more: false }, maxMinutes: 45, split: 'pushPullLegs', locks: [{ slot: 'C', exerciseId: 'deadlift' }] };
    await db.settings.put({ ...defaultSettings, planMode: 'plan', plan });
    const text = await (await exportBackup()).text();
    await db.settings.clear();
    await restoreBackup(text);
    await loadSettings();
    expect(settings.planMode).toBe('plan');
    expect(settings.plan).toEqual(plan);
  });

  it('restore from a backup without them, the mode from the backup’s goals', async () => {
    await db.settings.put({ ...defaultSettings, planMode: 'history' });
    const file = (goals: Settings['regionGoals']) =>
      JSON.stringify({ app: 'training', version: 4, exportedAt: '', data: { workouts: [workout], sets: [], settings: [oldRow(goals)] } });
    await restoreBackup(file({ triceps: 'focus' }));
    await loadSettings();
    expect(settings.planMode).toBe('plan');
    expect(settings.plan).toEqual(DEFAULT_PLAN);
    await restoreBackup(file({}));
    await loadSettings();
    expect(settings.planMode).toBe('history');
  });

  it('restore a partial plan with the rest filled in', async () => {
    const file = JSON.stringify({
      app: 'training',
      version: 4,
      exportedAt: '',
      data: { workouts: [workout], sets: [], settings: [{ ...oldRow(), planMode: 'plan', plan: { maxMinutes: 200, pinned: 7 } }] },
    });
    await restoreBackup(file);
    await loadSettings();
    expect(settings.plan).toEqual({ ...DEFAULT_PLAN, maxMinutes: 150 });
  });
});
