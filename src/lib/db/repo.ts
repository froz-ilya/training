import Dexie from 'dexie';
import { db, newId } from './schema';
import { CATALOG, catalogExercise } from '../catalog/exercises';
import { mainGroups, type MuscleGroup } from '../catalog/groups';
import { bodyKg, effectiveRows } from '../coach/strength';
import { toISODate } from '../dates';
import { settings } from '../settings.svelte';
import { groupEntries } from '../workout/entries';
import { groupWork } from '../workout/title';
import { gymOf } from '../gyms';
import { atGym, currentGym, gymOfMachine, isPrimaryKey, keyOf, machineIndex, machineOf, primaryKey, rowOf, type MachineIndex } from '../machines';
import type { CustomExercise, Exercise, ExerciseNote, GearAnswer, Gym, Load, Machine, PlanEdit, PlanWeek, SetKind, Workout, WorkoutSet, WorkoutStatus } from '../types';

/**
 * Every change is written to IndexedDB as it happens, so closing the app mid-workout loses nothing.
 *
 * An exercise belongs to a workout through its sets: one `entry` number per exercise card. Once a
 * workout is done all its sets are done, so code reading history can rely on that.
 */

/**
 * Rows of finished workouts as the app reads them: see effectiveSets(). What's stored never changes,
 * so backups and exports keep the raw rows. Inside a transaction, that needs db.customExercises.
 */
export async function effectiveHistory(rows: WorkoutSet[]): Promise<WorkoutSet[]> {
  const loads = new Map<string, Load | undefined>();
  for (const id of new Set(rows.map((s) => s.exerciseId))) {
    loads.set(id, (catalogExercise(id) ?? (await db.customExercises.get(id)))?.load);
  }
  return effectiveRows(rows, (id) => loads.get(id), bodyKg(settings.bodyWeightKg));
}

/** What a delete removed, so "Undo" can put it back. */
export interface Snapshot {
  workouts: Workout[];
  sets: WorkoutSet[];
  notes?: ExerciseNote[];
  /** Sets the change added, which "Undo" takes out again. */
  added?: string[];
}

export function deleteWorkout(id: string): Promise<Snapshot> {
  return db.transaction('rw', db.workouts, db.sets, db.exerciseNotes, async () => {
    const workouts = await db.workouts.where('id').equals(id).toArray();
    const sets = await db.sets.where('workoutId').equals(id).toArray();
    const notes = await db.exerciseNotes.where('workoutId').equals(id).toArray();
    await db.workouts.bulkDelete(workouts.map((w) => w.id));
    await db.sets.bulkDelete(sets.map((s) => s.id));
    await db.exerciseNotes.bulkDelete(notes.map((n) => n.id));
    return { workouts, sets, notes };
  });
}

export function restoreSnapshot(snapshot: Snapshot): Promise<void> {
  return db.transaction('rw', db.workouts, db.sets, db.exerciseNotes, async () => {
    await db.workouts.bulkPut(snapshot.workouts);
    await db.sets.bulkPut(snapshot.sets);
    await db.exerciseNotes.bulkPut(snapshot.notes ?? []);
    await db.sets.bulkDelete(snapshot.added ?? []);
  });
}

// ---------- Workouts ----------

export interface NewWorkout {
  date?: string;
  status?: WorkoutStatus;
  /** The plan slot it's started from (Plan mode). */
  slot?: string;
}

export async function createWorkout(init: NewWorkout = {}): Promise<string> {
  const now = Date.now();
  const status = init.status ?? 'active';
  const workout: Workout = {
    id: newId(),
    date: init.date ?? toISODate(),
    status,
    source: 'app',
    updatedAt: now,
  };
  if (status === 'active') workout.startedAt = now;
  // The gym the user picked. With none picked the workout reads by date, which gives the same gym,
  // and one that points at no gym reads by date too (gymOf()).
  if (settings.gymId) workout.gymId = settings.gymId;
  if (init.slot) workout.slot = init.slot;
  await db.workouts.add(workout);
  return workout.id;
}

export function activeWorkout(): Promise<Workout | undefined> {
  return db.workouts.where('status').equals('active').first();
}

/** Starts a planned workout: it takes place today, whenever it was planned for. */
export function startWorkout(id: string): Promise<void> {
  return updateWorkout(id, { status: 'active', startedAt: Date.now(), date: toISODate() });
}

/** Sets a workout's fields; a new date also moves its sets, which keep a copy of it. */
export function updateWorkout(
  id: string,
  changes: Partial<Pick<Workout, 'date' | 'note' | 'status' | 'startedAt' | 'finishedAt'>>,
): Promise<void> {
  return db.transaction('rw', db.workouts, db.sets, db.exerciseNotes, async () => {
    await db.workouts.update(id, { ...changes, updatedAt: Date.now() });
    if (changes.date) {
      await db.sets.where('workoutId').equals(id).modify({ date: changes.date });
      await db.exerciseNotes.where('workoutId').equals(id).modify({ date: changes.date });
    }
  });
}

/**
 * Ends a workout. Sets not checked off are marked done or dropped, as `unchecked` says.
 * Returns false when nothing was left to keep, in which case the workout is gone.
 */
export function finishWorkout(id: string, unchecked: 'done' | 'discard' = 'done'): Promise<boolean> {
  return db.transaction('rw', db.workouts, db.sets, db.gyms, async () => {
    const sets = await db.sets.where('workoutId').equals(id).toArray();
    const open = sets.filter((s) => !s.done);
    if (unchecked === 'discard') await db.sets.bulkDelete(open.map((s) => s.id));
    else await db.sets.bulkPut(open.map((s) => ({ ...s, done: true })));
    if (unchecked === 'discard' && open.length === sets.length) {
      await db.workouts.delete(id);
      return false;
    }
    const now = Date.now();
    await db.workouts.update(id, { status: 'done', finishedAt: now, updatedAt: now });
    await clearMissingDone(id, sets.filter((s) => s.done).map((s) => s.exerciseId));
    return true;
  });
}

/** An exercise done at a gym where it was marked "This gym doesn't have it": the gym has it after all. */
async function clearMissingDone(workoutId: string, done: string[]): Promise<void> {
  const workout = await db.workouts.get(workoutId);
  const gym = workout && gymOf(workout, await db.gyms.toArray());
  if (!gym?.missing?.some((id) => done.includes(id))) return;
  const { missing, ...rest } = gym;
  const left = missing.filter((id) => !done.includes(id));
  await db.gyms.put(left.length ? { ...rest, missing: left } : rest);
}

