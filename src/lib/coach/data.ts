import { CATALOG, catalogExercise } from '../catalog/exercises';
import { groupOf, mainGroups, namingSets, type MuscleGroup } from '../catalog/groups';
import { combinedWork, regionsOf, weightOf, type RegionWork } from '../catalog/regions';
import { daysBetween, fromISODate, toISODate } from '../dates';
import { allSets, doneWorkouts } from '../db/historyCache';
import { applyPlan, effectiveHistory, lastPerformance, loadMachineIndex, loadPlanWeek, replaceExercise, startingMachine, type PlannedSet, type Snapshot, type WorkoutPlan } from '../db/repo';
import { difficultyPoints } from '../catalog/difficulty';
import { db, newId } from '../db/schema';
import { readPainHintDismissed } from '../limitations';
import { canCap, capOf, currentGym, defaultMachine, gymOfMachine, isPrimaryKey, machineIndex, machineOf, machinesWithRoom, type MachineChoice, type MachineIndex, type MachineSummary } from '../machines';
import { singleLimbOf } from '../catalog/singleLimb';
import { siblings } from '../catalog/families';
import { PLAN_MAX_DAYS, settings } from '../settings.svelte';
import { hasPain, isOffDay } from '../notes/tags';
import { groupEntries } from '../workout/entries';
import { workoutMinutes } from '../workout/format';
import { groupWork } from '../workout/title';
import type { Baseline, BodyRegion, Exercise, ExerciseNote, ExerciseSettings, Gym, Joint, Limitation, Machine, Muscle, PlanWeek, StallAction, StallRecord, Workout, WorkoutSet } from '../types';
import { bodyLoad, hasEnoughHistory, keptTrainingUntil, regionRange, type BodyLoad } from './balance';
import { compareExercise, pairSets, type ExerciseComparison } from './compare';
import { priorWork, type WorkoutRow } from './fatigue';
import { weekSets, type FocusHeld } from './focus';
import { expectedGapDays, weekProgress, weeklyFrequency, type WeekProgress } from './frequency';
import { activeOn, limitEffect, limitState, NO_LIMITS, notOffered, offerPreview, painHint, type LimitEffect, type LimitState } from './limits';
import type { PairingReason } from './pairing';
import { planNextType, skippedRotation, rotationTypeCount, typeGroups, type NextPick, type RotationWorkout, type TypeReason, type VariantReason } from './next';
import { coachGoals } from './mode';
import { alternateRange, capOptions, capRange, lighterWeekActive, MAX_WORK_SETS, needsOptions, resolveOutcomes } from './plateau';
import { countRecent, groupSummaries, type Count, type GroupSummary, type Overview } from './overview';
import { adjustPoints, entryRanks, learnPositionCost } from './position';
import { getSameMachine } from './sameMachine';
import { replacementOptions } from './standIn';
import { exerciseStatus, type ExerciseStatus } from './status';
import { doneAt, gearFromHistory, gymGear, ruledOut, workoutsAt, type GymGear } from './gym';
import { GEAR_IDS, gearOf, type GearId } from '../catalog/gear';
import { gymOf } from '../gyms';
import { periodKey, periodOf, periodProgress, weekdayCounts, weekStreak, within, type Period, type Progression, type ReviewKind } from './review';
import { atLatestLevel, bodyKg, comparableBefore, doneWork, isMeasured, leadSet, markHeldBack, repRange, restartDate, sinceBaseline, strengthPoints, type PriorWork, type RepRange, type Session, type SessionSet, type StrengthPoint } from './strength';
import { BREAK_MIN_DAYS, climbRange, suggestSets, usualWorkSets, type ReasonCode, type SetPlan, type Suggestion } from './suggest';
import { calendarWeeks, exerciseRecords, newBests, weeklyVolume, weekStart, type CalendarDay, type NewBest, type WeekVolume } from './summary';
import { lastWeekCarry, planMinutesPerSet, planWeek, pointsRoomFor, rankForSlot, usualPoints, type HeldWhy, type PlanItem, type PlannedWeek, type PlannerInput, type ReplaceFit } from './planner';
import { firstTimeStart } from './firstTime';
import { canStart, isEmptyWeek, slotCount, slotSets, upNextSlot } from './planView';
import { sometimesState } from './sometimes';
import { splitShort, weekState, type DoneWorkout, type SlotState, type WeekState } from './weekPlan';
import { regionWeek, weekGlance, weekStrip, type RegionWeekRow, type StripDay, type WeekGlance } from './week';
import {
  choseFewer,
  derivedSets,
  FAILURE_USER_SESSIONS,
  firstTimeSets,
  latestSetChoice,
  mainPlace,
  rangePlace,
  readSignals,
  setCount,
  stallSetAction,
  volumeHint,
  type RangePlace,
  type SetSource,
  type Signals,
  type VolumeHint,
} from './volume';

/** Everything the coach knows about one exercise. */
export interface ExerciseView {
  exercise: Exercise;
  /** The machine everything below reads (src/lib/machines.ts): each machine has its own numbers. */
  machine: string;
  /** All sessions on that machine, oldest first. */
  sessions: Session[];
  /** All sessions on every machine, oldest first: the history as it was done. */
  allSessions: Session[];
  /** Sessions since the latest machine or gym change, at the latest level. */
  compared: Session[];
  points: StrengthPoint[];
  setting?: ExerciseSettings;
  baselines: Baseline[];
  records: StallRecord[];
  status: ExerciseStatus;
  suggestion: Suggestion | null;
  /**
   * For an exercise never done on any machine: its first time from a family sibling's latest numbers
   * (`firstTimeStart()`), else null. `suggestion` stays null, so it still reads as new everywhere.
   */
  firstTime: Suggestion | null;
  /** What an active limitation does to this exercise today, if anything. */
  limit: LimitEffect;
  /** Workouts a week, and the days the rotation takes at that pace. */
  perWeek: number;
  expectedGapDays: number;
  /** The machine's weight cap, all of it worked out from `machines.maxKg` (src/lib/machines.ts). */
  cap: CapView;
  /** The work-set count and what the stored sets say about it (src/lib/coach/volume.ts). */
  volume: VolumeView;
}

/** How many work sets, where that count comes from, and the hint, if any. Nothing in it is stored. */
export interface VolumeView {
  sets: number;
  source: SetSource;
  signals: Signals;
  /** Where the exercise's main regions stand in their weekly range; none with too little history. */
  place?: RangePlace;
  /** The set-count plateau option the place calls for, while the exercise is stalled. */
  stall?: 'moreSets' | 'fewerSets';
  /** Before any dismissal: the logger reads those from localStorage. */
  hint: VolumeHint | null;
  /** The user's own count stands for one fewer set, so Focus adds none. */
  fewer: boolean;
}

/** A machine's heaviest weight and what follows from it. */
export interface CapView {
  /** The machine can hold a cap: not a free weight's shared history, not a timed exercise. */
  possible: boolean;
  /** The heaviest weight the machine has, when the user said. */
  maxKg?: number;
  /**
   * With no cap yet, while the suggestion asks for more than the heaviest weight done on this
   * machine: that weight, which "No more weight on this machine" offers as the cap.
   */
  offer?: number;
  /** The ways forward at the cap, the first one the suggestion (`capOptions()`); empty when not at it. */
  options: StallAction[];
  /** Other machines of the exercise at this gym with more weight. */
  room: MachineChoice[];
  /** The single-limb version of the exercise, when the catalogue has one. */
  singleLimb?: string;
}

/** What the coach knows about the user's training as a whole. */
interface Training {
  positionCost: number;
  perWeek: number;
  expectedGapDays: number;
  /** The user has marked failure on some set in their latest workouts (FAILURE_USER_SESSIONS). */
  failureUser: boolean;
  /** What each region got per week lately, as the body map reads it. */
  load: BodyLoad;
}

interface Stored {
  settings: Map<string, ExerciseSettings>;
  baselines: Map<string, Baseline[]>;
  records: Map<string, StallRecord[]>;
  limitations: Limitation[];
  machines: Machine[];
  index: MachineIndex;
}

/** What a set's machine is read by: the workout's date and gym. */
type WorkoutInfo = { date: string; gymId?: string; minutes?: number };

/** The key of the machine each set was done on. */
function machineKeys(rows: WorkoutSet[], exercise: Exercise, workouts: Map<string, WorkoutInfo>, index: MachineIndex): Map<WorkoutSet, string> {
  return new Map(rows.map((s) => [s, machineOf(s, workouts.get(s.workoutId) ?? { date: s.date }, exercise, index)]));
}

/**
 * One machine's rows of an exercise: `wanted`, or the machine of the latest session at the gym the
 * user trains at now, else that gym's primary machine. With `latestIfNone`, an exercise never done
 * at the current gym reads the machine of its latest session instead, so a list of what the user
 * has done shows it by its latest real numbers.
 */
function machineRows(
  rows: WorkoutSet[],
  exercise: Exercise,
  workouts: Map<string, WorkoutInfo>,
  index: MachineIndex,
  today: string,
  wanted?: string,
  latestIfNone = false,
): { machine: string; rows: WorkoutSet[] } {
  const keys = machineKeys(rows, exercise, workouts, index);
  const ordered = [...rows].sort((a, b) => a.date.localeCompare(b.date) || a.entry - b.entry);
  const gym = currentGym(index.gyms, settings.gymId, today);
  let machine = wanted ?? defaultMachine(exercise, ordered.map((s) => ({ machine: keys.get(s)! })), gym?.id, index);
  let mine = rows.filter((s) => keys.get(s) === machine);
  if (!wanted && latestIfNone && !mine.length && ordered.length) {
    machine = keys.get(ordered[ordered.length - 1])!;
    mine = rows.filter((s) => keys.get(s) === machine);
  }
  return { machine, rows: mine };
}

/** An exercise's rows split by machine. */
function perMachine(rows: WorkoutSet[], exercise: Exercise, workouts: Map<string, WorkoutInfo>, index: MachineIndex): Map<string, WorkoutSet[]> {
  const keys = machineKeys(rows, exercise, workouts, index);
  return group(rows, (s) => keys.get(s)!);
}

/** A machine's id to store on new sets: none for a primary machine. */
const storedMachineId = (machine: string, index: MachineIndex) => (!isPrimaryKey(machine) && index.machines.has(machine) ? machine : undefined);

function group<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = groups.get(k);
    if (list) list.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}

type Ranks = ReturnType<typeof entryRanks>;
type NoteIndex = Map<string, ExerciseNote[]>;

const noteKey = (workoutId: string, exerciseId: string) => `${workoutId}:${exerciseId}`;
const noteIndex = (notes: ExerciseNote[]): NoteIndex => group(notes, (n) => noteKey(n.workoutId, n.exerciseId));

/** Whole workouts, for working out what came before an exercise in each. */
interface Surroundings {
  perWorkout: Map<string, WorkoutSet[]>;
  exercises: Map<string, Exercise>;
  body: number;
}

/** Finished sets into per-exercise sessions, oldest first. `ranks` covers whole workouts. */
function toSessions(sets: WorkoutSet[], ranks: Ranks, notes?: NoteIndex, around?: Surroundings): Session[] {
  const sorted = [...sets].sort((a, b) => a.date.localeCompare(b.date) || a.entry - b.entry || a.order - b.order);
  const sessions = new Map<string, Session>();
  for (const set of sorted) {
    let session = sessions.get(set.workoutId);
    if (!session) {
      const position = ranks.get(set.workoutId)?.get(set.entry) ?? 1;
      sessions.set(set.workoutId, (session = { workoutId: set.workoutId, date: set.date, position, sets: [] }));
      const own = notes?.get(noteKey(set.workoutId, set.exerciseId));
      if (own) {
        session.notes = own;
        session.offDay = isOffDay(own, settings.customTags);
        session.pain = hasPain(own);
      }
      const exercise = around?.exercises.get(set.exerciseId);
      if (around && exercise) {
        const prior = priorWork(exercise, around.perWorkout.get(set.workoutId) ?? [], set.entry, around.exercises, around.body);
        if (prior) session.priorWork = prior;
      }
    }
    session.sets.push({ kind: set.kind, weightKg: set.weightKg, reps: set.reps, seconds: set.seconds, failure: set.failure, level: set.level, extra: set.extra });
  }
  return markHeldBack([...sessions.values()]);
}

/** Finished work on every exercise, to see what a muscle did while one of them was away. */
interface Elsewhere {
  work: WorkoutSet[];
  exercises: Map<string, Exercise>;
  /** The workouts those sets are in, for the gym each set was at. */
  workouts?: Map<string, WorkoutInfo>;
}

const elsewhere = (sets: WorkoutSet[], exercises: Map<string, Exercise>, workouts?: Map<string, WorkoutInfo>): Elsewhere => ({
  work: sets.filter((s) => s.kind === 'work' && isMeasured(s)),
  exercises,
  ...(workouts && { workouts }),
});

