import { gymOf } from './gyms';
import type { Equipment, Exercise, Gym, Machine, Workout } from './types';

/**
 * Which machine a set was done on, worked out from stored facts only. Each machine has its own
 * weights, records, comparisons and suggestions; muscles, the rotation and goals stay per exercise.
 *
 * A machine is known by a key. A named machine's key is its row id. The primary machine, the one
 * every set with no `machineId` was done on, has a fixed key that exists before any row does, so a
 * user who never adds a machine reads all history exactly as before.
 *
 * This module reads no database.
 */

/** Machines, cables and Smith machines differ from gym to gym. Free weights don't. */
const BY_GYM: readonly Equipment[] = ['machine', 'cable', 'smith'];

export const splitsByGym = (exercise: Pick<Exercise, 'equipment'>) => BY_GYM.includes(exercise.equipment);

const PRIMARY = 'primary';

/**
 * The key of an exercise's primary machine at a gym (undefined = the implicit gym). A free-weight
 * exercise shares one history across gyms, so its primary key ignores the gym.
 */
export function primaryKey(exercise: Pick<Exercise, 'equipment'>, gymId: string | undefined): string {
  return splitsByGym(exercise) ? `${PRIMARY}:${gymId ?? ''}` : PRIMARY;
}

export const isPrimaryKey = (key: string) => key === PRIMARY || key.startsWith(`${PRIMARY}:`);

/** Gyms and machine rows, which every machine key is read against. */
export interface MachineIndex {
  gyms: Gym[];
  machines: Map<string, Machine>;
}

export const machineIndex = (gyms: Gym[], machines: Machine[]): MachineIndex => ({ gyms, machines: new Map(machines.map((m) => [m.id, m])) });

export const NO_MACHINES: MachineIndex = { gyms: [], machines: new Map() };

/** The key of a machine row. */
export function keyOf(machine: Machine, exercise: Pick<Exercise, 'equipment'>): string {
  return machine.primary ? primaryKey(exercise, machine.gymId) : machine.id;
}

/**
 * The machine a set was done on: its `machineId` when that row exists for this exercise, else the
 * primary machine at the workout's gym. A `machineId` that points at no row reads as primary.
 */
export function machineOf(
  set: { machineId?: string },
  workout: Pick<Workout, 'date' | 'gymId'>,
  exercise: Pick<Exercise, 'id' | 'equipment'>,
  index: MachineIndex,
): string {
  const row = set.machineId === undefined ? undefined : index.machines.get(set.machineId);
  if (row && row.exerciseId === exercise.id) return keyOf(row, exercise);
  return primaryKey(exercise, gymOf(workout, index.gyms)?.id);
}

/** Whether a machine key belongs to a gym: a free-weight primary belongs to every gym. */
export function atGym(key: string, exercise: Pick<Exercise, 'equipment'>, gymId: string | undefined, index: MachineIndex): boolean {
  if (isPrimaryKey(key)) return key === primaryKey(exercise, gymId);
  return index.machines.get(key)?.gymId === gymId;
}

/** The row holding a machine's own facts: its own row, or for a primary key that gym's primary row. */
export function rowOf(key: string, exercise: Pick<Exercise, 'id'>, index: MachineIndex): Machine | undefined {
  if (!isPrimaryKey(key)) {
    const row = index.machines.get(key);
    return row?.exerciseId === exercise.id ? row : undefined;
  }
  if (key === PRIMARY) return undefined;
  const gymId = key.slice(PRIMARY.length + 1);
  for (const row of index.machines.values()) if (row.primary && row.exerciseId === exercise.id && row.gymId === gymId) return row;
  return undefined;
}

/**
 * Whether a machine can hold a weight cap. A free-weight exercise's shared primary isn't a machine:
 * its weights don't run out on one stack. Timed exercises have no weight to cap.
 */
export const canCap = (key: string, exercise: Pick<Exercise, 'load'>) => exercise.load !== 'time' && key !== PRIMARY;

/** The heaviest weight a machine has, when the user said. */
export function capOf(key: string, exercise: Pick<Exercise, 'id' | 'load'>, index: MachineIndex): number | undefined {
  return canCap(key, exercise) ? rowOf(key, exercise, index)?.maxKg : undefined;
}

/** The gym a machine is at: its row's, or the one in a primary key. Undefined = the implicit gym. */
export function gymOfMachine(key: string, index: MachineIndex): string | undefined {
  if (!isPrimaryKey(key)) return index.machines.get(key)?.gymId;
  const gymId = key.slice(PRIMARY.length + 1);
  return gymId || undefined;
}

/**
 * Other machines of the exercise at the same gym that have more weight than `cap`: no cap noted, or
 * a higher one. The picker's order.
 */
export function machinesWithRoom(
  key: string,
  exercise: Pick<Exercise, 'id' | 'equipment' | 'load'>,
  cap: number,
  index: MachineIndex,
): MachineChoice[] {
  const gymId = gymOfMachine(key, index);
  return machinesAt(exercise, gymId, [...index.machines.values()]).filter((choice) => {
    if (choice.key === key) return false;
    const other = choice.row?.maxKg;
    return other === undefined || other > cap;
  });
}

