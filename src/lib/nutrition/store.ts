import { toISODate } from '../dates';
import { locale } from '../i18n.svelte';
import { BARCODE_DIGITS, MAX_CREATINE_DOSE_G, MAX_PROTEIN_G, MAX_PROTEIN_PER_100 } from '../db/safety';
import { PROTEIN_FIXED_G } from '../settings.svelte';
import { db, newId } from '../db/schema';
import { CATALOG_FOODS, catalogFood, tagWords, type CatalogFood } from '../catalog/foods';
import type { CreatineDose, Food, Lang, ProteinEntry } from '../types';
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
 * else the day and time it was eaten. Hidden foods and foods no longer stored are left out. With
 * `builtIn`, an id with no visible stored food is looked up there, so a built-in food used before
 * comes back too.
 */
export function recentFoods(
  entries: ProteinEntry[],
  foods: Food[],
  limit = 6,
  builtIn?: (id: string) => Food | undefined,
): Food[] {
  const byId = new Map(foods.filter((food) => !food.hidden).map((food) => [food.id, food]));
  const find = (id: string) => byId.get(id) ?? builtIn?.(id);
  const last = new Map<string, string>();
  for (const entry of entries) {
    const id = entry.food?.id;
    if (!id || !find(id)) continue;
    const key = `${String(entry.at ?? 0).padStart(15, '0')} ${eatenKey(entry)}`;
    if ((last.get(id) ?? '') < key) last.set(id, key);
  }
  return [...last.entries()]
    .sort((a, b) => b[1].localeCompare(a[1]))
    .slice(0, limit)
    .map(([id]) => find(id) as Food);
}

/** Text folded for a search: case and accents don't matter. */
export function fold(text: string): string {
  return text
    .toLocaleLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ё/g, 'е');
}

/**
 * The ways a text can be searched: folded, and, when it has ä, ö or ü, also with them written ae, oe
 * and ue, so "Haehnchen", "Hahnchen" and "Hähnchen" all find «Hähnchen».
 */
