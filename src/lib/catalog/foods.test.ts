import { describe, expect, it } from 'vitest';
import { CATALOG_FOODS, TAG_WORDS, catalogFood } from './foods';

describe('built-in foods', () => {
  it('has a usable number of foods', () => {
    expect(CATALOG_FOODS.length).toBeGreaterThanOrEqual(150);
    expect(CATALOG_FOODS.length).toBeLessThanOrEqual(400);
  });

  it('gives every food a unique kebab-case food- id', () => {
    const ids = CATALOG_FOODS.map((food) => food.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^food-[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('takes each value from its own BLS row', () => {
    const codes = CATALOG_FOODS.map((food) => food.bls);
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) expect(code).toMatch(/^[A-Z][0-9A-Z]{6}$/);
  });

  it('keeps protein per 100 g within 0–100, to a tenth', () => {
    for (const food of CATALOG_FOODS) {
      expect(food.proteinPer100, food.id).toBeGreaterThanOrEqual(0);
      expect(food.proteinPer100, food.id).toBeLessThanOrEqual(100);
      expect(Math.round(food.proteinPer100 * 10) / 10, food.id).toBe(food.proteinPer100);
    }
  });

  it('gives portions as positive grams', () => {
    for (const food of CATALOG_FOODS) {
      if (food.portionG === undefined) continue;
      expect(food.portionG, food.id).toBeGreaterThan(0);
      expect(Number.isFinite(food.portionG), food.id).toBe(true);
    }
  });

  it('names every food in all three languages', () => {
    for (const food of CATALOG_FOODS) {
      for (const lang of ['en', 'de', 'ru'] as const) expect(food.names[lang]?.trim(), `${food.id} ${lang}`).toBeTruthy();
      expect(Object.keys(food.names).sort(), food.id).toEqual(['de', 'en', 'ru']);
    }
  });

  it('gives every tag search words in all three languages, and only known tags to foods', () => {
    for (const [tag, words] of Object.entries(TAG_WORDS)) {
      for (const lang of ['en', 'de', 'ru'] as const) expect(words[lang].length, `${tag} ${lang}`).toBeGreaterThan(0);
    }
    for (const food of CATALOG_FOODS) for (const tag of food.tags ?? []) expect(TAG_WORDS, food.id).toHaveProperty(tag);
  });

  it('finds a food by id', () => {
    expect(catalogFood('food-quark-lowfat')?.names.de).toBe('Magerquark');
    expect(catalogFood('food-not-there')).toBeUndefined();
  });
});