function buildView(
  exercise: Exercise,
  { machine, sessions, allSessions = sessions }: { machine: string; sessions: Session[]; allSessions?: Session[] },
  stored: Stored,
  today: string,
  training: Training,
  others: Elsewhere,
  position?: number,
  prior?: PriorWork | null,
): ExerciseView {
  const body = bodyKg(settings.bodyWeightKg);
  const setting = stored.settings.get(exercise.id);
  const baselines = stored.baselines.get(exercise.id) ?? [];
  const records = stored.records.get(exercise.id) ?? [];
  const compared = atLatestLevel(sinceBaseline(sessions, baselines));
  const points = strengthPoints(compared, exercise.load, body);
  const ignoreFall = getSameMachine().has(exercise.id);
  const { positionCost, perWeek, expectedGapDays } = training;
  // History on another machine before the latest change still makes this a restart, not a start.
  const restartedOn = restartDate(allSessions, baselines);
  const latest = compared[compared.length - 1];
  const maxKg = capOf(machine, exercise, stored.index);
  const lead = latest && leadSet(latest);
  const atMax = maxKg !== undefined && !!lead && lead.weightKg >= maxKg;
  const status = exerciseStatus(points, { today, goal: setting?.goal, ignoreFall, positionCost, expectedGapDays, restartedOn, atMax });
  const keptUntil = latest && keptTrainingUntil(exercise, others.work, latest.date, today, others.exercises);
  const limit = limitEffect(exercise, activeOn(stored.limitations, today));
  const suggestion = suggestSets(exercise, compared, {
    today,
    setting,
    status,
    lighterWeek: lighterWeekActive(records, today),
    position,
    priorWork: prior,
    positionCost,
    expectedGapDays,
    keptUntil,
    body,
    // Paused but added by hand is the user's call, and it gets the same care as a careful one.
    careful: limit?.joint,
    maxKg,
  });
  const neverDone = !allSessions.some((s) => doneWork(s).length);
  const firstTime =
    !suggestion && neverDone
      ? firstTimeStart(exercise, others.work, others.exercises, {
          today,
          count: setCount(setting, allSessions, undefined, true).sets,
          setting,
          maxKg,
          body,
          // Machines and cables only from the gym this one is at: another gym is another stack.
          atGym: (set) => {
            const sibling = others.exercises.get(set.exerciseId);
            const key = sibling && machineOf(set, others.workouts?.get(set.workoutId) ?? { date: set.date }, sibling, stored.index);
            return !!key && gymOfMachine(key, stored.index) === gymOfMachine(machine, stored.index);
          },
        })
      : null;
  const shadow = limitShadow(exercise, stored.limitations, others.exercises, today);
  // No set-count hint while the plan eases off or the exercise is under a limitation or back from one.
  const held = shadow.own || status.state === 'returning' || (!!suggestion && HOLDS_BACK.includes(suggestion.reason));
  const volume = volumeView(exercise, compared, setting, records, status, today, training, { held, skewed: shadow.region });
  const cap = capView(exercise, machine, sessions, compared, setting, status, suggestion, stored, volume.place === 'high' || shadow.own);
  return { exercise, machine, sessions, allSessions, compared, points, setting, baselines, records, status, suggestion, firstTime, limit, perWeek, expectedGapDays, cap, volume };
}

/** How long a limitation still shapes the weekly reading after it ends: the body map's recent weeks. */
const LIMIT_SHADOW_DAYS = 28;

/**
 * Limitations active today or ended within LIMIT_SHADOW_DAYS. `own`: one touches this exercise, so it
 * gets no set-count hint. `region`: one touches an exercise for one of its main regions, so that
 * region's week reads short or low because of the limitation, not the plan, and its place isn't read.
 */
function limitShadow(exercise: Exercise, limitations: Limitation[], exercises: Map<string, Exercise>, today: string): { own: boolean; region: boolean } {
  const recent = limitations.filter((l) => l.from <= today && (l.until === undefined || daysBetween(l.until, today) < LIMIT_SHADOW_DAYS));
  if (!recent.length) return { own: false, region: false };
  if (limitEffect(exercise, recent)) return { own: true, region: true };
  const main = new Set(regionsOf(exercise).main);
  const region = [...exercises.values()].some((other) => regionsOf(other).main.some((r) => main.has(r)) && limitEffect(other, recent) !== null);
  return { own: false, region };
}

/** Where the exercise's main regions stand in their weekly range, or none with too little history. */
function placeOf(exercise: Exercise, load: BodyLoad): RangePlace | undefined {
  if (!hasEnoughHistory(load)) return undefined;
  const places = regionsOf(exercise).main.flatMap((region) => {
    const goal = settings.regionGoals[region];
    const row = load.regions.find((r) => r.region === region);
    return !row || goal === 'ignore' || goal === 'rare' ? [] : [rangePlace(row.perWeek, regionRange(region, goal))];
  });
  return places.length ? mainPlace(places) : undefined;
}

/** The count, the signals from the stored sets and the hint they lead to. */
function volumeView(
  exercise: Exercise,
  compared: Session[],
  setting: ExerciseSettings | undefined,
  records: StallRecord[],
  status: ExerciseStatus,
  today: string,
  training: Training,
  { held, skewed }: { held: boolean; skewed: boolean },
): VolumeView {
  const { sets, source } = setCount(setting, compared);
  const signals = readSignals({
    sessions: compared,
    load: exercise.load,
    today,
    // The user's own tags only: a session read as held back is what "easy sets" looks at.
    offDay: (s) => !!s.notes && isOffDay(s.notes, settings.customTags),
    failureUser: training.failureUser,
    since: latestSetChoice(records)?.date,
    expectedGapDays: training.expectedGapDays,
    climb: climbRange(exercise, compared, setting, settings.bodyWeightKg),
  });
  const place = skewed ? undefined : placeOf(exercise, training.load);
  // A choice since the latest session already answered the stall.
  const choice = latestSetChoice(records);
  const answered = !!choice && choice.date >= (compared.at(-1)?.date ?? '');
  const stall = place && !held && needsOptions(status) && !answered ? stallSetAction(place, sets) : undefined;
  return {
    sets,
    source,
    signals,
    ...(place && { place }),
    ...(stall && { stall }),
    hint: held ? null : volumeHint(signals, stall, sets),
    fewer: choseFewer(setting, records),
  };
}

/** The heaviest work set done on a machine, by weight. */
function heaviestOn(sessions: Session[]): number {
  return Math.max(0, ...sessions.flatMap((s) => doneWork(s).map((set) => set.weightKg)));
}

/** The work sets planned now: the user's own count, else the usual one. */
const plannedSets = (setting: ExerciseSettings | undefined, sessions: Session[]) => setting?.workSets ?? usualWorkSets(sessions);

function capView(
  exercise: Exercise,
  machine: string,
  sessions: Session[],
  compared: Session[],
  setting: ExerciseSettings | undefined,
  status: ExerciseStatus,
  suggestion: Suggestion | null,
  stored: Stored,
  high: boolean,
): CapView {
  const possible = canCap(machine, exercise);
  const maxKg = capOf(machine, exercise, stored.index);
  if (!possible) return { possible, options: [], room: [] };
  if (maxKg === undefined) {
    const heaviest = heaviestOn(sessions);
    const offer = suggestion && heaviest > 0 && suggestion.weightKg > heaviest ? { offer: heaviest } : {};
    return { possible, ...offer, options: [], room: [] };
  }
  const room = machinesWithRoom(machine, exercise, maxKg, stored.index);
  const avoided = avoidedIds(stored.settings);
  const sibling = singleLimbOf(exercise.id);
  // Not one the gym is known not to have (src/lib/coach/gym.ts).
  const gym = currentGym(stored.index.gyms, settings.gymId, toISODate());
  const singleLimb = sibling && !avoided.has(sibling) && !ruledOut({ id: sibling }, gym) ? sibling : undefined;
  const options =
    status.state === 'atMax'
      ? capOptions({ range: repRange(exercise, setting, compared), sets: plannedSets(setting, compared), singleLimb, roomElsewhere: room.length > 0, goal: setting?.goal, high })
      : [];
  return { possible, maxKg, options, room, ...(singleLimb && { singleLimb }) };
}

async function readStored(): Promise<Stored> {
  const [list, baselines, records, limitations, gyms, machines] = await Promise.all([
    db.exerciseSettings.toArray(),
    db.baselines.toArray(),
    db.stallRecords.toArray(),
    db.limitations.toArray(),
    db.gyms.toArray(),
    db.machines.toArray(),
  ]);
  return {
    settings: new Map(list.map((s) => [s.exerciseId, s])),
    baselines: group(baselines, (b) => b.exerciseId),
    records: group(records, (r) => r.exerciseId),
    limitations,
    machines,
    index: machineIndex(gyms, machines),
  };
}

/** Only sets from finished workouts count, and only the ones actually done. */
async function finishedSets(): Promise<{ sets: WorkoutSet[]; workouts: Map<string, WorkoutInfo> }> {
  const finished = await doneWorkouts();
  const workouts = new Map(finished.map((w) => [w.id, { date: w.date, minutes: workoutMinutes(w) ?? undefined, ...(w.gymId !== undefined && { gymId: w.gymId }) }]));
  const all = await allSets();
  return { sets: await effectiveHistory(all.filter((s) => s.done && workouts.has(s.workoutId))), workouts };
}

async function exerciseMap(): Promise<Map<string, Exercise>> {
  const custom = await db.customExercises.toArray();
  return new Map([...CATALOG, ...custom].map((e) => [e.id, e]));
}

/** What the user doesn't want suggested. */
function avoidedIds(saved: Map<string, ExerciseSettings>): Set<string> {
  return new Set([...saved.values()].filter((s) => s.avoid === true).map((s) => s.exerciseId));
}

/** What the limitations do today. Finished work and comments tell when chest pressing has come back. */
function limitsToday(stored: Stored, exercises: Map<string, Exercise>, today: string, sets: WorkoutSet[], notes: ExerciseNote[]): LimitState {
  return limitState(stored.limitations, exercises, today, sets.filter((s) => s.kind === 'work'), notes);
}

/**
 * What `gym` has (src/lib/coach/gym.ts), from what was done there and what the user said. Undefined
 * `gym` is the gym the user trains at now.
 */
function gearAt(stored: Stored, exercises: Map<string, Exercise>, sets: WorkoutSet[], workouts: Map<string, WorkoutInfo>, today: string, gym?: Gym | null): GymGear {
  const at = gym === undefined ? currentGym(stored.index.gyms, settings.gymId, today) : (gym ?? undefined);
  return gymGear(exercises.values(), at, doneAt(at, stored.index.gyms, sets, workouts), exercises);
}

/** What the user doesn't want suggested, and what the gym is known not to have: the coach treats both alike. */
const notWanted = (stored: Stored, gear: GymGear) => new Set([...avoidedIds(stored.settings), ...gear.no]);

/**
 * What the coach doesn't suggest today: avoided, missing at the gym, paused by a limitation, waiting
 * after one, or medium stress a pause doesn't offer (limits.ts, `notOffered()`). `gym`: the gym of the workout asking, else the one the user trains at now.
 */
async function loadUnsuggested(
  exercises: Map<string, Exercise>,
  gym?: Gym | null,
): Promise<{ avoid: Set<string>; gear: GymGear; sets: WorkoutSet[]; workouts: Map<string, WorkoutInfo>; joints: Joint[] }> {
  const [stored, { sets, workouts }, notes] = await Promise.all([readStored(), finishedSets(), db.exerciseNotes.toArray()]);
  const today = toISODate();
  const gear = gearAt(stored, exercises, sets, workouts, today, gym);
  const joints = [...new Set(activeOn(stored.limitations, today).map((l) => l.joint))];
  return { avoid: notOffered(notWanted(stored, gear), limitsToday(stored, exercises, today, sets, notes)), gear, sets, workouts, joints };
}

/** The ids of what the coach doesn't suggest today, for lists of similar exercises. */
export async function unsuggestedIds(): Promise<Set<string>> {
  return (await loadUnsuggested(await exerciseMap())).avoid;
}

/**
 * What the coach doesn't suggest today at a workout's gym: avoided, missing there, paused by a
 * limitation or waiting after one. The logger's grip chips leave these out.
 */
export async function unsuggestedAt(workoutId: string): Promise<Set<string>> {
  const [workout, gyms] = await Promise.all([db.workouts.get(workoutId), db.gyms.toArray()]);
  return (await loadUnsuggested(await exerciseMap(), workout ? (gymOf(workout, gyms) ?? null) : undefined)).avoid;
}

/** A replacement the picker offers; in Plan mode, with how it does for the week (`rankForSlot()`). */
export interface Replacement {
  exercise: Exercise;
  fresh: boolean;
  maybe?: true;
  fit?: ReplaceFit;
}

/** Replacements read before ranking by the week, so a better fit further down can come up. */
const REPLACE_POOL = 12;
/** Replacements the picker shows. */
const REPLACE_SHOWN = 4;

