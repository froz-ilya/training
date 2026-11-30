import Dexie from 'dexie';
import { db, DB_NAME, SCHEMA_VERSION, schemaVersionOf, USER_TABLES } from './schema';
import { MUSCLES } from '../catalog/exercises';
import { JOINTS } from '../catalog/joints';
import { fromISODate, isDay, isTime, toISODate } from '../dates';
import { gymsFromBaselines } from '../gyms';
import { normalizeSettings } from '../settings.svelte';
import type {
  Alias,
  Baseline,
  BodyWeight,
  CreatineDose,
  CustomExercise,
  Equipment,
  ExerciseNote,
  ExerciseSettings,
  Food,
  FoodSource,
  GearAnswer,
  Gym,
  LimitChoice,
  Limitation,
  LimitLevel,
  Load,
  Machine,
  PlanEdit,
  PlanWeek,
  ProteinEntry,
  Settings,
  StallRecord,
  Workout,
  WorkoutSet,
} from '../types';

export { isDay, schemaVersionOf };

/**
 * Runs before the main database opens, and before anything replaces the user's data.
 *
 * - Stored data newer than this code (an old cached app after an update): the app must not touch
 *   it, so startup stops and asks the user to update.
 * - Stored data older than this code: a schema upgrade is about to run, so a copy of everything
 *   goes into a separate database first. If an upgrade ever goes wrong, the copy can be restored
 *   from Settings.
 * - The copy can't be saved, most likely on a full disk: the upgrade doesn't run on its own, because
 *   the rule is a copy first. It can't simply refuse either, or a phone that's out of space would
 *   lock its owner out of their data. So preflight() reports 'copy-failed', with nothing changed
 *   yet, and main.ts asks: try again, save a backup file from the data as it is, or go on without a
 *   copy. A schema upgrade is one transaction, so even then a failure leaves the data as it was.
 *
 * Copies protect against a bad upgrade or a wrong restore. They live in the same browser storage
 * as the data, so deleting the app deletes them too: only a backup file survives that.
 */

export const SAFETY_DB_NAME = 'training-safety';
/** Copies kept; older ones are dropped. */
export const KEEP_COPIES = 3;

export type TableRows = Record<string, unknown[]>;

export interface SafetyCopy {
  id?: number;
  /** Schema version of the data in the copy. */
  version: number;
  createdAt: number;
  /** Table name → rows. */
  tables: TableRows;
}

function safetyDb(): Dexie {
  const safety = new Dexie(SAFETY_DB_NAME);
  safety.version(1).stores({ copies: '++id' });
  return safety;
}

/** The schema version of the data on this device; null when there's none yet. */
async function installedVersion(): Promise<number | null> {
  if (!(await Dexie.exists(DB_NAME))) return null;
  const installed = new Dexie(DB_NAME);
  await installed.open();
  try {
    return schemaVersionOf(installed.verno);
  } finally {
    installed.close();
  }
}

/** The data as it is on this device, read without upgrading it. */
export async function readInstalled(): Promise<{ version: number; tables: TableRows }> {
  const installed = new Dexie(DB_NAME);
  await installed.open();
  try {
    const tables: TableRows = {};
    for (const table of installed.tables) tables[table.name] = await table.toArray();
    return { version: schemaVersionOf(installed.verno), tables };
  } finally {
    installed.close();
  }
}

/** Saved settings, for the screens that show before the data may be opened. */
export async function readInstalledSettings(): Promise<Partial<Settings> | undefined> {
  const installed = new Dexie(DB_NAME);
  try {
    await installed.open();
    return await installed.table('settings').get('main');
  } catch {
    return undefined;
  } finally {
    installed.close();
  }
}

export type Preflight = 'ok' | 'update-needed' | 'copy-failed';

