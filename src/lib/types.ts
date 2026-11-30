export type Lang = 'en' | 'de' | 'ru';
export type UiLang = Lang;
export type UiLangSetting = 'auto' | Lang;
export type ThemeSetting = 'auto' | 'light' | 'dark';

export interface Settings {
  id: 'main';
  uiLang: UiLangSetting;
  /** Language exercise names are shown in; 'auto' follows the interface. */
  exerciseLang: UiLangSetting;
  theme: ThemeSetting;
  /** The latest weigh-in, which comparisons hold every session at; 0 = not set. See bodyWeight.ts. */
  bodyWeightKg: number;
  /** Workouts a week the user aims for; 0 = work it out from their history. */
  workoutsPerWeek: number;
  /** Tags the user added for comments; built-in ones aren't stored here. */
  customTags: CustomTag[];
  /** What the user wants from a body region; one with no entry follows the usual range. */
  regionGoals: Partial<Record<BodyRegion, RegionGoal>>;
  backupEvery: number;
  lastBackupAt: number;
  backupSnoozeUntil: number;
  /** The gym the user trains at now; '' = the latest gym by `since`, or none. */
  gymId: string;
  /**
   * Which coach builds the next workout. A row saved without it reads as `defaultMode()` of its own
   * goals, and the first save stores that (settings.svelte.ts); a stored value is never derived again.
   */
  planMode: PlanMode;
  /** The plan's settings, kept whatever the mode, so switching modes never loses them. */
  plan: PlanSettings;
  /** Protein and creatine (docs/plan-nutrition.md): both off until the user turns them on. */
  nutrition: NutritionSettings;
}

/** Stored, so a value never changes meaning. */
export type PlanMode = 'history' | 'plan';
/** Stored, so a value never changes meaning. */
export type PlanSplit = 'auto' | 'fullBody' | 'pushPullLegs';

export interface PlanSettings {
  /** Days a week the user is willing to go; 0 = from history. Never above 6. `more`: more if the goals need it. */
  days: { min: number; max: number; more: boolean };
  /** A fixed number of workouts a week, 1–6; none = the range above, which stays stored. */
  pinned?: number;
  /** The longest a workout may be, in minutes: 30–150 in steps of 15. */
  maxMinutes: number;
  /** Only read for 3 slots. */
  split: PlanSplit;
  /** Items the user locked: they stay in their slot every week until unlocked. */
  locks: PlanLock[];
}

export interface PlanLock {
  /** The slot's letter: A, B, C… */
  slot: string;
  exerciseId: string;
}

export interface CustomTag {
  id: string;
  label: string;
  /** A session with this tag doesn't count against the exercise. */
  offDay: boolean;
}

export type Muscle =
  | 'chest'
  | 'back'
  | 'shoulders'
  | 'biceps'
  | 'triceps'
  | 'forearms'
  | 'legs'
  | 'glutes'
  | 'calves'
  | 'abs'
  | 'cardio'
  | 'fullBody';

/** The parts of the body map: finer than `Muscle`, whose back, legs and shoulders each cover several. */
export type BodyRegion =
  | 'chest'
  | 'frontDelts'
  | 'sideDelts'
  | 'rearDelts'
  | 'upperBack'
  | 'lats'
  | 'lowerBack'
  | 'biceps'
  | 'triceps'
  | 'forearms'
  | 'abs'
  | 'glutes'
  | 'quads'
  | 'hamstrings'
  | 'calves';

/** `rare`: trained now and then on purpose, with no weekly range (planner.ts, RARE_DAYS). */
export type RegionGoal = 'focus' | 'maintain' | 'rare' | 'ignore';

/** A joint a limitation can be set on. Stored in limitations, so a value never changes meaning. */
export type Joint = 'shoulder' | 'elbow' | 'wrist' | 'knee' | 'lowerBack' | 'hip' | 'neck';

/** How a limitation treats what stresses its joint. Stored, so a value never changes meaning. */
export type LimitLevel = 'pause' | 'careful';
/** The user's own choice for one exercise under a limitation. Stored, so a value never changes meaning. */
export type LimitChoice = 'pause' | 'careful' | 'allowed';

/** A joint the user is sparing for a while. Only the user's choices are stored; effects are worked out. */
export interface Limitation {
  id: string;
  joint: Joint;
  level: LimitLevel;
  /** Local date, YYYY-MM-DD, inclusive. */
  from: string;
  /** Local date, YYYY-MM-DD, inclusive; none = open-ended. */
  until?: string;
  note?: string;
  /** The user's own choice for single exercises, by exercise id; wins over the rule. */
  exercises?: Record<string, LimitChoice>;
}

export type Equipment = 'barbell' | 'dumbbell' | 'machine' | 'cable' | 'smith' | 'bodyweight' | 'other';

/** How an exercise is measured: weight × reps, bodyweight + added weight × reps, or a duration. */
export type Load = 'weight' | 'body' | 'time';