/**
 * What the coach offers in place of `exerciseId` in a workout, best first. `inWorkout` holds the
 * workout's other exercises, which aren't offered again. What the user has done comes first. What
 * the workout's gym (`workoutId`; none = the gym the user trains at now) is known not to have is left
 * out, and what it may not have is marked. Among the exercise's family, the grip that loads a joint
 * under an active limitation least comes first.
 *
 * In Plan mode, for an item of this week's plan (the slot the workout was started from, or `slot` on
 * the Week plan screen), they're ranked by what the item was meant to cover this week (`rankForSlot()`),
 * that order breaking ties, each with its line. History mode, and anything not in the plan, as above.
 */
export async function loadReplacements(exerciseId: string, inWorkout: string[], workoutId?: string, slot?: string): Promise<Replacement[]> {
  const exercises = await exerciseMap();
  const [workout, gyms] = await Promise.all([workoutId ? db.workouts.get(workoutId) : undefined, db.gyms.toArray()]);
  const gym = workout ? (gymOf(workout, gyms) ?? null) : undefined;
  const { avoid, gear, sets, workouts, joints } = await loadUnsuggested(exercises, gym);
  const exercise = exercises.get(exerciseId);
  if (!exercise) return [];
  const lastUsed = new Map<string, string>();
  for (const set of sets) {
    const date = workouts.get(set.workoutId)?.date ?? '';
    if (date > (lastUsed.get(set.exerciseId) ?? '')) lastUsed.set(set.exerciseId, date);
  }
  const done = [...lastUsed.keys()].sort((a, b) => lastUsed.get(a)!.localeCompare(lastUsed.get(b)!));
  const letter = slot ?? (workout && workout.date >= weekStart(toISODate()) ? workout.slot : undefined);
  const plan = letter !== undefined ? await loadWeekPlan() : null;
  const inPlan = plan?.state.slots.find((s) => s.letter === letter);
  const item = inPlan?.items.find((i) => i.exerciseId === exerciseId);
  if (!plan || !inPlan || !item) return replacementOptions(exercise, exercises, avoid, new Set(inWorkout), done, REPLACE_SHOWN, gear.maybe, joints);
  const options = replacementOptions(exercise, exercises, avoid, new Set(inWorkout), done, REPLACE_POOL, gear.maybe, joints);
  const needs = new Map(plan.planned.targets.map((target) => [target.region, target.need]));
  return rankForSlot(options, { exercise, sets: item.sets }, needs, pointsRoomFor(inPlan, exercise, plan.usualPoints, exercises)).slice(0, REPLACE_SHOWN);
}

/** The exercises the user doesn't want suggested, in no particular order. */
export async function avoidedExercises(): Promise<Exercise[]> {
  const [saved, exercises] = await Promise.all([db.exerciseSettings.filter((s) => s.avoid === true).toArray(), exerciseMap()]);
  return saved.flatMap((s) => exercises.get(s.exerciseId) ?? []);
}

/** What the user wants to do now and then. Not suggesting an exercise at all wins over that. */
function sometimesIds(saved: Map<string, ExerciseSettings>): Set<string> {
  return new Set([...saved.values()].filter((s) => s.sometimes === true && s.avoid !== true).map((s) => s.exerciseId));
}

/** The exercises the user wants to do now and then, in no particular order. */
export async function sometimesExercises(): Promise<Exercise[]> {
  const [saved, exercises] = await Promise.all([db.exerciseSettings.filter((s) => s.sometimes === true && s.avoid !== true).toArray(), exerciseMap()]);
  return saved.flatMap((s) => exercises.get(s.exerciseId) ?? []);
}

/** Finished workouts in date order, as the rotation sees them. */
function toRotation(sets: WorkoutSet[], workouts: Map<string, WorkoutInfo>): RotationWorkout[] {
  const perWorkout = group(sets, (s) => s.workoutId);
  const rotation: RotationWorkout[] = [];
  for (const [id, workout] of workouts) {
    const rows = (perWorkout.get(id) ?? []).sort((a, b) => a.entry - b.entry);
    const workSets: Record<string, number> = {};
    const extra: Record<string, number> = {};
    for (const row of rows) {
      if (row.kind !== 'work') continue;
      workSets[row.exerciseId] = (workSets[row.exerciseId] ?? 0) + 1;
      if (row.extra) extra[row.exerciseId] = (extra[row.exerciseId] ?? 0) + 1;
    }
    const exerciseIds = [...new Set(rows.map((s) => s.exerciseId))];
    rotation.push({ id, date: workout.date, exerciseIds, workSets, extra, ...(workout.minutes !== undefined && { minutes: workout.minutes }) });
  }
  return rotation.sort((a, b) => a.date.localeCompare(b.date));
}

interface Habits {
  positionCost: number;
  dates: string[];
  rotationTypes: number;
  failureUser: boolean;
  load: BodyLoad;
}

let habits: { key: string; value: Promise<Habits> } | null = null;

/** Worked out once a day, and again after each finished workout. */
function loadHabits(workouts: number, today: string): Promise<Habits> {
  const key = `${workouts}:${today}`;
  if (habits?.key !== key) habits = { key, value: learnHabits(today) };
  return habits.value;
}

/** Some set marked failure in the latest FAILURE_USER_SESSIONS workouts. */
function marksFailure(sets: WorkoutSet[], workouts: Map<string, WorkoutInfo>): boolean {
  const latest = new Set(
    [...workouts]
      .sort((a, b) => b[1].date.localeCompare(a[1].date))
      .slice(0, FAILURE_USER_SESSIONS)
      .map(([id]) => id),
  );
  return sets.some((s) => s.failure && latest.has(s.workoutId));
}

async function learnHabits(today: string): Promise<Habits> {
  const [{ sets, workouts }, exercises, index] = await Promise.all([finishedSets(), exerciseMap(), loadMachineIndex()]);
  const ranks = entryRanks(sets);
  const body = bodyKg(settings.bodyWeightKg);
  const points: StrengthPoint[][] = [];
  for (const [id, rows] of group(sets, (s) => s.exerciseId)) {
    const exercise = exercises.get(id);
    if (!exercise) continue;
    // Each machine has its own numbers, so a lighter machine isn't a later position.
    for (const own of perMachine(rows, exercise, workouts, index).values()) points.push(strengthPoints(toSessions(own, ranks), exercise.load, body));
  }
  return {
    positionCost: learnPositionCost(points),
    dates: [...workouts.values()].map((w) => w.date),
    rotationTypes: rotationTypeCount(toRotation(sets, workouts), exercises),
    failureUser: marksFailure(sets, workouts),
    load: bodyLoad(sets.filter((s) => s.kind === 'work' && isMeasured(s)), [...workouts.values()].map((w) => w.date), exercises, today),
  };
}

async function loadTraining(): Promise<Training> {
  const { positionCost, dates, rotationTypes, failureUser, load } = await loadHabits(await db.workouts.where('status').equals('done').count(), toISODate());
  const perWeek = weeklyFrequency(dates, settings.workoutsPerWeek);
  return { positionCost, perWeek, expectedGapDays: expectedGapDays(perWeek, rotationTypes), failureUser, load };
}

/** The user's minutes a work set, from their timed workouts. */
export async function loadMinutesPerSet(): Promise<number> {
  const { sets, workouts } = await finishedSets();
  return planMinutesPerSet(toRotation(sets, workouts));
}

/** The user's own cost of a later position. */
export async function loadPositionCost(): Promise<number> {
  return (await loadTraining()).positionCost;
}

/**
 * Earlier work planned before this exercise in today's workout, done or not, so the target doesn't
 * move as sets are ticked. The workout is the open one with this exercise at this place, the
 * active one first.
 */
async function plannedPriorWork(exercise: Exercise, position: number, exercises: Map<string, Exercise>): Promise<PriorWork | null> {
  const open = await db.workouts.where('status').anyOf('active', 'planned').toArray();
  for (const workout of open.sort((a, b) => a.status.localeCompare(b.status))) {
    const rows = await db.sets.where('workoutId').equals(workout.id).toArray();
    const entry = [...new Set(rows.map((s) => s.entry))].sort((a, b) => a - b)[position - 1];
    if (rows.find((s) => s.entry === entry)?.exerciseId !== exercise.id) continue;
    return priorWork(exercise, rows, entry, exercises, bodyKg(settings.bodyWeightKg));
  }
  return null;
}

/** Earlier work before an exercise, today and in the session it's compared with. */
export interface PriorWorkPair {
  today: PriorWork | null;
  previous: PriorWork | null;
}

/**
 * For the workout card. Today counts only sets already done above this card, and a live query of
 * this follows them as they're ticked.
 */
export async function loadPriorWork(exerciseId: string, workoutId: string, entry: number, previousWorkoutId: string): Promise<PriorWorkPair> {
  const exercises = await exerciseMap();
  const exercise = exercises.get(exerciseId);
  if (!exercise) return { today: null, previous: null };
  const body = bodyKg(settings.bodyWeightKg);
  const [rows, previousRows] = await Promise.all([
    db.sets.where('workoutId').equals(workoutId).toArray(),
    db.sets.where('workoutId').equals(previousWorkoutId).toArray(),
  ]);
  const previousEntry = Math.min(...previousRows.filter((s) => s.exerciseId === exerciseId).map((s) => s.entry));
  return {
    today: priorWork(exercise, rows.filter((s) => s.done), entry, exercises, body),
    previous: priorWork(exercise, previousRows, previousEntry, exercises, body),
  };
}

/**
 * Everything stored that loadExerciseView() reads for `id`, as one string, and nothing a tap in the
 * logger changes: of an open workout only which exercises and sets it holds, never weights, reps or
 * checks. Reading a view goes through the whole history, once per card, and a write has to wait for
 * it; so the logger's suggestion line follows this instead and loads only when it changes.
 */
export async function suggestionInputs(id: string): Promise<string> {
  const [done, open, notes, ...tables] = await Promise.all([
    doneWorkouts(),
    db.workouts.where('status').anyOf('active', 'planned').toArray(),
    db.exerciseNotes.where('exerciseId').equals(id).toArray(),
    db.exerciseSettings.toArray(),
    db.baselines.toArray(),
    db.stallRecords.toArray(),
    db.limitations.toArray(),
    db.gyms.toArray(),
    db.machines.toArray(),
    db.customExercises.toArray(),
    db.settings.toArray(),
  ]);
  const sets = await db.sets
    .where('workoutId')
    .anyOf(open.map((w) => w.id))
    .toArray();
  return JSON.stringify([
    // A finished workout's every change bumps its updatedAt.
    done.map((w) => [w.id, w.updatedAt]),
    open.map((w) => [w.id, w.status, w.date, w.gymId]),
    sets.map((s) => [s.id, s.exerciseId, s.entry, s.order, s.kind, s.reps > 0 || (s.seconds ?? 0) > 0, s.machineId]),
    notes,
    tables,
  ]);
}

/**
 * One exercise, for its page, or for a place in a workout when `position` is given. `machine` is
 * the machine to read (src/lib/machines.ts); by default the one of the latest session at the gym
 * the user trains at now.
 */
export async function loadExerciseView(id: string, position?: number, machine?: string, priorAt?: PriorWork | null): Promise<ExerciseView | null> {
  const exercise = catalogExercise(id) ?? (await db.customExercises.get(id));
  if (!exercise) return null;
  const [rows, finished, stored, training, notes, exercises] = await Promise.all([
    db.sets.where('exerciseId').equals(id).toArray(),
    doneWorkouts(),
    readStored(),
    loadTraining(),
    db.exerciseNotes.where('exerciseId').equals(id).toArray(),
    exerciseMap(),
  ]);
  const workouts = new Map(finished.map((w) => [w.id, w]));
  const own = await effectiveHistory(rows.filter((s) => s.done && workouts.has(s.workoutId)));
  // Positions and earlier work depend on the other exercises in those workouts.
  const around = await db.sets.where('workoutId').anyOf([...new Set(own.map((s) => s.workoutId))]).toArray();
  const surroundings = { perWorkout: group(around, (s) => s.workoutId), exercises, body: bodyKg(settings.bodyWeightKg) };
  const ranks = entryRanks(around);
  const noted = noteIndex(notes);
  const today = toISODate();
  const mine = machineRows(own, exercise, workouts, stored.index, today, machine);
  const sessions = toSessions(mine.rows, ranks, noted, surroundings);
  const allSessions = mine.rows.length === own.length ? sessions : toSessions(own, ranks, noted, surroundings);
  // `priorAt`: the earlier work is already known (an exercise about to take a place in a workout).
  const prior = position === undefined ? null : priorAt !== undefined ? priorAt : await plannedPriorWork(exercise, position, exercises);
  const latest = sessions[sessions.length - 1];
  // Reading everything is only worth it when this exercise has been away, or is new with a family
  // sibling to start from.
  const away = !!latest && daysBetween(latest.date, today) >= BREAK_MIN_DAYS;
  const family = !own.length ? siblings(id) : [];
  const others = away
    ? elsewhere((await finishedSets()).sets, exercises, workouts)
    : family.length
      ? elsewhere(await effectiveHistory((await db.sets.where('exerciseId').anyOf(family).toArray()).filter((s) => s.done && workouts.has(s.workoutId))), exercises, workouts)
      : elsewhere([], exercises);
  return buildView(exercise, { machine: mine.machine, sessions, allSessions }, stored, today, training, others, position, prior);
}

