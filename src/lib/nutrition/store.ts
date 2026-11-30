import { toISODate } from '../dates';
import { locale } from '../i18n.svelte';
import { MAX_CREATINE_DOSE_G, MAX_PROTEIN_G, MAX_PROTEIN_PER_100 } from '../db/safety';
import { PROTEIN_FIXED_G } from '../settings.svelte';
import { db, newId } from '../db/schema';
import type { CreatineDose, Food, ProteinEntry } from '../types';
import type { CreatineTap } from './creatine';

/**
 * Protein entries, the user's foods and creatine doses on the device (docs/plan-nutrition.md, N1).
 * Rows hold raw facts only: the grams eaten with a snapshot of the food they came from, and each dose
 * taken. Days, weeks, targets and the creatine run are worked out in protein.ts and creatine.ts.
 */

/** The local time of day as stored on an entry or a dose, 'HH:MM'. */
export function timeOf(date: Date = new Date()): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** Grams to a tenth, so 0.1 + 0.2 reads as 0.3 and 33.333… as 33.3. */
function tenth(grams: number): number {
  return Math.round(grams * 10) / 10;
}

/** A number as typed, with a comma or a point; null when it isn't a positive number up to `max`. */
export function parseAmount(value: string, max: number): number | null {
  const text = value.trim().replace(',', '.');
  const n = Number(text);
  return text && Number.isFinite(n) && n > 0 && n <= max ? n : null;
}

/** A number as an input field shows it for editing: the language's decimal mark, no grouping, so it reads back. */
export function fieldNumber(n: number): string {
  return n.toLocaleString(locale(), { useGrouping: false, maximumFractionDigits: 3 });
}

/** Grams of protein as typed for an entry. */
export const parseProteinGrams = (value: string) => parseAmount(value, MAX_PROTEIN_G);

/** How much of a food was eaten: grams of the food, or portions of it. */
export type FoodAmount = { grams: number; portions?: undefined } | { portions: number; grams?: undefined };

/** Whether a food can be measured in portions: it has a portion size or protein per portion. */
export function hasPortion(food: Food): boolean {
  return !!food.proteinPerPortion || (!!food.portionG && !!food.proteinPer100);
}

/** Whether a food can be measured in grams of food. */
export function hasGrams(food: Food): boolean {
  return !!food.proteinPer100 || (!!food.portionG && !!food.proteinPerPortion);
}

/** Protein in an amount of a food, to a tenth of a gram; null when the food can't say. */
export function proteinIn(food: Food, amount: FoodAmount): number | null {
  let grams: number | null = null;
  if (amount.portions !== undefined) {
    if (!(amount.portions > 0)) return null;
    if (food.proteinPerPortion) grams = amount.portions * food.proteinPerPortion;
    else if (food.portionG && food.proteinPer100) grams = (amount.portions * food.portionG * food.proteinPer100) / 100;
  } else {
    if (!(amount.grams > 0)) return null;
    if (food.proteinPer100) grams = (amount.grams * food.proteinPer100) / 100;
    else if (food.portionG && food.proteinPerPortion) grams = (amount.grams / food.portionG) * food.proteinPerPortion;
  }
  return grams === null ? null : tenth(grams);
}

/** The amount the sheet starts a food at: one portion when it has one, else 100 g. */
export function defaultAmount(food: Food): FoodAmount {
  return hasPortion(food) ? { portions: 1 } : { grams: 100 };
}

/**
 * The entry an amount of a food makes, without its id: the protein worked out now, and a snapshot of
 * the food, so a later edit of the food never rewrites it. Null when it comes to nothing or is over
 * what one entry may hold.
 */