/** A new active workout with the same exercises and numbers as a past one. */
export function repeatWorkout(id: string): Promise<string> {
  return db.transaction('rw', db.workouts, db.sets, db.customExercises, async () => {
    const source = await db.workouts.get(id);
    const copyId = await createWorkout();
    const date = toISODate();
    const rows = await db.sets.where('workoutId').equals(id).toArray();
    const sets = source?.status === 'done' ? await effectiveHistory(rows) : rows;
    // The copy keeps every set, but Focus's mark belongs to the plan it came from.
    await db.sets.bulkAdd(
      sets.map((s) => {
        const set: WorkoutSet = { ...s, id: newId(), workoutId: copyId, date, done: false };
        delete set.extra;
        return set;
      }),
    );
    return copyId;
  });
}

/** A workout written out in advance, such as the suggested next one. */
export interface WorkoutPlan {
  /** `machineId`: the machine the plan was worked out for, when it isn't the primary one. */
  exercises: { exerciseId: string; sets: PlannedSet[]; machineId?: string }[];
  /** The plan slot it comes from (Plan mode): stored on the workout, as a fact. */
  slot?: string;
}

export type PlannedSet = Pick<WorkoutSet, 'kind' | 'weightKg' | 'reps' | 'seconds' | 'level' | 'failure' | 'extra'>;

type RowBase = Pick<WorkoutSet, 'workoutId' | 'exerciseId' | 'date' | 'entry'> & { machineId?: string };

/** The machine a new row is on: none stored for the primary machine. */
const onMachine = (machineId: string | undefined) => (machineId === undefined ? {} : { machineId });

function planRows({ machineId, ...base }: RowBase, sets: PlannedSet[]): WorkoutSet[] {
  return sets.map((set, order) => {
    const row: WorkoutSet = { ...base, ...onMachine(machineId), id: newId(), order, kind: set.kind, weightKg: set.weightKg, reps: set.reps, done: false };
    if (set.seconds !== undefined) row.seconds = set.seconds;
    if (set.level !== undefined) row.level = set.level;
    if (set.failure) row.failure = true;
    if (set.extra) row.extra = true;
    return row;
  });
}

export function createFromPlan(plan: WorkoutPlan, status: 'active' | 'planned'): Promise<string> {
  return db.transaction('rw', db.workouts, db.sets, async () => {
    const id = await createWorkout({ status, ...(plan.slot && { slot: plan.slot }) });
    const date = (await db.workouts.get(id))?.date ?? toISODate();
    await db.sets.bulkAdd(
      plan.exercises.flatMap((exercise, entry) =>
        planRows({ workoutId: id, exerciseId: exercise.exerciseId, date, entry, machineId: exercise.machineId }, exercise.sets),
      ),
    );
    return id;
  });
}

/** How much of a suggestion a plan from today has to hold to still be that suggestion, edited. */
const SAME_PLAN_SHARE = 0.5;

/**
 * The planned workout to edit `plan` in. One with the same exercises is opened as it is, and so is
 * one from today that starts the same way and holds most of them, since that's this plan with the
 * user's changes in it. So editing again never adds a second copy, and any other type or variant
 * gets its own plan.
 */
export function planForEditing(plan: WorkoutPlan): Promise<string> {
  return db.transaction('rw', db.workouts, db.sets, async () => {
    const wanted = plan.exercises.map((e) => e.exerciseId);
    const today = toISODate();
    const planned = [];
    for (const workout of await db.workouts.where('status').equals('planned').toArray()) {
      const sets = await db.sets.where('workoutId').equals(workout.id).toArray();
      planned.push({ id: workout.id, slot: workout.slot, today: workout.date === today, ids: groupEntries(sets).map((e) => e.exerciseId) });
    }
    const same = (ids: string[]) => ids.join('|') === wanted.join('|');
    const edited = (ids: string[]) => ids[0] === wanted[0] && wanted.filter((id) => ids.includes(id)).length / wanted.length >= SAME_PLAN_SHARE;
    const fromToday = planned.filter((p) => p.today);
    const found = fromToday.find((p) => same(p.ids)) ?? fromToday.find((p) => edited(p.ids)) ?? planned.find((p) => same(p.ids));
    if (!found) return createFromPlan(plan, 'planned');
    // Opened for a plan slot: it's that slot's workout now, whatever slot (or none) it was planned for.
    if (plan.slot !== undefined && found.slot !== plan.slot) await db.workouts.update(found.id, { slot: plan.slot, updatedAt: Date.now() });
    await fillBlankEntries(found.id, plan);
    return found.id;
  });
}

const blank = (s: WorkoutSet) => !s.done && s.weightKg === 0 && s.reps === 0 && !s.seconds && s.level === undefined;
const hasNumbers = (sets: PlannedSet[]) => sets.some((s) => s.weightKg > 0 || s.reps > 0 || !!s.seconds || s.level !== undefined);

/**
 * A plan opened again takes the plan's numbers into an exercise whose sets are all still blank
 * (nothing done, nothing typed: 0 × 0), e.g. something new planned before its start could be worked
 * out. Anything the user typed or did stays as it is.
 */
async function fillBlankEntries(workoutId: string, plan: WorkoutPlan): Promise<void> {
  const sets = await db.sets.where('workoutId').equals(workoutId).toArray();
  const used = new Set<number>();
  for (const entry of groupEntries(sets)) {
    const index = plan.exercises.findIndex((e, i) => !used.has(i) && e.exerciseId === entry.exerciseId);
    if (index < 0) continue;
    used.add(index);
    const wanted = plan.exercises[index]!.sets;
    if (!entry.sets.every(blank) || !hasNumbers(wanted)) continue;
    await applyPlan(workoutId, entry.entry, wanted);
  }
}

/**
 * Swaps an exercise's unfinished sets for a suggestion; sets already done stay. With `keepExtras`, the
 * entry's Focus sets more (`extra`) stay as many as they are, at the numbers of the suggestion's last
 * work set (applySuggestion() in src/lib/coach/data.ts decides); without it, only the extras `sets` has.
 */
