import { isDay, isTime } from './dates';
import { db } from './db/schema';
import type {
  CreatineDays,
  CreatineRoutine,
  CreatineSlot,
  CreatineWhen,
  CustomTag,
  NutritionSettings,
  PlanLock,
  PlanMode,
  PlanSettings,
  PlanSplit,
  ProteinTarget,
  RegionGoal,
  Settings,
  ThemeSetting,
  UiLangSetting,
} from './types';

/** The plan's settings before the user sets any: days from history, an hour a workout. */
export const DEFAULT_PLAN: PlanSettings = {
  days: { min: 0, max: 0, more: false },
  maxMinutes: 60,
  split: 'auto',
  locks: [],
};

/**
 * Protein and creatine before the user sets them (docs/plan-nutrition.md): both off. 1.6 g/kg and
 * 5 g of creatine a day are common general figures, starting values that suit any user.
 */
export const DEFAULT_NUTRITION: NutritionSettings = {
  protein: false,
  creatine: false,
  target: { kind: 'perKg', gPerKg: 1.6 },
  quick: [10, 20, 30],
  creatineRoutine: { slots: [{ id: 'a', when: 'any', days: 'every', grams: 5 }] },
  onlineLookup: false,
};

/** Bounds of a stored protein target: g/kg in steps of 0.1, or a fixed number of grams a day. */
export const PROTEIN_PER_KG = { min: 0.5, max: 3.0 } as const;
export const PROTEIN_FIXED_G = { min: 10, max: 400 } as const;
/** Grams on a quick chip. */
export const QUICK_CHIP_G = { min: 1, max: 100 } as const;
/** Grams in one dose of the creatine routine. */
export const CREATINE_SLOT_G = { min: 1, max: 10 } as const;
/** Whole days of a creatine cycle's on and off stretches. */
export const CREATINE_CYCLE_DAYS = { min: 1, max: 180 } as const;

export const defaultSettings: Settings = {
  id: 'main',
  uiLang: 'auto',
  exerciseLang: 'auto',
  theme: 'auto',
  bodyWeightKg: 0,
  workoutsPerWeek: 0,
  customTags: [],
  regionGoals: {},
  backupEvery: 14,
  lastBackupAt: 0,
  backupSnoozeUntil: 0,
  gymId: '',
  // A device with no settings row is a new user, with no goals.
  planMode: 'history',
  plan: structuredClone(DEFAULT_PLAN),
  nutrition: structuredClone(DEFAULT_NUTRITION),
};

export const settings = $state<Settings>({ ...defaultSettings });

const LANGUAGES: UiLangSetting[] = ['auto', 'en', 'de', 'ru'];
const THEMES: ThemeSetting[] = ['auto', 'light', 'dark'];
const REGION_GOALS: RegionGoal[] = ['focus', 'maintain', 'rare', 'ignore'];
const PLAN_MODES: PlanMode[] = ['history', 'plan'];
const PLAN_SPLITS: PlanSplit[] = ['auto', 'fullBody', 'pushPullLegs'];
/** The most days a week a plan has: one is always a rest day. */
export const PLAN_MAX_DAYS = 6;
export const PLAN_MINUTES = { min: 30, max: 150, step: 15 } as const;

const count = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;

/** Tags that can't be shown or stored are dropped; the rest keep their fields. */
function normalizeTags(value: unknown): CustomTag[] {
  if (!Array.isArray(value)) return [];
  const tags = value.filter((tag) => typeof tag?.id === 'string' && tag.id && typeof tag?.label === 'string' && tag.label.trim());
  return tags.map((tag) => ({ id: tag.id, label: tag.label, offDay: tag.offDay === true }));
}

/**
 * Goals that can't be read are dropped, so a goal from a newer build (as 'rare' is to builds before it)
 * reads as no goal. A region this code doesn't know keeps its goal.
 */
function normalizeRegionGoals(value: unknown): Settings['regionGoals'] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([, goal]) => REGION_GOALS.includes(goal)));
}

/**
 * The mode a row saved without one starts in. A Focus goal meant "the coach adds work for this
 * region"; History mode freezes Focus, so a user who had one starts in Plan mode, where the planner
 * fills towards the same ranges. With none, History mode is today's coach.
 */