export async function preflight(): Promise<Preflight> {
  let version: number | null;
  try {
    version = await installedVersion();
  } catch (e) {
    // Storage that can't be read here can't be upgraded either, so this isn't a reason to stop.
    console.warn('preflight failed', e);
    return 'ok';
  }
  if (version === null || version === SCHEMA_VERSION) return 'ok';
  if (version > SCHEMA_VERSION) return 'update-needed';
  try {
    const { tables } = await readInstalled();
    await saveCopy({ version, createdAt: Date.now(), tables });
    return 'ok';
  } catch (e) {
    console.warn('safety copy failed', e);
    return 'copy-failed';
  }
}

async function saveCopy(copy: SafetyCopy): Promise<void> {
  const safety = safetyDb();
  try {
    await safety.table('copies').add(copy);
    const old = await safety.table('copies').toCollection().reverse().offset(KEEP_COPIES).primaryKeys();
    await safety.table('copies').bulkDelete(old);
  } finally {
    safety.close();
  }
}

/** Newest first. */
export async function listCopies(): Promise<SafetyCopy[]> {
  if (!(await Dexie.exists(SAFETY_DB_NAME))) return [];
  const safety = safetyDb();
  try {
    return await safety.table<SafetyCopy>('copies').toCollection().reverse().toArray();
  } finally {
    safety.close();
  }
}

/** Every user table as it stands now. */
export async function readAllTables(): Promise<TableRows> {
  const tables: TableRows = {};
  for (const name of USER_TABLES) tables[name] = await db.table(name).toArray();
  return tables;
}

/**
 * Before something replaces the data. A database with nothing but settings has nothing worth
 * keeping; any other row (a weigh-in, a protein entry, a food) is the user's and gets a copy.
 */
export async function saveCurrentCopy(): Promise<void> {
  const tables = await readAllTables();
  if (!USER_TABLES.some((name) => name !== 'settings' && tables[name].length)) return;
  await saveCopy({ version: SCHEMA_VERSION, createdAt: Date.now(), tables });
}


export const isRow = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isKey = (value: unknown) => (typeof value === 'string' && value !== '') || (typeof value === 'number' && Number.isFinite(value));
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isText = (value: unknown) => typeof value === 'string';
const isFlag = (value: unknown) => typeof value === 'boolean';
/** For a mark that's only ever stored as `true`. */
const isTrue = (value: unknown) => value === true;

const EQUIPMENT: Equipment[] = ['barbell', 'dumbbell', 'machine', 'cable', 'smith', 'bodyweight', 'other'];
const LOADS: Load[] = ['weight', 'body', 'time'];

/** The rows of a table that have their keys. A row without one can't be stored or found. */
const rows = <T>(tables: TableRows, name: string, ...keys: string[]): T[] => {
  const list = tables[name];
  return (Array.isArray(list) ? list : []).filter((row) => isRow(row) && keys.every((key) => isKey(row[key]))) as T[];
};

/** Optional fields go when they hold something the app can't read; the rest of the row stays. */
function dropBad<T extends object>(row: T, isGood: (value: unknown) => boolean, ...fields: (keyof T & string)[]): T {
  const clean = { ...row };
  for (const field of fields) if (field in clean && !isGood(clean[field])) delete clean[field];
  return clean;
}

function normalizeWorkout(w: Workout): Workout {
  const row = dropBad(dropBad(w, isText, 'note', 'rawText', 'sourceKey', 'gymId', 'slot'), isCount, 'startedAt', 'finishedAt');
  return {
    ...row,
    status: w.status === 'planned' || w.status === 'active' ? w.status : 'done',
    source: w.source === 'import' ? 'import' : 'app',
    updatedAt: isCount(w.updatedAt) ? w.updatedAt : 0,
  };
}