export function applyPlan(workoutId: string, entry: number, sets: PlannedSet[], { keepExtras = false }: { keepExtras?: boolean } = {}): Promise<Snapshot> {
  return db.transaction('rw', db.workouts, db.sets, async () => {
    const all = await db.sets.where('workoutId').equals(workoutId).toArray();
    const current = all.filter((s) => s.entry === entry).sort((a, b) => a.order - b.order);
    const first = current[0];
    if (!first) return { workouts: [], sets: [] };
    const lastWork = sets.filter((s) => s.kind === 'work' && !s.extra).at(-1);
    const extras = current.filter((s) => s.extra).length;
    const wanted = keepExtras && lastWork && extras ? [...sets.filter((s) => !s.extra), ...Array.from({ length: extras }, () => ({ ...lastWork, extra: true }))] : sets;
    const kept = current.filter((s) => s.done);
    // Sets already done count towards the plan: a finished warm-up isn't repeated. A done set more
    // counts against the plan's sets more first, and any left over against its work sets.
    const doneExtras = kept.filter((s) => s.extra).length;
    const plannedExtras = wanted.filter((s) => s.extra).length;
    const left = {
      warmup: kept.filter((s) => s.kind === 'warmup').length,
      work: kept.filter((s) => s.kind === 'work' && !s.extra).length + Math.max(0, doneExtras - plannedExtras),
      extra: Math.min(doneExtras, plannedExtras),
    };
    const slot = (set: { kind: SetKind; extra?: boolean }) => (set.extra && set.kind === 'work' ? 'extra' : set.kind);
    const remaining = wanted.filter((set) => !(left[slot(set)]-- > 0));
    const rows = planRows({ workoutId, exerciseId: first.exerciseId, date: first.date, entry, machineId: first.machineId }, remaining);
    const start = Math.max(-1, ...kept.map((s) => s.order)) + 1;
    // Open sets keep their ids, so the rows on screen change in place and a set's comment stays with it.
    const unfinished = current.filter((s) => !s.done);
    const open = { warmup: unfinished.filter((s) => slot(s) === 'warmup'), work: unfinished.filter((s) => slot(s) === 'work'), extra: unfinished.filter((s) => slot(s) === 'extra') };
    const placed = rows.map((row, i) => ({ ...row, id: (open[slot(row)].shift() ?? (row.kind === 'work' ? (slot(row) === 'extra' ? open.work : open.extra).shift() : undefined))?.id ?? row.id, order: start + i }));
    await db.sets.bulkDelete(unfinished.map((s) => s.id));
    await db.sets.bulkPut(placed);
    await touch(workoutId);
    // For "Undo": the open sets as they were, and the ids that weren't there before.
    const had = new Set(unfinished.map((s) => s.id));
    return { workouts: [], sets: unfinished, added: placed.map((s) => s.id).filter((id) => !had.has(id)) };
  });
}

async function touch(workoutId: string): Promise<void> {
  await db.workouts.update(workoutId, { updatedAt: Date.now() });
}

// ---------- Exercises in a workout ----------

export interface Performance {
  workoutId: string;
  date: string;
  sets: WorkoutSet[];
  /** Where the exercise came in that workout, from 1. */
  position: number;
  /** The machine it was done on (src/lib/machines.ts), when the search asked about machines. */
  machine?: string;
}

/** Gyms and machine rows, which machine keys are read against. */
export async function loadMachineIndex(): Promise<MachineIndex> {
  const [gyms, machines] = await Promise.all([db.gyms.toArray(), db.machines.toArray()]);
  return machineIndex(gyms, machines);
}

async function exerciseById(id: string): Promise<Exercise | undefined> {
  return catalogExercise(id) ?? (await db.customExercises.get(id));
}

/**
 * The latest finished workout with this exercise, on or before `before`, read as effectiveHistory()
 * reads it. Planned and active workouts don't count, and `excludeWorkoutId` leaves out the workout
 * being logged. `machine` keeps only the sets of that machine, or of the machines it accepts, since
 * each machine has its own numbers. Inside a transaction, that needs db.gyms, db.machines and
 * db.customExercises.
 */
export async function lastPerformance(
  exerciseId: string,
  {
    before = '9999-12-31',
    excludeWorkoutId,
    machine,
  }: { before?: string; excludeWorkoutId?: string; machine?: string | ((key: string) => boolean) } = {},
): Promise<Performance | null> {
  const rows = await db.sets
    .where('[exerciseId+date]')
    .between([exerciseId, Dexie.minKey], [exerciseId, before], true, true)
    .reverse()
    .toArray();
  const exercise = machine === undefined ? undefined : await exerciseById(exerciseId);
  const index = exercise ? await loadMachineIndex() : undefined;
  const wanted = typeof machine === 'string' ? (key: string) => key === machine : machine;
  const checked = new Set<string>();
  for (const row of rows) {
    if (row.workoutId === excludeWorkoutId || checked.has(row.workoutId)) continue;
    checked.add(row.workoutId);
    const workout = await db.workouts.get(row.workoutId);
    if (workout?.status !== 'done') continue;
    let sets = rows.filter((s) => s.workoutId === row.workoutId);
    let key: string | undefined;
    if (exercise && index && wanted) {
      const keyed = sets.map((s) => [s, machineOf(s, workout, exercise, index)] as const).filter(([, k]) => wanted(k));
      if (!keyed.length) continue;
      sets = keyed.map(([s]) => s);
      key = keyed[0][1];
      sets = sets.filter((_, i) => keyed[i][1] === key);
    }
    sets.sort((a, b) => a.entry - b.entry || a.order - b.order);
    const all = await db.sets.where('workoutId').equals(row.workoutId).toArray();
    const order = [...new Set(all.map((s) => s.entry))].sort((x, y) => x - y);
    const found: Performance = { workoutId: row.workoutId, date: row.date, sets: await effectiveHistory(sets), position: order.indexOf(sets[0].entry) + 1 };
    return key === undefined ? found : { ...found, machine: key };
  }
  return null;
}

/** Adds an exercise as a new card, filled in with last time's sets when there are any, leaving out Focus's extras. */
export function addExercise(workoutId: string, exerciseId: string): Promise<number> {
  return db.transaction('rw', [db.workouts, db.sets, db.customExercises, db.gyms, db.machines], async () => {
    const workout = await db.workouts.get(workoutId);
    if (!workout) throw new Error('No such workout');
    const existing = await db.sets.where('workoutId').equals(workoutId).toArray();
    const entry = Math.max(-1, ...existing.map((s) => s.entry)) + 1;
    const sets = await startingSets(workout, { workoutId, exerciseId, date: workout.date, entry, done: workout.status === 'done' });
    await db.sets.bulkAdd(sets);
    await touch(workoutId);
    return entry;
  });
}

/** What a new set keeps from the one it starts from. */
function copied(from: WorkoutSet, set: WorkoutSet): WorkoutSet {
  if (from.seconds !== undefined) set.seconds = from.seconds;
  if (from.level !== undefined) set.level = from.level;
  if (from.failure) set.failure = true;
  return set;
}

/**
 * A new exercise's sets: what was done last time at this workout's gym, on the machine used then,
 * without Focus's extra sets, or one empty set.
 */
async function startingSets(
  workout: Pick<Workout, 'date' | 'gymId'>,
  base: Pick<WorkoutSet, 'workoutId' | 'exerciseId' | 'date' | 'entry' | 'done'>,
): Promise<WorkoutSet[]> {
  const { last, machineId } = await startingPoint(workout, base);
  const usual = last?.sets.filter((s) => !s.extra) ?? [];
  const start = { ...base, ...onMachine(machineId) };
  return usual.length
    ? usual.map((s, order) => copied(s, { ...start, id: newId(), order, kind: s.kind, weightKg: s.weightKg, reps: s.reps }))
    : [{ ...start, id: newId(), order: 0, kind: 'work', weightKg: 0, reps: 0 }];
}