/**
 * Replace (an exercise's menu, a grip chip, "This gym doesn't have it"): `exerciseId` takes the place
 * of the exercise at `entry` with the sets the coach plans for it there, as if it had been planned in
 * that place: the suggestion at that position and machine, the line the card then shows, or the first
 * time's start from a family sibling. With neither, the sets it would get if added (replaceExercise()).
 * The replaced exercise's Focus sets more (`extra`) go with its place when they still fit (see
 * keepsExtraSets()), so swapping one exercise for a like one, and back, keeps them.
 */
export async function replaceAsPlanned(workoutId: string, entry: number, exerciseId: string, { keepCount = false } = {}): Promise<Snapshot> {
  return replaceExercise(workoutId, entry, exerciseId, (await replacementSets(workoutId, entry, exerciseId)) ?? undefined, keepCount);
}

/** The sets replaceAsPlanned() puts in, or null to start as an added exercise does. */
export async function replacementSets(workoutId: string, entry: number, exerciseId: string): Promise<PlannedSet[] | null> {
  const [workout, rows, exercises] = await Promise.all([db.workouts.get(workoutId), db.sets.where('workoutId').equals(workoutId).toArray(), exerciseMap()]);
  const exercise = exercises.get(exerciseId);
  if (!workout || workout.status === 'done' || !exercise) return null;
  const position = [...new Set(rows.map((s) => s.entry))].sort((a, b) => a - b).indexOf(entry) + 1;
  if (!position) return null;
  // The earlier work above this place, as the card reads it once the exercise is in it.
  const prior = priorWork(exercise, rows, entry, exercises, bodyKg(settings.bodyWeightKg));
  const view = await loadExerciseView(exerciseId, position, await startingMachine(workoutId, exerciseId), prior);
  const usual = (view?.suggestion?.sets ?? view?.firstTime?.sets ?? []).map(({ extra: _x, ...set }) => set);
  if (!view || !usual.length) return null;
  const replaced = rows.filter((s) => s.entry === entry);
  const before = exercises.get(replaced[0]?.exerciseId ?? '');
  const extras = replaced.filter((s) => s.extra && !s.done).length;
  const last = usual.filter((set) => set.kind === 'work').at(-1);
  if (!extras || !last || !before || !keepsExtraSets(before, view)) return usual;
  return [...usual, ...Array.from({ length: extras }, () => ({ ...last, extra: true }))];
}

/**
 * Whether the sets more planned for `before` still fit the exercise replacing it (`view`): it trains
 * one of the same main regions, which the set more was for, it's no harder, it's been done before (a
 * first time gets none), and the coach would add one to it today (takesMore(); no limitation on it).
 */
function keepsExtraSets(before: Exercise, view: ExerciseView): boolean {
  const main = new Set(regionsOf(before).main);
  return (
    !!view.suggestion &&
    !view.limit &&
    takesMore(view) &&
    regionsOf(view.exercise).main.some((region) => main.has(region)) &&
    difficultyPoints(view.exercise) <= difficultyPoints(before)
  );
}

/**
 * "Use" on the logger's suggestion line (`suggestion` is what the line shows for `view`): the open sets
 * take its numbers in place, keeping their ids (applyPlan()). Focus's sets more (`extra`) on the entry
 * stay, at the suggestion's last work set, while Focus would still add one here today (takesMore(), no
 * limitation): a suggestion that eases off (pain, a break, a lighter week, a last set that adds little,
 * one fewer) or a first time drops the open ones, as Focus wouldn't have planned them. Done sets stay.
 */
export function applySuggestion(workoutId: string, entry: number, suggestion: Suggestion, view: ExerciseView): Promise<Snapshot> {
  // Judged on the suggestion applied, not by identity: `view` may be a reactive copy. With no
  // suggestion of its own, what's shown is a first time's start, which gets no set more.
  const keepExtras = !!view.suggestion && !view.limit && takesMore({ ...view, suggestion });
  return applyPlan(workoutId, entry, suggestion.sets.map(({ extra: _x, ...set }) => set), { keepExtras });
}

/** One machine of an exercise, for the list on its page: its gym, sessions and heaviest set. */
export type MachineHistory = MachineSummary<SessionSet>;

/** Every machine an exercise was done on, with its sessions. */
export async function loadMachineHistories(id: string): Promise<MachineHistory[]> {
  const exercise = catalogExercise(id) ?? (await db.customExercises.get(id));
  if (!exercise) return [];
  const [rows, finished, stored] = await Promise.all([
    db.sets.where('exerciseId').equals(id).toArray(),
    doneWorkouts(),
    readStored(),
  ]);
  const workouts = new Map(finished.map((w) => [w.id, w]));
  const own = await effectiveHistory(rows.filter((s) => s.done && workouts.has(s.workoutId)));
  return machineHistories(exercise, own, workouts, stored.index, stored.baselines.get(id) ?? []);
}

/**
 * Each machine's sessions and best. A machine's records restart at the latest change inside its
 * own sessions, so a gym left before a later change keeps its best.
 */
export function machineHistories(
  exercise: Exercise,
  own: WorkoutSet[],
  workouts: Map<string, WorkoutInfo>,
  index: MachineIndex,
  baselines: Baseline[],
): MachineHistory[] {
  const ranks = entryRanks(own);
  return [...perMachine(own, exercise, workouts, index)].map(([machine, list]) => {
    const sessions = toSessions(list, ranks);
    const row = index.machines.get(machine);
    const latest = list.reduce((a, b) => (b.date > a.date ? b : a));
    const gymId = row && !row.primary ? row.gymId : (gymOfKey(machine) ?? gymOfWorkout(workouts.get(latest.workoutId), index));
    const lastDate = sessions.at(-1)?.date;
    const inside = baselines.filter((b) => lastDate !== undefined && b.date <= lastDate);
    const best = exerciseRecords(atLatestLevel(sinceBaseline(sessions, inside)), exercise.load, 0).heaviest;
    return { machine, ...(gymId !== undefined && { gymId }), sessions: sessions.length, best, ...(lastDate && { lastDate }) };
  });
}

/** The gym in a primary machine's key, when it has one. */
function gymOfKey(machine: string): string | undefined {
  const at = machine.indexOf(':');
  return at >= 0 && machine.slice(at + 1) ? machine.slice(at + 1) : undefined;
}

function gymOfWorkout(workout: WorkoutInfo | undefined, index: MachineIndex): string | undefined {
  return workout ? currentGym(index.gyms, workout.gymId ?? '', workout.date)?.id : undefined;
}

export interface ProgressData {
  views: ExerciseView[];
  bests: (NewBest & { exercise: Exercise })[];
  overview: Overview;
  groups: GroupSummary[];
  body: BodyLoad;
  weeks: WeekVolume[];
  calendar: CalendarDay[][];
  workouts: number;
  workoutsInCalendar: number;
}

const WEEKS_OF_VOLUME = 12;
const WEEKS_OF_CALENDAR = 26;
const BESTS_SHOWN = 12;

export async function loadProgress(): Promise<ProgressData> {
  const today = toISODate();
  const [{ sets, workouts }, stored, exercises, training, notes] = await Promise.all([
    finishedSets(),
    readStored(),
    exerciseMap(),
    loadTraining(),
    db.exerciseNotes.toArray(),
  ]);
  const body = bodyKg(settings.bodyWeightKg);
  const ranks = entryRanks(sets);
  const noted = noteIndex(notes);
  const around = { perWorkout: group(sets, (s) => s.workoutId), exercises, body };
  const others = elsewhere(sets, exercises, workouts);
  const views: ExerciseView[] = [];
  const machineBests: (NewBest & { exercise: Exercise })[] = [];
  for (const [id, rows] of group(sets, (s) => s.exerciseId)) {
    const exercise = exercises.get(id);
    if (!exercise) continue;
    // Never done at the current gym: listed by the machine of its latest session.
    const mine = machineRows(rows, exercise, workouts, stored.index, today, undefined, true);
    const sessions = toSessions(mine.rows, ranks, noted, around);
    const allSessions = mine.rows.length === rows.length ? sessions : toSessions(rows, ranks, noted, around);
    views.push(buildView(exercise, { machine: mine.machine, sessions, allSessions }, stored, today, training, others));
    // A new best is one on its own machine, on any of them.
    for (const [machine, own] of perMachine(rows, exercise, workouts, stored.index)) {
      if (machine === mine.machine) continue;
      const compared = atLatestLevel(sinceBaseline(toSessions(own, ranks), stored.baselines.get(id) ?? []));
      machineBests.push(...newBests(compared, exercise.load, body).map((b) => ({ ...b, exercise })));
    }
  }
  const allBests = views
    .flatMap((v) => newBests(v.compared, v.exercise.load, body).map((b) => ({ ...b, exercise: v.exercise })))
    .concat(machineBests)
    .sort((a, b) => b.date.localeCompare(a.date));
  const work = sets.filter((s) => s.kind === 'work');
  const perDate = group(work, (s) => s.date);
  const entries = [...perDate].map(([date, list]) => ({ date, workSets: list.length }));
  const days = new Set([...workouts.values()].map((w) => w.date));
  const calendar = calendarWeeks(days, today, WEEKS_OF_CALENDAR);
  const grouped = work.flatMap((s) => {
    const exercise = exercises.get(s.exerciseId);
    return exercise ? [{ date: s.date, group: groupOf(exercise.muscle) }] : [];
  });
  const load = bodyLoad(work.filter(isMeasured), [...workouts.values()].map((w) => w.date), exercises, today);
  const limits = limitsToday(stored, exercises, today, sets, notes);
  const avoid = notOffered(notWanted(stored, gearAt(stored, exercises, sets, workouts, today)), limits);
  return {
    views,
    bests: allBests.slice(0, BESTS_SHOWN),
    overview: {
      workouts: countRecent([...workouts.values()], today),
      sets: countRecent(entries.map(({ date, workSets }) => ({ date, count: workSets })), today),
      bests: countRecent(allBests, today),
    },
    groups: groupSummaries(views, grouped, today),
    // `others` is what the user could pick up, so it's a suggestion. `shares` is history and stays.
    // A region a limitation leaves nothing to train is paused, not short.
    body: { ...load, regions: load.regions.map((row) => ({ ...row, others: row.others.filter((e) => !avoid.has(e.id)), ...(limits.regions.has(row.region) && { paused: true }) })) },
    weeks: weeklyVolume(entries, today, WEEKS_OF_VOLUME),
    calendar,
    workouts: workouts.size,
    workoutsInCalendar: calendar.flat().filter((d) => d.trained).length,
  };
}

export interface ReviewData {
  period: Period;
  /** The key of the first workout's month or year; none without workouts. */
  first: string | null;
  /** The day of the first workout. */
  since: string | null;
  workouts: Count;
  sets: Count;
  bests: Count;
  /** Time in the workouts whose time is known; 0 = none. */
  minutes: number;
  grown: (Progression & { exercise: Exercise })[];
  still: { exercise: Exercise; sessions: number }[];
  /** Work sets per muscle group, most first. */
  groups: ({ group: MuscleGroup } & Count)[];
  /** The days with a workout. */
  days: string[];
  /** Weight times reps over the work sets; added weight only for bodyweight exercises. */
  volumeKg: number;
  reps: number;
  /** The typical length of a timed workout, in minutes; 0 = none timed. */
  average: number;
  weekStreak: number;
  /** Workouts on each weekday, Monday first. */
  weekdays: number[];
  /** The exercises with the most work sets. */
  top: { exercise: Exercise; sets: number }[];
  /** What got the most work (`main`) and what got some (`helpers`), for the body map. */
  regions: { main: BodyRegion[]; helpers: BodyRegion[] };
  /** The first and last weigh-in of the period, when there are two. */
  weight: { from: number; to: number } | null;
}

