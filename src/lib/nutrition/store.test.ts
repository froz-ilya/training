import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { CATALOG_FOODS, catalogFood } from '../catalog/foods';
import { db } from '../db/schema';
import type { Food, ProteinEntry } from '../types';
import { creatineRun, tapSlot } from './creatine';
import {
  applyCreatineTap,
  builtInFood,
  byTime,
  defaultAmount,
  deleteProteinEntry,
  editedEntry,
  fixedTargetFrom,
  entryFromFood,
  foodFromDraft,
  parseProteinGrams,
  proteinIn,
  quickAdd,
  recentFoods,
  searchCatalogFoods,
  searchFoods,
  setFoodHidden,
  saveFood,
  timeOf,
  workoutOn,
} from './store';

// Invented foods and numbers.
const quark: Food = { id: 'food-q', name: 'Quark', proteinPer100: 12, portionG: 250, source: 'own' };
const shake: Food = { id: 'food-s', name: 'Shake', proteinPerPortion: 24, source: 'own' };
const bar: Food = { id: 'food-b', name: 'Bar', proteinPerPortion: 20, portionG: 50, source: 'own' };
const when = { date: '2026-03-04', time: '08:30', at: 1_000 };

let next = 0;
const entry = (fields: Partial<ProteinEntry>): ProteinEntry => ({ id: `e${next++}`, date: '2026-03-04', grams: 10, ...fields });

describe('protein in an amount of a food', () => {
  it('works from grams of food and per 100 g', () => {
    expect(proteinIn(quark, { grams: 250 })).toBe(30);
    expect(proteinIn(quark, { grams: 33 })).toBe(4);
  });

  it('works from portions, per portion or through the portion size', () => {
    expect(proteinIn(shake, { portions: 1.5 })).toBe(36);
    expect(proteinIn(quark, { portions: 2 })).toBe(60);
  });

  it('works grams of a per-portion food through its portion size', () => {
    expect(proteinIn(bar, { grams: 25 })).toBe(10);
  });

  it('has nothing to say when the food can\'t tell, or for nothing eaten', () => {
    expect(proteinIn(shake, { grams: 100 })).toBeNull();
    expect(proteinIn({ ...quark, portionG: undefined }, { portions: 1 })).toBeNull();
    expect(proteinIn(quark, { grams: 0 })).toBeNull();
  });

  it('starts at a portion when there is one, else 100 g', () => {
    expect(defaultAmount(shake)).toEqual({ portions: 1 });
    expect(defaultAmount(quark)).toEqual({ portions: 1 });
    expect(defaultAmount({ ...quark, portionG: undefined })).toEqual({ grams: 100 });
  });
});

describe('an entry from a food', () => {
  it('stores the grams worked out and a snapshot of the food and amount', () => {
    expect(entryFromFood(quark, { grams: 250 }, when)).toEqual({
      ...when,
      grams: 30,
      food: { id: 'food-q', label: 'Quark', amountG: 250 },
    });
    expect(entryFromFood(shake, { portions: 2 }, when)).toMatchObject({ grams: 48, food: { id: 'food-s', label: 'Shake', portions: 2 } });
  });

  it('makes no entry of nothing, or of more than one entry may hold', () => {
    expect(entryFromFood(shake, { grams: 100 }, when)).toBeNull();
    expect(entryFromFood(quark, { grams: 5000 }, when)).toBeNull();
  });
});

describe('recent foods', () => {
  const foods = [quark, shake, bar];

  it('orders the user\'s foods by last use, newest first', () => {
    const entries = [
      entry({ at: 100, food: { id: 'food-q', label: 'Quark' } }),
      entry({ at: 300, food: { id: 'food-s', label: 'Shake' } }),
      entry({ at: 200, food: { id: 'food-b', label: 'Bar' } }),
      entry({ at: 50, food: { id: 'food-s', label: 'Shake' } }),
      entry({ at: 400 }),
    ];
    expect(recentFoods(entries, foods).map((f) => f.id)).toEqual(['food-s', 'food-b', 'food-q']);
  });

  it('reads the day and time eaten when entries have no logging time', () => {
    const entries = [
      entry({ date: '2026-03-05', time: '07:00', food: { id: 'food-q', label: 'Quark' } }),
      entry({ date: '2026-03-04', time: '22:00', food: { id: 'food-s', label: 'Shake' } }),
    ];
    expect(recentFoods(entries, foods).map((f) => f.id)).toEqual(['food-q', 'food-s']);
  });

  it('leaves out hidden foods, foods no longer stored, and goes no further than the limit', () => {
    const entries = [
      entry({ at: 1, food: { id: 'food-q', label: 'Quark' } }),
      entry({ at: 2, food: { id: 'food-s', label: 'Shake' } }),
      entry({ at: 3, food: { id: 'food-gone', label: 'Gone' } }),
      entry({ at: 4, food: { id: 'food-b', label: 'Bar' } }),
    ];
    expect(recentFoods(entries, [quark, { ...shake, hidden: true }, bar]).map((f) => f.id)).toEqual(['food-b', 'food-q']);
    expect(recentFoods(entries, foods, 1).map((f) => f.id)).toEqual(['food-b']);
  });
});