function normalizeSet(s: WorkoutSet): WorkoutSet {
  const row = dropBad(dropBad(dropBad(dropBad(s, isCount, 'seconds', 'level'), isFlag, 'failure'), isText, 'note', 'machineId'), isTrue, 'extra');
  return {
    ...row,
    entry: isCount(s.entry) ? s.entry : 0,
    order: isCount(s.order) ? s.order : 0,
    kind: s.kind === 'warmup' ? 'warmup' : 'work',
    weightKg: isCount(s.weightKg) ? s.weightKg : 0,
    reps: isCount(s.reps) ? s.reps : 0,
    done: isFlag(s.done) ? s.done : true,
  };
}

function normalizeCustom(c: CustomExercise): CustomExercise {
  const saved: Record<string, unknown> = isRow(c.names) ? c.names : {};
  const name = (lang: string) => (typeof saved[lang] === 'string' ? (saved[lang] as string) : '');
  const names = { ...saved, en: name('en'), de: name('de'), ru: name('ru') };
  // Sets can point at this exercise, so it stays. Its id is all that's left to call it.
  if (!names.en && !names.de && !names.ru) names.en = String(c.id);
  const row = dropBad(c, Array.isArray, 'aliases');
  return {
    ...row,
    names,
    muscle: MUSCLES.includes(c.muscle) ? c.muscle : 'fullBody',
    equipment: EQUIPMENT.includes(c.equipment) ? c.equipment : 'other',
    load: LOADS.includes(c.load) ? c.load : 'weight',
    compound: c.compound === true,
    createdAt: isCount(c.createdAt) ? c.createdAt : 0,
    ...(row.aliases ? { aliases: row.aliases.filter(isText) } : {}),
  };
}

function normalizeNote(n: ExerciseNote): ExerciseNote {
  const row = dropBad(dropBad(n, isText, 'text'), isRow, 'labels');
  return { ...row, tags: Array.isArray(n.tags) ? n.tags.filter(isText) : [] };
}

const LIMIT_LEVELS: LimitLevel[] = ['pause', 'careful'];
const LIMIT_CHOICES: LimitChoice[] = ['pause', 'careful', 'allowed'];

/**
 * A limitation needs its joint, its level and the day it starts: without one of them it can't say
 * what it limits or when, so the row goes. An end that isn't a day, or comes before the start, goes
 * and leaves it open-ended. Choices keep only exercises with a choice this code knows.
 */
function normalizeLimitations(tables: TableRows): Limitation[] {
  const known = rows<Limitation>(tables, 'limitations', 'id').filter(
    (l) => JOINTS.includes(l.joint) && LIMIT_LEVELS.includes(l.level) && isDay(l.from),
  );
  return known.map((l) => {
    const row = dropBad(dropBad(l, isText, 'note'), isRow, 'exercises');
    if ('until' in row && !(isDay(row.until) && row.until >= row.from)) delete row.until;
    if (!row.exercises) return row;
    const choices = Object.entries(row.exercises).filter(([id, choice]) => id !== '' && LIMIT_CHOICES.includes(choice));
    return { ...row, exercises: Object.fromEntries(choices) };
  });
}

const GEAR_ANSWERS: GearAnswer[] = ['yes', 'no'];
const isWeight = (value: unknown) => isCount(value) && value > 0;
/** A whole count of work sets the user can choose. */
const isWorkSets = (value: unknown) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 10;

/**
 * A gym needs the day it started, or it can't say which workouts were done there. Gear keeps the
 * answers it can read, under any id, since a newer build may know more gear than this one.
 *
 * A file from before gyms has none: like the upgrade on the device, each move to another gym in
 * its baselines becomes a gym. Their ids come from the date, so an import adds each one once.
 */
function normalizeGyms(tables: TableRows, baselines: Baseline[]): Gym[] {
  if (!Array.isArray(tables.gyms)) return gymsFromBaselines(baselines);
  return rows<Gym>(tables, 'gyms', 'id')
    .filter((g) => isDay(g.since))
    .map((g) => {
      const row = dropBad(dropBad(dropBad(g, isRow, 'gear'), isWeight, 'dumbbellMaxKg'), Array.isArray, 'missing');
      if (row.gear) row.gear = Object.fromEntries(Object.entries(row.gear).filter(([id, answer]) => id !== '' && GEAR_ANSWERS.includes(answer!)));
      if (row.missing) row.missing = row.missing.filter(isText);
      return { ...row, name: isText(g.name) ? g.name : '' };
    });
}