/**
 * Where a new exercise in a workout starts: last time at the workout's gym, and the machine row its
 * sets go on (none for the primary machine). `key` is the machine those sets then read as.
 */
async function startingPoint(
  workout: Pick<Workout, 'date' | 'gymId'>,
  base: Pick<WorkoutSet, 'workoutId' | 'exerciseId' | 'date'>,
): Promise<{ last: Performance | null; machineId?: string; key?: string }> {
  const exercise = await exerciseById(base.exerciseId);
  const index = await loadMachineIndex();
  const gymId = gymOf(workout, index.gyms)?.id;
  const last = await lastPerformance(base.exerciseId, {
    before: base.date,
    excludeWorkoutId: base.workoutId,
    // An exercise that's gone reads every session, as before machines.
    machine: exercise ? (key) => atGym(key, exercise, gymId, index) : undefined,
  });
  const machineId = last?.machine !== undefined && index.machines.has(last.machine) && !index.machines.get(last.machine)!.primary ? last.machine : undefined;
  return { last, ...onMachine(machineId), ...(exercise && { key: machineId ?? primaryKey(exercise, gymId) }) };
}

/** The machine an exercise added to a workout now would be on, as machineOf() reads its sets. */
export async function startingMachine(workoutId: string, exerciseId: string): Promise<string | undefined> {
  const workout = await db.workouts.get(workoutId);
  if (!workout) return undefined;
  return (await startingPoint(workout, { workoutId, exerciseId, date: workout.date })).key;
}

// ---------- Machines ----------

/**
 * The gym a workout was at, as a row a machine can belong to. With no gym for it yet (the implicit
 * gym of a device with no gyms, or history before the first gym) this creates that gym, from the
 * first workout's date, so everything the implicit gym covered stays together.
 */
async function gymFor(workout: Pick<Workout, 'date' | 'gymId'>): Promise<string> {
  const gyms = await db.gyms.toArray();
  const found = gymOf(workout, gyms);
  if (found) return found.id;
  const first = await db.workouts.orderBy('date').first();
  const since = first && first.date < workout.date ? first.date : workout.date;
  const id = newId();
  await db.gyms.add({ id, name: '', since });
  return id;
}

/** The gym the user trains at now, as a row: see gymFor(). */
export function currentGymRow(today = toISODate()): Promise<string> {
  return db.transaction('rw', db.gyms, db.workouts, async () => {
    const gym = currentGym(await db.gyms.toArray(), settings.gymId, today);
    return gym?.id ?? gymFor({ date: today });
  });
}

/** A new machine of an exercise at a gym, with no name: it reads as "Machine N". */
async function newMachine(exerciseId: string, gymId: string): Promise<Machine> {
  const machine: Machine = { id: newId(), gymId, exerciseId, createdAt: Date.now() };
  await db.machines.add(machine);
  return machine;
}

/**
 * Puts an exercise in a workout on another machine (`machineId`; none = the primary machine). Each
 * machine has its own numbers, so with nothing done yet the open sets start again from last time on
 * that machine, or with no weight on a machine never used: the user enters the first one. Sets
 * already done just move, since the user says that's where they were done.
 */
export function setEntryMachine(workoutId: string, entry: number, machineId: string | undefined): Promise<void> {
  return db.transaction('rw', [db.workouts, db.sets, db.customExercises, db.gyms, db.machines], async () => {
    const workout = await db.workouts.get(workoutId);
    const all = await db.sets.where('workoutId').equals(workoutId).toArray();
    const sets = all.filter((s) => s.entry === entry).sort((a, b) => a.order - b.order);
    if (!workout || !sets.length) return;
    const moved = sets.map((s) => {
      const set: WorkoutSet = { ...s, ...onMachine(machineId) };
      if (machineId === undefined) delete set.machineId;
      return set;
    });
    const exercise = await exerciseById(sets[0].exerciseId);
    if (workout.status === 'done' || sets.some((s) => s.done) || !exercise) {
      await db.sets.bulkPut(moved);
      return touch(workoutId);
    }
    const index = await loadMachineIndex();
    const row = machineId === undefined ? undefined : index.machines.get(machineId);
    const key = row ? row.id : primaryKey(exercise, gymOf(workout, index.gyms)?.id);
    const last = await lastPerformance(exercise.id, { before: workout.date, excludeWorkoutId: workoutId, machine: key });
    const usual = last?.sets.filter((s) => !s.extra) ?? [];
    const { exerciseId, date } = sets[0];
    const base = { workoutId, exerciseId, date, entry, done: false, ...onMachine(machineId) };
    // Open sets keep their ids, so the rows on screen change in place.
    const fresh = usual.length
      ? usual.map((s, order) => copied(s, { ...base, id: sets[order]?.id ?? newId(), order, kind: s.kind, weightKg: s.weightKg, reps: s.reps }))
      : moved.map((s) => ({ ...s, weightKg: 0 }));
    await db.sets.bulkDelete(sets.map((s) => s.id));
    await db.sets.bulkPut(fresh);
    await touch(workoutId);
  });
}

/** The gym of a workout, as a row machines can belong to: see gymFor(). */
export function workoutGymRow(workoutId: string): Promise<string> {
  return db.transaction('rw', db.gyms, db.workouts, async () => {
    const workout = await db.workouts.get(workoutId);
    return gymFor(workout ?? { date: toISODate() });
  });
}

// ---------- Gyms and their equipment ----------

/** Changes a gym's row, with `change` given the row as stored now. */
async function changeGym(gymId: string, change: (gym: Gym) => Gym): Promise<void> {
  await db.transaction('rw', db.gyms, async () => {
    const gym = await db.gyms.get(gymId);
    if (gym) await db.gyms.put(change(gym));
  });
}

/** A gym's answer for one piece of gear; none = don't know, which drops the stored answer. */
export function saveGearAnswer(gymId: string, gear: string, answer: GearAnswer | undefined): Promise<void> {
  return changeGym(gymId, (gym) => {
    const answers = { ...gym.gear };
    if (answer) answers[gear] = answer;
    else delete answers[gear];
    const { gear: _old, ...rest } = gym;
    return Object.keys(answers).length ? { ...rest, gear: answers } : rest;
  });
}