export function defaultMode(goals: Settings['regionGoals']): PlanMode {
  return Object.values(goals).includes('focus') ? 'plan' : 'history';
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isDays = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= PLAN_MAX_DAYS;

/**
 * A stored plan merged over `DEFAULT_PLAN` field by field: a plan saved by an older build, or with a
 * value this code can't read, keeps everything else. Fields this code doesn't know stay.
 */
export function normalizePlan(value: unknown): PlanSettings {
  if (!isRecord(value)) return structuredClone(DEFAULT_PLAN);
  const days = isRecord(value.days) ? value.days : {};
  const range = isDays(days.min) && isDays(days.max) && days.max >= days.min ? { min: days.min, max: days.max } : { min: DEFAULT_PLAN.days.min, max: DEFAULT_PLAN.days.max };
  const minutes = value.maxMinutes;
  const { min, max, step } = PLAN_MINUTES;
  const locks = Array.isArray(value.locks)
    ? value.locks
        .filter((lock): lock is PlanLock => isRecord(lock) && typeof lock.slot === 'string' && /^[A-Z]$/.test(lock.slot) && typeof lock.exerciseId === 'string' && lock.exerciseId !== '')
        .map(({ slot, exerciseId }) => ({ slot, exerciseId }))
    : [];
  const { pinned: _, ...rest } = value;
  return {
    ...rest,
    days: { ...range, more: days.more === true },
    ...(Number.isInteger(value.pinned) && (value.pinned as number) >= 1 && (value.pinned as number) <= PLAN_MAX_DAYS && { pinned: value.pinned as number }),
    maxMinutes: typeof minutes === 'number' && Number.isFinite(minutes) ? Math.round(Math.min(max, Math.max(min, minutes)) / step) * step : DEFAULT_PLAN.maxMinutes,
    split: PLAN_SPLITS.includes(value.split as PlanSplit) ? (value.split as PlanSplit) : DEFAULT_PLAN.split,
    locks,
  };
}

const CREATINE_WHEN: CreatineWhen[] = ['morning', 'preWorkout', 'postWorkout', 'evening', 'any'];
const CREATINE_DAYS: CreatineDays[] = ['every', 'workout'];
const within = (value: unknown, { min, max }: { min: number; max: number }): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const wholeWithin = (value: unknown, range: { min: number; max: number }): value is number => Number.isInteger(value) && within(value, range);

/** A target this code can read, else the default. Only the fields of its kind are kept. */
function normalizeTarget(value: unknown): ProteinTarget {
  if (isRecord(value) && value.kind === 'perKg') {
    const gPerKg = typeof value.gPerKg === 'number' ? Math.round(value.gPerKg * 10) / 10 : NaN;
    if (within(gPerKg, PROTEIN_PER_KG)) return { kind: 'perKg', gPerKg };
  }
  if (isRecord(value) && value.kind === 'fixed' && within(value.grams, PROTEIN_FIXED_G)) return { kind: 'fixed', grams: value.grams };
  return structuredClone(DEFAULT_NUTRITION.target);
}

/**
 * Slots this code can read keep their fields, and those it doesn't know; a reminder that isn't a
 * time goes, and so does a slot whose id an earlier one has. With none left, the default routine.
 * A cycle that can't be read goes.
 */
function normalizeRoutine(value: unknown): CreatineRoutine {
  const routine = isRecord(value) ? value : {};
  const slots = (Array.isArray(routine.slots) ? routine.slots : [])
    .filter(
      (slot): slot is CreatineSlot =>
        isRecord(slot) &&
        typeof slot.id === 'string' &&
        slot.id !== '' &&
        CREATINE_WHEN.includes(slot.when as CreatineWhen) &&
        CREATINE_DAYS.includes(slot.days as CreatineDays) &&
        within(slot.grams, CREATINE_SLOT_G),
    )
    // A dose stores its slot's id, so an id names one slot: the first keeps it.
    .filter((slot, i, all) => all.findIndex((other) => other.id === slot.id) === i)
    .map((slot) => {
      const { remindAt, ...rest } = slot;
      return isTime(remindAt) ? { ...rest, remindAt } : rest;
    });
  const { cycle, slots: _, ...rest } = routine;
  const goodCycle = isRecord(cycle) && wholeWithin(cycle.onDays, CREATINE_CYCLE_DAYS) && wholeWithin(cycle.offDays, CREATINE_CYCLE_DAYS) && isDay(cycle.from);
  return {
    ...rest,
    slots: slots.length ? slots : structuredClone(DEFAULT_NUTRITION.creatineRoutine.slots),
    ...(goodCycle && { cycle: { ...cycle, onDays: cycle.onDays as number, offDays: cycle.offDays as number, from: cycle.from as string } }),
  };
}

/**
 * Stored nutrition settings merged over `DEFAULT_NUTRITION` field by field, as `normalizePlan()`: a
 * row saved before nutrition, or with a value this code can't read, keeps everything else. Fields
 * this code doesn't know stay.
 */
export function normalizeNutrition(value: unknown): NutritionSettings {
  if (!isRecord(value)) return structuredClone(DEFAULT_NUTRITION);
  const quick = Array.isArray(value.quick) ? value.quick : [];
  return {
    ...value,
    protein: value.protein === true,
    creatine: value.creatine === true,
    target: normalizeTarget(value.target),
    quick: DEFAULT_NUTRITION.quick.map((fallback, i) => (wholeWithin(quick[i], QUICK_CHIP_G) ? quick[i] : fallback)) as NutritionSettings['quick'],
    creatineRoutine: normalizeRoutine(value.creatineRoutine),
    onlineLookup: value.onlineLookup === true,
  };
}

/**
 * Saved settings as today's code reads them: anything missing or unknown takes its default, so
 * settings from older versions and old backups keep working. Fields this code doesn't know stay.
 */
export function normalizeSettings(saved: Partial<Settings> | null | undefined): Settings {
  const merged = { ...defaultSettings, ...saved, id: 'main' as const };
  const regionGoals = normalizeRegionGoals(merged.regionGoals);
  return {
    ...merged,
    uiLang: LANGUAGES.includes(merged.uiLang) ? merged.uiLang : defaultSettings.uiLang,
    exerciseLang: LANGUAGES.includes(merged.exerciseLang) ? merged.exerciseLang : defaultSettings.exerciseLang,
    theme: THEMES.includes(merged.theme) ? merged.theme : defaultSettings.theme,
    bodyWeightKg: count(merged.bodyWeightKg, defaultSettings.bodyWeightKg),
    workoutsPerWeek: Math.min(7, Math.round(count(merged.workoutsPerWeek, defaultSettings.workoutsPerWeek))),
    customTags: normalizeTags(merged.customTags),
    regionGoals,
    backupEvery: count(merged.backupEvery, defaultSettings.backupEvery),
    lastBackupAt: count(merged.lastBackupAt, defaultSettings.lastBackupAt),
    backupSnoozeUntil: count(merged.backupSnoozeUntil, defaultSettings.backupSnoozeUntil),
    gymId: typeof merged.gymId === 'string' ? merged.gymId : defaultSettings.gymId,
    // Derived from the row's own goals, so a row or backup from before modes keeps what Focus did.
    planMode: PLAN_MODES.includes(saved?.planMode as PlanMode) ? saved!.planMode! : defaultMode(regionGoals),
    plan: normalizePlan(saved?.plan),
    nutrition: normalizeNutrition(saved?.nutrition),
  };
}

/** The row as this tab last read or wrote it: anything different in `settings` is this tab's change. */
let stored: Settings = { ...defaultSettings };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Only reads. A row saved before modes gets its mode from its own goals on every read
 * (`normalizeSettings()`) until this build first saves the row: `saveSettings()` writes the whole
 * normalized row, with the mode derived from the goals it had before the change, so a later goal
 * change never flips it.
 */
export async function loadSettings(): Promise<void> {
  const saved = await db.settings.get('main');
  if (saved) {
    stored = normalizeSettings(saved);
    Object.assign(settings, stored);
  }
}

/**
 * Writes only what this tab changed, onto the row as it is now. Another tab may have restored a
 * backup or changed a setting since this one read it, and that stays.
 */
export async function saveSettings(): Promise<unknown> {
  const current = $state.snapshot(settings) as Settings;
  const changes = Object.fromEntries(Object.entries(current).filter(([key, value]) => !same(value, stored[key as keyof Settings])));
  if (!Object.keys(changes).length) return;
  const row = await db.transaction('rw', db.settings, async () => {
    const merged = { ...normalizeSettings(await db.settings.get('main')), ...changes };
    await db.settings.put(merged);
    return merged;
  });
  // Fields this tab hasn't touched catch up with the row; a change made since the write stays.
  const fresh: Partial<Settings> = {};
  for (const key of Object.keys(row) as (keyof Settings)[]) {
    if (same(settings[key], stored[key])) Object.assign(fresh, { [key]: row[key] });
  }
  stored = row;
  Object.assign(settings, fresh);
}