/** A machine needs its gym and its exercise. One whose gym is gone stays: its sets point at it. */
function normalizeMachines(tables: TableRows): Machine[] {
  return rows<Machine>(tables, 'machines', 'id', 'gymId', 'exerciseId').map((m) => {
    const row = dropBad(dropBad(dropBad(m, isText, 'name', 'setting'), isTrue, 'primary'), isWeight, 'maxKg');
    return { ...row, createdAt: isCount(m.createdAt) ? m.createdAt : 0 };
  });
}

/** The Monday of a day's week: the key of a plan week (as weekStart() in coach/summary.ts). */
const mondayOf = (value: string): string => {
  const day = fromISODate(value);
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return toISODate(day);
};
/** A slot's letter: A, B, C… */
const isSlotLetter = (value: unknown) => typeof value === 'string' && /^[A-Z]$/.test(value);
const isId = (value: unknown) => typeof value === 'string' && value !== '';
/** Whole workouts a week the plan can have, and the lengths it can pick (planner.ts). */
const isSlotCount = (value: unknown) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 6;
/** An option's length, as the planner gave it: its longest workout, up to MAX_LENGTH (planner.ts), which can be under the shortest setting. */
const isLength = (value: unknown) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 150;

/** An edit this code can read: a known kind, a slot letter and the ids it needs. Others go. */
function isEdit(value: unknown): value is PlanEdit {
  if (!isRow(value) || !isSlotLetter(value.slot) || !isId(value.exerciseId)) return false;
  if (value.kind === 'swap') return isId(value.with);
  return value.kind === 'remove' || value.kind === 'add';
}

/**
 * The plan's choices per week. A week is keyed by its Monday: a row under another day of the week
 * moves to its Monday, unless that week already has a row under its Monday (or an earlier one under
 * another day), and a key that isn't a day goes. An option that can't be read goes and the week reads
 * as the recommended one; edits keep the ones this code can read. One row a week.
 */
function normalizePlanWeeks(tables: TableRows): PlanWeek[] {
  const valid = rows<PlanWeek>(tables, 'planWeeks', 'week').filter((w) => isDay(w.week));
  const weeks = new Map<string, PlanWeek>();
  // Rows already under their Monday first (the last of a key, as before), so one under another day never takes their place.
  const onMonday = (w: PlanWeek) => mondayOf(w.week) === w.week;
  for (const w of [...valid.filter(onMonday), ...valid.filter((w) => !onMonday(w))]) {
    const week = mondayOf(w.week);
    if (weeks.has(week) && !onMonday(w)) continue;
    const row = dropBad(w, isSlotCount, 'slots');
    if ('minutes' in row && !isLength(row.minutes)) delete row.minutes;
    weeks.set(week, { ...row, week, edits: Array.isArray(w.edits) ? w.edits.filter(isEdit) : [] });
  }
  return [...weeks.values()].sort((a, b) => a.week.localeCompare(b.week));
}

/** The most protein one entry can hold, in grams. */
export const MAX_PROTEIN_G = 400;
/** The most protein 100 g of a food can hold. */
export const MAX_PROTEIN_PER_100 = 100;
/** The most creatine one dose can hold, in grams. */
export const MAX_CREATINE_DOSE_G = 50;
/** A barcode's length in digits: EAN-8 to GTIN-14. */
export const BARCODE_DIGITS = { min: 8, max: 14 } as const;

/** Text with something to show: a food's name, or the label of the food an entry came from. */
const isLabel = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const FOOD_SOURCES: FoodSource[] = ['own', 'catalog', 'online'];
const gramsUpTo = (max: number) => (value: unknown) => isWeight(value) && (value as number) <= max;