/** What a month or a year came to. */
export async function loadReview(kind: ReviewKind, key: string): Promise<ReviewData> {
  const [{ sets, workouts }, stored, exercises, weighIns] = await Promise.all([
    finishedSets(),
    readStored(),
    exerciseMap(),
    db.bodyWeights.orderBy('date').toArray(),
  ]);
  const period = periodOf(kind, key, toISODate());
  const body = bodyKg(settings.bodyWeightKg);
  const ranks = entryRanks(sets);
  const count = (dates: string[]): Count => ({
    current: dates.filter((d) => within(d, period)).length,
    previous: dates.filter((d) => within(d, period.previous)).length,
  });
  const done = [...workouts.values()];
  const bestDates: string[] = [];
  const grown: ReviewData['grown'] = [];
  const still: ReviewData['still'] = [];
  for (const [id, rows] of group(sets, (s) => s.exerciseId)) {
    const exercise = exercises.get(id);
    if (!exercise) continue;
    const baselines = stored.baselines.get(id) ?? [];
    // Each machine has its own numbers; the one used most in a period speaks for the exercise.
    const machines = [...perMachine(rows, exercise, workouts, stored.index).values()].map((own) => toSessions(own, ranks));
    /** Comparable sessions as they stood at the end of a range, so a later machine change hides nothing. */
    const asOf = (sessions: Session[], to: string) =>
      atLatestLevel(sinceBaseline(sessions.filter((s) => s.date <= to), baselines.filter((b) => b.date <= to)));
    for (const sessions of machines) {
      for (const range of [period, period.previous]) {
        bestDates.push(...newBests(asOf(sessions, range.to), exercise.load, body).filter((b) => within(b.date, range)).map((b) => b.date));
      }
    }
    if (exercise.muscle === 'cardio') continue;
    const [main] = machines
      .map((sessions) => periodProgress(asOf(sessions, period.to), exercise.load, body, period))
      .sort((a, b) => b.sessions - a.sessions);
    if (main?.grown) grown.push({ ...main.grown, exercise });
    else if (main?.still) still.push({ exercise, sessions: main.sessions });
  }
  const work = sets.filter((s) => s.kind === 'work');
  const grouped = group(
    work.filter((s) => exercises.has(s.exerciseId)),
    (s) => groupOf(exercises.get(s.exerciseId)!.muscle),
  );
  const inside = done.filter((w) => within(w.date, period));
  const weights = weighIns.filter((w) => w.kg > 0 && within(w.date, period));
  const firstDate = done.map((w) => w.date).sort()[0];
  const dates = inside.map((w) => w.date);
  const timed = inside.filter((w) => w.minutes !== undefined);
  const minutes = timed.reduce((sum, w) => sum + w.minutes!, 0);
  const own = work.filter((s) => within(s.date, period) && exercises.has(s.exerciseId));
  const perRegion = new Map<BodyRegion, number>();
  for (const set of own) {
    const worked = regionsOf(exercises.get(set.exerciseId)!);
    for (const region of [...worked.main, ...worked.helpers]) perRegion.set(region, (perRegion.get(region) ?? 0) + weightOf(worked, region));
  }
  const half = Math.max(0, ...perRegion.values()) / 2;
  return {
    period,
    first: firstDate ? periodKey(kind, firstDate) : null,
    since: firstDate ?? null,
    workouts: count(done.map((w) => w.date)),
    sets: count(work.map((s) => s.date)),
    bests: count(bestDates),
    minutes,
    grown: grown.sort((a, b) => b.gain - a.gain),
    still: still.sort((a, b) => b.sessions - a.sessions),
    groups: [...grouped]
      .map(([name, list]) => ({ group: name as MuscleGroup, ...count(list.map((s) => s.date)) }))
      .filter((g) => g.group !== 'cardio' && g.current > 0)
      .sort((a, b) => b.current - a.current),
    days: dates,
    volumeKg: own.reduce((sum, s) => sum + s.weightKg * s.reps, 0),
    reps: own.reduce((sum, s) => sum + s.reps, 0),
    average: timed.length ? Math.round(minutes / timed.length) : 0,
    weekStreak: weekStreak(dates),
    weekdays: weekdayCounts(dates),
    top: [...group(own, (s) => s.exerciseId)]
      .map(([id, list]) => ({ exercise: exercises.get(id)!, sets: list.length }))
      .sort((a, b) => b.sets - a.sets)
      .slice(0, 5),
    regions: {
      main: [...perRegion].filter(([, n]) => n >= half).map(([region]) => region),
      helpers: [...perRegion].filter(([, n]) => n < half).map(([region]) => region),
    },
    weight: weights.length > 1 ? { from: weights[0].kg, to: weights[weights.length - 1].kg } : null,
  };
}

/** One exercise card in a finished workout, so an exercise done twice reads as it did in the logger. */
export interface SummaryExercise {
  exerciseId: string;
  entry: number;
  /** Missing when the exercise no longer exists. */
  exercise?: Exercise;
  sets: WorkoutSet[];
  /** Against the session before, as the marks in the logger read it. */
  comparison: ExerciseComparison | null;
  /** There's no session before this one. */
  first: boolean;
  /** A machine or gym change lies between this session and the one before, so they aren't compared. */
  restarted: boolean;
  /** A tag says this session doesn't reflect the exercise. */
  offDay: boolean;
}

export interface WorkoutSummary {
  workout: Workout;
  groups: MuscleGroup[];
  /** Null when the time isn't known or can't be right. */
  minutes: number | null;
  workSets: number;
  /** What the work sets trained. Warm-ups don't count, as on the body map in Progress. */
  work: RegionWork;
  exercises: SummaryExercise[];
  /** New bests this workout set, as Progress counts them. */
  bests: (NewBest & { exercise: Exercise })[];
}

/** What a finished workout came to, worked out on reading. Null for any other workout. */
export async function loadWorkoutSummary(id: string): Promise<WorkoutSummary | null> {
  const workout = await db.workouts.get(id);
  if (workout?.status !== 'done') return null;
  const [{ sets: finished, workouts }, stored, notes, exercises, { positionCost }] = await Promise.all([
    finishedSets(),
    readStored(),
    db.exerciseNotes.where('workoutId').equals(id).toArray(),
    exerciseMap(),
    loadTraining(),
  ]);
  const sets = finished.filter((s) => s.workoutId === id);
  const body = bodyKg(settings.bodyWeightKg);
  const entries = groupEntries(sets);

  const rows = await Promise.all(
    entries.map(async ({ entry, exerciseId, sets }, index): Promise<SummaryExercise> => {
      const exercise = exercises.get(exerciseId);
      const offDay = isOffDay(notes.filter((n) => n.exerciseId === exerciseId), settings.customTags);
      const row = { exerciseId, entry, exercise, sets, comparison: null, first: false, restarted: false, offDay };
      // Each machine has its own numbers: a session on another machine is a restart, not a comparison.
      const machine = exercise && machineOf(sets[0], workout, exercise, stored.index);
      const last = await lastPerformance(exerciseId, { before: workout.date, excludeWorkoutId: id, machine });
      const anyBefore = last ?? (machine === undefined ? null : await lastPerformance(exerciseId, { before: workout.date, excludeWorkoutId: id }));
      if (!anyBefore) return { ...row, first: true };
      if (!last) return { ...row, restarted: true };
      if (!comparableBefore<{ date: string }>(workout, last, stored.baselines.get(exerciseId) ?? [])) return { ...row, restarted: true };
      const work = sets.filter((s) => s.kind === 'work');
      const before = pairSets(work, last.sets).filter((s) => s !== undefined);
      const prior = await loadPriorWork(exerciseId, id, entry, last.workoutId);
      const comparison = compareExercise(work, before, {
        position: index + 1,
        previousPosition: last.position,
        cost: positionCost,
        load: exercise?.load ?? 'weight',
        bodyKg: body,
        offDay,
        priorWork: prior.today,
        previousPriorWork: prior.previous,
      });
      return { ...row, comparison };
    }),
  );

  const ranks = entryRanks(finished);
  const perExercise = group(finished, (s) => s.exerciseId);
  const bests = [...new Set(entries.map((e) => e.exerciseId))].flatMap((exerciseId) => {
    const exercise = exercises.get(exerciseId);
    if (!exercise) return [];
    // A best on its own machine, for each machine the exercise was on today.
    const machines = perMachine(perExercise.get(exerciseId) ?? [], exercise, workouts, stored.index);
    const today = new Set(sets.filter((s) => s.exerciseId === exerciseId).map((s) => machineOf(s, workout, exercise, stored.index)));
    return [...machines].flatMap(([machine, rows]) => {
      if (!today.has(machine)) return [];
      const compared = atLatestLevel(sinceBaseline(toSessions(rows, ranks), stored.baselines.get(exerciseId) ?? []));
      return newBests(compared, exercise.load, body).filter((b) => b.workoutId === id).map((b) => ({ ...b, exercise }));
    });
  });
  return {
    workout,
    groups: mainGroups(groupWork(sets, exercises)),
    minutes: workoutMinutes(workout),
    workSets: sets.filter((s) => s.kind === 'work').length,
    work: combinedWork(sets.flatMap((s) => (s.kind === 'work' && exercises.has(s.exerciseId) ? [regionsOf(exercises.get(s.exerciseId)!)] : []))),
    exercises: rows,
    bests,
  };
}

/** A rotation type, for typeTitle(). `key` is what switches to it. */
export interface TypeName {
  key: string;
  groups: MuscleGroup[];
  partners: Muscle[];
}

export interface NextWorkout {
  /** What it trains, for typeTitle(). */
  groups: MuscleGroup[];
  /** The muscles in it that this type's days usually train too. */
  partners: Muscle[];
  /** `careful`: a limitation asks for care with this joint, for the joint mark. `maybe`: the gym may not have it. */
  /**
   * `first`: the sets something new starts with when a family sibling gives its numbers (`firstTime`),
   * at `startSets`; `sets` stays empty, so it still reads as new.
   */
  exercises: { exercise: Exercise; sets: SetPlan[]; suggestion: Suggestion | null; careful?: Joint; machineId?: string; maybe?: true; startSets?: number; first?: SetPlan[] }[];
  /** How this week is going against the user's usual number of workouts. */
  week: WeekProgress;
  /** Why this type, when the rotation chose between several. */
  typeReason: { kind: TypeReason['kind']; types: TypeName[] } | null;
  /** The rotation's other types, to switch to. */
  otherTypes: TypeName[];
  /** Why this variant of the type, when the rotation chose between several. */
  reason: { kind: VariantReason['kind']; after: Exercise; lead: Exercise } | null;
  /** The lead exercises of the type's other variants, to switch to. */
  otherVariants: Exercise[];
  /** Exercises taken out, and muscles brought in, to fit the user's usual week. */
  leftOut: Exercise[];
  added: Muscle[];
  /** Exercises brought in for a Focus muscle, and what each replaced, if anything. */
  focus: { exercise: Exercise; region: BodyRegion; fresh: boolean; replaced?: Exercise; overlap?: BodyRegion; otherDay?: true }[];
  /** Exercises with a set more for a Focus muscle, in plan order. */
  extraSets: { exercise: Exercise; region: BodyRegion }[];
  /** Focus would have added more today, but for its share of the week, another muscle's turn or the workout's length. */
  focusHeld?: FocusHeld;
  /** Exercises planned in place of ones the user doesn't want suggested, that a limitation took out (`joint`), or the gym doesn't have (`missing`). */
  standIns: { exercise: Exercise; instead: Exercise; fresh: boolean; joint?: Joint; waits?: true; missing?: true }[];
  /** Exercises a limitation took out with nothing to stand in. `waits`: until chest pressing is back after a shoulder pause. */
  limited: { exercise: Exercise; joint: Joint; waits?: true }[];
  /** Types the rotation skips: a limitation leaves too little of them. */
  skippedTypes: (TypeName & { joint: Joint })[];
  /** This type is lighter today: a limitation on this joint took some of it out. */
  lightDay?: Joint;
  /** Exercises moved in from a skipped type, and that type. */
  moved: { exercise: Exercise; from: TypeName }[];
  /** The exercise marked Sometimes that's in because it's due, when it was last done and what it replaced. */
  sometimes?: { exercise: Exercise; last?: string; replaced?: Exercise };
  /**
   * Why some of it may come out weaker (src/lib/coach/pairing.ts), only to read: nothing moves.
   * `exercises` are today's; `from` is the earlier day's work, or the compound or squat they come before or after.
   */
  pairing: PairingNote[];
}

export interface PairingNote {
  kind: PairingReason['kind'];
  region?: BodyRegion;
  /** The date of the earlier day's work. */
  date?: string;
  exercises: Exercise[];
  from: Exercise[];
}

const daysBefore = (date: string, days: number) => {
  const day = fromISODate(date);
  day.setDate(day.getDate() - days);
  return toISODate(day);
};

/** A pairing reason with exercises in place of ids, and a date in place of days ago. */
function pairingNote(reason: PairingReason, exercises: Map<string, Exercise>, today: string): PairingNote | null {
  const get = (ids: string[]) => ids.flatMap((id) => exercises.get(id) ?? []);
  const note = (ids: string[], from: string[], rest: Partial<PairingNote> = {}): PairingNote | null => {
    const list = get(ids);
    return list.length ? { kind: reason.kind, ...rest, exercises: list, from: get(from) } : null;
  };
  switch (reason.kind) {
    case 'recovering':
      return note(reason.exerciseIds, reason.from, { region: reason.region, date: daysBefore(today, reason.days) });
    case 'spineAfter':
      return note(reason.exerciseIds, reason.from, { date: daysBefore(today, reason.days) });
    case 'spineStack':
      return note(reason.exerciseIds, []);
    case 'isolationFirst':
      return note([reason.exerciseId], [reason.before]);
    case 'pressAfterSquat':
      return note([reason.exerciseId], [reason.after]);
  }
}

/** Reasons the plan holds back today, which a set more would go against. */
const HOLDS_BACK: readonly ReasonCode[] = ['pain', 'careful', 'lighterWeek', 'afterBreak', 'afterBreakReps', 'afterBreakTime', 'afterBreakSame', 'afterBreakRange', 'climbBack'];