function foldings(text: string): string[] {
  const plain = fold(text);
  const spelled = fold(text.toLocaleLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue'));
  return spelled === plain ? [plain] : [plain, spelled];
}

/** The search words of a query, folded; empty for a blank one. */
function searchWords(query: string): string[] {
  return fold(query).split(/\s+/).filter(Boolean);
}

/**
 * The user's own foods matching a search, by name; every visible food for an empty search. The
 * built-in list (N2) and online results (N3) join through their own sources next to this one.
 */
export function searchFoods(foods: Food[], query: string, collator?: Intl.Collator): Food[] {
  const words = searchWords(query);
  const compare = collator ?? new Intl.Collator();
  return foods
    .filter((food) => {
      if (food.hidden) return false;
      const texts = foldings(food.name);
      return words.every((word) => texts.some((text) => text.includes(word)));
    })
    .sort((a, b) => compare.compare(a.name, b.name));
}

/**
 * A built-in food as the sheet handles it: named in `lang`, with `source: 'catalog'` and the catalogue
 * id, so an entry's snapshot points at the catalogue and "Save as a food" keeps the id.
 */
export function catalogAsFood(food: CatalogFood, lang: Lang): Food {
  return {
    id: food.id,
    name: food.names[lang],
    proteinPer100: food.proteinPer100,
    ...(food.portionG ? { portionG: food.portionG } : {}),
    source: 'catalog',
  };
}

/** A built-in food by id, named in `lang`; undefined for any other id. */
export function builtInFood(id: string, lang: Lang): Food | undefined {
  const food = catalogFood(id);
  return food && catalogAsFood(food, lang);
}

const wordsOf = (text: string) => text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * How well a food matches the search words in one language, by its name and its tag words (`TAG_WORDS`):
 * 0 when the name starts with the search as whole words, 1 when every word is a whole word of the name
 * or a tag word, 2 when the name starts with the search, 3 when every word starts a word, 4 when every
 * word is somewhere in them; null when a word is missing. So «сыр» puts «Гауда» (tag) ahead of
 * «Сыровяленая ветчина», while a half-typed "gou" still finds Gouda.
 */
function matchRank(name: string, tags: string[], words: string[], phrase: string): number | null {
  const names = foldings(name);
  const texts = [...names, ...tags.flatMap(foldings)];
  if (!words.every((word) => texts.some((text) => text.includes(word)))) return null;
  const starts = names.filter((text) => text.startsWith(phrase));
  if (starts.some((text) => !/^[\p{L}\p{N}]/u.test(text.slice(phrase.length)))) return 0;
  const parts = texts.flatMap(wordsOf);
  if (words.every((word) => parts.includes(word))) return 1;
  if (starts.length) return 2;
  return words.every((word) => parts.some((part) => part.startsWith(word))) ? 3 : 4;
}

/** How many built-in foods a search shows at most. */
export const CATALOG_RESULTS = 30;

/** How far a match only in another language ranks behind one in the interface language. */
const OTHER_LANGUAGE = 5;

/**
 * Built-in foods matching a search, named in `lang`; none for an empty search. A food matches when
 * every word is in its name or tag words in one of the three languages, so "quark" finds «Творог
 * (кварк)», «творог» finds quark and «сыр» finds Gouda. A match in the interface language comes first,
 * then one only in another language; within each, by `matchRank()`, and the catalogue's own order
 * after that. Foods the user saved (`own`, by id) are left out: their copy is listed with the user's foods.
 */
export function searchCatalogFoods(query: string, lang: Lang, own: Food[] = [], limit = CATALOG_RESULTS): Food[] {
  const words = searchWords(query);
  if (!words.length) return [];
  const phrase = words.join(' ');
  const saved = new Set(own.filter((food) => !food.hidden).map((food) => food.id));
  const found: { food: CatalogFood; rank: number; index: number }[] = [];
  CATALOG_FOODS.forEach((food, index) => {
    if (saved.has(food.id)) return;
    let rank = matchRank(food.names[lang], tagWords(food, lang), words, phrase);
    if (rank === null) {
      for (const other of ['en', 'de', 'ru'] as const) {
        if (other === lang) continue;
        const there = matchRank(food.names[other], tagWords(food, other), words, phrase);
        if (there !== null && (rank === null || there + OTHER_LANGUAGE < rank)) rank = there + OTHER_LANGUAGE;
      }
    }
    if (rank !== null) found.push({ food, rank, index });
  });
  return found
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, limit)
    .map(({ food }) => catalogAsFood(food, lang));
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

/**
 * A typed or scanned barcode in one form, or null when it can't be one (8 to 14 digits). The same
 * product can be read as UPC-A (12 digits), EAN-13 or GTIN-14, so the GTIN-13 form is kept: a 12-digit
 * code gets a leading 0, and a 14-digit one starting with 0 loses it. EAN-8 and other lengths stay.
 */
export function barcodeDigits(text: string): string | null {
  const digits = text.replace(/[\s-]/g, '');
  if (!/^\d+$/.test(digits) || digits.length < BARCODE_DIGITS.min || digits.length > BARCODE_DIGITS.max) return null;
  if (digits.length === 12) return `0${digits}`;
  if (digits.length === 14 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

/**
 * Every form a stored row may hold the barcode in: its GTIN-13 form, and for one starting with 0 the
 * 12- and 14-digit forms too, since rows saved before (or typed in the food editor) keep their digits.
 */
export function barcodeForms(text: string): string[] {
  const code = barcodeDigits(text);
  if (!code) return [];
  return code.length === 13 && code.startsWith('0') ? [code, code.slice(1), `0${code}`] : code.length === 13 ? [code, `0${code}`] : [code];
}

/**
 * The user's food with this barcode, in any of its forms, found on the device with no request: a
 * visible one only (a food the user deleted isn't offered back).
 */
export async function foodByBarcode(barcode: string): Promise<Food | undefined> {
  const forms = barcodeForms(barcode);
  if (!forms.length) return undefined;
  const rows = await db.foods.where('barcode').anyOf(forms).toArray();
  return rows.find((food) => !food.hidden);
}

/**
 * Saves a food found online (N3) as the user's own, so it's found offline from then on, under the
 * barcode's GTIN-13 form. There's one row per product: a visible row with the same barcode (in any
 * form) is returned as it is, and one the user deleted comes back with the new values under its own id.
 * A search hit with no barcode matches an online food of the same name (which carries the brand).
 */
export async function saveOnlineFood(food: Omit<Food, 'id' | 'source'>): Promise<Food> {
  return db.transaction('rw', db.foods, async () => {
    const barcode = food.barcode ? barcodeDigits(food.barcode) : null;
    const same = barcode
      ? await db.foods.where('barcode').anyOf(barcodeForms(barcode)).toArray()
      : await db.foods.filter((row) => row.source === 'online' && !row.barcode && row.name === food.name).toArray();
    const shown = same.find((row) => !row.hidden);
    if (shown) return shown;
    const row: Food = plain({ ...food, id: same[0]?.id ?? `food-${newId()}`, source: 'online' });
    delete row.hidden;
    if (barcode) row.barcode = barcode;
    else delete row.barcode;
    await db.foods.put(row);
    return row;
  });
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