/** The heaviest dumbbells at a gym; none or not a positive weight removes it. */
export function saveDumbbellMax(gymId: string, kg: number | undefined): Promise<void> {
  return changeGym(gymId, ({ dumbbellMaxKg: _old, ...rest }) => (kg !== undefined && Number.isFinite(kg) && kg > 0 ? { ...rest, dumbbellMaxKg: kg } : rest));
}

export function renameGym(gymId: string, name: string): Promise<void> {
  return changeGym(gymId, (gym) => ({ ...gym, name: name.trim() }));
}

/**
 * The day the user started at a gym: workouts with no gym of their own read by it. It stays after the
 * gym before it and before the one after it (`sinceRange()`), or the gyms would swap or swallow each
 * other's history; false when it doesn't, and nothing is saved.
 */
export function saveGymSince(gymId: string, since: string): Promise<boolean> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) return Promise.resolve(false);
  return db.transaction('rw', db.gyms, async () => {
    const gym = await db.gyms.get(gymId);
    if (!gym) return false;
    const { after, before } = sinceRange(await db.gyms.toArray(), gymId);
    if ((after && since <= after) || (before && since >= before)) return false;
    await db.gyms.put({ ...gym, since });
    return true;
  });
}

/** The start days of the gyms either side of one, by start day: its own must fall strictly between. */
export function sinceRange(gyms: Gym[], gymId: string): { after?: string; before?: string } {
  const sorted = [...gyms].sort((a, b) => a.since.localeCompare(b.since) || a.id.localeCompare(b.id));
  const index = sorted.findIndex((g) => g.id === gymId);
  if (index < 0) return {};
  return { ...(index > 0 && { after: sorted[index - 1].since }), ...(index < sorted.length - 1 && { before: sorted[index + 1].since }) };
}

/** A new gym from today on, which becomes the one the user trains at. */
export async function addGym(name: string, since = toISODate()): Promise<string> {
  const id = newId();
  await db.transaction('rw', db.gyms, db.workouts, async () => {
    // The history before it stays together at the gym it was done at, as a row of its own.
    const first = await db.workouts.orderBy('date').first();
    if (first && first.date < since) await gymFor({ date: first.date });
    await db.gyms.add({ id, name: name.trim(), since });
  });
  return id;
}

/**
 * "This gym doesn't have it": marks an exercise missing at the gym of a workout (none: the gym the
 * user trains at now), creating the implicit gym's row first. Returns the gym's id and whether the mark is new, for undo.
 */
export function markMissing(exerciseId: string, workoutId?: string): Promise<{ gymId: string; added: boolean }> {
  return db.transaction('rw', db.gyms, db.workouts, async () => {
    const workout = workoutId ? await db.workouts.get(workoutId) : undefined;
    const current = workout ? undefined : currentGym(await db.gyms.toArray(), settings.gymId, toISODate());
    const id = current?.id ?? (await gymFor(workout ?? { date: toISODate() }));
    const gym = (await db.gyms.get(id))!;
    // Already marked: undo must leave that earlier mark alone.
    if (gym.missing?.includes(exerciseId)) return { gymId: id, added: false };
    await db.gyms.put({ ...gym, missing: [...(gym.missing ?? []), exerciseId] });
    return { gymId: id, added: true };
  });
}

/** Takes an exercise off a gym's missing list: the coach may suggest it there again. */
export function unmarkMissing(gymId: string, exerciseId: string): Promise<void> {
  return changeGym(gymId, ({ missing, ...rest }) => {
    const left = (missing ?? []).filter((id) => id !== exerciseId);
    return left.length ? { ...rest, missing: left } : rest;
  });
}

/** A new machine for an exercise in a workout, at the workout's gym; the exercise moves onto it. */
export function addMachineToEntry(workoutId: string, entry: number): Promise<string> {
  return db.transaction('rw', [db.workouts, db.sets, db.customExercises, db.gyms, db.machines], async () => {
    const workout = await db.workouts.get(workoutId);
    const set = await db.sets.where('workoutId').equals(workoutId).and((s) => s.entry === entry).first();
    if (!workout || !set) throw new Error('No such exercise in this workout');
    const machine = await newMachine(set.exerciseId, await gymFor(workout));
    await setEntryMachine(workoutId, entry, machine.id);
    return machine.id;
  });
}

/** Names a machine; an empty name goes back to "Machine N". The primary machine gets a row for it. */
export function renameMachine(exerciseId: string, gymId: string, machineId: string | undefined, name: string): Promise<void> {
  return db.transaction('rw', db.machines, async () => {
    const value = name.trim() || undefined;
    const row = machineId ? await db.machines.get(machineId) : await db.machines.where('gymId').equals(gymId).and((m) => m.exerciseId === exerciseId && m.primary === true).first();
    if (row) await db.machines.put({ ...row, name: value });
    else if (value) await db.machines.add({ id: newId(), gymId, exerciseId, primary: true, name: value, createdAt: Date.now() });
  });
}

/** What saveMachineMax() did, so it can be undone. */
export interface CapChange {
  /** The machine's key now: a primary machine of the implicit gym gets one with its new gym. */
  key: string;
  machineId: string;
  /** The cap before; none = there was none. */
  before?: number;
}

/**
 * Sets a machine's heaviest weight, or clears it with `maxKg` undefined. The primary machine gets a
 * row to hold it, as renaming does, and the implicit gym a row first (gymFor(), from `date`, a day
 * of the machine's own history). No set moves: sets with no `machineId` keep reading as primary.
 */
export function saveMachineMax(exerciseId: string, key: string, maxKg: number | undefined, date = toISODate()): Promise<CapChange | null> {
  return db.transaction('rw', [db.machines, db.gyms, db.workouts, db.customExercises], async () => {
    const exercise = await exerciseById(exerciseId);
    if (!exercise) return null;
    const index = await loadMachineIndex();
    let row = rowOf(key, exercise, index);
    if (!row && !isPrimaryKey(key)) return null;
    if (!row) {
      if (maxKg === undefined) return null;
      const gymId = gymOfMachine(key, index) ?? (await gymFor({ date }));
      row = { id: newId(), gymId, exerciseId, primary: true, createdAt: Date.now() };
    }
    const before = row.maxKg;
    const next: Machine = { ...row };
    if (maxKg === undefined) delete next.maxKg;
    else next.maxKg = maxKg;
    await db.machines.put(next);
    return { key: keyOf(next, exercise), machineId: next.id, ...(before !== undefined && { before }) };
  });
}

/** Puts a cap back as it was before saveMachineMax(). */
export async function undoMachineMax(change: CapChange): Promise<void> {
  const row = await db.machines.get(change.machineId);
  if (!row) return;
  const next: Machine = { ...row };
  if (change.before === undefined) delete next.maxKg;
  else next.maxKg = change.before;
  await db.machines.put(next);
}