/**
 * A Focus set more goes only where the plan isn't easing off, and not where the stored sets or the user
 * say fewer: while a last set adds little (`'lastSetDrop'`), or the user's own count is one fewer.
 */
function takesMore(view: ExerciseView): boolean {
  const suggestion = view.suggestion;
  if (!suggestion || view.volume.signals.lastSetDrop || view.volume.fewer) return false;
  return !HOLDS_BACK.includes(suggestion.reason) && !suggestion.params.fewerSets;
}

/** Weeks the sessions a week for a region are read over, as the body map does. */
const REGION_WEEKS = 4;
/** Workouts a week that trained `region` as a main region lately, at least one. */
function regionSessions(region: BodyRegion, sets: WorkoutSet[], exercises: Map<string, Exercise>, today: string): number {
  const days = REGION_WEEKS * 7;
  const dates = new Set(
    sets.flatMap((s) => {
      const exercise = exercises.get(s.exerciseId);
      const age = daysBetween(s.date, today);
      return s.kind === 'work' && exercise && age >= 0 && age < days && weightOf(regionsOf(exercise), region) === 1 ? [s.date] : [];
    }),
  );
  return Math.max(1, Math.round(dates.size / REGION_WEEKS));
}
/**
 * The workout the user's rotation points to, or null with no history. `pick` swaps the suggested
 * type or variant for another.
 */
export async function loadNextWorkout(pick?: NextPick): Promise<NextWorkout | null> {
  const today = toISODate();
  const [{ sets, workouts }, stored, exercises, training, notes] = await Promise.all([
    finishedSets(),
    readStored(),
    exerciseMap(),
    loadTraining(),
    db.exerciseNotes.toArray(),
  ]);
  const ranks = entryRanks(sets);
  const noted = noteIndex(notes);
  const { perWeek } = training;
  const limits = limitsToday(stored, exercises, today, sets, notes);
  const gear = gearAt(stored, exercises, sets, workouts, today);
  const avoided = avoidedIds(stored.settings);
  const coach = coachGoals(settings.planMode, settings.regionGoals);
  const plan = planNextType(toRotation(sets, workouts), exercises, { today, perWeek }, pick, coach.goals, notWanted(stored, gear), sometimesIds(stored.settings), limits, gear.maybe, coach.picks);
  if (!plan) return null;
  const perExercise = group(sets, (s) => s.exerciseId);
  const body = bodyKg(settings.bodyWeightKg);
  const around = { perWorkout: group(sets, (s) => s.workoutId), exercises, body };
  const others = elsewhere(sets, exercises, workouts);
  const list: NextWorkout['exercises'] = [];
  const extraSets: NextWorkout['extraSets'] = [];
  const planned: WorkoutRow[] = [];
  const firstTimes = new Map<string, Suggestion>();
  for (const id of plan.exerciseIds) {
    const exercise = exercises.get(id);
    if (!exercise) continue;
    const position = list.length + 1;
    const prior = priorWork(exercise, planned, position, exercises, body);
    // The machine last used at the gym the user trains at now, which the workout then starts on.
    const rows = perExercise.get(id) ?? [];
    const mine = machineRows(rows, exercise, workouts, stored.index, today);
    const sessions = toSessions(mine.rows, ranks, noted, around);
    const allSessions = mine.rows.length === rows.length ? sessions : toSessions(rows, ranks, noted, around);
    const view = buildView(exercise, { machine: mine.machine, sessions, allSessions }, stored, today, training, others, position, prior);
    const machineId = storedMachineId(mine.machine, stored.index);
    const usual = view.suggestion?.sets ?? [];
    const more = plan.extraSets.find((e) => e.exerciseId === id);
    const last = usual.filter((set) => set.kind === 'work').at(-1);
    // No set more on a careful joint, whatever the suggestion's reason.
    const careful = limits.careful.get(id);
    const sets = more && last && !careful && takesMore(view) ? [...usual, { ...last, extra: true }] : usual;
    if (sets !== usual) extraSets.push({ exercise, region: more!.region });
    list.push({ exercise, sets, suggestion: view.suggestion, ...(careful && { careful }), ...(machineId && { machineId }), ...(gear.maybe.has(id) && { maybe: true as const }) });
    // No suggestion but a count to go by (the user's own, or done on another machine): that count.
    if (!sets.length && (view.setting?.workSets !== undefined || view.allSessions.some((s) => doneWork(s).length))) {
      list[list.length - 1].startSets = setCount(view.setting, view.allSessions).sets;
    }
    if (view.firstTime) firstTimes.set(id, view.firstTime);
    planned.push(...sets.map((set) => ({ ...set, exerciseId: id, entry: position })));
  }
  // Something new starts with the count worked out from the week, in place of a single empty set, and
  // no more than FIRST_TIME_SETS: the first time is for finding a working weight.
  for (const item of list) {
    if (item.sets.length || item.startSets !== undefined) continue;
    const region = regionsOf(item.exercise).main[0];
    if (!region) continue;
    const others = list.filter((e) => e !== item);
    const workOf = (e: (typeof list)[number]) => e.sets.filter((set) => set.kind === 'work').length;
    const sharing = 1 + others.filter((e) => weightOf(regionsOf(e.exercise), region) === 1).length;
    const helperWork = others.reduce((sum, e) => {
      const weight = weightOf(regionsOf(e.exercise), region);
      return weight < 1 ? sum + workOf(e) * weight : sum;
    }, 0);
    const weekNeed = regionRange(region, settings.regionGoals[region]).low;
    item.startSets = firstTimeSets(derivedSets(weekNeed, regionSessions(region, sets, exercises, today), sharing, helperWork));
  }
  // A sibling's numbers fill those sets in, at the count worked out above.
  for (const item of list) {
    const start = firstTimes.get(item.exercise.id);
    if (start && !item.sets.length) item.first = slotSets(start.sets, item.startSets ?? 1);
  }
  // Something new counts at the sets it starts with, so a light day of new presses still reads as its own.
  const groups = mainGroups(list.map((e) => ({ exercise: e.exercise, sets: e.sets.length ? namingSets(e.sets) : (e.startSets ?? 0) })));
  const dates = [...workouts.values()].map((w) => w.date);
  const reason = plan.reason && { kind: plan.reason.kind, after: exercises.get(plan.reason.after)!, lead: exercises.get(plan.reason.lead)! };
  const otherVariants = plan.otherLeads.map((id) => exercises.get(id)!);
  const typeName = (key: string): TypeName => ({ key, groups: typeGroups(key), partners: plan.partners[key] ?? [] });
  const typeReason = plan.typeReason && { kind: plan.typeReason.kind, types: plan.typeReason.types.map(typeName) };
  const partners = typeName(plan.key).partners.filter((muscle) => list.some((e) => e.exercise.muscle === muscle));
  const focus = plan.focus.map(({ exerciseId, region, fresh, replaced, overlap, otherDay }) => ({
    exercise: exercises.get(exerciseId)!,
    region,
    fresh,
    replaced: replaced ? exercises.get(replaced) : undefined,
    overlap,
    otherDay,
  }));
  // Out because the gym doesn't have it, not because the user or a limitation said so.
  const missing = (id: string, joint?: Joint) => !joint && gear.no.has(id) && !avoided.has(id);
  const standIns = plan.standIns.map(({ exerciseId, instead, ...rest }) => ({
    exercise: exercises.get(exerciseId)!,
    instead: exercises.get(instead)!,
    ...rest,
    ...(missing(instead, rest.joint) && { missing: true as const }),
  }));
  const limited = plan.limited.map(({ exerciseId, ...cause }) => ({ exercise: exercises.get(exerciseId)!, ...cause }));
  const skippedTypes = plan.skippedTypes.map(({ key, joint }) => ({ ...typeName(key), joint }));
  const moved = plan.moved.flatMap(({ exerciseId, from }) => {
    const exercise = exercises.get(exerciseId);
    return exercise ? [{ exercise, from: typeName(from) }] : [];
  });
  const back = plan.sometimes;
  const sometimes = back && { exercise: exercises.get(back.exerciseId)!, last: back.last, replaced: back.replaced ? exercises.get(back.replaced) : undefined };
  const pairing = (plan.pairing ?? []).flatMap((r) => pairingNote(r, exercises, today) ?? []);
  return { groups, partners, exercises: list, week: weekProgress(dates, today, perWeek), typeReason, otherTypes: plan.otherTypes.map(typeName), reason, otherVariants, leftOut: plan.leftOut.map((id) => exercises.get(id)!), added: plan.added, focus, extraSets, focusHeld: plan.focusHeld, standIns, limited, skippedTypes, ...(plan.lightDay && { lightDay: plan.lightDay }), moved, sometimes, pairing };
}

/**
 * The rotation's types when a limitation skips every one of them, so the card can say so and let
 * the user pick one by hand. Empty when the rotation has something to suggest, or nothing at all.
 */
export async function loadSkippedRotation(): Promise<(TypeName & { joint: Joint; plannable: boolean })[]> {
  const today = toISODate();
  const [{ sets, workouts }, stored, exercises, training, notes] = await Promise.all([
    finishedSets(),
    readStored(),
    exerciseMap(),
    loadTraining(),
    db.exerciseNotes.toArray(),
  ]);
  const limits = limitsToday(stored, exercises, today, sets, notes);
  if (!limits.paused.size) return [];
  const rotation = toRotation(sets, workouts);
  const pace = { today, perWeek: training.perWeek };
  const gear = gearAt(stored, exercises, sets, workouts, today);
  const avoid = notWanted(stored, gear);
  const sometimes = sometimesIds(stored.settings);
  const coach = coachGoals(settings.planMode, settings.regionGoals);
  const plan = (pick: NextPick, state: LimitState) => planNextType(rotation, exercises, pace, pick, coach.goals, avoid, sometimes, state, gear.maybe, coach.picks);
  if (plan({}, limits) || !plan({}, NO_LIMITS)) return [];
  // A type picked by hand is still planned, unless the limitation leaves it nothing at all.
  return skippedRotation(rotation, exercises, avoid, limits).map(({ key, joint, partners }) => ({
    key,
    groups: typeGroups(key),
    partners,
    joint,
    plannable: !!plan({ type: key }, limits),
  }));
}

/** Exercises the user has done, the latest first. */
function doneByLatest(sets: WorkoutSet[], workouts: Map<string, WorkoutInfo>, exercises: Map<string, Exercise>): Exercise[] {
  const last = new Map<string, string>();
  for (const set of sets) {
    const date = workouts.get(set.workoutId)?.date ?? '';
    if (date > (last.get(set.exerciseId) ?? '')) last.set(set.exerciseId, date);
  }
  return [...last.keys()].sort((a, b) => last.get(b)!.localeCompare(last.get(a)!)).flatMap((id) => exercises.get(id) ?? []);
}

/** A muscle nothing allowed trains under a pause, and gentler exercises the user could switch on for it. */
export interface AllowOffer {
  limitationId: string;
  joint: Joint;
  region: BodyRegion;
  exercises: Exercise[];
}

/** Most exercises one offer names and switches on. */
const ALLOW_SHOWN = 3;

/**
 * For the next-workout card: each region a pause leaves nothing to train, with the medium exercises
 * its limitation sheet lists as replacements to switch on (`offerPreview()`), still off, that train
 * it. Switching them on (`allowOnLimitation()`) brings the region back. One offer per region.
 */
export async function loadAllowOffers(): Promise<AllowOffer[]> {
  const today = toISODate();
  const [{ sets, workouts }, stored, exercises, notes] = await Promise.all([finishedSets(), readStored(), exerciseMap(), db.exerciseNotes.toArray()]);
  const limits = limitsToday(stored, exercises, today, sets, notes);
  if (!limits.regions.size) return [];
  const done = doneByLatest(sets, workouts, exercises);
  const avoid = notWanted(stored, gearAt(stored, exercises, sets, workouts, today));
  const offers: AllowOffer[] = [];
  for (const limitation of activeOn(stored.limitations, today)) {
    const off = offerPreview(limitation, done, exercises).filter((o) => !o.offered && !avoid.has(o.exercise.id) && !limits.paused.has(o.exercise.id));
    for (const region of limits.regions) {
      if (offers.some((o) => o.region === region)) continue;
      const list = off.filter((o) => regionsOf(o.exercise).main.includes(region)).map((o) => o.exercise);
      if (list.length) offers.push({ limitationId: limitation.id, joint: limitation.joint, region, exercises: list.slice(0, ALLOW_SHOWN) });
    }
  }
  return offers;
}

/** What the Week screen (Неделя) shows. Nothing in it is stored. */
export interface WeekView {
  strip: StripDay[];
  progress: WeekProgress;
  /** Sets this week per region against its range; ignored regions left out. */
  regions: RegionWeekRow[];
  /** The rotation's next type (History mode's next workout); none with nothing to plan. */
  next?: TypeName;
  /** The types the rotation expects after the next workout, before next Monday. */
  ahead: TypeName[];
}