/** One machine of an exercise at a gym, as a picker lists it. */
export interface MachineChoice {
  key: string;
  /** Its row, when it has one. The primary machine may have none. */
  row?: Machine;
  primary: boolean;
  /** "Machine {n}" for one with no name: the primary is 1, the others follow in the order they were added. */
  number: number;
}

/** The machines of an exercise at a gym, the primary first. */
export function machinesAt(exercise: Pick<Exercise, 'id' | 'equipment'>, gymId: string | undefined, rows: Machine[]): MachineChoice[] {
  const own = rows.filter((m) => m.exerciseId === exercise.id && m.gymId === (gymId ?? ''));
  const primaryRow = own.find((m) => m.primary);
  const others = own.filter((m) => !m.primary).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  return [
    { key: primaryKey(exercise, gymId), ...(primaryRow && { row: primaryRow }), primary: true, number: 1 },
    ...others.map((row, i) => ({ key: row.id, row, primary: false, number: i + 2 })),
  ];
}

/**
 * A machine's setting, in the user's words. The primary machine's lives in
 * `exerciseSettings.machineSetting`, unless its row has its own.
 */
export function settingOf(choice: Pick<MachineChoice, 'row' | 'primary'>, machineSetting: string | undefined): string | undefined {
  return choice.row?.setting ?? (choice.primary ? machineSetting : undefined);
}

/**
 * The machine to read when nothing says which: the one of the latest session at the gym, else the
 * gym's primary. `sessions` are oldest first.
 */
export function defaultMachine(
  exercise: Pick<Exercise, 'id' | 'equipment'>,
  sessions: { machine: string }[],
  gymId: string | undefined,
  index: MachineIndex,
): string {
  for (let i = sessions.length - 1; i >= 0; i--) {
    if (atGym(sessions[i].machine, exercise, gymId, index)) return sessions[i].machine;
  }
  return primaryKey(exercise, gymId);
}

/** The gym the user trains at now: `settings.gymId` when it names a gym, else the latest by date. */
export function currentGym(gyms: Gym[], gymId: string, today: string): Gym | undefined {
  return gymOf({ date: today, gymId: gymId || undefined }, gyms);
}

/** One machine's history, as the exercise page's list reads it. */
export interface MachineSummary<S> {
  machine: string;
  /** The gym its sessions were at; undefined = the implicit gym. */
  gymId?: string;
  sessions: number;
  /** Its heaviest set since its latest change, or null. */
  best: S | null;
  lastDate?: string;
}

export interface MachineLine<S> {
  choice: MachineChoice;
  /** Its own setting; the exercise's `machineSetting` only for the current gym's primary machine. */
  setting?: string;
  history?: MachineSummary<S>;
}

export interface MachineGroup<S> {
  gymId?: string;
  current: boolean;
  lines: MachineLine<S>[];
}

/**
 * The exercise page's machine list: the gyms where the exercise was done, the current gym first,
 * then the others newest first, each with its machines in the picker's order. Sets with no
 * `machineId` belong to the primary machine of the gym whose dates hold them, so every gym listed
 * has its own sessions. A free-weight exercise shares its primary machine, which is listed once,
 * under the current gym. A machine row with no sessions is listed only at the current gym.
 */
export function machineList<S>(
  exercise: Pick<Exercise, 'id' | 'equipment'>,
  histories: MachineSummary<S>[],
  rows: Machine[],
  gyms: Gym[],
  machineSetting: string | undefined,
  currentGymId: string | undefined,
): MachineGroup<S>[] {
  const index = machineIndex(gyms, rows);
  const gymOfHistory = (h: MachineSummary<S>) => (isPrimaryKey(h.machine) && !splitsByGym(exercise) ? currentGymId : h.gymId);
  const gymIds = new Set(histories.map(gymOfHistory));
  if (rows.some((r) => !r.primary && r.exerciseId === exercise.id && r.gymId === (currentGymId ?? ''))) gymIds.add(currentGymId);
  const groups: MachineGroup<S>[] = [];
  for (const gymId of gymIds) {
    const current = gymId === currentGymId;
    const own = histories.filter((h) => gymOfHistory(h) === gymId);
    const choices = machinesAt(exercise, gymId, rows);
    const lines: MachineLine<S>[] = [];
    for (const choice of choices) {
      const history = own.find((h) => h.machine === choice.key);
      if (!history && (choice.primary || !current)) continue;
      const setting = choice.row?.setting ?? (choice.primary && current ? machineSetting : undefined);
      lines.push({ choice, ...(setting !== undefined && { setting }), ...(history && { history }) });
    }
    // History on a machine whose row is gone, or one from another gym's row, goes last.
    for (const history of own) {
      if (lines.some((l) => l.choice.key === history.machine)) continue;
      const row = index.machines.get(history.machine);
      const choice: MachineChoice = { key: history.machine, ...(row && { row }), primary: isPrimaryKey(history.machine), number: lines.length + 1 };
      lines.push({ choice, ...(row?.setting !== undefined && { setting: row.setting }), history });
    }
    if (lines.length) groups.push({ ...(gymId !== undefined && { gymId }), current, lines });
  }
  const since = (gymId: string | undefined) => gyms.find((g) => g.id === gymId)?.since ?? '';
  return groups.sort((a, b) => Number(b.current) - Number(a.current) || since(b.gymId).localeCompare(since(a.gymId)));
}