/**
 * Protein eaten. An entry needs its day and grams within bounds, or it says nothing. The food it
 * came from is a snapshot: one without a text id and a label that isn't blank goes, the entry stays.
 */
function normalizeProteinEntries(tables: TableRows): ProteinEntry[] {
  return rows<ProteinEntry>(tables, 'proteinEntries', 'id')
    .filter((e) => isDay(e.date) && gramsUpTo(MAX_PROTEIN_G)(e.grams))
    .map((e) => {
      const row = dropBad(dropBad(dropBad(e, isCount, 'at'), isTime, 'time'), (food) => isRow(food) && isId(food.id) && isLabel(food.label), 'food');
      return row.food ? { ...row, food: dropBad(row.food, isWeight, 'amountG', 'portions') } : row;
    });
}

/**
 * The user's foods. A food needs a name that isn't blank and some protein value to be of use. A barcode keeps its
 * digits, if there are 8 to 14 of them; a source this code doesn't know reads as the user's own.
 */
function normalizeFoods(tables: TableRows): Food[] {
  return rows<Food>(tables, 'foods', 'id').flatMap((f) => {
    if (!isLabel(f.name)) return [];
    const row = dropBad(
      dropBad(dropBad(dropBad(dropBad(f, gramsUpTo(MAX_PROTEIN_PER_100), 'proteinPer100'), isWeight, 'portionG'), gramsUpTo(MAX_PROTEIN_G), 'proteinPerPortion'), isText, 'credit'),
      isTrue,
      'hidden',
    );
    if (row.proteinPer100 === undefined && row.proteinPerPortion === undefined) return [];
    const digits = typeof f.barcode === 'string' ? f.barcode.replace(/\D/g, '') : '';
    const { barcode: _, ...rest } = row;
    return [
      {
        ...rest,
        ...(digits.length >= BARCODE_DIGITS.min && digits.length <= BARCODE_DIGITS.max && { barcode: digits }),
        source: FOOD_SOURCES.includes(f.source) ? f.source : 'own',
      },
    ];
  });
}

/** Creatine taken. A dose needs its day and grams within bounds. */
function normalizeCreatineDoses(tables: TableRows): CreatineDose[] {
  return rows<CreatineDose>(tables, 'creatineDoses', 'id')
    .filter((d) => isDay(d.date) && gramsUpTo(MAX_CREATINE_DOSE_G)(d.grams))
    .map((d) => dropBad(dropBad(d, isTime, 'time'), isText, 'slot'));
}

/**
 * Weigh-ins, one a day. Data from before the log only has the weight in settings, which held when
 * the data was saved: `day`, as the upgrade does for data on the device.
 */
function normalizeBodyWeights(tables: TableRows, settings: Settings[], day: string): BodyWeight[] {
  if (!Array.isArray(tables.bodyWeights)) {
    const kg = settings[0]?.bodyWeightKg ?? 0;
    return kg > 0 ? [{ date: day, kg }] : [];
  }
  const weights = rows<BodyWeight>(tables, 'bodyWeights', 'date').filter((w) => isDay(w.date) && isCount(w.kg) && w.kg > 0);
  return [...new Map(weights.map((w) => [w.date, w])).values()];
}

/**
 * Rows from any older version as today's code stores them, whatever a file says. Screens rely on
 * these shapes, so a bad value takes its default and an optional field that can't be read goes.
 * A row is only left out when nothing can be done with it: no key, or no day it belongs to. Sets
 * and workouts lend each other a missing date, because each keeps a copy. Fields this code doesn't
 * know, such as `title`, stay.
 *
 * Add a step here whenever a schema change adds a field or changes a format, so old backups and
 * safety copies keep restoring. `day` is when the data was saved, where that's known.
 */