export interface Exercise {
  id: string;
  names: Record<Lang, string>;
  muscle: Muscle;
  equipment: Equipment;
  load: Load;
  /** Multi-joint lifts get a lower rep range than isolation work by default. */
  compound: boolean;
  /** Other names this exercise goes by, in any language; used by search and import. */
  aliases?: string[];
  /** Done at a bar or platform height the user sets, which changes how hard it is. */
  levels?: boolean;
  /** Muscles that also do real work here, besides `muscle`. */
  helpers?: Muscle[];
}

/** An exercise a user added; its id starts with "custom-" so it never clashes with the catalogue. */
export interface CustomExercise extends Exercise {
  createdAt: number;
}

export type WorkoutStatus = 'planned' | 'active' | 'done';

export interface Workout {
  id: string;
  /** Local date, YYYY-MM-DD. */
  date: string;
  status: WorkoutStatus;
  source: 'app' | 'import';
  note?: string;
  startedAt?: number;
  finishedAt?: number;
  updatedAt: number;
  /** Imported workouts keep their original text, so a better importer can read them again. */
  rawText?: string;
  /** Stable key of an imported workout; importing the same data twice adds nothing. */
  sourceKey?: string;
  /** The gym it was done at. None, or one that points at no gym: read by date (gymOf()). */
  gymId?: string;
  /** The plan slot it was started from (A, B, C…). None: started by hand, matched to a slot by what it trained. */
  slot?: string;
}

export type SetKind = 'warmup' | 'work';

export interface WorkoutSet {
  id: string;
  workoutId: string;
  exerciseId: string;
  /** Same as the workout's date, kept here so an exercise's history reads in one query. */
  date: string;
  /** Position of the exercise in the workout. */
  entry: number;
  /** Position of the set within the exercise. */
  order: number;
  kind: SetKind;
  /** Total weight; for bodyweight exercises the weight added to the body. */
  weightKg: number;
  reps: number;
  /** For timed exercises, instead of reps. */
  seconds?: number;
  /** Taken to the point where another rep wasn't possible. */
  failure?: boolean;
  /** The bar or platform height, as numbered in the gym. Whether higher is easier depends on the exercise. */
  level?: number;
  /** Added by Focus on top of the usual sets. The usual count leaves it out; everything else counts it as work. */
  extra?: boolean;
  /** The machine it was done on. None, or one that points at no machine: the primary machine. */
  machineId?: string;
  done: boolean;
  note?: string;
}

/** A comment on an exercise in a workout, or on one of its sets when `setId` is given. */
export interface ExerciseNote {
  id: string;
  workoutId: string;
  exerciseId: string;
  date: string;
  /** Built-in tag ids and custom tag ids. */
  tags: string[];
  text?: string;
  setId?: string;
  /** Custom tags' labels when saved, so a tag deleted later still reads properly. */
  labels?: Record<string, string>;
}

/** A name from an imported log, mapped to an exercise. */
export interface Alias {
  name: string;
  exerciseId: string;
}

export type ExerciseGoal = 'progress' | 'maintain';

/** What a user set for an exercise; anything missing falls back to a default. */
export interface ExerciseSettings {
  exerciseId: string;
  /** Machine setting, in the user's words: "seat 8". The primary machine's, while its row has none. */
  machineSetting?: string;
  stepKg?: number;
  repLow?: number;
  repHigh?: number;
  goal?: ExerciseGoal;
  /** The coach doesn't suggest it. The user can still add it to a workout. */
  avoid?: boolean;
  /** The coach brings it back when it's been left a while. `avoid` wins if a row has both. */
  sometimes?: boolean;
  /** Work sets the user chose for it, 1 to 10; none = the usual count. */
  workSets?: number;
}

/** A weigh-in. A day holds one: weighing in again replaces it. */
export interface BodyWeight {
  /** Local date, YYYY-MM-DD. */
  date: string;
  kg: number;
}

/** A gear checklist answer. Stored, so a value never changes meaning; no answer = don't know. */
export type GearAnswer = 'yes' | 'no';

/** A gym the user trains at, from `since` until the next gym's `since`. */
export interface Gym {
  id: string;
  /** The user's words; may be empty. */
  name: string;
  /** Local date, YYYY-MM-DD, the user started training there. */
  since: string;
  /** Answers by gear id (src/lib/catalog/gear.ts). An id this code doesn't know keeps its answer. */
  gear?: Partial<Record<string, GearAnswer>>;
  /** Heaviest dumbbells, when the user said. */
  dumbbellMaxKg?: number;
  /** Exercises marked "This gym doesn't have it". */
  missing?: string[];
}

/** One machine of an exercise at a gym, with its own history. */
export interface Machine {
  id: string;
  gymId: string;
  exerciseId: string;
  /** The user's words; none = "Machine N" from the message files. */
  name?: string;
  /** Sets with no machineId at this gym belong to this one. At most one per gym and exercise. */
  primary?: true;
  /** The heaviest weight the machine has, as the user said: suggestions never go above it. */
  maxKg?: number;
  setting?: string;
  createdAt: number;
}