describe('search and order', () => {
  it('finds visible foods by every word, whatever the case and accents', () => {
    const foods: Food[] = [
      { id: 'a', name: 'Skyr natur', proteinPer100: 11, source: 'own' },
      { id: 'b', name: 'Hähnchenbrust', proteinPer100: 23, source: 'own' },
      { id: 'c', name: 'Творог 5%', proteinPer100: 17, source: 'own' },
      { id: 'd', name: 'Old skyr', proteinPer100: 10, source: 'own', hidden: true },
    ];
    expect(searchFoods(foods, 'SKYR').map((f) => f.id)).toEqual(['a']);
    expect(searchFoods(foods, 'hahnchen').map((f) => f.id)).toEqual(['b']);
    expect(searchFoods(foods, 'творог 5').map((f) => f.id)).toEqual(['c']);
    expect(searchFoods(foods, '').map((f) => f.id).sort()).toEqual(['a', 'b', 'c']);
  });

  it('finds built-in foods in every language and names them in the interface language', () => {
    const ru = searchCatalogFoods('quark', 'ru');
    expect(ru.map((f) => f.id)).toContain('food-quark-lowfat');
    expect(ru.find((f) => f.id === 'food-quark-lowfat')?.name).toBe('Творог (кварк) обезжиренный');
    expect(searchCatalogFoods('творог', 'en').map((f) => f.id)).toContain('food-quark-lowfat');
    expect(searchCatalogFoods('QUARK', 'de').map((f) => f.id)).toContain('food-quark-20');
    expect(searchCatalogFoods('hahnchenbrust', 'en').map((f) => f.id)).toContain('food-chicken-breast-raw');
    expect(searchCatalogFoods('гречка', 'de').map((f) => f.id)).toEqual(['food-buckwheat-dry', 'food-buckwheat-cooked']);
    expect(searchCatalogFoods('  ', 'en')).toEqual([]);
  });

  it('ranks a match in the interface language first, a name that starts with the search before others', () => {
    // "Quark 20 % …" starts with the search; in "Low-fat quark" it only starts a word.
    const quark = searchCatalogFoods('quark', 'en').map((f) => f.id);
    expect(quark.indexOf('food-quark-20')).toBeLessThan(quark.indexOf('food-quark-lowfat'));
    // In German "Ei, roh" starts with "ei", ahead of names that only contain it, such as "Weißbrot".
    const egg = searchCatalogFoods('ei', 'de').map((f) => f.id);
    expect(egg[0]).toBe('food-egg');
    // A Latin search in Russian still finds the food through its other names.
    expect(searchCatalogFoods('tofu', 'ru')[0].id).toBe('food-tofu');
  });

  it('finds kinds of food by their tag words in every language', () => {
    const cheeses = ['food-gouda', 'food-edam', 'food-cheddar', 'food-parmesan'];
    for (const [query, lang] of [['cheese', 'en'], ['Käse', 'de'], ['сыр', 'ru'], ['kase', 'de'], ['сыр', 'en']] as const) {
      const found = searchCatalogFoods(query, lang).map((f) => f.id);
      for (const id of cheeses) expect(found, `${query} ${lang}`).toContain(id);
    }
    // «сыр» is also the start of «сырой»; whole-word cheeses still come first.
    const ru = searchCatalogFoods('сыр', 'ru');
    const tagged = CATALOG_FOODS.filter((food) => food.tags?.includes('cheese')).length;
    expect(ru.slice(0, tagged).every((f) => catalogFood(f.id)?.tags?.includes('cheese'))).toBe(true);
    expect(ru.map((f) => f.id)).toContain('food-chicken-breast-raw');
    const chicken = searchCatalogFoods('курица', 'ru').map((f) => f.id);
    expect(chicken).toContain('food-chicken-breast-raw');
    expect(chicken).toContain('food-chicken-drumstick-grilled');
    expect(searchCatalogFoods('gou', 'en')[0].id).toBe('food-gouda');
    expect(searchCatalogFoods('сыр гауда', 'ru').map((f) => f.id)).toEqual(['food-gouda', 'food-gouda-light']);
  });

  it('reads ae, oe, ue and ss as ä, ö, ü and ß, and plain vowels too', () => {
    for (const query of ['haehnchenbrust', 'hahnchenbrust', 'Hähnchenbrust']) {
      expect(searchCatalogFoods(query, 'de').map((f) => f.id), query).toContain('food-chicken-breast-raw');
    }
    expect(searchCatalogFoods('suesskartoffel', 'de').map((f) => f.id)).toEqual(['food-sweet-potato-baked']);
    expect(searchCatalogFoods('kuerbiskerne', 'de').map((f) => f.id)).toContain('food-pumpkin-seeds');
    const own: Food[] = [{ id: 'x', name: 'Müsli mit Nüssen', proteinPer100: 10, source: 'own' }];
    expect(searchFoods(own, 'muesli nuesse').map((f) => f.id)).toEqual(['x']);
    expect(searchFoods(own, 'musli').map((f) => f.id)).toEqual(['x']);
  });

  it('turns a built-in food into one the sheet can log and save', () => {
    const food = builtInFood('food-skyr', 'de');
    expect(food).toEqual({ id: 'food-skyr', name: 'Skyr', proteinPer100: 10.4, portionG: 150, source: 'catalog' });
    expect(builtInFood('food-own-thing', 'de')).toBeUndefined();
    const row = entryFromFood(food as Food, { portions: 1 }, { date: '2026-03-05', time: '08:00', at: 1 });
    expect(row?.food).toEqual({ id: 'food-skyr', label: 'Skyr', portions: 1 });
    expect(row?.grams).toBe(15.6);
  });

  it('leaves out built-in foods the user saved, and caps the list', () => {
    const saved: Food = { id: 'food-skyr', name: 'Mein Skyr', proteinPer100: 11, source: 'catalog' };
    expect(searchCatalogFoods('skyr', 'de', [saved]).map((f) => f.id)).toEqual([]);
    expect(searchCatalogFoods('skyr', 'de', [{ ...saved, hidden: true }]).map((f) => f.id)).toEqual(['food-skyr']);
    expect(searchCatalogFoods('e', 'en').length).toBe(30);
  });

  it('brings back built-in foods used before, unless the user\'s own copy is there', () => {
    const entries = [
      entry({ at: 1, food: { id: 'food-skyr', label: 'Skyr' } }),
      entry({ at: 2, food: { id: 'food-tofu', label: 'Tofu' } }),
    ];
    const lookup = (id: string) => builtInFood(id, 'en');
    const copy: Food = { id: 'food-skyr', name: 'My skyr', proteinPer100: 11, source: 'catalog' };
    expect(recentFoods(entries, [], 6, lookup).map((f) => f.name)).toEqual(['Tofu', 'Skyr']);
    expect(recentFoods(entries, [copy], 6, lookup).map((f) => f.name)).toEqual(['Tofu', 'My skyr']);
    expect(recentFoods(entries, []).map((f) => f.id)).toEqual([]);
  });

  it('orders a day by the time eaten', () => {
    const late = entry({ time: '20:00' });
    const early = entry({ time: '07:15' });
    expect(byTime([late, early])).toEqual([early, late]);
  });

  it('reads grams as typed, with a comma, within bounds', () => {
    expect(parseProteinGrams('12,5')).toBe(12.5);
    expect(parseProteinGrams(' 30 ')).toBe(30);
    expect(parseProteinGrams('0')).toBeNull();
    expect(parseProteinGrams('401')).toBeNull();
    expect(parseProteinGrams('abc')).toBeNull();
  });

  it('writes the time as HH:MM', () => {
    expect(timeOf(new Date(2026, 2, 4, 7, 5))).toBe('07:05');
  });
});