/**
 * Saves a machine's setting. The primary machine's goes in `exerciseSettings.machineSetting`, as it
 * always has, so older backups and the field never part; its row then holds none of its own.
 */
export function saveMachineSetting(exerciseId: string, gymId: string | undefined, machineId: string | undefined, setting: string): Promise<void> {
  return db.transaction('rw', db.machines, db.exerciseSettings, async () => {
    const value = setting.trim() || undefined;
    const row = machineId ? await db.machines.get(machineId) : undefined;
    if (row && !row.primary) {
      await db.machines.put({ ...row, setting: value });
      return;
    }
    const saved = await db.exerciseSettings.get(exerciseId);
    await db.exerciseSettings.put({ ...saved, exerciseId, machineSetting: value });
    const primary = row ?? (gymId ? await db.machines.where('gymId').equals(gymId).and((m) => m.exerciseId === exerciseId && m.primary === true).first() : undefined);
    if (primary?.setting !== undefined) {
      const rest = { ...primary };
      delete rest.setting;
      await db.machines.put(rest);
    }
  });
}

/** What "Yes, another machine" did, so it can be undone: the new machine, and each moved set's machine before. */
export interface MachineMove {
  machineId: string;
  sets: { id: string; machineId?: string }[];
}

/**
 * "Yes, another machine": a new machine for the sets of `machine` from `from` on, at the gym of the
 * first of them. The sets before stay where they were. Nothing is deleted: the sets only change
 * machine, and undoMachineMove() puts them back.
 */
export function moveToNewMachine(exerciseId: string, machine: string, from: string): Promise<MachineMove | null> {
  return db.transaction('rw', [db.workouts, db.sets, db.customExercises, db.gyms, db.machines], async () => {
    const exercise = await exerciseById(exerciseId);
    if (!exercise) return null;
    const index = await loadMachineIndex();
    const rows = await db.sets.where('[exerciseId+date]').between([exerciseId, from], [exerciseId, Dexie.maxKey], true, true).toArray();
    const workouts = new Map((await db.workouts.bulkGet([...new Set(rows.map((s) => s.workoutId))])).flatMap((w) => (w ? [[w.id, w] as const] : [])));
    const moving = rows.filter((s) => workouts.has(s.workoutId) && machineOf(s, workouts.get(s.workoutId)!, exercise, index) === machine);
    if (!moving.length) return null;
    moving.sort((a, b) => a.date.localeCompare(b.date));
    const created = await newMachine(exerciseId, await gymFor(workouts.get(moving[0].workoutId)!));
    await db.sets.bulkPut(moving.map((s) => ({ ...s, machineId: created.id })));
    return { machineId: created.id, sets: moving.map((s) => ({ id: s.id, ...onMachine(s.machineId) })) };
  });
}

/**
 * Undoes moveToNewMachine(): each set still on the new machine goes back to the one it was on, and
 * the machine goes once no set is on it. A set the user moved again since stays where they put it.
 */
export function undoMachineMove(move: MachineMove): Promise<void> {
  return db.transaction('rw', db.sets, db.machines, async () => {
    const current = await db.sets.bulkGet(move.sets.map((s) => s.id));
    const back = move.sets.flatMap((before, i) => {
      const set = current[i];
      if (!set || set.machineId !== move.machineId) return [];
      const restored: WorkoutSet = { ...set, ...onMachine(before.machineId) };
      if (before.machineId === undefined) delete restored.machineId;
      return [restored];
    });
    await db.sets.bulkPut(back);
    const row = await db.machines.get(move.machineId);
    if (!row) return;
    const used = await db.sets.where('exerciseId').equals(row.exerciseId).and((s) => s.machineId === move.machineId).count();
    if (!used) await db.machines.delete(move.machineId);
  });
}

/**
 * Puts `exerciseId` in the place of the exercise at `entry`, with `planned` sets when given (what the
 * coach plans for it there: replaceAsPlanned() in src/lib/coach/data.ts), else the sets it would get
 * if added. Only for an exercise with nothing done yet, so no logged work is lost. Its comments go
 * with it, unless the workout has it a second time. `keepCount` keeps the card's number of warm-ups
 * and work sets (a grip swap is the same movement), with the new exercise's numbers.
 */
export function replaceExercise(workoutId: string, entry: number, exerciseId: string, planned?: PlannedSet[], keepCount = false): Promise<Snapshot> {
  return db.transaction('rw', [db.workouts, db.sets, db.exerciseNotes, db.customExercises, db.gyms, db.machines], async () => {
    const workout = await db.workouts.get(workoutId);
    if (!workout || workout.status === 'done') throw new Error('Workout is finished');
    const all = await db.sets.where('workoutId').equals(workoutId).toArray();
    const sets = all.filter((s) => s.entry === entry);
    if (!sets.length || sets.some((s) => s.done)) throw new Error('Exercise has done sets');
    const others = new Set(all.filter((s) => s.entry !== entry).map((s) => s.exerciseId));
    const old = sets[0].exerciseId;
    const notes = await db.exerciseNotes.where('workoutId').equals(workoutId).toArray();
    const removed = notes.filter((n) => n.exerciseId === old && !others.has(n.exerciseId));
    const base = { workoutId, exerciseId, date: workout.date, entry };
    const rows = planned?.length
      ? planRows({ ...base, machineId: (await startingPoint(workout, base)).machineId }, planned)
      : await startingSets(workout, { ...base, done: false });
    const added = inPlaceOf(keepCount ? asMany(rows, sets) : rows, sets);
    await db.sets.bulkDelete(sets.map((s) => s.id));
    await db.exerciseNotes.bulkDelete(removed.map((n) => n.id));
    await db.sets.bulkAdd(added);
    await touch(workoutId);
    // Undo puts the old rows back and removes only the ids that weren't theirs.
    const had = new Set(sets.map((s) => s.id));
    return { workouts: [], sets, notes: removed, added: added.map((s) => s.id).filter((id) => !had.has(id)) };
  });
}

/**
 * `rows` under the ids of the sets they replace, warm-ups for warm-ups and work for work, so the rows
 * on screen change in place and an undo taken later overwrites them instead of adding to them.
 */
function inPlaceOf(rows: WorkoutSet[], old: WorkoutSet[]): WorkoutSet[] {
  const ids = (kind: SetKind) => old.filter((s) => s.kind === kind).sort((a, b) => a.order - b.order).map((s) => s.id);
  const free = { warmup: ids('warmup'), work: ids('work') };
  return rows.map((row) => ({ ...row, id: free[row.kind].shift() ?? row.id }));
}

/**
 * `rows` with as many warm-ups and work sets as `old` has: extra ones go from the end, missing ones
 * repeat the last of their kind (the old card's, when `rows` has none). The old sets more (`extra`)
 * stay marked, so the usual set count still leaves them out.
 */