export function entryFromFood(
  food: Food,
  amount: FoodAmount,
  when: { date: string; time: string; at: number },
): Omit<ProteinEntry, 'id'> | null {
  const grams = proteinIn(food, amount);
  if (grams === null || grams <= 0 || grams > MAX_PROTEIN_G) return null;
  const snapshot: ProteinEntry['food'] = {
    id: food.id,
    label: food.name,
    ...(amount.portions !== undefined ? { portions: amount.portions } : { amountG: amount.grams }),
  };
  return { date: when.date, time: when.time, at: when.at, grams, food: snapshot };
}

/** The moment an entry was eaten, for ordering: its day and time, else when it was logged. */
function eatenKey(entry: ProteinEntry): string {
  return `${entry.date} ${entry.time ?? ''} ${String(entry.at ?? 0).padStart(15, '0')}`;
}

/** A day's entries in the order they were eaten. */
export function byTime(entries: ProteinEntry[]): ProteinEntry[] {
  return [...entries].sort((a, b) => eatenKey(a).localeCompare(eatenKey(b)));
}

/**
 * The user's foods by last use, most recent first, read from the entries: when an entry was logged,
 * else the day and time it was eaten. Hidden foods and foods no longer stored are left out.
 */
export function recentFoods(entries: ProteinEntry[], foods: Food[], limit = 6): Food[] {
  const byId = new Map(foods.filter((food) => !food.hidden).map((food) => [food.id, food]));
  const last = new Map<string, string>();
  for (const entry of entries) {
    const id = entry.food?.id;
    if (!id || !byId.has(id)) continue;
    const key = `${String(entry.at ?? 0).padStart(15, '0')} ${eatenKey(entry)}`;
    if ((last.get(id) ?? '') < key) last.set(id, key);
  }
  return [...last.entries()]
    .sort((a, b) => b[1].localeCompare(a[1]))
    .slice(0, limit)
    .map(([id]) => byId.get(id) as Food);
}

/** Text folded for a search: case and accents don't matter. */
function fold(text: string): string {
  return text
    .toLocaleLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ё/g, 'е');
}

/**
 * The user's own foods matching a search, by name; every visible food for an empty search. The
 * built-in list (N2) and online results (N3) join through their own sources next to this one.
 */
export function searchFoods(foods: Food[], query: string, collator?: Intl.Collator): Food[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const compare = collator ?? new Intl.Collator();
  return foods
    .filter((food) => !food.hidden && words.every((word) => fold(food.name).includes(word)))
    .sort((a, b) => compare.compare(a.name, b.name));
}

/** What the food editor collects, as typed. */
export interface FoodDraft {
  name: string;
  proteinPer100: string;
  portionG: string;
  proteinPerPortion: string;
}

/**
 * A food from the editor's fields, or null when it can't be saved: it needs a name and some protein
 * value, within the same bounds the backup reads. `base` is the food being edited, whose id and other
 * fields stay.
 */
export function foodFromDraft(draft: FoodDraft, base?: Food): Food | null {
  const name = draft.name.trim();
  if (!name) return null;
  const optional = (value: string, max: number): number | undefined | null => {
    if (!value.trim()) return undefined;
    return parseAmount(value, max);
  };
  const proteinPer100 = optional(draft.proteinPer100, MAX_PROTEIN_PER_100);
  const portionG = optional(draft.portionG, 5000);
  const proteinPerPortion = optional(draft.proteinPerPortion, MAX_PROTEIN_G);
  if (proteinPer100 === null || portionG === null || proteinPerPortion === null) return null;
  if (proteinPer100 === undefined && proteinPerPortion === undefined) return null;
  const rest: Partial<Food> = { ...base };
  delete rest.proteinPer100;
  delete rest.portionG;
  delete rest.proteinPerPortion;
  return {
    ...rest,
    id: base?.id ?? `food-${newId()}`,
    name,
    source: base?.source ?? 'own',
    ...(proteinPer100 !== undefined ? { proteinPer100 } : {}),
    ...(portionG !== undefined ? { portionG } : {}),
    ...(proteinPerPortion !== undefined ? { proteinPerPortion } : {}),
  };
}

