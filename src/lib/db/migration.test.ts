// Data saved by older app versions must open and work in the current one (see CLAUDE.md).
// Each test builds a database exactly as an old version stored it, then opens it with today's code.
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrainingDB } from './schema';
import type { Gym } from '../types';

/** Schemas exactly as each released version declared them. Never edit these: add a new one. */
const V1 = {
  workouts: 'id, date, status, sourceKey',
  sets: 'id, workoutId, exerciseId, [exerciseId+date]',
  customExercises: 'id',
  aliases: 'name',
  exerciseSettings: 'exerciseId',
  baselines: 'id, exerciseId',
  stallRecords: 'id, exerciseId',
  settings: 'id',
  exerciseNotes: 'id, workoutId, exerciseId, [exerciseId+date]',
};
const V2 = { ...V1, bodyWeights: 'date' };
const V3 = { ...V2, limitations: 'id, joint' };
const V4 = { ...V3, gyms: 'id, since', machines: 'id, exerciseId, gymId' };
const V5 = { ...V4, planWeeks: 'week' };
const V6 = { ...V5, proteinEntries: 'id, date', foods: 'id, barcode', creatineDoses: 'id, date' };

function oldDb(version: number, stores: Record<string, string>) {
  const d = new Dexie('training');
  d.version(version).stores(stores);
  return d;
}

/** Records as v1 saved them. Invented data; never edit these: add a new set for a new version. */
const v1Workout = {
  id: 'w1',
  date: '2026-03-02',
  title: 'Push',
  status: 'done',
  source: 'import',
  updatedAt: 1,
  rawText: '02.03.26 Push\nBench press 40 kg - 10',
  sourceKey: '2026-03-02:abc',
};
const v1Set = {
  id: 's1',
  workoutId: 'w1',
  exerciseId: 'barbell-bench-press',
  date: '2026-03-02',
  entry: 0,
  order: 0,
  kind: 'work',
  weightKg: 40,
  reps: 10,
  done: true,
};
const v1Custom = {
  id: 'custom-1',
  names: { en: 'Sled push', de: '', ru: '' },
  muscle: 'legs',
  equipment: 'other',
  load: 'weight',
  compound: true,
  createdAt: 1,
};
const v1Settings = {
  id: 'main',
  uiLang: 'de',
  exerciseLang: 'ru',
  theme: 'dark',
  bodyWeightKg: 70,
  backupEvery: 14,
  lastBackupAt: 5,
  backupSnoozeUntil: 0,
};

async function seedV1() {
  const d = oldDb(1, V1);
  await d.table('workouts').put(v1Workout);
  await d.table('sets').put(v1Set);
  await d.table('customExercises').put(v1Custom);
  await d.table('aliases').put({ name: 'bench', exerciseId: 'barbell-bench-press' });
  await d.table('exerciseSettings').put({ exerciseId: 'machine-chest-press', machineSetting: 'seat 8' });
  await d.table('baselines').put({ id: 'b1', exerciseId: 'rope-pushdown', date: '2026-01-01' });
  await d.table('stallRecords').put({ id: 'r1', exerciseId: 'deadlift', action: 'swap', date: '2026-02-01' });
  await d.table('settings').put(v1Settings);
  d.close();
}

async function openCurrent(): Promise<TrainingDB> {
  const { db } = await import('./schema');
  await db.open();
  return db;
}

beforeEach(async () => {
  await Dexie.delete('training');
  await Dexie.delete('training-safety');
  vi.resetModules();
});