function asMany(rows: WorkoutSet[], old: WorkoutSet[]): WorkoutSet[] {
  return (['warmup', 'work'] as const)
    .flatMap((kind) => {
      const was = old.filter((s) => s.kind === kind).sort((a, b) => a.order - b.order);
      const now = rows.filter((s) => s.kind === kind);
      const source = now.length ? now : was.map((s) => ({ ...s, exerciseId: rows[0]!.exerciseId, machineId: rows[0]!.machineId }));
      const extras = was.filter((s) => s.extra).length;
      return was.map((_, i) => {
        const { extra: _x, ...row } = source[Math.min(i, source.length - 1)]!;
        return { ...row, id: newId(), ...(i >= was.length - extras && { extra: true }) };
      });
    })
    .map((row, order) => ({ ...row, order }));
}

export function removeExercise(workoutId: string, entry: number): Promise<Snapshot> {
  return db.transaction('rw', db.workouts, db.sets, db.exerciseNotes, async () => {
    const all = await db.sets.where('workoutId').equals(workoutId).toArray();
    const sets = all.filter((s) => s.entry === entry);
    const others = new Set(all.filter((s) => s.entry !== entry).map((s) => s.exerciseId));
    const exerciseId = sets[0]?.exerciseId;
    const notes = await db.exerciseNotes.where('workoutId').equals(workoutId).toArray();
    // The same exercise can appear twice in a workout; its comments stay with the one that's left.
    const removed = notes.filter((n) => n.exerciseId === exerciseId && !others.has(n.exerciseId));
    await db.sets.bulkDelete(sets.map((s) => s.id));
    await db.exerciseNotes.bulkDelete(removed.map((n) => n.id));
    await touch(workoutId);
    return { workouts: [], sets, notes: removed };
  });
}

/** Moves an exercise one place up (-1) or down (1). */
export function moveExercise(workoutId: string, entry: number, direction: -1 | 1): Promise<void> {
  return db.transaction('rw', db.workouts, db.sets, async () => {
    const all = await db.sets.where('workoutId').equals(workoutId).toArray();
    const entries = [...new Set(all.map((s) => s.entry))].sort((a, b) => a - b);
    const other = entries[entries.indexOf(entry) + direction];
    if (other === undefined) return;
    await db.sets.bulkPut(
      all
        .filter((s) => s.entry === entry || s.entry === other)
        .map((s) => ({ ...s, entry: s.entry === entry ? other : entry })),
    );
    await touch(workoutId);
  });
}

// ---------- Sets ----------

/** Adds a set to an exercise, starting from the numbers of the set before it. */
export function addSet(workoutId: string, entry: number): Promise<string> {
  return db.transaction('rw', db.workouts, db.sets, async () => {
    const workout = await db.workouts.get(workoutId);
    const all = await db.sets.where('workoutId').equals(workoutId).toArray();
    const sets = all.filter((s) => s.entry === entry).sort((a, b) => a.order - b.order);
    const previous = sets.at(-1);
    if (!workout || !previous) throw new Error('No such exercise in this workout');
    const set: WorkoutSet = {
      id: newId(),
      workoutId,
      exerciseId: previous.exerciseId,
      date: workout.date,
      entry,
      order: previous.order + 1,
      kind: 'work',
      weightKg: previous.weightKg,
      reps: previous.reps,
      done: workout.status === 'done',
    };
    if (previous.seconds !== undefined) set.seconds = previous.seconds;
    if (previous.level !== undefined) set.level = previous.level;
    if (previous.failure) set.failure = true;
    if (previous.machineId !== undefined) set.machineId = previous.machineId;
    await db.sets.add(set);
    await touch(workoutId);
    return set.id;
  });
}

export function updateSet(
  id: string,
  changes: Partial<Pick<WorkoutSet, 'weightKg' | 'reps' | 'seconds' | 'failure' | 'level' | 'kind' | 'done' | 'note'>>,
): Promise<void> {
  return db.transaction('rw', db.workouts, db.sets, async () => {
    const set = await db.sets.get(id);
    if (!set) return;
    await db.sets.update(id, changes);
    await touch(set.workoutId);
  });
}

export function removeSet(id: string): Promise<Snapshot> {
  return db.transaction('rw', db.workouts, db.sets, db.exerciseNotes, async () => {
    const set = await db.sets.get(id);
    if (!set) return { workouts: [], sets: [] };
    const notes = (await db.exerciseNotes.where('workoutId').equals(set.workoutId).toArray()).filter((n) => n.setId === id);
    await db.sets.delete(id);
    await db.exerciseNotes.bulkDelete(notes.map((n) => n.id));
    await touch(set.workoutId);
    return { workouts: [], sets: [set], notes };
  });
}

/** Takes several sets out of one workout at once; comments on them, and on exercises left with none, go too. */
export function removeSets(workoutId: string, ids: string[]): Promise<Snapshot> {
  return db.transaction('rw', db.workouts, db.sets, db.exerciseNotes, async () => {
    const all = await db.sets.where('workoutId').equals(workoutId).toArray();
    const gone = new Set(ids);
    const sets = all.filter((s) => gone.has(s.id));
    const left = new Set(all.filter((s) => !gone.has(s.id)).map((s) => s.exerciseId));
    const emptied = new Set(sets.map((s) => s.exerciseId).filter((id) => !left.has(id)));
    const notes = (await db.exerciseNotes.where('workoutId').equals(workoutId).toArray()).filter(
      (n) => emptied.has(n.exerciseId) || (n.setId !== undefined && gone.has(n.setId)),
    );
    await db.sets.bulkDelete(sets.map((s) => s.id));
    await db.exerciseNotes.bulkDelete(notes.map((n) => n.id));
    await touch(workoutId);
    return { workouts: [], sets, notes };
  });
}

/** Whether a write failed because the device is out of room. Dexie can wrap the original error. */
export function isStorageFull(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { name, inner, failures } = error as { name?: string; inner?: unknown; failures?: unknown };
  return name === 'QuotaExceededError' || isStorageFull(inner) || (Array.isArray(failures) && failures.some(isStorageFull));
}

// ---------- Comments ----------

export type NoteDraft = Omit<ExerciseNote, 'id'> & { id?: string };

/** Saves a comment; one with no tags and no text is removed. Returns the id, or null when removed. */
export async function saveNote(draft: NoteDraft): Promise<string | null> {
  const text = draft.text?.trim() || undefined;
  if (!draft.tags.length && !text) {
    if (draft.id) await db.exerciseNotes.delete(draft.id);
    return null;
  }
  const id = draft.id ?? newId();
  await db.exerciseNotes.put({ ...draft, id, text });
  return id;
}

export function deleteNote(id: string): Promise<void> {
  return db.exerciseNotes.delete(id);
}