/** What the week's sets per region read from: the finished history, without running the rotation. */
async function weekRegions(today: string) {
  const [{ sets, workouts }, stored, exercises, training, notes] = await Promise.all([
    finishedSets(),
    readStored(),
    exerciseMap(),
    loadTraining(),
    db.exerciseNotes.toArray(),
  ]);
  const rotation = toRotation(sets, workouts);
  const limits = limitsToday(stored, exercises, today, sets, notes);
  const regions = regionWeek(weekSets(rotation, exercises, today), settings.regionGoals, limits.regions);
  return { sets, workouts, stored, exercises, training, rotation, limits, regions, dates: [...workouts.values()].map((w) => w.date) };
}

export async function loadWeek(): Promise<WeekView> {
  const today = toISODate();
  const { sets, workouts, stored, exercises, training, rotation, limits, regions, dates } = await weekRegions(today);
  const gear = gearAt(stored, exercises, sets, workouts, today);
  const coach = coachGoals(settings.planMode, settings.regionGoals);
  const plan = planNextType(rotation, exercises, { today, perWeek: training.perWeek }, {}, coach.goals, notWanted(stored, gear), sometimesIds(stored.settings), limits, gear.maybe, coach.picks);
  const typeName = (key: string): TypeName => ({ key, groups: typeGroups(key), partners: plan!.partners[key] ?? [] });
  return {
    strip: weekStrip(today, dates),
    progress: weekProgress(dates, today, training.perWeek),
    regions,
    ...(plan && { next: typeName(plan.key) }),
    ahead: (plan?.aheadThisWeek ?? []).map(typeName),
  };
}

export interface PastWeek {
  strip: StripDay[];
  /** Days trained that week. */
  workouts: number;
  regions: RegionWeekRow[];
}

/**
 * A week gone by, by its Monday. Read against today's goals, which are the only ones stored; a
 * limitation never pauses a region here, as the week is over.
 */
export async function loadPastWeek(monday: string): Promise<PastWeek> {
  const [{ sets, workouts }, exercises] = await Promise.all([finishedSets(), exerciseMap()]);
  const end = fromISODate(monday);
  end.setDate(end.getDate() + 6);
  const sunday = toISODate(end);
  const today = toISODate();
  const dates = [...workouts.values()].map((w) => w.date);
  const strip = weekStrip(sunday, dates).map((day) => ({ ...day, today: day.date === today }));
  return {
    strip,
    workouts: strip.filter((day) => day.trained).length,
    regions: regionWeek(weekSets(toRotation(sets, workouts), exercises, sunday), settings.regionGoals, new Set()),
  };
}

/** The Monday of the first finished workout; none without workouts. */
export async function loadFirstWeek(): Promise<string | null> {
  const first = (await doneWorkouts()).map((w) => w.date).sort()[0];
  return first ? weekStart(first) : null;
}

/**
 * Today's week strip, without running the rotation. Plan mode reads the week's plan; `plan` is the
 * one the next-workout card already loaded (`PlanNext.glance`), so the plan isn't built twice.
 */
export async function loadWeekStrip(plan?: WeekGlance): Promise<WeekGlance> {
  if (plan) return plan;
  const today = toISODate();
  const week = settings.planMode === 'plan' ? await loadWeekPlan() : null;
  if (week) {
    const done = await db.workouts.where('date').aboveOrEqual(weekStart(today)).filter((w) => w.status === 'done').toArray();
    return weekGlance(today, done.map((w) => w.date), { plan: week.state });
  }
  const { training, regions, dates } = await weekRegions(today);
  return weekGlance(today, dates, { perWeek: training.perWeek, regions });
}

/** What the week's plan shows in Plan mode (phase 5). Nothing in it is stored but the user's choices. */
export interface WeekPlanView {
  /** The week's options, built from what was known on Monday with this week's edits. */
  planned: PlannedWeek;
  /** Where the week stands: slots done, the next one, the rest as the week's work leaves them. */
  state: WeekState;
  /** The user's choices for the week, as stored. */
  choices: PlanWeek;
  /** Each planned exercise's rep range (`repRange()`), as of Monday. */
  reps: Map<string, RepRange>;
  /** The usual workout's difficulty points the week was planned with (`usualPoints()`). */
  usualPoints: number;
  /** The slot the next-workout card offers (`upNextSlot()`), named as its «Или» chips are; none when there's nothing to start. */
  upNext?: { letter: string; core: boolean; groups: MuscleGroup[] };
}

/**
 * The week's plan and where it stands, in Plan mode; null in History mode, whose coach this leaves
 * alone. The plan is built from the history before this Monday, so its slots stay put through the
 * week; limitations, the gym, settings, locks and this week's edits are read as they are today.
 */
export async function loadWeekPlan(): Promise<WeekPlanView | null> {
  if (settings.planMode !== 'plan') return null;
  const today = toISODate();
  const week = weekStart(today);
  const [{ sets, workouts }, stored, exercises, training, notes, choices, started] = await Promise.all([
    finishedSets(),
    readStored(),
    exerciseMap(),
    loadTraining(),
    db.exerciseNotes.toArray(),
    loadPlanWeek(week),
    db.workouts.where('date').aboveOrEqual(week).toArray(),
  ]);
  const limits = limitsToday(stored, exercises, today, sets, notes);
  const gear = gearAt(stored, exercises, sets, workouts, today);
  const rotation = toRotation(sets, workouts);
  const before = rotation.filter((w) => w.date < week);
  const earlier = sets.filter((s) => s.date < week);
  // Known weights and sets per exercise, on the machine the user would use now, as of Monday.
  const ranks = entryRanks(earlier);
  const noted = noteIndex(notes);
  const around = { perWorkout: group(earlier, (s) => s.workoutId), exercises, body: bodyKg(settings.bodyWeightKg) };
  const others = elsewhere(earlier, exercises, workouts);
  const sessions = new Map<string, Session[]>();
  const capped = new Set<string>();
  const lastSetDrop = new Set<string>();
  for (const [id, rows] of group(earlier, (s) => s.exerciseId)) {
    const exercise = exercises.get(id);
    if (!exercise) continue;
    const mine = machineRows(rows, exercise, workouts, stored.index, today);
    const own = toSessions(mine.rows, ranks, noted, around);
    sessions.set(id, own);
    const allSessions = mine.rows.length === rows.length ? own : toSessions(rows, ranks, noted, around);
    const view = buildView(exercise, { machine: mine.machine, sessions: own, allSessions }, stored, today, training, others);
    if (view.volume.signals.lastSetDrop) lastSetDrop.add(id);
    if (view.status.state === 'atMax' && !view.cap.room.length) capped.add(id);
  }
  const avoid = notWanted(stored, gear);
  const marked = sometimesIds(stored.settings);
  const { due, lastDone } = sometimesState(before, exercises, marked, avoid, week);
  const { days: range, pinned, maxMinutes, split, locks } = settings.plan;
  // No days set: as many as the user went a week before this one (weeklyFrequency()), so the week's
  // own workouts don't change its plan.
  const perWeek = weeklyFrequency(before.map((w) => w.date), settings.workoutsPerWeek);
  const usual = Math.max(1, Math.min(PLAN_MAX_DAYS, perWeek));
  const days = range.max > 0 ? { ...range, min: range.min || range.max } : { min: usual, max: usual, more: range.more };
  // Workouts started from a slot: the plan's own, which don't set what a normal day is.
  const fromPlan = new Set((await db.workouts.filter((w) => w.slot !== undefined).primaryKeys()) as string[]);
  const perSet = planMinutesPerSet(before);
  // A usual difficulty from the user's own workouts: the plan's, a point over it each, would raise it week by week.
  const points = usualPoints(before.filter((w) => !fromPlan.has(w.id)), exercises);
  // What last week left short comes into this week's targets; not for a region a limitation paused on
  // any day of it (the shortfall was the limitation's).
  const pausedLastWeek = new Set<BodyRegion>();
  for (let back = 1; back <= 7; back++) {
    const day = fromISODate(week);
    day.setDate(day.getDate() - back);
    const date = toISODate(day);
    // Only a limitation active that day pauses a region: skip the full read on the days without one.
    if (!activeOn(stored.limitations, date).length) continue;
    for (const region of limitsToday(stored, exercises, date, earlier, notes).regions) pausedLastWeek.add(region);
  }
  const carry = lastWeekCarry(week, before, exercises, settings.regionGoals, pausedLastWeek);
  const plannerInput: PlannerInput = {
    today: week,
    exercises,
    workouts: before,
    fromPlan,
    sessions,
    settings: stored.settings,
    goals: settings.regionGoals,
    limits,
    gear,
    avoid: avoidedIds(stored.settings),
    sometimes: { marked, due, lastDone },
    capped,
    lastSetDrop,
    days: { ...days, ...(pinned !== undefined && { pinned }) },
    maxMinutes,
    split,
    locks,
    edits: choices.edits,
    minutesPerSet: perSet,
    usualPoints: points,
    ...(carry.size && { carry }),
  };
  const planned = planWeek(plannerInput);
  const slotOf = new Map(started.flatMap((w) => (w.status === 'done' && w.slot !== undefined ? [[w.id, w.slot] as const] : [])));
  const done: DoneWorkout[] = rotation.map((w) => (slotOf.has(w.id) ? { ...w, slot: slotOf.get(w.id) } : w));
  const inProgress = started.flatMap((w) => (w.status === 'active' && w.slot !== undefined ? [w.slot] : []));
  const state = weekState({ today, exercises, planned, choice: choices, workouts: done, minutesPerSet: perSet, maxMinutes, usualPoints: points, replan: plannerInput, inProgress });
  const reps = new Map<string, RepRange>();
  for (const item of [...planned.options.flatMap((o) => o.plan.flatMap((slot) => slot.items)), ...state.slots.flatMap((slot) => slot.items)]) {
    const exercise = exercises.get(item.exerciseId);
    if (exercise && !reps.has(exercise.id)) reps.set(exercise.id, repRange(exercise, stored.settings.get(exercise.id), sessions.get(exercise.id)));
  }
  const upNext = upNextSlot(state);
  return { planned, state, choices, reps, usualPoints: points, ...(upNext && { upNext: { letter: upNext.letter, core: upNext.core, groups: slotGroups(upNext.items, exercises) } }) };
}

/** One exercise of a slot as it would start now: the plan's item with the coach's sets. */
export interface SlotExercise {
  exercise: Exercise;
  item: PlanItem;
  sets: SetPlan[];
  /** No known weights: the card says it's the first time. */
  fresh: boolean;
  careful?: Joint;
  machineId?: string;
  maybe?: true;
}

/**
 * A slot's exercises in the plan's order, each with the sets the coach suggests now (weights, reps,
 * breaks and careful holds as on the next-workout card), resized to the plan's count.
 */
async function slotExercises(slot: SlotState): Promise<SlotExercise[]> {
  const today = toISODate();
  const [{ sets, workouts }, stored, exercises, training, notes] = await Promise.all([
    finishedSets(),
    readStored(),
    exerciseMap(),
    loadTraining(),
    db.exerciseNotes.toArray(),
  ]);
  const ranks = entryRanks(sets);
  const noted = noteIndex(notes);
  const limits = limitsToday(stored, exercises, today, sets, notes);
  const gear = gearAt(stored, exercises, sets, workouts, today);
  const perExercise = group(sets, (s) => s.exerciseId);
  const body = bodyKg(settings.bodyWeightKg);
  const around = { perWorkout: group(sets, (s) => s.workoutId), exercises, body };
  const others = elsewhere(sets, exercises, workouts);
  const planned: WorkoutRow[] = [];
  const list: SlotExercise[] = [];
  for (const item of slot.items) {
    const exercise = exercises.get(item.exerciseId);
    if (!exercise) continue;
    const position = list.length + 1;
    const prior = priorWork(exercise, planned, position, exercises, body);
    const rows = perExercise.get(exercise.id) ?? [];
    const mine = machineRows(rows, exercise, workouts, stored.index, today);
    const own = toSessions(mine.rows, ranks, noted, around);
    const allSessions = mine.rows.length === rows.length ? own : toSessions(rows, ranks, noted, around);
    const view = buildView(exercise, { machine: mine.machine, sessions: own, allSessions }, stored, today, training, others, position, prior);
    const machineId = storedMachineId(mine.machine, stored.index);
    // The plan's count, but no more than the coach suggests while it eases off, and a set more only
    // where the card would add one today (never on a careful joint).
    const suggestion = view.suggestion;
    const held = !!suggestion && (HOLDS_BACK.includes(suggestion.reason) || !!suggestion.params.fewerSets);
    const suggested = suggestion ? suggestion.sets.filter((set) => set.kind === 'work').length : undefined;
    const careful = limits.careful.get(exercise.id);
    // Planned as a first time on Monday but done since: its usual count now, not the first time's.
    const counted = item.setSource === 'first' && suggestion ? { ...item, sets: setCount(view.setting, view.allSessions).sets } : item;
    const { count, extra } = slotCount(counted, suggested, held, !careful && takesMore(view));
    // Something new starts from a family sibling's numbers when one fits; it still reads as new.
    const draft = slotSets(suggestion?.sets ?? view.firstTime?.sets ?? [], count, extra);
    list.push({
      exercise,
      item,
      sets: draft,
      fresh: !suggestion,
      ...(careful && { careful }),
      ...(machineId && { machineId }),
      ...((item.maybe || gear.maybe.has(exercise.id)) && { maybe: true as const }),
    });
    planned.push(...draft.map((set) => ({ ...set, exerciseId: exercise.id, entry: position })));
  }
  return list;
}