/**
 * The user's choices for one calendar week of the plan (docs/plan-week.md, phase 5). Only choices
 * are stored: the plan itself is worked out again each time from these and the history.
 */
export interface PlanWeek {
  /** Monday of the week, local date: the key. */
  week: string;
  /** The option the user picked: its number of workouts. None = the recommended one. */
  slots?: number;
  /** With a pinned count, the length the user picked, in minutes. None = the recommended one. */
  minutes?: number;
  /** Changes to this week's plan only. Locks last from week to week, so they're in `settings.plan.locks`. */
  edits: PlanEdit[];
}

/** Stored, so a kind never changes meaning. `slot` is the slot's letter. */
export type PlanEdit =
  | { kind: 'remove'; slot: string; exerciseId: string }
  | { kind: 'swap'; slot: string; exerciseId: string; with: string }
  | { kind: 'add'; slot: string; exerciseId: string };

/** A machine or gym change: comparisons of the exercise restart from this date. */
export interface Baseline {
  id: string;
  exerciseId: string;
  date: string;
  note?: string;
}

/**
 * A plateau or cap option. Stored, so a value never changes meaning. Code reading records ignores an
 * action it doesn't know, so an older build keeps a newer one's records.
 */
export type StallAction =
  | 'repRange'
  | 'frequency'
  | 'lighterWeek'
  | 'swap'
  | 'maintain'
  | 'moreSets'
  | 'fewerSets'
  | 'oneSide'
  | 'otherMachine';

/** What a user tried for a plateau; `helped` is filled in once the outcome is known. */
export interface StallRecord {
  id: string;
  exerciseId: string;
  action: StallAction;
  date: string;
  helped?: boolean;
  /** What the choice replaced, so it can be undone. Older records don't have it. */
  before?: Pick<ExerciseSettings, 'repLow' | 'repHigh' | 'goal' | 'workSets'>;
}

/** A daily protein target. Stored, so a kind never changes meaning. */
export type ProteinTarget = { kind: 'perKg'; gPerKg: number } | { kind: 'fixed'; grams: number };

/** Something eaten: the grams of protein are the fact every number is calculated from. */
export interface ProteinEntry {
  id: string;
  /** Local day it counts for (src/lib/dates.ts). */
  date: string;
  /** Grams of protein eaten. */
  grams: number;
  /** Local time it was eaten, 'HH:MM'. Defaults to the time of logging; the sheet lets it change. */
  time?: string;
  /** When the row was logged, ms. Kept apart from `time`, since dinner is often logged the next day. */
  at?: number;
  /** Where the grams came from, as it was then; a later edit of the food never rewrites this. */
  food?: { id: string; label: string; amountG?: number; portions?: number };
}

/** Stored, so a value never changes meaning. */
export type FoodSource = 'own' | 'catalog' | 'online';

/** A food the user saved. Editing it never changes earlier entries. */
export interface Food {
  /** 'food-…' for the user's own, the catalogue id for a saved built-in one. */
  id: string;
  name: string;
  /** Grams of protein per 100 g. */
  proteinPer100?: number;
  /** Grams in one portion. */
  portionG?: number;
  /** When the label gives it per portion only. */
  proteinPerPortion?: number;
  /** Digits only. */
  barcode?: string;
  source: FoodSource;
  /** Credit for online data, e.g. "Open Food Facts". */
  credit?: string;
  /** Deleted by the user: kept, but not offered. */
  hidden?: boolean;
}

/** A dose of creatine taken. */
export interface CreatineDose {
  id: string;
  date: string;
  /** Local time taken, 'HH:MM'. */
  time?: string;
  grams: number;
  /** The routine's slot it was logged for; none = logged by hand. */
  slot?: string;
}

/** Stored, so a value never changes meaning. */
export type CreatineWhen = 'morning' | 'preWorkout' | 'postWorkout' | 'evening' | 'any';
/** Stored, so a value never changes meaning. `workout`: only on a day with a workout. */
export type CreatineDays = 'every' | 'workout';

/** One dose of the user's routine. */
export interface CreatineSlot {
  id: string;
  when: CreatineWhen;
  days: CreatineDays;
  /** 1–10. */
  grams: number;
  /** 'HH:MM', for the calendar reminders. */
  remindAt?: string;
}

/** The user's own creatine routine: a setting, so changing it never rewrites the doses taken. */
export interface CreatineRoutine {
  slots: CreatineSlot[];
  /** An optional cycle: whole days on and off (1–180 each), counted from `from`. */
  cycle?: { onDays: number; offDays: number; from: string };
}

export interface NutritionSettings {
  protein: boolean;
  creatine: boolean;
  target: ProteinTarget;
  /** Grams on the three quick chips, each a whole 1–100. */
  quick: [number, number, number];
  creatineRoutine: CreatineRoutine;
  /** Lookups in Open Food Facts; off until the user turns it on. */
  onlineLookup: boolean;
}
