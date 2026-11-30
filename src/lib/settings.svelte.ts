import { db } from './db/schema';
import type { CustomTag, PlanLock, PlanMode, PlanSettings, PlanSplit, RegionGoal, Settings, ThemeSetting, UiLangSetting } from './types';

/** The plan's settings before the user sets any: days from history, an hour a workout. */
export const DEFAULT_PLAN: PlanSettings = {
  days: { min: 0, max: 0, more: false },
  maxMinutes: 60,
  split: 'auto',
  locks: [],
};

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