/**
 * An entry as the editor changed it. An empty `time` leaves the entry without one: an entry logged
 * with no time never gets one invented. Grams typed over a food's amount no longer match the amount,
 * so the amount goes and the food's name stays.
 */
export function editedEntry(entry: ProteinEntry, change: { date: string; time: string; grams: number }): ProteinEntry {
  const edited: ProteinEntry = { ...entry, date: change.date, grams: change.grams, time: change.time };
  if (!change.time) delete edited.time;
  if (edited.food && change.grams !== entry.grams) edited.food = { id: edited.food.id, label: edited.food.label };
  return edited;
}

/** Where "Own number" starts: today's target in grams, within what a fixed target may be; 120 g without one. */
export function fixedTargetFrom(grams: number | null): number {
  return Math.min(PROTEIN_FIXED_G.max, Math.max(PROTEIN_FIXED_G.min, grams ?? 120));
}

// ---------- Writes ----------

/** Logs an entry; returns its id. */
export async function addProteinEntry(entry: Omit<ProteinEntry, 'id'>): Promise<string> {
  const id = newId();
  await db.proteinEntries.add({ ...entry, id });
  return id;
}

/** A quick chip: that many grams today, at the time of the tap. */
export function quickAdd(grams: number, now = new Date()): Promise<string> {
  return addProteinEntry({ date: toISODate(now), time: timeOf(now), at: now.getTime(), grams });
}

export async function saveProteinEntry(entry: ProteinEntry): Promise<void> {
  await db.proteinEntries.put(plain(entry));
}

/** Deletes an entry; returns it, so "Undo" can put it back. */
export async function deleteProteinEntry(id: string): Promise<ProteinEntry | undefined> {
  return db.transaction('rw', db.proteinEntries, async () => {
    const row = await db.proteinEntries.get(id);
    await db.proteinEntries.delete(id);
    return row;
  });
}

/** Saves a food, new or edited. Earlier entries keep their own snapshot. */
export async function saveFood(food: Food): Promise<void> {
  await db.foods.put(plain(food));
}

/** Deleting a food hides it: the row stays, so nothing that points at it breaks. */
export async function setFoodHidden(id: string, hidden: boolean): Promise<void> {
  await db.transaction('rw', db.foods, async () => {
    const food = await db.foods.get(id);
    if (!food) return;
    const row: Food = { ...food, hidden: true };
    if (!hidden) delete row.hidden;
    await db.foods.put(row);
  });
}

/** Writes what a tap on a creatine check does; returns the dose a removal took away, for Undo. */
export async function applyCreatineTap(tap: CreatineTap): Promise<CreatineDose | undefined> {
  if (tap.kind === 'add') {
    await db.creatineDoses.add({ ...tap.dose, id: newId() });
    return undefined;
  }
  return deleteCreatineDose(tap.id);
}

/** Saves a dose's grams and time as edited; grams stay within what a dose may hold. */
export async function saveCreatineDose(dose: CreatineDose): Promise<void> {
  if (!(dose.grams > 0 && dose.grams <= MAX_CREATINE_DOSE_G)) return;
  await db.creatineDoses.put(plain(dose));
}

export async function deleteCreatineDose(id: string): Promise<CreatineDose | undefined> {
  return db.transaction('rw', db.creatineDoses, async () => {
    const row = await db.creatineDoses.get(id);
    await db.creatineDoses.delete(id);
    return row;
  });
}

/** Whether a workout was started on `date`: an active or finished one dated that day. */
export async function workoutOn(date: string): Promise<boolean> {
  return (await db.workouts.where('date').equals(date).filter((w) => w.status !== 'planned').count()) > 0;
}

/** A plain copy: rows handed in from components can be Svelte proxies, which IndexedDB can't clone. */
function plain<T>(row: T): T {
  return JSON.parse(JSON.stringify(row)) as T;
}