describe('database versions', () => {
  it('opens v1 data with everything in it', async () => {
    await seedV1();
    const db = await openCurrent();
    expect(await db.workouts.get('w1')).toEqual(v1Workout);
    expect(await db.sets.where('[exerciseId+date]').equals(['barbell-bench-press', '2026-03-02']).toArray()).toEqual([v1Set]);
    expect(await db.customExercises.get('custom-1')).toEqual(v1Custom);
    expect(await db.aliases.count()).toBe(1);
    expect(await db.exerciseSettings.get('machine-chest-press')).toMatchObject({ machineSetting: 'seat 8' });
    expect(await db.baselines.count()).toBe(1);
    expect(await db.stallRecords.count()).toBe(1);
    expect(await db.settings.get('main')).toEqual(v1Settings);
    db.close();
  });

  it('reads v1 settings through today’s defaults', async () => {
    await seedV1();
    const db = await openCurrent();
    const { loadSettings, settings } = await import('../settings.svelte');
    await loadSettings();
    expect(settings).toMatchObject({ uiLang: 'de', exerciseLang: 'ru', theme: 'dark', bodyWeightKg: 70, lastBackupAt: 5 });
    db.close();
  });

  it('stores comments next to v1 data', async () => {
    await seedV1();
    const db = await openCurrent();
    expect(await db.exerciseNotes.count()).toBe(0);
    await db.exerciseNotes.put({ id: 'n1', workoutId: 'w1', exerciseId: 'barbell-bench-press', date: '2026-03-02', tags: ['tired'] });
    expect(await db.exerciseNotes.where('[exerciseId+date]').equals(['barbell-bench-press', '2026-03-02']).count()).toBe(1);
    expect(await db.workouts.get('w1')).toEqual(v1Workout);
    db.close();
  });

  it('reads v1 settings with no custom tags', async () => {
    await seedV1();
    const db = await openCurrent();
    const { loadSettings, settings } = await import('../settings.svelte');
    await loadSettings();
    expect(settings.customTags).toEqual([]);
    db.close();
  });

  it('reads v1 settings with no region goals', async () => {
    await seedV1();
    const db = await openCurrent();
    const { loadSettings, settings } = await import('../settings.svelte');
    await loadSettings();
    expect(settings.regionGoals).toEqual({});
    db.close();
  });

  it('reads v1 settings with no plan fields', async () => {
    await seedV1();
    const db = await openCurrent();
    const { DEFAULT_PLAN, loadSettings, settings } = await import('../settings.svelte');
    await loadSettings();
    expect(settings.planMode).toBe('history');
    expect(settings.plan).toEqual(DEFAULT_PLAN);
    // Loading only reads: the row stays as v1 saved it.
    expect(await db.settings.get('main')).toEqual(v1Settings);
    db.close();
  });

  it('starts a v2 row with a Focus goal in Plan mode', async () => {
    const d = oldDb(2, V2);
    await d.table('settings').put({ ...v1Settings, regionGoals: { biceps: 'focus' } });
    d.close();
    const db = await openCurrent();
    const { loadSettings, settings } = await import('../settings.svelte');
    await loadSettings();
    expect(settings.planMode).toBe('plan');
    expect((await db.settings.get('main'))?.planMode).toBeUndefined();
    db.close();
  });

  it('restores an old backup with a Focus goal in Plan mode', async () => {
    const db = await openCurrent();
    const { restoreBackup } = await import('./backup');
    const file = { app: 'training', version: 1, exportedAt: '', data: { workouts: [v1Workout], sets: [v1Set], settings: [{ ...v1Settings, regionGoals: { chest: 'focus' } }] } };
    await restoreBackup(JSON.stringify(file));
    expect(await db.settings.get('main')).toMatchObject({ planMode: 'plan', regionGoals: { chest: 'focus' } });
    db.close();
  });

  it('restores a v1 backup with everything in it', async () => {
    await seedV1();
    const db = await openCurrent();
    const { exportBackup, restoreBackup } = await import('./backup');
    const text = await (await exportBackup()).text();
    await db.workouts.clear();
    await db.sets.clear();
    await db.customExercises.clear();
    expect(await restoreBackup(text)).toEqual({ workouts: 1, dropped: 0 });
    expect(await db.workouts.get('w1')).toEqual(v1Workout);
    expect(await db.sets.get('s1')).toEqual(v1Set);
    expect(await db.customExercises.get('custom-1')).toEqual(v1Custom);
    expect(await db.settings.get('main')).toMatchObject({ uiLang: 'de', exerciseLang: 'ru', theme: 'dark', bodyWeightKg: 70 });
    db.close();
  });

  it('leaves v1 data alone in a tab that a newer version overtakes', async () => {
    await seedV1();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const db = await openCurrent();
    const later = oldDb(7, V6);
    await later.open();
    await expect(db.workouts.put({ ...v1Workout, title: 'Changed' } as never)).rejects.toThrow();
    expect(await later.table('workouts').toArray()).toEqual([v1Workout]);
    later.close();
    warn.mockRestore();
  });

  it('starts the weight log from the v1 setting, which stays as it was', async () => {
    await seedV1();
    const db = await openCurrent();
    const { toISODate } = await import('../dates');
    expect(await db.bodyWeights.toArray()).toEqual([{ date: toISODate(), kg: 70 }]);
    expect(await db.settings.get('main')).toEqual(v1Settings);
    db.close();
  });

  it('starts an empty weight log when v1 had no weight set', async () => {
    await seedV1();
    const d = oldDb(1, V1);
    await d.table('settings').put({ ...v1Settings, bodyWeightKg: 0 });
    d.close();
    const db = await openCurrent();
    expect(await db.bodyWeights.count()).toBe(0);
    db.close();
  });

  it('dates the weight in a v1 backup by the day it was made', async () => {
    await seedV1();
    const db = await openCurrent();
    const { restoreBackup } = await import('./backup');
    const file = { app: 'training', version: 1, exportedAt: '2026-03-02T10:00:00', data: { workouts: [v1Workout], sets: [v1Set], settings: [v1Settings] } };
    expect(await restoreBackup(JSON.stringify(file))).toEqual({ workouts: 1, dropped: 0 });
    expect(await db.bodyWeights.toArray()).toEqual([{ date: '2026-03-02', kg: 70 }]);
    db.close();
  });

  it('restores the weight log from a backup, leaving out what can’t be read', async () => {
    await seedV1();
    const db = await openCurrent();
    const { restoreBackup } = await import('./backup');
    const bodyWeights = [{ date: '2026-03-02', kg: 71.5 }, { date: '2026-03-03', kg: 'heavy' }, { date: 'soon', kg: 70 }, { date: '2026-03-04', kg: 0 }];
    const file = { app: 'training', version: 2, exportedAt: '', data: { workouts: [v1Workout], sets: [v1Set], bodyWeights } };
    expect(await restoreBackup(JSON.stringify(file))).toEqual({ workouts: 1, dropped: 3 });
    expect(await db.bodyWeights.toArray()).toEqual([{ date: '2026-03-02', kg: 71.5 }]);
    db.close();
  });

  it('adds a backup’s weigh-ins once, keeping the ones on the device', async () => {
    await seedV1();
    const db = await openCurrent();
    await db.bodyWeights.clear();
    await db.bodyWeights.put({ date: '2026-03-02', kg: 69 });
    const { importHistory } = await import('./backup');
    const bodyWeights = [{ date: '2026-03-02', kg: 71 }, { date: '2026-03-09', kg: 72 }];
    const text = JSON.stringify({ app: 'training', version: 2, exportedAt: '', data: { workouts: [], sets: [], bodyWeights } });
    await importHistory(text);
    await importHistory(text);
    expect(await db.bodyWeights.toArray()).toEqual([{ date: '2026-03-02', kg: 69 }, { date: '2026-03-09', kg: 72 }]);
    db.close();
  });

  it('reads a v1 exercise setting as not avoided, and it stays that way through a backup', async () => {
    await seedV1();
    const db = await openCurrent();
    const row = { exerciseId: 'machine-chest-press', machineSetting: 'seat 8' };
    expect(await db.exerciseSettings.toArray()).toEqual([row]);
    const { exportBackup, restoreBackup } = await import('./backup');
    const text = await (await exportBackup()).text();
    await db.exerciseSettings.clear();
    await restoreBackup(text);
    const [restored] = await db.exerciseSettings.toArray();
    expect(restored).toEqual(row);
    expect('avoid' in restored).toBe(false);
    db.close();
  });

  it('keeps v1 data whole when an exercise is marked and unmarked', async () => {
    await seedV1();
    const db = await openCurrent();
    const { saveExerciseSettings } = await import('../coach/data');
    await saveExerciseSettings('machine-chest-press', { avoid: true });
    expect(await db.exerciseSettings.get('machine-chest-press')).toEqual({ exerciseId: 'machine-chest-press', machineSetting: 'seat 8', avoid: true });
    await saveExerciseSettings('machine-chest-press', { avoid: undefined });
    expect(await db.exerciseSettings.get('machine-chest-press')).toEqual({ exerciseId: 'machine-chest-press', machineSetting: 'seat 8' });
    db.close();
  });

  it('opens a v2 row with the avoid mark as it was stored, with no upgrade', async () => {
    const d = oldDb(2, V2);
    await d.table('exerciseSettings').put({ exerciseId: 'barbell-squat', avoid: true });
    d.close();
    const db = await openCurrent();
    expect(await db.exerciseSettings.get('barbell-squat')).toEqual({ exerciseId: 'barbell-squat', avoid: true });
    db.close();
  });

  it('restores a v1 backup with no avoid marks, and reads a bad one in any backup as none', async () => {
    await seedV1();
    const db = await openCurrent();
    const { restoreBackup } = await import('./backup');
    const file = (version: number, exerciseSettings: object[]) =>
      JSON.stringify({ app: 'training', version, exportedAt: '', data: { workouts: [v1Workout], sets: [v1Set], exerciseSettings } });
    expect(await restoreBackup(file(1, [{ exerciseId: 'machine-chest-press', machineSetting: 'seat 8' }]))).toEqual({ workouts: 1, dropped: 0 });
    expect(await db.exerciseSettings.toArray()).toEqual([{ exerciseId: 'machine-chest-press', machineSetting: 'seat 8' }]);
    expect(await restoreBackup(file(2, [{ exerciseId: 'machine-chest-press', avoid: 'yes' }]))).toEqual({ workouts: 1, dropped: 0 });
    expect(await db.exerciseSettings.toArray()).toEqual([{ exerciseId: 'machine-chest-press' }]);
    db.close();
  });

  it('reads a v1 exercise setting as not marked sometimes, and it stays that way through a backup', async () => {
    await seedV1();
    const db = await openCurrent();
    const row = { exerciseId: 'machine-chest-press', machineSetting: 'seat 8' };
    expect(await db.exerciseSettings.toArray()).toEqual([row]);
    const { exportBackup, restoreBackup } = await import('./backup');
    const text = await (await exportBackup()).text();
    await db.exerciseSettings.clear();
    await restoreBackup(text);
    const [restored] = await db.exerciseSettings.toArray();
    expect(restored).toEqual(row);
    expect('sometimes' in restored).toBe(false);
    db.close();
  });

  it('opens a v2 row with the sometimes mark as it was stored, with no upgrade', async () => {
    const d = oldDb(2, V2);
    await d.table('exerciseSettings').put({ exerciseId: 'dragon-flag', sometimes: true });
    d.close();
    const db = await openCurrent();
    expect(await db.exerciseSettings.get('dragon-flag')).toEqual({ exerciseId: 'dragon-flag', sometimes: true });
    db.close();
  });

  it('restores a v1 backup with no sometimes marks, and reads a bad one in any backup as none', async () => {
    await seedV1();
    const db = await openCurrent();
    const { restoreBackup } = await import('./backup');
    const file = (version: number, exerciseSettings: object[]) =>
      JSON.stringify({ app: 'training', version, exportedAt: '', data: { workouts: [v1Workout], sets: [v1Set], exerciseSettings } });
    expect(await restoreBackup(file(1, [{ exerciseId: 'machine-chest-press', machineSetting: 'seat 8' }]))).toEqual({ workouts: 1, dropped: 0 });
    expect(await db.exerciseSettings.toArray()).toEqual([{ exerciseId: 'machine-chest-press', machineSetting: 'seat 8' }]);
    expect(await restoreBackup(file(2, [{ exerciseId: 'machine-chest-press', sometimes: 'yes' }]))).toEqual({ workouts: 1, dropped: 0 });
    expect(await db.exerciseSettings.toArray()).toEqual([{ exerciseId: 'machine-chest-press' }]);
    db.close();
  });

  it('reads a v1 set as not added by Focus, and it stays that way through a backup', async () => {
    await seedV1();
    const db = await openCurrent();
    const [set] = await db.sets.toArray();
    expect(set).toEqual(v1Set);
    expect(set.extra).toBeUndefined();
    const { exportBackup, restoreBackup } = await import('./backup');
    const text = await (await exportBackup()).text();
    await db.sets.clear();
    await restoreBackup(text);
    const [restored] = await db.sets.toArray();
    expect(restored).toEqual(v1Set);
    expect('extra' in restored).toBe(false);
    db.close();
  });

  it('opens a v2 set with the extra mark as it was stored, with no upgrade, and keeps it through a backup', async () => {
    const d = oldDb(2, V2);
    await d.table('workouts').put(v1Workout);
    await d.table('sets').put({ ...v1Set, extra: true });
    d.close();
    const db = await openCurrent();
    expect(await db.sets.get('s1')).toEqual({ ...v1Set, extra: true });
    const { exportBackup, restoreBackup } = await import('./backup');
    const text = await (await exportBackup()).text();
    await db.sets.clear();
    await restoreBackup(text);
    expect(await db.sets.get('s1')).toEqual({ ...v1Set, extra: true });
    db.close();
  });

  it('restores a v1 backup with no extra marks, and drops a bad one in any backup', async () => {
    await seedV1();
    const db = await openCurrent();
    const { restoreBackup } = await import('./backup');
    const file = (version: number, sets: object[]) => JSON.stringify({ app: 'training', version, exportedAt: '', data: { workouts: [v1Workout], sets } });
    expect(await restoreBackup(file(1, [v1Set]))).toEqual({ workouts: 1, dropped: 0 });
    expect(await db.sets.toArray()).toEqual([v1Set]);
    for (const bad of ['yes', 1, false, null]) {
      expect(await restoreBackup(file(2, [{ ...v1Set, extra: bad }]))).toEqual({ workouts: 1, dropped: 0 });
      expect(await db.sets.toArray()).toEqual([v1Set]);
    }
    db.close();
  });

  it('opens v2 data with an empty limitations table and everything else as stored', async () => {
    const d = oldDb(2, V2);
    await d.table('workouts').put(v1Workout);
    await d.table('sets').put({ ...v1Set, extra: true });
    await d.table('customExercises').put(v1Custom);
    await d.table('aliases').put({ name: 'bench', exerciseId: 'barbell-bench-press' });
    await d.table('exerciseSettings').put({ exerciseId: 'machine-chest-press', machineSetting: 'seat 8', avoid: true });
    await d.table('baselines').put({ id: 'b1', exerciseId: 'rope-pushdown', date: '2026-01-01' });
    await d.table('stallRecords').put({ id: 'r1', exerciseId: 'deadlift', action: 'swap', date: '2026-02-01' });
    await d.table('settings').put(v1Settings);
    await d.table('exerciseNotes').put({ id: 'n1', workoutId: 'w1', exerciseId: 'barbell-bench-press', date: '2026-03-02', tags: ['pain'] });
    await d.table('bodyWeights').put({ date: '2026-03-02', kg: 70 });
    const before: Record<string, unknown[]> = {};
    for (const name of Object.keys(V2)) before[name] = await d.table(name).toArray();
    d.close();
    const db = await openCurrent();
    expect(db.verno).toBeGreaterThanOrEqual(3);
    for (const name of Object.keys(V2)) expect(await db.table(name).toArray()).toEqual(before[name]);
    expect(await db.limitations.count()).toBe(0);
    await db.limitations.put({ id: 'l1', joint: 'knee', level: 'pause', from: '2026-03-01' });
    expect(await db.limitations.where('joint').equals('knee').count()).toBe(1);
    db.close();
  });

  it('saves a safety copy of v2 data before the upgrade to v3', async () => {
    const d = oldDb(2, V2);
    await d.table('workouts').put(v1Workout);
    await d.table('bodyWeights').put({ date: '2026-03-02', kg: 70 });
    d.close();
    const { preflight, listCopies } = await import('./safety');
    expect(await preflight()).toBe('ok');
    const [copy] = await listCopies();
    expect(copy.version).toBe(2);
    expect(copy.tables.workouts).toEqual([v1Workout]);
    expect(copy.tables.bodyWeights).toEqual([{ date: '2026-03-02', kg: 70 }]);
    expect('limitations' in copy.tables).toBe(false);
    const { restoreCopy } = await import('./safety');
    const db = await openCurrent();
    expect(await restoreCopy(copy.id!)).toBe(0);
    expect(await db.workouts.toArray()).toEqual([v1Workout]);
    expect(await db.limitations.count()).toBe(0);
    db.close();
  });

  it('restores a v2 backup with no limitations as none', async () => {
    await seedV1();
    const db = await openCurrent();
    await db.limitations.put({ id: 'l0', joint: 'neck', level: 'careful', from: '2026-01-01' });
    const { restoreBackup } = await import('./backup');
    const file = { app: 'training', version: 2, exportedAt: '', data: { workouts: [v1Workout], sets: [v1Set], bodyWeights: [] } };
    expect(await restoreBackup(JSON.stringify(file))).toEqual({ workouts: 1, dropped: 0 });
    expect(await db.limitations.toArray()).toEqual([]);
    expect(await db.workouts.toArray()).toEqual([v1Workout]);
    db.close();
  });

  it('keeps a v3 limitation through a backup and restore unchanged', async () => {
    await seedV1();
    const db = await openCurrent();
    const limitation = {
      id: 'l1',
      joint: 'shoulder',
      level: 'careful',
      from: '2026-03-01',
      until: '2026-04-01',
      note: 'Easy on it',
      exercises: { 'barbell-bench-press': 'allowed', 'lateral-raise': 'pause' },
    } as const;
    await db.limitations.put(limitation);
    const { exportBackup, restoreBackup } = await import('./backup');
    const text = await (await exportBackup()).text();
    expect(JSON.parse(text).version).toBeGreaterThanOrEqual(3);
    await db.limitations.clear();
    expect(await restoreBackup(text)).toEqual({ workouts: 1, dropped: 0 });
    expect(await db.limitations.toArray()).toEqual([limitation]);
    db.close();
  });

  it('drops a limitation it can’t read, and a bad end, note or choice from one it can', async () => {
    await seedV1();
    const db = await openCurrent();
    const { restoreBackup } = await import('./backup');
    const limitations = [
      { id: 'joint', joint: 'ankle', level: 'pause', from: '2026-03-01' },
      { id: 'level', joint: 'knee', level: 'stop', from: '2026-03-01' },
      { id: 'from', joint: 'knee', level: 'pause' },
      { id: 'day', joint: 'knee', level: 'pause', from: '2026-02-30' },
      { joint: 'knee', level: 'pause', from: '2026-03-01' },
      { id: 'early', joint: 'knee', level: 'pause', from: '2026-03-10', until: '2026-03-09' },
      { id: 'odd', joint: 'hip', level: 'careful', from: '2026-03-01', until: 'soon', note: 7, exercises: { 'barbell-squat': 'never', 'leg-press': 'careful', '': 'pause' } },
      { id: 'list', joint: 'elbow', level: 'careful', from: '2026-03-01', exercises: ['x'] },
    ];
    const file = { app: 'training', version: 3, exportedAt: '', data: { workouts: [v1Workout], sets: [v1Set], limitations } };
    expect(await restoreBackup(JSON.stringify(file))).toEqual({ workouts: 1, dropped: 5 });
    expect(await db.limitations.toArray()).toEqual([
      { id: 'early', joint: 'knee', level: 'pause', from: '2026-03-10' },
      { id: 'list', joint: 'elbow', level: 'careful', from: '2026-03-01' },
      { id: 'odd', joint: 'hip', level: 'careful', from: '2026-03-01', exercises: { 'leg-press': 'careful' } },
    ]);
    db.close();
  });

  it('adds a backup’s limitation once, keeping the ones on the device', async () => {
    await seedV1();
    const db = await openCurrent();
    const mine = { id: 'l1', joint: 'knee', level: 'pause', from: '2026-03-01' } as const;
    await db.limitations.put(mine);
    const { importHistory } = await import('./backup');
    const limitations = [{ ...mine, level: 'careful' }, { id: 'l2', joint: 'wrist', level: 'careful', from: '2026-03-05' }];
    const text = JSON.stringify({ app: 'training', version: 3, exportedAt: '', data: { workouts: [], sets: [], limitations } });
    await importHistory(text);
    await importHistory(text);
    expect(await db.limitations.toArray()).toEqual([mine, limitations[1]]);
    db.close();
  });

  it('leaves v2 data alone in a tab that a newer version overtakes', async () => {
    const d = oldDb(2, V2);
    await d.table('workouts').put(v1Workout);
    d.close();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const db = await openCurrent();
    const later = oldDb(7, V6);
    await later.open();
    await expect(db.limitations.put({ id: 'l1', joint: 'knee', level: 'pause', from: '2026-03-01' })).rejects.toThrow();
    expect(await later.table('limitations').count()).toBe(0);
    expect(await later.table('workouts').toArray()).toEqual([v1Workout]);
    later.close();
    warn.mockRestore();
  });

  describe('v4: gyms and machines', () => {
    /** Baselines as the history importer stored a move to another gym, and one the user added. */
    const moves = [
      { id: 'gym-2026-02-01-leg-press', exerciseId: 'leg-press', date: '2026-02-01', note: 'Other gym' },
      { id: 'gym-2026-02-01-seated-cable-row', exerciseId: 'seated-cable-row', date: '2026-02-01', note: 'Other gym' },
      { id: 'gym-2026-04-10-leg-press', exerciseId: 'leg-press', date: '2026-04-10' },
      { id: 'b1', exerciseId: 'rope-pushdown', date: '2026-01-01', note: 'New handle' },
    ];
    const gymsOfMoves = [
      { id: 'gym-2026-02-01', name: 'Other gym', since: '2026-02-01' },
      { id: 'gym-2026-04-10', name: '', since: '2026-04-10' },
    ];
    const backup = (version: number, data: object) => JSON.stringify({ app: 'training', version, exportedAt: '', data: { workouts: [v1Workout], sets: [v1Set], ...data } });

    async function seedV3(baselines: object[]) {
      const d = oldDb(3, V3);
      await d.table('workouts').put(v1Workout);
      await d.table('sets').put(v1Set);
      await d.table('exerciseSettings').put({ exerciseId: 'machine-chest-press', machineSetting: 'seat 8' });
      await d.table('baselines').bulkPut(baselines);
      await d.table('settings').put(v1Settings);
      await d.table('limitations').put({ id: 'l1', joint: 'knee', level: 'pause', from: '2026-03-01' });
      const before: Record<string, unknown[]> = {};
      for (const name of Object.keys(V3)) before[name] = await d.table(name).toArray();
      d.close();
      return before;
    }

    it('opens v3 data with no gyms, no machines and everything else as stored', async () => {
      const before = await seedV3([{ id: 'b1', exerciseId: 'rope-pushdown', date: '2026-01-01' }]);
      const db = await openCurrent();
      expect(db.verno).toBeGreaterThanOrEqual(4);
      for (const name of Object.keys(V3)) expect(await db.table(name).toArray()).toEqual(before[name]);
      expect(await db.gyms.count()).toBe(0);
      expect(await db.machines.count()).toBe(0);
      const [set] = await db.sets.toArray();
      const [workout] = await db.workouts.toArray();
      expect('machineId' in set || 'gymId' in workout).toBe(false);
      // A v1 machine setting is still the primary machine's: nothing moved it.
      expect((await db.exerciseSettings.get('machine-chest-press'))?.machineSetting).toBe('seat 8');
      await db.machines.put({ id: 'm1', gymId: 'g1', exerciseId: 'leg-press', createdAt: 1 });
      expect(await db.machines.where('exerciseId').equals('leg-press').count()).toBe(1);
      db.close();
    });

    it('turns each day of v3 gym-change baselines into a gym, and leaves the baselines as they were', async () => {
      const before = await seedV3(moves);
      const db = await openCurrent();
      expect(await db.gyms.orderBy('since').toArray()).toEqual(gymsOfMoves);
      expect(await db.baselines.toArray()).toEqual(before.baselines);
      db.close();
    });

    it('saves a safety copy of v3 data before the upgrade to v4, which restores with the same gyms', async () => {
      await seedV3(moves);
      const { preflight, listCopies, restoreCopy } = await import('./safety');
      expect(await preflight()).toBe('ok');
      const [copy] = await listCopies();
      expect(copy.version).toBe(3);
      expect('gyms' in copy.tables).toBe(false);
      const db = await openCurrent();
      await db.gyms.update('gym-2026-04-10', { name: 'Hotel' });
      expect(await restoreCopy(copy.id!)).toBe(0);
      expect(await db.gyms.orderBy('since').toArray()).toEqual(gymsOfMoves);
      expect(await db.baselines.count()).toBe(moves.length);
      db.close();
    });

    it('restores a v3 backup with its gyms from its baselines, and no machines', async () => {
      await seedV1();
      const db = await openCurrent();
      await db.machines.put({ id: 'm0', gymId: 'g0', exerciseId: 'leg-press', createdAt: 1 });
      const { restoreBackup } = await import('./backup');
      expect(await restoreBackup(backup(3, { baselines: moves }))).toEqual({ workouts: 1, dropped: 0 });
      expect(await db.gyms.orderBy('since').toArray()).toEqual(gymsOfMoves);
      expect(await db.machines.toArray()).toEqual([]);
      expect(await db.baselines.toArray()).toEqual([...moves].sort((a, b) => a.id.localeCompare(b.id)));
      db.close();
    });

    it('adds the gyms of a v3 backup once, and keeps the ones on the device as they are', async () => {
      await seedV3(moves);
      const db = await openCurrent();
      await db.gyms.update('gym-2026-02-01', { name: 'Downtown' });
      const { importHistory } = await import('./backup');
      const text = backup(3, { baselines: [...moves, { id: 'gym-2026-06-01-leg-press', exerciseId: 'leg-press', date: '2026-06-01', note: 'Trip' }] });
      await importHistory(text);
      await importHistory(text);
      expect(await db.gyms.orderBy('since').toArray()).toEqual([
        { ...gymsOfMoves[0], name: 'Downtown' },
        gymsOfMoves[1],
        { id: 'gym-2026-06-01', name: 'Trip', since: '2026-06-01' },
      ]);
      expect(await db.baselines.count()).toBe(moves.length + 1);
      db.close();
    });

    it('turns v2 gym-change baselines into gyms on the way to v4', async () => {
      const d = oldDb(2, V2);
      await d.table('workouts').put(v1Workout);
      await d.table('baselines').bulkPut(moves);
      d.close();
      const db = await openCurrent();
      expect(db.verno).toBeGreaterThanOrEqual(4);
      expect(await db.gyms.orderBy('since').toArray()).toEqual(gymsOfMoves);
      expect(await db.baselines.count()).toBe(moves.length);
      db.close();
    });

    it('keeps a gym the user deleted gone when an old file with its move comes in again', async () => {
      await seedV3(moves);
      const db = await openCurrent();
      await db.gyms.delete('gym-2026-02-01');
      const { importHistory } = await import('./backup');
      const edited = { id: 'gym-2026-04-10', name: 'Hotel', since: '2026-04-10', dumbbellMaxKg: 20 };
      await db.gyms.delete('gym-2026-04-10');
      await importHistory(backup(3, { baselines: moves }));
      expect(await db.gyms.count()).toBe(0);
      // A v4 file's gym with the user's own facts in it still comes along.
      await importHistory(backup(4, { baselines: moves, gyms: [edited] }));
      expect(await db.gyms.toArray()).toEqual([edited]);
      db.close();
    });

    it('makes no gyms from the baselines of a v4 backup, which has its own', async () => {
      await seedV1();
      const db = await openCurrent();
      const { restoreBackup } = await import('./backup');
      await restoreBackup(backup(4, { baselines: moves, gyms: [] }));
      expect(await db.gyms.count()).toBe(0);
      db.close();
    });

    it('keeps a v4 gym, machine, machineId, gymId and workSets through a backup and restore unchanged', async () => {
      await seedV1();
      const db = await openCurrent();
      const gym: Gym = { id: 'g1', name: 'Club', since: '2026-02-01', gear: { 'leg-press': 'yes', 'pec-deck': 'no' }, dumbbellMaxKg: 32.5, missing: ['hack-squat'] };
      const machine = { id: 'm1', gymId: 'g1', exerciseId: 'leg-press', name: 'Old one', primary: true, maxKg: 200, setting: 'seat 3', createdAt: 7 } as const;
      await db.gyms.put(gym);
      await db.machines.put(machine);
      await db.workouts.update('w1', { gymId: 'g1' });
      await db.sets.update('s1', { machineId: 'm1' });
      await db.exerciseSettings.update('machine-chest-press', { workSets: 4 });
      const { exportBackup, restoreBackup } = await import('./backup');
      const text = await (await exportBackup()).text();
      expect(JSON.parse(text).version).toBeGreaterThanOrEqual(4);
      await db.gyms.clear();
      await db.machines.clear();
      expect(await restoreBackup(text)).toEqual({ workouts: 1, dropped: 0 });
      expect(await db.gyms.toArray()).toEqual([gym]);
      expect(await db.machines.toArray()).toEqual([machine]);
      expect(await db.workouts.get('w1')).toEqual({ ...v1Workout, gymId: 'g1' });
      expect(await db.sets.get('s1')).toEqual({ ...v1Set, machineId: 'm1' });
      expect(await db.exerciseSettings.get('machine-chest-press')).toEqual({ exerciseId: 'machine-chest-press', machineSetting: 'seat 8', workSets: 4 });
      db.close();
    });

    it('keeps a fewerSets stall record and one with an action this build doesn’t know through a backup and restore', async () => {
      await seedV1();
      const db = await openCurrent();
      const fewer = { id: 'r2', exerciseId: 'leg-press', action: 'fewerSets', date: '2026-03-01', before: { workSets: 4 } } as const;
      const later = { id: 'r3', exerciseId: 'leg-press', action: 'someLaterChoice', date: '2026-03-02', helped: true };
      await db.stallRecords.bulkPut([fewer, later as never]);
      const { exportBackup, restoreBackup } = await import('./backup');
      const text = await (await exportBackup()).text();
      await db.stallRecords.clear();
      await restoreBackup(text);
      expect(await db.stallRecords.get('r2')).toEqual(fewer);
      expect(await db.stallRecords.get('r3')).toEqual(later);
      // Reading it is fine too: the plateau options ignore an action they don't know.
      const { plateauOptions } = await import('../coach/plateau');
      expect(plateauOptions([], await db.stallRecords.toArray())).toEqual(['repRange', 'frequency', 'swap', 'lighterWeek', 'maintain']);
      db.close();
    });

    it('drops a gym or machine it can’t read, and bad fields from ones it can', async () => {
      await seedV1();
      const db = await openCurrent();
      const { restoreBackup } = await import('./backup');
      const gyms = [
        { id: 'nodate', name: 'A' },
        { id: 'badday', name: 'B', since: '2026-02-30' },
        { name: 'C', since: '2026-02-01' },
        { id: 'odd', name: 5, since: '2026-02-01', gear: { 'leg-press': 'maybe', 'rack-x': 'yes', '': 'no' }, dumbbellMaxKg: -2, missing: ['a', 3], future: 1 },
        { id: 'lists', name: 'D', since: '2026-03-01', gear: ['x'], dumbbellMaxKg: '20', missing: 'all' },
      ];
      const machines = [
        { id: 'nogym', exerciseId: 'leg-press', createdAt: 1 },
        { id: 'noexercise', gymId: 'g1', createdAt: 1 },
        { id: 'odd', gymId: 'gone', exerciseId: 'leg-press', name: 3, setting: false, primary: 'yes', maxKg: 0 },
        { id: 'cap', gymId: 'g1', exerciseId: 'leg-press', primary: false, maxKg: 120, createdAt: 2 },
      ];
      const data = {
        workouts: [{ ...v1Workout, gymId: 4 }],
        sets: [{ ...v1Set, machineId: 'gone' }, { ...v1Set, id: 's2', machineId: ['m1'] }],
        exerciseSettings: [
          { exerciseId: 'leg-press', workSets: 0 },
          { exerciseId: 'lat-pulldown', workSets: 2.5 },
          { exerciseId: 'seated-cable-row', workSets: 11 },
          { exerciseId: 'barbell-row', workSets: 10 },
        ],
        gyms,
        machines,
      };
      expect(await restoreBackup(JSON.stringify({ app: 'training', version: 4, exportedAt: '', data }))).toEqual({ workouts: 1, dropped: 5 });
      expect(await db.gyms.toArray()).toEqual([
        { id: 'lists', name: 'D', since: '2026-03-01' },
        { id: 'odd', name: '', since: '2026-02-01', gear: { 'rack-x': 'yes' }, missing: ['a'], future: 1 },
      ]);
      expect(await db.machines.toArray()).toEqual([
        { id: 'cap', gymId: 'g1', exerciseId: 'leg-press', maxKg: 120, createdAt: 2 },
        { id: 'odd', gymId: 'gone', exerciseId: 'leg-press', createdAt: 0 },
      ]);
      expect(await db.workouts.get('w1')).toEqual(v1Workout);
      expect(await db.sets.get('s1')).toEqual({ ...v1Set, machineId: 'gone' });
      expect(await db.sets.get('s2')).toEqual({ ...v1Set, id: 's2' });
      expect((await db.exerciseSettings.toArray()).map((s) => s.workSets)).toEqual([10, undefined, undefined, undefined]);
      db.close();
    });

    it('adds a backup’s gyms and machines once, keeping the ones on the device', async () => {
      await seedV1();
      const db = await openCurrent();
      const mine = { id: 'g1', name: 'Mine', since: '2026-01-01' };
      await db.gyms.put(mine);
      const { importHistory } = await import('./backup');
      const gyms = [{ ...mine, name: 'Theirs' }, { id: 'g2', name: 'New', since: '2026-05-01' }];
      const machines = [{ id: 'm1', gymId: 'g2', exerciseId: 'leg-press', createdAt: 1 }];
      const text = JSON.stringify({ app: 'training', version: 4, exportedAt: '', data: { workouts: [], sets: [], gyms, machines } });
      await importHistory(text);
      await importHistory(text);
      expect(await db.gyms.toArray()).toEqual([mine, gyms[1]]);
      expect(await db.machines.toArray()).toEqual(machines);
      db.close();
    });

    it('leaves v3 data alone in a tab that a newer version overtakes', async () => {
      await seedV3(moves);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const db = await openCurrent();
      const later = oldDb(7, V6);
      await later.open();
      await expect(db.gyms.put({ id: 'g1', name: 'X', since: '2026-03-01' })).rejects.toThrow();
      expect(await later.table('gyms').count()).toBe(2);
      later.close();
      warn.mockRestore();
    });
  });

  describe('v5: plan weeks', () => {
    /** Invented choices for the week of Monday 2026-03-02. */
    const planWeek = {
      week: '2026-03-02',
      slots: 3,
      edits: [
        { kind: 'remove', slot: 'A', exerciseId: 'cable-fly' },
        { kind: 'swap', slot: 'B', exerciseId: 'lat-pulldown', with: 'pull-up' },
        { kind: 'add', slot: 'C', exerciseId: 'standing-calf-raise' },
      ],
    };
    const backup = (version: number, data: object) => JSON.stringify({ app: 'training', version, exportedAt: '', data: { workouts: [v1Workout], sets: [v1Set], ...data } });

    async function seedV4() {
      const d = oldDb(4, V4);
      await d.table('workouts').put({ ...v1Workout, gymId: 'g1' });
      await d.table('sets').put({ ...v1Set, machineId: 'm1' });
      await d.table('settings').put(v1Settings);
      await d.table('limitations').put({ id: 'l1', joint: 'shoulder', level: 'pause', from: '2026-03-01' });
      await d.table('gyms').put({ id: 'g1', name: 'Club', since: '2026-01-01' });
      await d.table('machines').put({ id: 'm1', gymId: 'g1', exerciseId: 'leg-press', createdAt: 1 });
      await d.table('exerciseSettings').put({ exerciseId: 'leg-press', workSets: 4 });
      const before: Record<string, unknown[]> = {};
      for (const name of Object.keys(V4)) before[name] = await d.table(name).toArray();
      d.close();
      return before;
    }

    it('opens v4 data with no plan weeks, workouts without a slot and everything else as stored', async () => {
      const before = await seedV4();
      const db = await openCurrent();
      expect(db.verno).toBeGreaterThanOrEqual(5);
      for (const name of Object.keys(V4)) expect(await db.table(name).toArray()).toEqual(before[name]);
      expect(await db.planWeeks.count()).toBe(0);
      expect('slot' in (await db.workouts.get('w1'))!).toBe(false);
      await db.planWeeks.put(planWeek as never);
      expect(await db.planWeeks.get('2026-03-02')).toEqual(planWeek);
      db.close();
    });

    it('saves a safety copy of v4 data before the upgrade to v5, which restores with no plan weeks', async () => {
      const before = await seedV4();
      const { preflight, listCopies, restoreCopy } = await import('./safety');
      expect(await preflight()).toBe('ok');
      const [copy] = await listCopies();
      expect(copy.version).toBe(4);
      expect('planWeeks' in copy.tables).toBe(false);
      const db = await openCurrent();
      await db.planWeeks.put(planWeek as never);
      expect(await restoreCopy(copy.id!)).toBe(0);
      expect(await db.planWeeks.count()).toBe(0);
      expect(await db.workouts.toArray()).toEqual(before.workouts);
      expect(await db.gyms.toArray()).toEqual(before.gyms);
      db.close();
    });

    it('restores a v4 backup with no plan weeks', async () => {
      await seedV4();
      const db = await openCurrent();
      await db.planWeeks.put(planWeek as never);
      const { restoreBackup } = await import('./backup');
      expect(await restoreBackup(backup(4, { gyms: [{ id: 'g1', name: 'Club', since: '2026-01-01' }] }))).toEqual({ workouts: 1, dropped: 0 });
      expect(await db.planWeeks.count()).toBe(0);
      expect(await db.workouts.get('w1')).toEqual(v1Workout);
      db.close();
    });

    it('keeps a v5 week with its edits, and a workout’s slot, through a backup and restore unchanged', async () => {
      await seedV4();
      const db = await openCurrent();
      await db.planWeeks.put({ ...planWeek, minutes: 75 } as never);
      await db.workouts.update('w1', { slot: 'B' });
      const { exportBackup, restoreBackup } = await import('./backup');
      const text = await (await exportBackup()).text();
      expect(JSON.parse(text).version).toBeGreaterThanOrEqual(5);
      await db.planWeeks.clear();
      await db.workouts.update('w1', { slot: undefined });
      expect(await restoreBackup(text)).toEqual({ workouts: 1, dropped: 0 });
      expect(await db.planWeeks.toArray()).toEqual([{ ...planWeek, minutes: 75 }]);
      expect((await db.workouts.get('w1'))?.slot).toBe('B');
      db.close();
    });

    it('moves a week under another day to its Monday, and drops a key that isn’t a day, edits it can’t read, and bad fields', async () => {
      await seedV1();
      const db = await openCurrent();
      const { restoreBackup } = await import('./backup');
      const planWeeks = [
        { week: '2026-03-03', slots: 2, edits: [] },
        { week: '2026-03-22', slots: 4, edits: [planWeek.edits[1]] },
        { week: '2026-03-23', slots: 3, edits: [] },
        { week: '2026-02-30', edits: [] },
        { edits: [] },
        { week: '2026-03-09', slots: 7, minutes: 200, edits: 'all', future: 1 },
        {
          week: '2026-03-16',
          slots: 2.5,
          minutes: 60,
          edits: [
            planWeek.edits[0],
            { kind: 'move', slot: 'A', exerciseId: 'cable-fly' },
            { kind: 'swap', slot: 'B', exerciseId: 'lat-pulldown' },
            { kind: 'add', slot: 'AB', exerciseId: 'dip' },
            { kind: 'add', slot: 'c', exerciseId: 'dip' },
            { kind: 'remove', slot: 'A', exerciseId: '' },
            'remove',
            planWeek.edits[2],
          ],
        },
      ];
      const data = { workouts: [{ ...v1Workout, slot: 3 }, { ...v1Workout, id: 'w2', date: '2026-03-04', slot: 'A' }], sets: [v1Set], planWeeks };
      expect(await restoreBackup(JSON.stringify({ app: 'training', version: 5, exportedAt: '', data }))).toEqual({ workouts: 2, dropped: 3 });
      expect(await db.planWeeks.toArray()).toEqual([
        { week: '2026-03-02', slots: 2, edits: [] },
        { week: '2026-03-09', edits: [], future: 1 },
        { week: '2026-03-16', minutes: 60, edits: [planWeek.edits[0], planWeek.edits[2]] },
        // Sunday the 22nd is the week of the 16th, which has a row on its Monday: that one stays.
        { week: '2026-03-23', slots: 3, edits: [] },
      ]);
      expect(await db.workouts.get('w1')).toEqual(v1Workout);
      expect((await db.workouts.get('w2'))?.slot).toBe('A');
      db.close();
    });

    it('adds a backup’s plan weeks once, and keeps a week already on the device as it is', async () => {
      await seedV4();
      const db = await openCurrent();
      const mine = { week: '2026-03-02', slots: 2, edits: [] };
      await db.planWeeks.put(mine);
      const { importHistory } = await import('./backup');
      const theirs = [planWeek, { week: '2026-03-09', edits: [planWeek.edits[0]] }];
      const text = JSON.stringify({ app: 'training', version: 5, exportedAt: '', data: { workouts: [], sets: [], planWeeks: theirs } });
      await importHistory(text);
      await importHistory(text);
      expect(await db.planWeeks.toArray()).toEqual([mine, theirs[1]]);
      // A v4 file has no plan weeks: importing it adds none and changes none.
      await importHistory(backup(4, {}));
      expect(await db.planWeeks.count()).toBe(2);
      db.close();
    });

    it('leaves v4 data alone in a tab that a newer version overtakes', async () => {
      await seedV4();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const db = await openCurrent();
      const later = oldDb(7, V6);
      await later.open();
      await expect(db.planWeeks.put({ week: '2026-03-02', edits: [] })).rejects.toThrow();
      expect(await later.table('planWeeks').count()).toBe(0);
      later.close();
      warn.mockRestore();
    });
  });

  describe('v6: protein, foods and creatine', () => {
    /** Invented rows as v6 stores them. */
    const entry = { id: 'p1', date: '2026-03-02', grams: 25, time: '08:15', at: 1772438100000, food: { id: 'food-1', label: 'Quark', amountG: 250 } };
    const food = { id: 'food-1', name: 'Quark', proteinPer100: 12, portionG: 250, barcode: '4000000000001', source: 'own' };
    const dose = { id: 'c1', date: '2026-03-02', time: '07:30', grams: 5, slot: 'a' };
    const backup = (version: number, data: object) => JSON.stringify({ app: 'training', version, exportedAt: '', data: { workouts: [v1Workout], sets: [v1Set], ...data } });

    async function seedV5() {
      const d = oldDb(5, V5);
      await d.table('workouts').put({ ...v1Workout, slot: 'A' });
      await d.table('sets').put(v1Set);
      await d.table('settings').put({ ...v1Settings, planMode: 'plan', plan: { days: { min: 2, max: 4, more: false }, maxMinutes: 60, split: 'auto', locks: [] } });
      await d.table('gyms').put({ id: 'g1', name: 'Club', since: '2026-01-01' });
      await d.table('planWeeks').put({ week: '2026-03-02', slots: 3, edits: [] });
      const before: Record<string, unknown[]> = {};
      for (const name of Object.keys(V5)) before[name] = await d.table(name).toArray();
      d.close();
      return before;
    }

    it('opens v5 data with the three tables empty and everything else as stored', async () => {
      const before = await seedV5();
      const db = await openCurrent();
      expect(db.verno).toBe(6);
      for (const name of Object.keys(V5)) expect(await db.table(name).toArray()).toEqual(before[name]);
      expect(await db.proteinEntries.count()).toBe(0);
      expect(await db.foods.count()).toBe(0);
      expect(await db.creatineDoses.count()).toBe(0);
      await db.proteinEntries.put(entry as never);
      await db.foods.put(food as never);
      await db.creatineDoses.put(dose as never);
      expect(await db.proteinEntries.where('date').equals('2026-03-02').toArray()).toEqual([entry]);
      expect(await db.foods.where('barcode').equals('4000000000001').toArray()).toEqual([food]);
      expect(await db.creatineDoses.where('date').equals('2026-03-02').toArray()).toEqual([dose]);
      db.close();
    });

    it('saves a safety copy of v5 data before the upgrade to v6, which restores with the three tables empty', async () => {
      const before = await seedV5();
      const { preflight, listCopies, restoreCopy } = await import('./safety');
      expect(await preflight()).toBe('ok');
      const [copy] = await listCopies();
      expect(copy.version).toBe(5);
      expect('proteinEntries' in copy.tables).toBe(false);
      const db = await openCurrent();
      await db.proteinEntries.put(entry as never);
      expect(await restoreCopy(copy.id!)).toBe(0);
      expect(await db.proteinEntries.count()).toBe(0);
      expect(await db.planWeeks.toArray()).toEqual(before.planWeeks);
      db.close();
    });

    it('restores a v2 backup with none of the tables as empty, and its settings with the nutrition defaults', async () => {
      await seedV1();
      const db = await openCurrent();
      await db.proteinEntries.put(entry as never);
      await db.foods.put(food as never);
      await db.creatineDoses.put(dose as never);
      const { restoreBackup } = await import('./backup');
      const { DEFAULT_NUTRITION } = await import('../settings.svelte');
      expect(await restoreBackup(backup(2, { settings: [v1Settings], bodyWeights: [] }))).toEqual({ workouts: 1, dropped: 0 });
      expect(await db.proteinEntries.toArray()).toEqual([]);
      expect(await db.foods.toArray()).toEqual([]);
      expect(await db.creatineDoses.toArray()).toEqual([]);
      const settings = await db.settings.get('main');
      expect(settings?.nutrition).toEqual(DEFAULT_NUTRITION);
      expect(settings).toMatchObject({ uiLang: 'de', bodyWeightKg: 70 });
      expect(await db.workouts.toArray()).toEqual([v1Workout]);
      db.close();
    });

    it('keeps a v6 entry, food and dose, and the nutrition settings, through a backup and restore unchanged', async () => {
      await seedV5();
      const db = await openCurrent();
      const hidden = { id: 'food-2', name: 'Shake', proteinPerPortion: 24, credit: 'Open Food Facts', source: 'online', hidden: true };
      const nutrition = {
        protein: true,
        creatine: true,
        target: { kind: 'fixed', grams: 140 },
        quick: [15, 25, 40],
        creatineRoutine: {
          slots: [
            { id: 'a', when: 'morning', days: 'every', grams: 5, remindAt: '08:00' },
            { id: 'b', when: 'preWorkout', days: 'workout', grams: 3 },
          ],
          cycle: { onDays: 30, offDays: 30, from: '2026-03-01' },
        },
        onlineLookup: true,
      };
      await db.proteinEntries.bulkPut([entry, { id: 'p2', date: '2026-03-03', grams: 30 }] as never);
      await db.foods.bulkPut([food, hidden] as never);
      await db.creatineDoses.bulkPut([dose, { id: 'c2', date: '2026-03-03', grams: 5 }] as never);
      await db.settings.update('main', { nutrition } as never);
      const { exportBackup, restoreBackup } = await import('./backup');
      const text = await (await exportBackup()).text();
      expect(JSON.parse(text).version).toBe(6);
      await db.proteinEntries.clear();
      await db.foods.clear();
      await db.creatineDoses.clear();
      await db.settings.update('main', { nutrition: undefined } as never);
      expect(await restoreBackup(text)).toEqual({ workouts: 1, dropped: 0 });
      expect(await db.proteinEntries.toArray()).toEqual([entry, { id: 'p2', date: '2026-03-03', grams: 30 }]);
      expect(await db.foods.toArray()).toEqual([food, hidden]);
      expect(await db.creatineDoses.toArray()).toEqual([dose, { id: 'c2', date: '2026-03-03', grams: 5 }]);
      expect((await db.settings.get('main'))?.nutrition).toEqual(nutrition);
      db.close();
    });

    it('drops an entry with no day or grams out of bounds, and a bad or blank-labelled food snapshot, time or field from one it keeps', async () => {
      await seedV1();
      const db = await openCurrent();
      const { restoreBackup } = await import('./backup');
      const proteinEntries = [
        entry,
        { id: 'p2', grams: 20 },
        { id: 'p3', date: '2026-02-30', grams: 20 },
        { id: 'p4', date: '2026-03-02', grams: 0 },
        { id: 'p5', date: '2026-03-02', grams: 900 },
        { id: 'p6', date: '2026-03-02', grams: '20' },
        { date: '2026-03-02', grams: 20 },
        { id: 'p7', date: '2026-03-02', grams: 400, time: '24:00', at: 'now', food: { id: 'food-1' }, future: 1 },
        { id: 'p8', date: '2026-03-02', grams: 12.5, time: '8:15', food: { id: 'food-1', label: 'Quark', amountG: 0, portions: -1 } },
        { id: 'p9', date: '2026-03-02', grams: 10, time: '23:59', food: { id: '', label: 'Quark' } },
        { id: 'p10', date: '2026-03-02', grams: 15, food: { id: 'food-1', label: '  ' } },
      ];
      const text = backup(6, { proteinEntries });
      expect(await restoreBackup(text)).toEqual({ workouts: 1, dropped: 6 });
      expect(await db.proteinEntries.toArray()).toEqual([
        entry,
        { id: 'p10', date: '2026-03-02', grams: 15 },
        { id: 'p7', date: '2026-03-02', grams: 400, future: 1 },
        { id: 'p8', date: '2026-03-02', grams: 12.5, food: { id: 'food-1', label: 'Quark' } },
        { id: 'p9', date: '2026-03-02', grams: 10, time: '23:59' },
      ]);
      db.close();
    });

    it('drops a food with no name, a blank one or no protein value, strips a bad barcode, and reads an unknown source as own', async () => {
      await seedV1();
      const db = await openCurrent();
      const { restoreBackup } = await import('./backup');
      const foods = [
        food,
        { id: 'food-2', name: 'Water', source: 'own' },
        { id: 'food-3', name: 'Odd', proteinPer100: 120, proteinPerPortion: -3, source: 'own' },
        { id: 'food-4', proteinPer100: 10, source: 'own' },
        { id: 'food-5', name: 'Skyr', proteinPer100: 11, portionG: 0, barcode: '1234', source: 'shop', credit: 7, hidden: 'yes' },
        { id: 'food-6', name: 'Bar', proteinPerPortion: 20, portionG: 50, barcode: ' 4000-0000-0000-2 ', source: 'catalog' },
        { id: 'food-7', name: 'Tofu', proteinPer100: 15, barcode: '123456789012345', source: 'online' },
        { id: 'food-8', name: '', proteinPer100: 10, source: 'own' },
        { id: 'food-9', name: '   ', proteinPer100: 10, source: 'own' },
      ];
      expect(await restoreBackup(backup(6, { foods }))).toEqual({ workouts: 1, dropped: 5 });
      expect(await db.foods.toArray()).toEqual([
        food,
        { id: 'food-5', name: 'Skyr', proteinPer100: 11, source: 'own' },
        { id: 'food-6', name: 'Bar', proteinPerPortion: 20, portionG: 50, barcode: '4000000000002', source: 'catalog' },
        { id: 'food-7', name: 'Tofu', proteinPer100: 15, source: 'online' },
      ]);
      db.close();
    });

    it('drops a dose with no day or grams out of bounds, and a bad time or slot from one it keeps', async () => {
      await seedV1();
      const db = await openCurrent();
      const { restoreBackup } = await import('./backup');
      const creatineDoses = [
        dose,
        { id: 'c2', grams: 5 },
        { id: 'c3', date: '2026-03-02', grams: 0 },
        { id: 'c4', date: '2026-03-02', grams: 60 },
        { id: 'c5', date: '2026-03-02', grams: 20, time: 'morning', slot: 3 },
      ];
      expect(await restoreBackup(backup(6, { creatineDoses }))).toEqual({ workouts: 1, dropped: 3 });
      expect(await db.creatineDoses.toArray()).toEqual([dose, { id: 'c5', date: '2026-03-02', grams: 20 }]);
      db.close();
    });

    it('adds a backup’s entries, foods and doses once, and keeps a row already on the device as it is', async () => {
      await seedV5();
      const db = await openCurrent();
      const mine = { ...food, name: 'My quark', proteinPer100: 13 };
      await db.foods.put(mine as never);
      const { importHistory } = await import('./backup');
      const text = JSON.stringify({
        app: 'training',
        version: 6,
        exportedAt: '',
        data: { workouts: [], sets: [], proteinEntries: [entry], foods: [food, { id: 'food-2', name: 'Skyr', proteinPer100: 11, source: 'own' }], creatineDoses: [dose] },
      });
      await importHistory(text);
      await importHistory(text);
      expect(await db.proteinEntries.toArray()).toEqual([entry]);
      expect(await db.foods.toArray()).toEqual([mine, { id: 'food-2', name: 'Skyr', proteinPer100: 11, source: 'own' }]);
      expect(await db.creatineDoses.toArray()).toEqual([dose]);
      // A v5 file has none of them: importing it adds none and changes none.
      await importHistory(backup(5, {}));
      expect(await db.foods.count()).toBe(2);
      db.close();
    });

    it('leaves v5 data alone in a tab that a newer version overtakes', async () => {
      await seedV5();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const db = await openCurrent();
      const later = oldDb(7, V6);
      await later.open();
      await expect(db.proteinEntries.put({ id: 'p1', date: '2026-03-02', grams: 20 })).rejects.toThrow();
      expect(await later.table('proteinEntries').count()).toBe(0);
      expect(await later.table('planWeeks').count()).toBe(1);
      later.close();
      warn.mockRestore();
    });
  });

  it('lists every table in USER_TABLES, so backups miss nothing', async () => {
    const db = await openCurrent();
    const { USER_TABLES } = await import('./schema');
    expect(db.tables.map((table) => table.name).sort()).toEqual([...USER_TABLES].sort());
    db.close();
  });

  it('declares the current version as SCHEMA_VERSION', async () => {
    const db = await openCurrent();
    const { SCHEMA_VERSION } = await import('./schema');
    expect(db.verno).toBe(SCHEMA_VERSION);
    db.close();
  });
});