export function normalizeTables(tables: TableRows, day = toISODate()): TableRows {
  const keyedSets = rows<WorkoutSet>(tables, 'sets', 'id', 'workoutId', 'exerciseId');
  const setDays = new Map(keyedSets.filter((s) => isDay(s.date)).map((s) => [s.workoutId, s.date]));
  const workouts = rows<Workout>(tables, 'workouts', 'id').flatMap((w) => {
    const date = isDay(w.date) ? w.date : setDays.get(w.id);
    return date ? [normalizeWorkout({ ...w, date })] : [];
  });
  const workoutDays = new Map(workouts.map((w) => [w.id, w.date]));
  const sets = keyedSets.flatMap((s) => {
    const date = isDay(s.date) ? s.date : workoutDays.get(s.workoutId);
    return date ? [normalizeSet({ ...s, date })] : [];
  });
  const exerciseSetting = (s: ExerciseSettings) =>
    dropBad(dropBad(dropBad(dropBad(s, isCount, 'stepKg', 'repLow', 'repHigh'), isText, 'machineSetting', 'goal'), isFlag, 'avoid', 'sometimes'), isWorkSets, 'workSets');
  const settings = rows<Settings>(tables, 'settings', 'id').map(normalizeSettings);
  const baselines = rows<Baseline>(tables, 'baselines', 'id', 'exerciseId').filter((b) => isDay(b.date));

  return {
    workouts,
    sets,
    customExercises: rows<CustomExercise>(tables, 'customExercises', 'id').map(normalizeCustom),
    aliases: rows<Alias>(tables, 'aliases', 'name', 'exerciseId'),
    exerciseSettings: rows<ExerciseSettings>(tables, 'exerciseSettings', 'exerciseId').map(exerciseSetting),
    baselines,
    stallRecords: rows<StallRecord>(tables, 'stallRecords', 'id', 'exerciseId', 'action').filter((r) => isDay(r.date)),
    settings,
    // Older files can have none.
    exerciseNotes: rows<ExerciseNote>(tables, 'exerciseNotes', 'id').map(normalizeNote),
    bodyWeights: normalizeBodyWeights(tables, settings, day),
    // Older files have none.
    limitations: normalizeLimitations(tables),
    // Older files have none: their gyms come from the baselines.
    gyms: normalizeGyms(tables, baselines),
    machines: normalizeMachines(tables),
    // Older files have none.
    planWeeks: normalizePlanWeeks(tables),
    // Older files have none.
    proteinEntries: normalizeProteinEntries(tables),
    foods: normalizeFoods(tables),
    creatineDoses: normalizeCreatineDoses(tables),
  };
}

/** How many rows of `source` normalizeTables() left out. A table it filled in has nothing left out. */
export function droppedRows(source: TableRows, tables: TableRows): number {
  return USER_TABLES.reduce((sum, name) => sum + Math.max(0, (Array.isArray(source[name]) ? source[name].length : 0) - tables[name].length), 0);
}

/** Swap everything for `tables` in one transaction: a failure leaves the data as it was. */
export async function replaceAllTables(tables: TableRows): Promise<void> {
  await db.transaction('rw', USER_TABLES.map((name) => db.table(name)), async () => {
    for (const name of USER_TABLES) {
      // Data without settings keeps the settings already on this device.
      if (name === 'settings' && !tables.settings.length) continue;
      await db.table(name).clear();
      await db.table(name).bulkPut(tables[name]);
    }
  });
}

/**
 * Put a copy back. The data it replaces becomes a copy of its own, so this can be undone.
 * Returns the number of rows that were left out as unusable.
 */
export async function restoreCopy(id: number): Promise<number> {
  const copy = (await listCopies()).find((c) => c.id === id);
  if (!copy) throw new Error(`No safety copy ${id}`);
  const tables = normalizeTables(copy.tables, toISODate(new Date(copy.createdAt)));
  await saveCurrentCopy();
  await replaceAllTables(tables);
  return droppedRows(copy.tables, tables);
}