// ---------- Lists ----------

export interface WorkoutSummary {
  exercises: number;
  sets: number;
  /** What it trained, for workoutTitle(). */
  groups: MuscleGroup[];
}

/** What a page of workouts holds, without reading the whole history. */
export async function summarize(workoutIds: string[]): Promise<Map<string, WorkoutSummary>> {
  const [sets, custom, workouts] = await Promise.all([
    db.sets.where('workoutId').anyOf(workoutIds).toArray(),
    db.customExercises.toArray(),
    db.workouts.bulkGet(workoutIds),
  ]);
  const exercises = new Map<string, Exercise>([...CATALOG, ...custom].map((e) => [e.id, e]));
  const perWorkout = new Map<string, WorkoutSet[]>(workoutIds.map((id) => [id, []]));
  const finished = new Set(workouts.filter((w) => w?.status === 'done').map((w) => w?.id));
  const history = await effectiveHistory(sets.filter((s) => finished.has(s.workoutId)));
  for (const set of [...history, ...sets.filter((s) => !finished.has(s.workoutId))]) perWorkout.get(set.workoutId)!.push(set);
  const summaries = new Map<string, WorkoutSummary>();
  for (const [id, rows] of perWorkout) {
    summaries.set(id, {
      exercises: new Set(rows.map((s) => s.entry)).size,
      sets: rows.length,
      // In workout order, so groups with equal sets read the same every time.
      groups: mainGroups(groupWork([...rows].sort((a, b) => a.entry - b.entry), exercises)),
    });
  }
  return summaries;
}

/** Finished workouts, newest first. */
export function finishedWorkouts(limit: number): Promise<Workout[]> {
  return db.workouts
    .orderBy('date')
    .reverse()
    .filter((w) => w.status === 'done')
    .limit(limit)
    .toArray();
}

/** Exercises from the latest workouts, most recent first. */
export async function recentExerciseIds(limit = 12): Promise<string[]> {
  const workouts = await db.workouts.orderBy('date').reverse().limit(20).toArray();
  const sets = await db.sets.where('workoutId').anyOf(workouts.map((w) => w.id)).toArray();
  sets.sort((a, b) => b.date.localeCompare(a.date) || a.entry - b.entry);
  return [...new Set(sets.map((s) => s.exerciseId))].slice(0, limit);
}

// ---------- Exercise details ----------

/** Saves the machine setting of an exercise; other fields of its settings stay as they are. */
export function setMachineSetting(exerciseId: string, machineSetting: string): Promise<void> {
  return db.transaction('rw', db.exerciseSettings, async () => {
    const saved = await db.exerciseSettings.get(exerciseId);
    await db.exerciseSettings.put({ ...saved, exerciseId, machineSetting: machineSetting || undefined });
  });
}

/** An exercise named during a workout, when the catalogue doesn't have it. */
export async function quickCustomExercise(name: string): Promise<string> {
  const exercise: CustomExercise = {
    id: `custom-${newId()}`,
    names: { en: name, de: name, ru: name },
    muscle: 'fullBody',
    equipment: 'other',
    load: 'weight',
    compound: false,
    createdAt: Date.now(),
  };
  await db.customExercises.add(exercise);
  return exercise.id;
}

// ---------- Plan weeks ----------

/** The user's choices for the week starting `week` (a Monday): none stored yet reads as no choices. */
export async function loadPlanWeek(week: string): Promise<PlanWeek> {
  return (await db.planWeeks.get(week)) ?? { week, edits: [] };
}

const sameEdit = (a: PlanEdit, b: PlanEdit) => a.kind === b.kind && a.slot === b.slot && a.exerciseId === b.exerciseId;

/** Picks an option for the week: its number of workouts, and with a pinned count its length. None = the recommended one. */
export function choosePlanOption(week: string, choice: { slots?: number; minutes?: number }): Promise<void> {
  return db.transaction('rw', db.planWeeks, async () => {
    const { slots: _, minutes: __, ...row } = await loadPlanWeek(week);
    await db.planWeeks.put({ ...row, ...(choice.slots !== undefined && { slots: choice.slots }), ...(choice.minutes !== undefined && { minutes: choice.minutes }) });
  });
}

/**
 * Adds a change to this week's plan. The same change again replaces the earlier one (a second swap
 * of an item keeps the latest). A change to something an earlier one put there changes that one
 * instead: removing an item the user added takes the add back, adding back an item the user removed
 * takes the remove back, removing an item swapped in removes the item it replaced, and swapping it
 * again swaps the item it replaced (back to it: no swap).
 */
export function addPlanEdit(week: string, edit: PlanEdit): Promise<void> {
  return db.transaction('rw', db.planWeeks, async () => {
    const row = await loadPlanWeek(week);
    const here = (e: PlanEdit) => e.slot === edit.slot;
    const added = edit.kind === 'remove' && row.edits.find((e) => here(e) && e.kind === 'add' && e.exerciseId === edit.exerciseId);
    const removed = edit.kind === 'add' && row.edits.find((e) => here(e) && e.kind === 'remove' && e.exerciseId === edit.exerciseId);
    const swappedIn = edit.kind !== 'add' && row.edits.find((e) => here(e) && e.kind === 'swap' && e.with === edit.exerciseId);
    let edits: PlanEdit[];
    if (added || removed) edits = row.edits.filter((e) => e !== (added || removed));
    else if (swappedIn && swappedIn.kind === 'swap') {
      const rest = row.edits.filter((e) => e !== swappedIn);
      const original = swappedIn.exerciseId;
      const instead: PlanEdit | undefined =
        edit.kind === 'remove' ? { kind: 'remove', slot: edit.slot, exerciseId: original } : edit.kind === 'swap' && edit.with !== original ? { ...edit, exerciseId: original } : undefined;
      edits = instead ? [...rest.filter((e) => !sameEdit(e, instead)), instead] : rest;
    } else edits = [...row.edits.filter((e) => !sameEdit(e, edit)), edit];
    await db.planWeeks.put({ ...row, edits });
  });
}

/** Takes a change to this week's plan back. */
export function removePlanEdit(week: string, edit: PlanEdit): Promise<void> {
  return db.transaction('rw', db.planWeeks, async () => {
    const row = await db.planWeeks.get(week);
    if (row) await db.planWeeks.put({ ...row, edits: row.edits.filter((e) => !sameEdit(e, edit)) });
  });
}

/** Puts a week's changes back as they were before a change, for its Undo. */
export function restorePlanEdits(week: string, edits: PlanEdit[]): Promise<void> {
  return db.transaction('rw', db.planWeeks, async () => {
    await db.planWeeks.put({ ...(await loadPlanWeek(week)), edits });
  });
}