describe('editing an entry', () => {
  const logged = entry({ date: '2026-03-04', grams: 30, food: { id: 'food-q', label: 'Quark', amountG: 250 } });

  it('never invents a time for an entry logged without one', () => {
    expect(editedEntry(logged, { date: '2026-03-03', time: '', grams: 30 })).toEqual({ ...logged, date: '2026-03-03' });
    expect('time' in editedEntry(logged, { date: '2026-03-04', time: '', grams: 30 })).toBe(false);
  });

  it('keeps a time the user sets or clears', () => {
    expect(editedEntry(logged, { date: '2026-03-04', time: '19:30', grams: 30 }).time).toBe('19:30');
    expect('time' in editedEntry({ ...logged, time: '08:00' }, { date: '2026-03-04', time: '', grams: 30 })).toBe(false);
  });

  it('drops the food\'s amount, not its name, when the grams change', () => {
    expect(editedEntry(logged, { date: '2026-03-04', time: '', grams: 25 }).food).toEqual({ id: 'food-q', label: 'Quark' });
    expect(editedEntry(logged, { date: '2026-03-04', time: '', grams: 30 }).food).toEqual(logged.food);
  });
});

describe('switching to your own number', () => {
  it('starts at today\'s target, within what a fixed target may be', () => {
    expect(fixedTargetFrom(130)).toBe(130);
    expect(fixedTargetFrom(480)).toBe(400);
    expect(fixedTargetFrom(5)).toBe(10);
    expect(fixedTargetFrom(null)).toBe(120);
  });
});

