// Data saved by older app versions must open and work in the current one (see CLAUDE.md).
// Each test builds a database exactly as an old version stored it, then opens it with today's code.
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrainingDB } from './schema';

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
    const later = oldDb(4, V3);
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
    expect(db.verno).toBe(3);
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
    expect(JSON.parse(text).version).toBe(3);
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
    const later = oldDb(4, V3);
    await later.open();
    await expect(db.limitations.put({ id: 'l1', joint: 'knee', level: 'pause', from: '2026-03-01' })).rejects.toThrow();
    expect(await later.table('limitations').count()).toBe(0);
    expect(await later.table('workouts').toArray()).toEqual([v1Workout]);
    later.close();
    warn.mockRestore();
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