const toDraft = (letter: string, list: SlotExercise[]): WorkoutPlan => ({
  slot: letter,
  exercises: list.map((e) => ({ exerciseId: e.exercise.id, sets: e.sets, ...(e.machineId && { machineId: e.machineId }) })),
});

/**
 * A workout from this week's slot `letter`, to start: its exercises in the plan's order with the sets
 * the coach suggests now (`slotExercises()`), and the slot stored on it. Null in History mode or with
 * no such slot.
 */
export async function loadSlotDraft(letter: string): Promise<WorkoutPlan | null> {
  const plan = await loadWeekPlan();
  const slot = plan?.state.slots.find((s) => s.letter === letter);
  if (!slot) return null;
  return toDraft(slot.letter, await slotExercises(slot));
}

/** A slot as a type: the groups it trains, for typeTitle(), read as a day's title is. */
function slotGroups(items: readonly { exerciseId: string; sets: number }[], exercises: ReadonlyMap<string, Exercise>): MuscleGroup[] {
  return mainGroups(items.flatMap((item) => {
    const exercise = exercises.get(item.exerciseId);
    return exercise ? [{ exercise, sets: item.sets }] : [];
  }));
}

/** The next workout in Plan mode: a slot of this week's plan, as the next-workout card shows it. */
export interface NextSlot {
  letter: string;
  core: boolean;
  minutes: number;
  groups: MuscleGroup[];
  exercises: SlotExercise[];
  /** What starting it creates, with the slot stored on it. */
  draft: WorkoutPlan;
  /** Locked or chosen exercises a limitation, the gym or `avoid` keeps out now, and why. */
  held: { exercise: Exercise; why: HeldWhy }[];
  /** The week's other slots that can still be started: «Или: …». */
  others: { letter: string; core: boolean; groups: MuscleGroup[] }[];
}

/** Plan mode's next workout, or where the week stands when there's none. */
export interface PlanNext {
  /** The slot picked, else the week's next one; none when the week has nothing more to start. */
  slot?: NextSlot;
  /** Nothing to plan this week at all: every region paused or ignored. */
  empty: boolean;
  /** This week's workouts against the plan's core slots. */
  week: WeekProgress;
  /** The week at a glance, for Today's week strip (`loadWeekStrip()`). */
  glance: WeekGlance;
  /** Every exercise, for the exercises a reason names (a swap's or a headroom pick's original). */
  known: ReadonlyMap<string, Exercise>;
  /** Work that wasn't the plan's rebuilt the rest of the week (`WeekState.replanned`). */
  replanned: boolean;
  /** What the week will still be short of by Sunday after the rebuild, of its own target, the furthest short first. */
  short: BodyRegion[];
  /** Short by Sunday only of what last week left (`splitShort()`), said apart. */
  shortLastWeek: BodyRegion[];
}

/**
 * The next workout in Plan mode: the week's next slot (`upNextSlot()`), or the open one `letter` the
 * user tapped. Its items carry the planner's reasons. Null in History mode, whose card is the
 * rotation's (`loadNextWorkout()`).
 */
export async function loadPlanNext(letter?: string): Promise<PlanNext | null> {
  const plan = await loadWeekPlan();
  if (!plan) return null;
  const [exercises, { workouts }] = await Promise.all([exerciseMap(), finishedSets()]);
  const today = toISODate();
  const { state } = plan;
  const glance = weekGlance(today, [...workouts.values()].map((w) => w.date), { plan: state });
  const week = glance.progress;
  const empty = isEmptyWeek(plan.planned);
  const startable = state.slots.filter((slot) => canStart(slot) && slot.items.length);
  const chosen = (letter !== undefined ? startable.find((slot) => slot.letter === letter) : undefined) ?? upNextSlot(state);
  const replanned = !!state.replanned;
  const { own: short, lastWeek: shortLastWeek } = replanned ? splitShort(state.short) : { own: [], lastWeek: [] };
  if (!chosen || empty) return { empty, week, glance, known: exercises, replanned, short, shortLastWeek };
  const list = await slotExercises(chosen);
  const named = (id: string) => exercises.get(id);
  return {
    empty,
    week,
    glance,
    known: exercises,
    replanned,
    short,
    shortLastWeek,
    slot: {
      letter: chosen.letter,
      core: chosen.core,
      minutes: chosen.minutes,
      groups: mainGroups(list.map((e) => ({ exercise: e.exercise, sets: namingSets(e.sets) || e.item.sets }))),
      exercises: list,
      draft: toDraft(chosen.letter, list),
      held: chosen.held.flatMap(({ exerciseId, why }) => {
        const exercise = named(exerciseId);
        return exercise ? [{ exercise, why }] : [];
      }),
      others: startable.filter((slot) => slot.letter !== chosen.letter).map((slot) => ({ letter: slot.letter, core: slot.core, groups: slotGroups(slot.items, exercises) })),
    },
  };
}

/** Regions a limitation leaves nothing to train today: their goals wait, and they're never short. */
export async function loadPausedRegions(): Promise<Set<BodyRegion>> {
  const today = toISODate();
  const [{ sets }, stored, exercises, notes] = await Promise.all([finishedSets(), readStored(), exerciseMap(), db.exerciseNotes.toArray()]);
  return limitsToday(stored, exercises, today, sets, notes).regions;
}

/** Workouts a week as the coach reads them now (`weeklyFrequency()`): what a plan with no days set goes by. */
export async function loadPerWeek(): Promise<number> {
  return (await loadTraining()).perWeek;
}

/** What the limitation sheet, the start screen and Settings show. */
export interface LimitationsData {
  /** Every stored limitation, the latest start first. */
  all: Limitation[];
  /** Active today, earliest start first. */
  active: Limitation[];
  /** The exercises the user has done, latest first: what a limitation's preview lists. */
  done: Exercise[];
  exercises: Map<string, Exercise>;
  /** A joint to offer a limitation for, after pain noted on its exercises. */
  hint: Joint | null;
}

export async function loadLimitations(): Promise<LimitationsData> {
  const today = toISODate();
  const [all, { sets, workouts }, exercises, notes] = await Promise.all([db.limitations.toArray(), finishedSets(), exerciseMap(), db.exerciseNotes.toArray()]);
  const done = doneByLatest(sets, workouts, exercises);
  const active = activeOn(all, today);
  return {
    all: [...all].sort((a, b) => b.from.localeCompare(a.from)),
    active,
    done,
    exercises,
    hint: painHint(notes, exercises, active, today, readPainHintDismissed()),
  };
}

/** What the gym screen (Зал и оборудование) shows for the gym the user trains at now. */
export interface GymPage {
  /** Every stored gym, the earliest first. */
  gyms: Gym[];
  /** The gym the user trains at now; undefined = the implicit gym, which has no row until its first edit. */
  gym: Gym | undefined;
  /** Finished workouts at that gym since it started. */
  workouts: number;
  /** Gear known from what was done there, with those exercises, in checklist order. */
  known: { gear: GearId; exercises: Exercise[] }[];
  /** Heaviest dumbbells used there, by history. */
  dumbbellsUsedKg?: number;
  /** Exercises marked "This gym doesn't have it" there. */
  missing: Exercise[];
}

export async function loadGymPage(gymId = settings.gymId): Promise<GymPage> {
  const today = toISODate();
  const [{ sets, workouts }, gyms, exercises] = await Promise.all([finishedSets(), db.gyms.toArray(), exerciseMap()]);
  const gym = currentGym(gyms, gymId, today);
  const done = doneAt(gym, gyms, sets, workouts);
  const fromHistory = gearFromHistory(done, exercises, gym?.missing);
  const at = workoutsAt(gym, gyms, workouts);
  const here = sets.filter((s) => at.has(s.workoutId));
  const dumbbells = here.filter((s) => s.kind === 'work' && gearOf(exercises.get(s.exerciseId) ?? { id: '' }).includes('dumbbells')).map((s) => s.weightKg);
  return {
    gyms: [...gyms].sort((a, b) => a.since.localeCompare(b.since) || a.id.localeCompare(b.id)),
    gym,
    workouts: new Set(here.map((s) => s.workoutId)).size,
    known: GEAR_IDS.flatMap((id) => (fromHistory.has(id) ? [{ gear: id, exercises: fromHistory.get(id)!.flatMap((e) => exercises.get(e) ?? []) }] : [])),
    ...(dumbbells.some((kg) => kg > 0) && { dumbbellsUsedKg: Math.max(...dumbbells) }),
    missing: (gym?.missing ?? []).flatMap((id) => exercises.get(id) ?? []),
  };
}

// ---------- Saving ----------

export async function saveExerciseSettings(exerciseId: string, patch: Partial<Omit<ExerciseSettings, 'exerciseId'>>): Promise<void> {
  const saved = await db.exerciseSettings.get(exerciseId);
  await db.exerciseSettings.put({ ...saved, ...patch, exerciseId });
}

export async function addBaseline(exerciseId: string, note?: string, date = toISODate()): Promise<void> {
  await db.baselines.add({ id: newId(), exerciseId, date, note });
}

export async function removeBaseline(id: string): Promise<void> {
  await db.baselines.delete(id);
}

/** Records a plateau choice and applies what it changes. */
export async function chooseStallAction(view: ExerciseView, action: StallAction): Promise<StallRecord | undefined> {
  const date = toISODate();
  // A second tap the same day isn't a second attempt.
  if (view.records.some((r) => r.action === action && r.date === date)) return undefined;
  const { repLow, repHigh, goal, workSets } = view.setting ?? {};
  const record: StallRecord = { id: newId(), exerciseId: view.exercise.id, action, date, before: { repLow, repHigh, goal, workSets } };
  // The record and what it changes are written together, so neither is left without the other.
  await db.transaction('rw', db.stallRecords, db.exerciseSettings, () => applyStallAction(view, record));
  return record;
}

async function applyStallAction(view: ExerciseView, record: StallRecord): Promise<void> {
  const { action } = record;
  await db.stallRecords.add(record);
  const id = view.exercise.id;
  if (action === 'maintain') await saveExerciseSettings(id, { goal: 'maintain' });
  if (action === 'repRange') {
    // At a machine's cap the range only goes up: the weight can't.
    const current = repRange(view.exercise, view.setting, view.compared);
    const { low, high } = view.status.state === 'atMax' ? capRange(current) : alternateRange(current);
    await saveExerciseSettings(id, { repLow: low, repHigh: high });
  }
  const sets = plannedSets(view.setting, view.compared);
  if (action === 'moreSets') await saveExerciseSettings(id, { workSets: Math.min(sets + 1, MAX_WORK_SETS) });
  if (action === 'fewerSets') await saveExerciseSettings(id, { workSets: Math.max(1, sets - 1) });
}

/** Takes a plateau choice back with what it changed. An older record doesn't say, so that goes back to the default. */
export async function undoStallAction(view: ExerciseView, record: StallRecord): Promise<void> {
  await db.transaction('rw', db.stallRecords, db.exerciseSettings, async () => {
    await db.stallRecords.delete(record.id);
    const { repLow, repHigh, goal, workSets } = record.before ?? {};
    if (record.action === 'maintain') await saveExerciseSettings(view.exercise.id, { goal });
    if (record.action === 'repRange') await saveExerciseSettings(view.exercise.id, { repLow, repHigh });
    if (record.action === 'moreSets' || record.action === 'fewerSets') {
      // With no count before, the field goes, as it was: the usual count is back.
      if (workSets !== undefined) await saveExerciseSettings(view.exercise.id, { workSets });
      else {
        const saved = await db.exerciseSettings.get(view.exercise.id);
        if (saved) {
          const { workSets: _, ...rest } = saved;
          await db.exerciseSettings.put(rest);
        }
      }
    }
  });
}

/** Fills in the outcome of past plateau choices. Runs when the progress pages open. */
export async function syncStallOutcomes(): Promise<void> {
  const records = await db.stallRecords.filter((r) => r.helped === undefined).toArray();
  if (!records.length) return;
  const today = toISODate();
  const body = bodyKg(settings.bodyWeightKg);
  const { positionCost } = await loadTraining();
  const changed: StallRecord[] = [];
  for (const [id, list] of group(records, (r) => r.exerciseId)) {
    const view = await loadExerciseView(id);
    if (!view) continue;
    // Moving an exercise earlier isn't a new best, so it can't show that a choice helped.
    const points = adjustPoints(strengthPoints(view.compared, view.exercise.load, body), positionCost);
    changed.push(...resolveOutcomes(list, points, today));
  }
  if (changed.length) await db.stallRecords.bulkPut(changed);
}