describe('the food editor', () => {
  const draft = { name: ' Quark ', proteinPer100: '12', portionG: '', proteinPerPortion: '' };

  it('needs a name and some protein value', () => {
    expect(foodFromDraft({ ...draft, name: '  ' })).toBeNull();
    expect(foodFromDraft({ ...draft, proteinPer100: '' })).toBeNull();
    expect(foodFromDraft({ ...draft, proteinPer100: '', portionG: '250' })).toBeNull();
  });

  it('refuses values out of bounds rather than dropping them quietly', () => {
    expect(foodFromDraft({ ...draft, proteinPer100: '120' })).toBeNull();
    expect(foodFromDraft({ ...draft, portionG: 'x' })).toBeNull();
  });

  it('makes a new own food with an id of its own', () => {
    const food = foodFromDraft({ ...draft, portionG: '250' });
    expect(food).toMatchObject({ name: 'Quark', proteinPer100: 12, portionG: 250, source: 'own' });
    expect(food?.id).toMatch(/^food-/);
  });

  it('keeps an edited food\'s id and source, and drops a field cleared', () => {
    const base: Food = { id: 'cat-1', name: 'Skyr', proteinPer100: 11, portionG: 150, source: 'catalog' };
    expect(foodFromDraft({ name: 'Skyr', proteinPer100: '10,5', portionG: '', proteinPerPortion: '' }, base)).toEqual({
      id: 'cat-1',
      name: 'Skyr',
      proteinPer100: 10.5,
      source: 'catalog',
    });
  });
});

describe('writes', () => {
  beforeEach(async () => {
    await Promise.all([db.proteinEntries.clear(), db.foods.clear(), db.creatineDoses.clear(), db.workouts.clear()]);
  });

  it('adds a quick entry today at the time of the tap, and deletes it for Undo', async () => {
    const now = new Date(2026, 2, 4, 9, 41);
    const id = await quickAdd(20, now);
    expect(await db.proteinEntries.get(id)).toEqual({ id, date: '2026-03-04', time: '09:41', at: now.getTime(), grams: 20 });
    expect(await deleteProteinEntry(id)).toMatchObject({ id, grams: 20 });
    expect(await db.proteinEntries.count()).toBe(0);
  });

  it('hides a food rather than removing it, and shows it again', async () => {
    await saveFood(quark);
    await setFoodHidden(quark.id, true);
    expect(await db.foods.get(quark.id)).toEqual({ ...quark, hidden: true });
    await setFoodHidden(quark.id, false);
    expect(await db.foods.get(quark.id)).toEqual(quark);
  });

  it('logs a creatine tap and removes it on the second', async () => {
    const routine = { slots: [{ id: 'm', when: 'morning' as const, days: 'every' as const, grams: 5 }] };
    const slot = routine.slots[0];
    const first = creatineRun(await db.creatineDoses.toArray(), routine, '2026-03-04', false);
    await applyCreatineTap(tapSlot(slot, first, '2026-03-04', '08:00'));
    const doses = await db.creatineDoses.toArray();
    expect(doses).toMatchObject([{ date: '2026-03-04', time: '08:00', grams: 5, slot: 'm' }]);
    const second = creatineRun(doses, routine, '2026-03-04', false);
    expect(await applyCreatineTap(tapSlot(slot, second, '2026-03-04', '08:05'))).toMatchObject({ slot: 'm' });
    expect(await db.creatineDoses.count()).toBe(0);
  });

  it('reads a workout started that day, not a planned one', async () => {
    await db.workouts.bulkAdd([
      { id: 'w1', date: '2026-03-04', status: 'planned', source: 'app', updatedAt: 0 },
      { id: 'w2', date: '2026-03-05', status: 'active', source: 'app', updatedAt: 0 },
    ]);
    expect(await workoutOn('2026-03-04')).toBe(false);
    expect(await workoutOn('2026-03-05')).toBe(true);
  });
});
