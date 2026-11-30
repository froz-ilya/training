import type { Lang } from '../types';

/**
 * Built-in foods (docs/plan-nutrition.md, N2): everyday, generic foods with protein per 100 g, so the
 * add sheet can find them without the user typing values in. Nothing here is stored: an entry keeps a
 * snapshot of the food, and "Save as a food" copies one into `foods` with `source: 'catalog'`.
 *
 * Source of the values: Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0 —
 * Deutsche Nährstoffdatenbank. Karlsruhe. DOI: 10.25826/Data20251217-134202-0. Licensed under
 * CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). This table is an excerpt: it takes only
 * protein (PROT625, N × 6.25) per 100 g for the rows picked, with values rounded to 0.1 g. The names
 * are shortened from the BLS names, and the English and Russian ones are this app's translations.
 * `bls` is the row's BLS code, so a value can be checked against the source. Portions are general
 * estimates by this app, not BLS data. The add sheet and Settings show the credit.
 *
 * Ids never change once shipped, as exercise ids: an entry or a saved copy points at them. Names can
 * change freely. No brands, and no protein powder: one generic value would mislead.
 */

export interface CatalogFood {
  /** 'food-…': never changes. */
  id: string;
  /** The BLS 4.0 code the value comes from. */
  bls: string;
  names: Record<Lang, string>;
  /** Grams of protein per 100 g, rounded to 0.1. */
  proteinPer100: number;
  /** A usual portion in grams: a general estimate. */
  portionG?: number;
  /** Kinds of food the search also finds it by, such as "cheese" for Gouda (`TAG_WORDS`). */
  tags?: readonly FoodTag[];
}

/**
 * Words a search finds a kind of food by, in each language, when its name doesn't say it: «сыр» for
 * Gouda, «курица» for «Куриная грудка», "Fleisch" for a steak. Tags are matched as whole words.
 */
export const TAG_WORDS = {
  cheese: { en: ['cheese'], de: ['käse'], ru: ['сыр'] },
  egg: { en: ['egg', 'eggs'], de: ['ei', 'eier'], ru: ['яйцо', 'яйца'] },
  chicken: { en: ['chicken'], de: ['hähnchen', 'hühnchen', 'huhn'], ru: ['курица', 'курятина'] },
  turkey: { en: ['turkey'], de: ['pute', 'truthahn'], ru: ['индейка'] },
  poultry: { en: ['poultry'], de: ['geflügel'], ru: ['птица'] },
  meat: { en: ['meat'], de: ['fleisch'], ru: ['мясо'] },
  beef: { en: ['beef'], de: ['rind', 'rindfleisch'], ru: ['говядина'] },
  pork: { en: ['pork'], de: ['schwein', 'schweinefleisch'], ru: ['свинина'] },
  fish: { en: ['fish'], de: ['fisch'], ru: ['рыба'] },
  seafood: { en: ['seafood'], de: ['meeresfrüchte'], ru: ['морепродукты'] },
  legumes: { en: ['legumes', 'pulses', 'beans'], de: ['hülsenfrüchte'], ru: ['бобовые'] },
  nuts: { en: ['nuts'], de: ['nüsse'], ru: ['орехи'] },
  seeds: { en: ['seeds'], de: ['samen', 'kerne'], ru: ['семена', 'семечки'] },
  bread: { en: ['bread'], de: ['brot'], ru: ['хлеб'] },
} as const satisfies Record<string, Record<Lang, readonly string[]>>;

export type FoodTag = keyof typeof TAG_WORDS;

/** The words a food's tags add to its search in one language. */
export function tagWords(food: CatalogFood, lang: Lang): string[] {
  return (food.tags ?? []).flatMap((tag) => TAG_WORDS[tag][lang]);
}

/** Where the values come from, for the credit lines. */
export const FOODS_SOURCE = {
  short: 'BLS 4.0, Max Rubner-Institut',
  citation: 'Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0 — Deutsche Nährstoffdatenbank. Karlsruhe.',
  doi: '10.25826/Data20251217-134202-0',
  doiUrl: 'https://doi.org/10.25826/Data20251217-134202-0',
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
} as const;

export const CATALOG_FOODS: readonly CatalogFood[] = [
  // Milk products
  { id: 'food-quark-lowfat', bls: 'M713100', names: { en: 'Low-fat quark', de: 'Magerquark', ru: 'Творог (кварк) обезжиренный' }, proteinPer100: 11.9, portionG: 250 },
  { id: 'food-quark-20', bls: 'M713300', names: { en: 'Quark (20 % fat in dry matter)', de: 'Quark 20 % i. Tr.', ru: 'Творог (кварк) полужирный' }, proteinPer100: 12.2, portionG: 250 },
  { id: 'food-quark-40', bls: 'M713500', names: { en: 'Quark (40 % fat in dry matter)', de: 'Sahnequark 40 % i. Tr.', ru: 'Творог (кварк) жирный' }, proteinPer100: 10.9, portionG: 250 },
  { id: 'food-skyr', bls: 'M710100', names: { en: 'Skyr', de: 'Skyr', ru: 'Скир' }, proteinPer100: 10.4, portionG: 150 },
  { id: 'food-cottage-cheese-lowfat', bls: 'M711100', names: { en: 'Cottage cheese, low-fat', de: 'Hüttenkäse, mager', ru: 'Зернёный творог обезжиренный' }, proteinPer100: 11.8, portionG: 200 },
  { id: 'food-cottage-cheese', bls: 'M711300', names: { en: 'Cottage cheese', de: 'Hüttenkäse', ru: 'Зернёный творог' }, proteinPer100: 13.3, portionG: 200 },
  { id: 'food-yogurt-skimmed', bls: 'M141100', names: { en: 'Fat-free yogurt 0.5 %', de: 'Magermilchjoghurt 0,5 %', ru: 'Йогурт обезжиренный 0,5 %' }, proteinPer100: 5.3, portionG: 150 },
  { id: 'food-yogurt-lowfat', bls: 'M141200', names: { en: 'Low-fat yogurt 1.5 %', de: 'Joghurt 1,5 %', ru: 'Йогурт 1,5 %' }, proteinPer100: 5.0, portionG: 150 },
  { id: 'food-yogurt', bls: 'M141300', names: { en: 'Yogurt 3.5 %', de: 'Joghurt 3,5 %', ru: 'Йогурт 3,5 %' }, proteinPer100: 4.0, portionG: 150 },
  { id: 'food-milk-skimmed', bls: 'M111100', names: { en: 'Skimmed milk', de: 'Magermilch', ru: 'Молоко обезжиренное' }, proteinPer100: 3.4, portionG: 250 },
  { id: 'food-milk-lowfat', bls: 'M111200', names: { en: 'Low-fat milk 1.5 %', de: 'Milch 1,5 %', ru: 'Молоко 1,5 %' }, proteinPer100: 3.5, portionG: 250 },
  { id: 'food-milk', bls: 'M111300', names: { en: 'Whole milk 3.5 %', de: 'Vollmilch 3,5 %', ru: 'Молоко 3,5 %' }, proteinPer100: 3.6, portionG: 250 },
  { id: 'food-milk-powder-skimmed', bls: 'M884000', names: { en: 'Skimmed milk powder', de: 'Magermilchpulver', ru: 'Сухое обезжиренное молоко' }, proteinPer100: 34.3, portionG: 20 },
  { id: 'food-buttermilk', bls: 'M150000', names: { en: 'Buttermilk', de: 'Buttermilch', ru: 'Пахта' }, proteinPer100: 3.2, portionG: 250 },
  { id: 'food-kefir-lowfat', bls: 'M130200', names: { en: 'Kefir 1.5 %', de: 'Kefir 1,5 %', ru: 'Кефир 1,5 %' }, proteinPer100: 3.2, portionG: 250 },
  { id: 'food-kefir', bls: 'M130300', names: { en: 'Kefir 3.5 %', de: 'Kefir 3,5 %', ru: 'Кефир 3,5 %' }, proteinPer100: 3.2, portionG: 250 },
  { id: 'food-ayran', bls: 'M2S8300', names: { en: 'Ayran (yogurt drink)', de: 'Ayran', ru: 'Айран' }, proteinPer100: 2.3, portionG: 250 },
  { id: 'food-sour-cream', bls: 'M172500', names: { en: 'Sour cream 10 %', de: 'Saure Sahne 10 %', ru: 'Сметана 10 %' }, proteinPer100: 3.1, portionG: 30 },
  { id: 'food-soy-yogurt', bls: 'H844000', names: { en: 'Soy yogurt, unsweetened', de: 'Sojajoghurt, ungesüßt', ru: 'Соевый йогурт без сахара' }, proteinPer100: 4.2, portionG: 150 },
  { id: 'food-soy-drink', bls: 'H841100', names: { en: 'Soy drink, unsweetened', de: 'Sojadrink, ungesüßt', ru: 'Соевое молоко без сахара' }, proteinPer100: 3.2, portionG: 250 },
  { id: 'food-oat-drink', bls: 'C660000', names: { en: 'Oat drink, unsweetened', de: 'Haferdrink, ungesüßt', ru: 'Овсяное молоко без сахара' }, proteinPer100: 0.7, portionG: 250 },
  { id: 'food-almond-drink', bls: 'H800000', names: { en: 'Almond drink, unsweetened', de: 'Mandeldrink, ungesüßt', ru: 'Миндальное молоко без сахара' }, proteinPer100: 0.9, portionG: 250 },
  // Cheese
  { id: 'food-gouda', bls: 'M402600', names: { en: 'Gouda', de: 'Gouda', ru: 'Гауда' }, proteinPer100: 22.5, portionG: 30, tags: ['cheese'] },
  { id: 'food-gouda-light', bls: 'M402400', names: { en: 'Gouda, reduced fat (30 % fat in dry matter)', de: 'Gouda 30 % i. Tr.', ru: 'Гауда облегчённая' }, proteinPer100: 29.6, portionG: 30, tags: ['cheese'] },
  { id: 'food-emmental', bls: 'M304600', names: { en: 'Emmental', de: 'Emmentaler', ru: 'Эмменталь' }, proteinPer100: 27.5, portionG: 30, tags: ['cheese'] },
  { id: 'food-edam', bls: 'M401600', names: { en: 'Edam', de: 'Edamer', ru: 'Эдам' }, proteinPer100: 24.3, portionG: 30, tags: ['cheese'] },
  { id: 'food-tilsit', bls: 'M403600', names: { en: 'Tilsit', de: 'Tilsiter', ru: 'Тильзитер' }, proteinPer100: 25.8, portionG: 30, tags: ['cheese'] },
  { id: 'food-butterkaese', bls: 'M501600', names: { en: 'Butterkäse (mild cheese)', de: 'Butterkäse', ru: 'Буттеркезе (мягкий сыр)' }, proteinPer100: 23.6, portionG: 30, tags: ['cheese'] },
  { id: 'food-mountain-cheese', bls: 'M302600', names: { en: 'Mountain cheese (Bergkäse)', de: 'Bergkäse', ru: 'Альпийский сыр (бергкезе)' }, proteinPer100: 28.9, portionG: 30, tags: ['cheese'] },
  { id: 'food-cheddar', bls: 'M303600', names: { en: 'Cheddar', de: 'Cheddar', ru: 'Чеддер' }, proteinPer100: 26.6, portionG: 30, tags: ['cheese'] },
  { id: 'food-parmesan', bls: 'M306400', names: { en: 'Parmesan', de: 'Parmesan', ru: 'Пармезан' }, proteinPer100: 35.6, portionG: 10, tags: ['cheese'] },
  { id: 'food-mozzarella', bls: 'M032100', names: { en: 'Mozzarella', de: 'Mozzarella', ru: 'Моцарелла' }, proteinPer100: 17.1, portionG: 125, tags: ['cheese'] },
  { id: 'food-mozzarella-light', bls: 'M0A1000', names: { en: 'Mozzarella, reduced fat', de: 'Mozzarella, fettreduziert', ru: 'Моцарелла лёгкая' }, proteinPer100: 19.9, portionG: 125, tags: ['cheese'] },
  { id: 'food-feta', bls: 'M012200', names: { en: 'Feta', de: 'Feta', ru: 'Фета' }, proteinPer100: 15.7, portionG: 50, tags: ['cheese'] },
  { id: 'food-white-cheese', bls: 'M052000', names: { en: "White cheese in brine (cow's milk)", de: 'Hirtenkäse (Kuhmilch)', ru: 'Брынза из коровьего молока' }, proteinPer100: 16.4, portionG: 50, tags: ['cheese'] },
  { id: 'food-halloumi', bls: 'M524500', names: { en: 'Halloumi', de: 'Halloumi', ru: 'Халлуми' }, proteinPer100: 21.5, portionG: 100, tags: ['cheese'] },
  { id: 'food-camembert', bls: 'M602600', names: { en: 'Camembert', de: 'Camembert', ru: 'Камамбер' }, proteinPer100: 19.6, portionG: 30, tags: ['cheese'] },
  { id: 'food-brie', bls: 'M601600', names: { en: 'Brie', de: 'Brie', ru: 'Бри' }, proteinPer100: 21.0, portionG: 30, tags: ['cheese'] },
  { id: 'food-harzer', bls: 'M730100', names: { en: 'Sour milk cheese (Harzer)', de: 'Harzer Käse', ru: 'Харцер (кисломолочный сыр)' }, proteinPer100: 30.0, portionG: 30, tags: ['cheese'] },
  { id: 'food-cream-cheese', bls: 'M710800', names: { en: 'Cream cheese', de: 'Frischkäse (Doppelrahm)', ru: 'Сливочный сыр' }, proteinPer100: 6.6, portionG: 30, tags: ['cheese'] },
  { id: 'food-goat-cheese', bls: 'M6A9600', names: { en: 'Soft goat cheese', de: 'Ziegenkäse, weich', ru: 'Мягкий козий сыр' }, proteinPer100: 17.9, portionG: 30, tags: ['cheese'] },
  { id: 'food-ricotta', bls: 'M741600', names: { en: 'Ricotta', de: 'Ricotta', ru: 'Рикотта' }, proteinPer100: 8.6, portionG: 100, tags: ['cheese'] },
  // Eggs
  { id: 'food-egg', bls: 'E111100', names: { en: 'Egg, raw', de: 'Ei, roh', ru: 'Яйцо сырое' }, proteinPer100: 13.2, portionG: 55, tags: ['egg'] },
  { id: 'food-egg-boiled', bls: 'E111132', names: { en: 'Egg, boiled', de: 'Ei, gekocht', ru: 'Яйцо варёное' }, proteinPer100: 14.1, portionG: 55, tags: ['egg'] },
  { id: 'food-egg-fried', bls: 'E111182', names: { en: 'Fried egg (no fat)', de: 'Spiegelei (ohne Fett)', ru: 'Яичница-глазунья без масла' }, proteinPer100: 14.5, portionG: 55, tags: ['egg'] },
  { id: 'food-egg-poached', bls: 'E107122', names: { en: 'Egg, poached', de: 'Ei, pochiert', ru: 'Яйцо пашот' }, proteinPer100: 13.4, portionG: 55, tags: ['egg'] },
  { id: 'food-egg-white', bls: 'E113100', names: { en: 'Egg white, raw', de: 'Eiweiß (Eiklar), roh', ru: 'Яичный белок сырой' }, proteinPer100: 9.9, portionG: 33, tags: ['egg'] },
  { id: 'food-egg-yolk', bls: 'E112100', names: { en: 'Egg yolk, raw', de: 'Eigelb, roh', ru: 'Яичный желток сырой' }, proteinPer100: 15.6, portionG: 18, tags: ['egg'] },
  { id: 'food-scrambled-eggs', bls: 'Y720143', names: { en: 'Scrambled eggs', de: 'Rührei', ru: 'Яичница-болтунья' }, proteinPer100: 12.9, portionG: 120, tags: ['egg'] },
  { id: 'food-omelette', bls: 'Y730163', names: { en: 'Omelette', de: 'Omelett', ru: 'Омлет' }, proteinPer100: 12.2, portionG: 150, tags: ['egg'] },
  // Poultry
  { id: 'food-chicken-breast-raw', bls: 'V416100', names: { en: 'Chicken breast, raw', de: 'Hähnchenbrust, roh', ru: 'Куриная грудка сырая' }, proteinPer100: 23.3, portionG: 150, tags: ['chicken', 'poultry', 'meat'] },
  { id: 'food-chicken-breast-pan', bls: 'V416182', names: { en: 'Chicken breast, pan-fried', de: 'Hähnchenbrust, gebraten', ru: 'Куриная грудка жареная' }, proteinPer100: 30.8, portionG: 120, tags: ['chicken', 'poultry', 'meat'] },
  { id: 'food-chicken-breast-grilled', bls: 'V416172', names: { en: 'Chicken breast, grilled', de: 'Hähnchenbrust, gegrillt', ru: 'Куриная грудка на гриле' }, proteinPer100: 30.3, portionG: 120, tags: ['chicken', 'poultry', 'meat'] },
  { id: 'food-chicken-breast-oven', bls: 'V416162', names: { en: 'Chicken breast, oven-baked', de: 'Hähnchenbrust aus dem Ofen', ru: 'Куриная грудка запечённая' }, proteinPer100: 31.9, portionG: 120, tags: ['chicken', 'poultry', 'meat'] },
  { id: 'food-chicken-breast-boiled', bls: 'V416132', names: { en: 'Chicken breast, boiled', de: 'Hähnchenbrust, gekocht', ru: 'Куриная грудка отварная' }, proteinPer100: 26.2, portionG: 120, tags: ['chicken', 'poultry', 'meat'] },
  { id: 'food-chicken-breast-canned', bls: 'V997100', names: { en: 'Chicken breast, canned in own juice', de: 'Hähnchenbrust im eigenen Saft (Dose)', ru: 'Куриная грудка в собственном соку' }, proteinPer100: 24.7, tags: ['chicken', 'poultry', 'meat'] },
  { id: 'food-chicken-thigh-raw', bls: 'V4A5100', names: { en: 'Chicken thigh with skin, raw', de: 'Hähnchenschenkel mit Haut, roh', ru: 'Куриное бедро с кожей, сырое' }, proteinPer100: 17.2, portionG: 150, tags: ['chicken', 'poultry', 'meat'] },
  { id: 'food-chicken-thigh-oven', bls: 'V4A5162', names: { en: 'Chicken thigh with skin, oven-baked', de: 'Hähnchenschenkel mit Haut aus dem Ofen', ru: 'Куриное бедро с кожей, запечённое' }, proteinPer100: 24.9, portionG: 130, tags: ['chicken', 'poultry', 'meat'] },
  { id: 'food-chicken-drumstick-grilled', bls: 'V4B5172', names: { en: 'Chicken drumstick with skin, grilled', de: 'Hähnchenunterschenkel mit Haut, gegrillt', ru: 'Куриная голень с кожей на гриле' }, proteinPer100: 26.2, portionG: 80, tags: ['chicken', 'poultry', 'meat'] },
  { id: 'food-chicken-wings-oven', bls: 'V417162', names: { en: 'Chicken wings, oven-baked', de: 'Chicken Wings aus dem Ofen', ru: 'Куриные крылья запечённые' }, proteinPer100: 24.8, portionG: 100, tags: ['chicken', 'poultry', 'meat'] },
  { id: 'food-chicken-roast', bls: 'V414162', names: { en: 'Roast chicken with skin', de: 'Brathähnchen mit Haut', ru: 'Курица запечённая с кожей' }, proteinPer100: 24.2, portionG: 150, tags: ['chicken', 'poultry', 'meat'] },
  { id: 'food-chicken-liver-pan', bls: 'V634182', names: { en: 'Chicken liver, pan-fried', de: 'Hähnchenleber, gebraten', ru: 'Куриная печень жареная' }, proteinPer100: 24.4, portionG: 100, tags: ['chicken', 'poultry', 'meat'] },
  { id: 'food-turkey-breast-raw', bls: 'V486100', names: { en: 'Turkey breast, raw', de: 'Putenbrust, roh', ru: 'Филе индейки сырое' }, proteinPer100: 24.1, portionG: 150, tags: ['turkey', 'poultry', 'meat'] },
  { id: 'food-turkey-breast-pan', bls: 'V486182', names: { en: 'Turkey breast, pan-fried', de: 'Putenbrust, gebraten', ru: 'Филе индейки жареное' }, proteinPer100: 33.7, portionG: 120, tags: ['turkey', 'poultry', 'meat'] },
  { id: 'food-turkey-breast-grilled', bls: 'V486172', names: { en: 'Turkey breast, grilled', de: 'Putenbrust, gegrillt', ru: 'Филе индейки на гриле' }, proteinPer100: 31.7, portionG: 120, tags: ['turkey', 'poultry', 'meat'] },
  { id: 'food-turkey-breast-sliced', bls: 'W561000', names: { en: 'Turkey breast, sliced', de: 'Putenbrust-Aufschnitt', ru: 'Грудка индейки, нарезка' }, proteinPer100: 23.0, portionG: 30, tags: ['turkey', 'poultry', 'meat'] },
  { id: 'food-chicken-kebab', bls: 'V422072', names: { en: 'Poultry döner meat', de: 'Geflügel-Dönerfleisch', ru: 'Мясо птицы для дёнера (шаурмы)' }, proteinPer100: 27.7, portionG: 120, tags: ['chicken', 'poultry', 'meat'] },
  { id: 'food-duck-breast-roast', bls: 'Y576312', names: { en: 'Duck breast, roasted', de: 'Entenbrust, gebraten', ru: 'Утиная грудка запечённая' }, proteinPer100: 28.7, portionG: 150, tags: ['poultry', 'meat'] },
  // Beef
  { id: 'food-beef-mince-raw', bls: 'U010100', names: { en: 'Beef mince, raw', de: 'Rinderhack, roh', ru: 'Говяжий фарш сырой' }, proteinPer100: 19.1, portionG: 125, tags: ['beef', 'meat'] },
  { id: 'food-beef-mince-pan', bls: 'U010182', names: { en: 'Beef mince, pan-fried', de: 'Rinderhack, gebraten', ru: 'Говяжий фарш жареный' }, proteinPer100: 26.6, portionG: 100, tags: ['beef', 'meat'] },
  { id: 'food-beef-mince-lean-raw', bls: 'U070100', names: { en: 'Lean beef mince (tartare), raw', de: 'Tatar (mageres Rinderhack), roh', ru: 'Постный говяжий фарш (тартар), сырой' }, proteinPer100: 22.0, portionG: 125, tags: ['beef', 'meat'] },
  { id: 'food-beef-steak-raw', bls: 'U131100', names: { en: 'Beef steak, raw', de: 'Rindersteak, roh', ru: 'Говяжий стейк сырой' }, proteinPer100: 22.5, portionG: 200, tags: ['beef', 'meat'] },
  { id: 'food-beef-steak-pan', bls: 'U131182', names: { en: 'Beef steak, pan-fried', de: 'Rindersteak, gebraten', ru: 'Говяжий стейк жареный' }, proteinPer100: 29.1, portionG: 170, tags: ['beef', 'meat'] },
  { id: 'food-beef-steak-grilled', bls: 'U131172', names: { en: 'Beef steak, grilled', de: 'Rindersteak, gegrillt', ru: 'Говяжий стейк на гриле' }, proteinPer100: 26.3, portionG: 170, tags: ['beef', 'meat'] },
  { id: 'food-beef-fillet-raw', bls: 'U211100', names: { en: 'Beef tenderloin, raw', de: 'Rinderfilet, roh', ru: 'Говяжья вырезка сырая' }, proteinPer100: 21.2, portionG: 180, tags: ['beef', 'meat'] },
  { id: 'food-beef-rump-steak', bls: 'Y134022', names: { en: 'Rump steak, pan-fried', de: 'Rumpsteak, gebraten', ru: 'Рамп-стейк жареный' }, proteinPer100: 28.7, portionG: 170, tags: ['beef', 'meat'] },
  { id: 'food-beef-round-raw', bls: 'U281100', names: { en: 'Beef round, raw', de: 'Rinderkeule, roh', ru: 'Говядина (задняя часть), сырая' }, proteinPer100: 21.0, portionG: 150, tags: ['beef', 'meat'] },
  { id: 'food-beef-stew-raw', bls: 'U151100', names: { en: 'Beef for stew, raw', de: 'Rindergulasch, roh', ru: 'Говядина для гуляша, сырая' }, proteinPer100: 20.2, portionG: 150, tags: ['beef', 'meat'] },
  { id: 'food-beef-stew-braised', bls: 'U151142', names: { en: 'Beef stew meat, braised', de: 'Rindergulasch, geschmort', ru: 'Говядина тушёная' }, proteinPer100: 28.8, portionG: 150, tags: ['beef', 'meat'] },
  { id: 'food-beef-boiled', bls: 'U185132', names: { en: 'Boiled beef', de: 'Suppenfleisch, gekocht', ru: 'Говядина отварная' }, proteinPer100: 30.3, portionG: 150, tags: ['beef', 'meat'] },
  { id: 'food-beef-liver-pan', bls: 'V531182', names: { en: 'Beef liver, pan-fried', de: 'Rinderleber, gebraten', ru: 'Говяжья печень жареная' }, proteinPer100: 22.8, portionG: 100, tags: ['beef', 'meat'] },
  // Pork
  { id: 'food-pork-tenderloin-raw', bls: 'U611100', names: { en: 'Pork tenderloin, raw', de: 'Schweinefilet, roh', ru: 'Свиная вырезка сырая' }, proteinPer100: 22.8, portionG: 150, tags: ['pork', 'meat'] },
  { id: 'food-pork-tenderloin-grilled', bls: 'U611172', names: { en: 'Pork tenderloin, grilled', de: 'Schweinefilet, gegrillt', ru: 'Свиная вырезка на гриле' }, proteinPer100: 30.0, portionG: 130, tags: ['pork', 'meat'] },
  { id: 'food-pork-escalope-raw', bls: 'U541100', names: { en: 'Pork escalope, raw', de: 'Schweineschnitzel, roh', ru: 'Свиной шницель сырой' }, proteinPer100: 22.2, portionG: 150, tags: ['pork', 'meat'] },
  { id: 'food-pork-escalope-pan', bls: 'U541082', names: { en: 'Pork escalope (unbreaded), pan-fried', de: 'Schweineschnitzel natur, gebraten', ru: 'Свиной шницель без панировки, жареный' }, proteinPer100: 31.0, portionG: 130, tags: ['pork', 'meat'] },
  { id: 'food-pork-chop-pan', bls: 'Y321222', names: { en: 'Pork chop, fried', de: 'Schweinekotelett, gebraten', ru: 'Свиная отбивная на косточке, жареная' }, proteinPer100: 26.9, portionG: 150, tags: ['pork', 'meat'] },
  { id: 'food-pork-neck-raw', bls: 'U632100', names: { en: 'Pork neck, raw', de: 'Schweinenacken, roh', ru: 'Свиная шея сырая' }, proteinPer100: 19.2, portionG: 150, tags: ['pork', 'meat'] },
  { id: 'food-pork-neck-grilled', bls: 'U632172', names: { en: 'Pork neck, grilled', de: 'Schweinenacken, gegrillt', ru: 'Свиная шея на гриле' }, proteinPer100: 24.3, portionG: 150, tags: ['pork', 'meat'] },
  { id: 'food-pork-mince-raw', bls: 'U020100', names: { en: 'Pork mince, raw', de: 'Schweinehack, roh', ru: 'Свиной фарш сырой' }, proteinPer100: 17.9, portionG: 125, tags: ['pork', 'meat'] },
  { id: 'food-pork-stew-raw', bls: 'U554100', names: { en: 'Pork for stew, raw', de: 'Schweinegulasch, roh', ru: 'Свинина для гуляша, сырая' }, proteinPer100: 21.5, portionG: 150, tags: ['pork', 'meat'] },
  { id: 'food-pork-gyros', bls: 'Y384112', names: { en: 'Gyros (pork)', de: 'Gyros (Schwein)', ru: 'Гирос из свинины' }, proteinPer100: 24.4, portionG: 150, tags: ['pork', 'meat'] },
  { id: 'food-kassler', bls: 'W510000', names: { en: 'Smoked pork loin (Kassler)', de: 'Kasseler', ru: 'Копчёная корейка (касселер)' }, proteinPer100: 22.0, portionG: 150, tags: ['pork', 'meat'] },
  { id: 'food-ham-cooked', bls: 'W424000', names: { en: 'Cooked ham', de: 'Kochschinken', ru: 'Варёная ветчина' }, proteinPer100: 22.5, portionG: 30, tags: ['pork', 'meat'] },
  { id: 'food-ham-cured', bls: 'U681700', names: { en: 'Cured ham, lean', de: 'Rohschinken, mager', ru: 'Сыровяленая ветчина, постная' }, proteinPer100: 28.5, portionG: 20, tags: ['pork', 'meat'] },
  { id: 'food-parma-ham', bls: 'W441000', names: { en: 'Parma ham', de: 'Parmaschinken', ru: 'Пармская ветчина' }, proteinPer100: 26.7, portionG: 20, tags: ['pork', 'meat'] },
  { id: 'food-bacon', bls: 'W415000', names: { en: 'Bacon', de: 'Frühstücksspeck', ru: 'Бекон' }, proteinPer100: 16.6, portionG: 20, tags: ['pork', 'meat'] },
  { id: 'food-salami', bls: 'W140000', names: { en: 'Salami', de: 'Salami', ru: 'Салями' }, proteinPer100: 23.5, portionG: 20, tags: ['meat'] },
  { id: 'food-vienna-sausage', bls: 'W211200', names: { en: 'Vienna sausage', de: 'Wiener Würstchen', ru: 'Сосиски' }, proteinPer100: 12.9, portionG: 50, tags: ['meat'] },
  { id: 'food-bratwurst', bls: 'Y021312', names: { en: 'Bratwurst, fried', de: 'Bratwurst, gebraten', ru: 'Братвурст жареный' }, proteinPer100: 12.6, portionG: 100, tags: ['meat'] },
  { id: 'food-bologna', bls: 'W234000', names: { en: 'Bologna sausage', de: 'Fleischwurst', ru: 'Варёная колбаса' }, proteinPer100: 12.1, portionG: 30, tags: ['meat'] },
  { id: 'food-leberkaese', bls: 'W233000', names: { en: 'Leberkäse (meat loaf)', de: 'Leberkäse', ru: 'Леберкезе (мясной хлеб)' }, proteinPer100: 13.5, portionG: 100, tags: ['meat'] },
  { id: 'food-liver-sausage', bls: 'W310000', names: { en: 'Liver sausage', de: 'Leberwurst', ru: 'Ливерная колбаса' }, proteinPer100: 12.3, portionG: 20, tags: ['meat'] },
  // Lamb, veal and game
  { id: 'food-lamb-shoulder-roast', bls: 'U867162', names: { en: 'Lamb shoulder, roasted', de: 'Lammschulter, gebraten', ru: 'Лопатка ягнёнка запечённая' }, proteinPer100: 26.9, portionG: 150, tags: ['meat'] },
  { id: 'food-lamb-chop-raw', bls: 'U727100', names: { en: 'Lamb chop, raw', de: 'Lammkotelett, roh', ru: 'Корейка ягнёнка, сырая' }, proteinPer100: 18.5, portionG: 150, tags: ['meat'] },
  { id: 'food-veal-escalope-raw', bls: 'U342100', names: { en: 'Veal escalope, raw', de: 'Kalbsschnitzel, roh', ru: 'Телячий шницель сырой' }, proteinPer100: 20.7, portionG: 150, tags: ['meat'] },
  { id: 'food-venison-raw', bls: 'V212100', names: { en: 'Venison, raw', de: 'Hirschfleisch, roh', ru: 'Оленина сырая' }, proteinPer100: 20.6, portionG: 150, tags: ['meat'] },
  // Fish and seafood
  { id: 'food-salmon-raw', bls: 'T410100', names: { en: 'Salmon, raw', de: 'Lachs, roh', ru: 'Лосось сырой' }, proteinPer100: 19.9, portionG: 125, tags: ['fish'] },
  { id: 'food-salmon-grilled', bls: 'T410072', names: { en: 'Salmon, grilled', de: 'Lachs, gegrillt', ru: 'Лосось на гриле' }, proteinPer100: 22.9, portionG: 125, tags: ['fish'] },
  { id: 'food-salmon-smoked', bls: 'T410600', names: { en: 'Smoked salmon', de: 'Räucherlachs', ru: 'Копчёный лосось' }, proteinPer100: 21.3, portionG: 50, tags: ['fish'] },
  { id: 'food-salmon-salted', bls: 'T411700', names: { en: 'Salted salmon', de: 'Lachs, gesalzen', ru: 'Солёный лосось' }, proteinPer100: 22.1, portionG: 50, tags: ['fish'] },
  { id: 'food-salmon-roe', bls: 'T094100', names: { en: 'Salmon roe', de: 'Lachskaviar', ru: 'Красная икра' }, proteinPer100: 22.4, portionG: 20, tags: ['fish'] },
  { id: 'food-tuna-canned', bls: 'T121902', names: { en: 'Tuna in own juice, drained', de: 'Thunfisch im eigenen Saft, abgetropft', ru: 'Тунец в собственном соку, без жидкости' }, proteinPer100: 22.9, portionG: 130, tags: ['fish'] },
  { id: 'food-tuna-canned-oil', bls: 'T121702', names: { en: 'Tuna canned in oil, drained', de: 'Thunfisch in Öl, abgetropft', ru: 'Тунец в масле, без жидкости' }, proteinPer100: 28.3, portionG: 130, tags: ['fish'] },
  { id: 'food-tuna-raw', bls: 'T121100', names: { en: 'Tuna, raw', de: 'Thunfisch, roh', ru: 'Тунец сырой' }, proteinPer100: 22.4, portionG: 125, tags: ['fish'] },
  { id: 'food-tuna-pan', bls: 'T121182', names: { en: 'Tuna steak, pan-fried', de: 'Thunfischsteak, gebraten', ru: 'Стейк тунца жареный' }, proteinPer100: 25.0, portionG: 125, tags: ['fish'] },
  { id: 'food-cod-raw', bls: 'T204100', names: { en: 'Cod, raw', de: 'Kabeljau, roh', ru: 'Треска сырая' }, proteinPer100: 17.8, portionG: 150, tags: ['fish'] },
  { id: 'food-cod-pan', bls: 'T204182', names: { en: 'Cod, pan-fried', de: 'Kabeljau, gebraten', ru: 'Треска жареная' }, proteinPer100: 21.1, portionG: 150, tags: ['fish'] },
  { id: 'food-saithe-raw', bls: 'T207100', names: { en: 'Saithe (coley), raw', de: 'Seelachs (Köhler), roh', ru: 'Сайда сырая' }, proteinPer100: 19.3, portionG: 150, tags: ['fish'] },
  { id: 'food-saithe-pan', bls: 'T207182', names: { en: 'Saithe (coley), pan-fried', de: 'Seelachs (Köhler), gebraten', ru: 'Сайда жареная' }, proteinPer100: 22.9, portionG: 150, tags: ['fish'] },
  { id: 'food-pollock-frozen', bls: 'T213200', names: { en: 'Alaska pollock, frozen', de: 'Alaska-Seelachs, tiefgefroren', ru: 'Минтай замороженный' }, proteinPer100: 16.4, portionG: 150, tags: ['fish'] },
  { id: 'food-pollock-oven', bls: 'T213162', names: { en: 'Alaska pollock, oven-baked', de: 'Alaska-Seelachs aus dem Ofen', ru: 'Минтай запечённый' }, proteinPer100: 16.9, portionG: 150, tags: ['fish'] },
  { id: 'food-pangasius-raw', bls: 'T507100', names: { en: 'Pangasius, raw', de: 'Pangasius, roh', ru: 'Пангасиус сырой' }, proteinPer100: 14.9, portionG: 150, tags: ['fish'] },
  { id: 'food-hake-raw', bls: 'T209100', names: { en: 'Hake, raw', de: 'Seehecht, roh', ru: 'Хек сырой' }, proteinPer100: 17.2, portionG: 150, tags: ['fish'] },
  { id: 'food-pike-perch-raw', bls: 'T603100', names: { en: 'Pike-perch, raw', de: 'Zander, roh', ru: 'Судак сырой' }, proteinPer100: 20.0, portionG: 150, tags: ['fish'] },
  { id: 'food-trout-raw', bls: 'T422100', names: { en: 'Trout, raw', de: 'Forelle, roh', ru: 'Форель сырая' }, proteinPer100: 21.6, portionG: 150, tags: ['fish'] },
  { id: 'food-trout-smoked', bls: 'T422600', names: { en: 'Smoked trout', de: 'Räucherforelle', ru: 'Копчёная форель' }, proteinPer100: 21.2, portionG: 100, tags: ['fish'] },
  { id: 'food-mackerel-grilled', bls: 'T107172', names: { en: 'Mackerel, grilled', de: 'Makrele, gegrillt', ru: 'Скумбрия на гриле' }, proteinPer100: 23.7, portionG: 125, tags: ['fish'] },
  { id: 'food-mackerel-smoked', bls: 'T107600', names: { en: 'Smoked mackerel', de: 'Räuchermakrele', ru: 'Копчёная скумбрия' }, proteinPer100: 18.9, portionG: 100, tags: ['fish'] },
  { id: 'food-herring-matjes', bls: 'T103100', names: { en: 'Matjes herring (lightly salted)', de: 'Matjeshering', ru: 'Сельдь слабосолёная (матьес)' }, proteinPer100: 16.0, portionG: 75, tags: ['fish'] },
  { id: 'food-herring-smoked', bls: 'T102600', names: { en: 'Smoked herring', de: 'Bückling (Räucherhering)', ru: 'Сельдь горячего копчения' }, proteinPer100: 21.2, portionG: 100, tags: ['fish'] },
  { id: 'food-sardines-oil', bls: 'T105702', names: { en: 'Sardines in oil, drained', de: 'Sardinen in Öl, abgetropft', ru: 'Сардины в масле, без жидкости' }, proteinPer100: 24.1, portionG: 90, tags: ['fish'] },
  { id: 'food-shrimp-raw', bls: 'T753100', names: { en: 'Shrimp, raw', de: 'Garnelen, roh', ru: 'Креветки сырые' }, proteinPer100: 18.6, portionG: 100, tags: ['seafood'] },
  { id: 'food-shrimp-cooked', bls: 'T753132', names: { en: 'Shrimp, cooked', de: 'Garnelen, gekocht', ru: 'Креветки варёные' }, proteinPer100: 19.1, portionG: 100, tags: ['seafood'] },
  { id: 'food-mussels-cooked', bls: 'T792132', names: { en: 'Mussels, cooked', de: 'Miesmuscheln, gekocht', ru: 'Мидии варёные' }, proteinPer100: 9.9, portionG: 100, tags: ['seafood'] },
  { id: 'food-cuttlefish-cooked', bls: 'T020132', names: { en: 'Cuttlefish, boiled', de: 'Tintenfisch, gekocht', ru: 'Каракатица варёная' }, proteinPer100: 15.1, portionG: 100, tags: ['seafood'] },
  { id: 'food-fish-fingers', bls: 'T930182', names: { en: 'Fish fingers, pan-fried', de: 'Fischstäbchen, gebraten', ru: 'Рыбные палочки жареные' }, proteinPer100: 13.9, portionG: 150, tags: ['fish'] },
  { id: 'food-surimi', bls: 'T890100', names: { en: 'Surimi (crab sticks)', de: 'Surimi', ru: 'Крабовые палочки (сурими)' }, proteinPer100: 7.8, portionG: 100, tags: ['fish'] },
  // Legumes, soy and meat alternatives
  { id: 'food-lentils-dry', bls: 'H725100', names: { en: 'Lentils, dry', de: 'Linsen, trocken', ru: 'Чечевица сухая' }, proteinPer100: 23.4, portionG: 60, tags: ['legumes'] },
  { id: 'food-lentils-cooked', bls: 'H730132', names: { en: 'Lentils, cooked', de: 'Linsen, gekocht', ru: 'Чечевица варёная' }, proteinPer100: 9.1, portionG: 150, tags: ['legumes'] },
  { id: 'food-lentils-canned', bls: 'H730902', names: { en: 'Lentils, canned, drained', de: 'Linsen aus der Dose, abgetropft', ru: 'Чечевица консервированная' }, proteinPer100: 9.0, portionG: 130, tags: ['legumes'] },
  { id: 'food-red-lentils-dry', bls: 'H730000', names: { en: 'Red lentils, dry', de: 'Rote Linsen, trocken', ru: 'Красная чечевица сухая' }, proteinPer100: 25.6, portionG: 60, tags: ['legumes'] },
  { id: 'food-red-lentils-cooked', bls: 'H730032', names: { en: 'Red lentils, cooked', de: 'Rote Linsen, gekocht', ru: 'Красная чечевица варёная' }, proteinPer100: 8.8, portionG: 150, tags: ['legumes'] },
  { id: 'food-chickpeas-dry', bls: 'G770400', names: { en: 'Chickpeas, dry', de: 'Kichererbsen, trocken', ru: 'Нут сухой' }, proteinPer100: 18.6, portionG: 60, tags: ['legumes'] },
  { id: 'food-chickpeas-cooked', bls: 'G770432', names: { en: 'Chickpeas, cooked', de: 'Kichererbsen, gekocht', ru: 'Нут варёный' }, proteinPer100: 8.4, portionG: 150, tags: ['legumes'] },
  { id: 'food-chickpeas-canned', bls: 'H720902', names: { en: 'Chickpeas, canned, drained', de: 'Kichererbsen aus der Dose, abgetropft', ru: 'Нут консервированный' }, proteinPer100: 7.5, portionG: 130, tags: ['legumes'] },
  { id: 'food-kidney-beans-dry', bls: 'H742100', names: { en: 'Kidney beans, dry', de: 'Kidneybohnen, trocken', ru: 'Красная фасоль сухая' }, proteinPer100: 22.8, portionG: 60, tags: ['legumes'] },
  { id: 'food-kidney-beans-cooked', bls: 'H742132', names: { en: 'Kidney beans, cooked', de: 'Kidneybohnen, gekocht', ru: 'Красная фасоль варёная' }, proteinPer100: 8.6, portionG: 150, tags: ['legumes'] },
  { id: 'food-kidney-beans-canned', bls: 'H742902', names: { en: 'Kidney beans, canned, drained', de: 'Kidneybohnen aus der Dose, abgetropft', ru: 'Красная фасоль консервированная' }, proteinPer100: 8.5, portionG: 130, tags: ['legumes'] },
  { id: 'food-white-beans-dry', bls: 'H739400', names: { en: 'White beans, dry', de: 'Weiße Bohnen, trocken', ru: 'Белая фасоль сухая' }, proteinPer100: 22.6, portionG: 60, tags: ['legumes'] },
  { id: 'food-white-beans-cooked', bls: 'H740132', names: { en: 'White beans, cooked', de: 'Weiße Bohnen, gekocht', ru: 'Белая фасоль варёная' }, proteinPer100: 9.1, portionG: 150, tags: ['legumes'] },
  { id: 'food-white-beans-canned', bls: 'H740902', names: { en: 'White beans, canned, drained', de: 'Weiße Bohnen aus der Dose, abgetropft', ru: 'Белая фасоль консервированная' }, proteinPer100: 9.0, portionG: 130, tags: ['legumes'] },
  { id: 'food-baked-beans', bls: 'H900900', names: { en: 'Baked beans in tomato sauce', de: 'Weiße Bohnen in Tomatensoße', ru: 'Фасоль в томатном соусе' }, proteinPer100: 5.1, portionG: 200, tags: ['legumes'] },
  { id: 'food-mung-beans-dry', bls: 'H770100', names: { en: 'Mung beans, dry', de: 'Mungbohnen, trocken', ru: 'Маш сухой' }, proteinPer100: 23.9, portionG: 60, tags: ['legumes'] },
  { id: 'food-peas-frozen', bls: 'G760200', names: { en: 'Green peas, frozen', de: 'Erbsen, tiefgefroren', ru: 'Зелёный горошек замороженный' }, proteinPer100: 4.9, portionG: 100, tags: ['legumes'] },
  { id: 'food-peas-cooked', bls: 'G760132', names: { en: 'Green peas, cooked', de: 'Erbsen, gekocht', ru: 'Зелёный горошек варёный' }, proteinPer100: 5.6, portionG: 100, tags: ['legumes'] },
  { id: 'food-edamame', bls: 'G750100', names: { en: 'Edamame', de: 'Edamame', ru: 'Эдамаме' }, proteinPer100: 13.0, portionG: 100, tags: ['legumes'] },
  { id: 'food-soybeans-roasted', bls: 'H760600', names: { en: 'Soybeans, roasted', de: 'Sojabohnen, geröstet', ru: 'Соевые бобы жареные' }, proteinPer100: 38.2, portionG: 30, tags: ['legumes'] },
  { id: 'food-tofu', bls: 'H861000', names: { en: 'Tofu', de: 'Tofu natur', ru: 'Тофу' }, proteinPer100: 15.5, portionG: 100 },
  { id: 'food-tofu-fried', bls: 'H861082', names: { en: 'Tofu, pan-fried', de: 'Tofu, gebraten', ru: 'Тофу жареный' }, proteinPer100: 21.6, portionG: 100 },
  { id: 'food-tofu-silken', bls: 'H861100', names: { en: 'Silken tofu', de: 'Seidentofu', ru: 'Шёлковый тофу' }, proteinPer100: 4.6, portionG: 100 },
  { id: 'food-seitan', bls: 'C558000', names: { en: 'Seitan', de: 'Seitan', ru: 'Сейтан' }, proteinPer100: 28.4, portionG: 100 },
  { id: 'food-soy-mince-dry', bls: 'H765000', names: { en: 'Textured soy protein, dry', de: 'Sojaschnetzel, trocken', ru: 'Соевый фарш сухой' }, proteinPer100: 50.2, portionG: 50 },
  { id: 'food-veggie-sausage', bls: 'H910500', names: { en: 'Vegetarian sausages', de: 'Vegetarische Wiener', ru: 'Вегетарианские сосиски' }, proteinPer100: 21.6, portionG: 50 },
  { id: 'food-hummus', bls: 'H960000', names: { en: 'Hummus', de: 'Hummus', ru: 'Хумус' }, proteinPer100: 5.9, portionG: 50 },
  { id: 'food-falafel', bls: 'Y9A1050', names: { en: 'Falafel', de: 'Falafel', ru: 'Фалафель' }, proteinPer100: 8.9, portionG: 100 },
  // Grains, pasta and rice
  { id: 'food-oats', bls: 'C133000', names: { en: 'Rolled oats', de: 'Haferflocken', ru: 'Овсяные хлопья' }, proteinPer100: 13.2, portionG: 50 },
  { id: 'food-oat-bran', bls: 'C138000', names: { en: 'Oat bran', de: 'Haferkleie', ru: 'Овсяные отруби' }, proteinPer100: 15.6, portionG: 30 },
  { id: 'food-porridge-milk', bls: 'X9A2100', names: { en: 'Porridge with milk, unsweetened', de: 'Porridge mit Milch, ungesüßt', ru: 'Овсяная каша на молоке, без сахара' }, proteinPer100: 6.3, portionG: 250 },
  { id: 'food-porridge-water', bls: 'X9A2120', names: { en: 'Porridge with water, unsweetened', de: 'Porridge mit Wasser, ungesüßt', ru: 'Овсяная каша на воде, без сахара' }, proteinPer100: 2.7, portionG: 250 },
  { id: 'food-muesli', bls: 'C512600', names: { en: 'Muesli, unsweetened', de: 'Müsli, ungesüßt', ru: 'Мюсли без сахара' }, proteinPer100: 11.8, portionG: 50 },
  { id: 'food-muesli-crunchy', bls: 'C514200', names: { en: 'Crunchy muesli', de: 'Knuspermüsli', ru: 'Хрустящие мюсли (гранола)' }, proteinPer100: 9.0, portionG: 50 },
  { id: 'food-cornflakes', bls: 'C515000', names: { en: 'Cornflakes', de: 'Cornflakes', ru: 'Кукурузные хлопья' }, proteinPer100: 6.2, portionG: 30 },
  { id: 'food-rice-dry', bls: 'C352000', names: { en: 'White rice, dry', de: 'Reis, roh', ru: 'Рис белый сухой' }, proteinPer100: 7.9, portionG: 70 },
  { id: 'food-rice-cooked', bls: 'C352032', names: { en: 'White rice, cooked', de: 'Reis, gekocht', ru: 'Рис белый варёный' }, proteinPer100: 3.3, portionG: 180 },
  { id: 'food-brown-rice-dry', bls: 'C351000', names: { en: 'Brown rice, dry', de: 'Naturreis, roh', ru: 'Рис бурый сухой' }, proteinPer100: 8.4, portionG: 70 },
  { id: 'food-brown-rice-cooked', bls: 'C351032', names: { en: 'Brown rice, cooked', de: 'Naturreis, gekocht', ru: 'Рис бурый варёный' }, proteinPer100: 3.0, portionG: 180 },
  { id: 'food-pasta-dry', bls: 'E401000', names: { en: 'Pasta, dry', de: 'Nudeln, trocken', ru: 'Макароны сухие' }, proteinPer100: 12.4, portionG: 100 },
  { id: 'food-pasta-cooked', bls: 'E401032', names: { en: 'Pasta, cooked', de: 'Nudeln, gekocht', ru: 'Макароны варёные' }, proteinPer100: 5.4, portionG: 250 },
  { id: 'food-pasta-wholemeal-dry', bls: 'E510000', names: { en: 'Wholemeal pasta, dry', de: 'Vollkornnudeln, trocken', ru: 'Цельнозерновые макароны сухие' }, proteinPer100: 14.3, portionG: 100 },
  { id: 'food-pasta-wholemeal-cooked', bls: 'E500032', names: { en: 'Wholemeal pasta, cooked', de: 'Vollkornnudeln, gekocht', ru: 'Цельнозерновые макароны варёные' }, proteinPer100: 5.4, portionG: 250 },
  { id: 'food-egg-noodles-dry', bls: 'E432000', names: { en: 'Egg noodles, dry', de: 'Eiernudeln, trocken', ru: 'Яичная лапша сухая' }, proteinPer100: 13.2, portionG: 100 },
  { id: 'food-egg-noodles-cooked', bls: 'E432032', names: { en: 'Egg noodles, cooked', de: 'Eiernudeln, gekocht', ru: 'Яичная лапша варёная' }, proteinPer100: 5.2, portionG: 250 },
  { id: 'food-rice-noodles-dry', bls: 'C559000', names: { en: 'Rice noodles, dry', de: 'Reisnudeln, trocken', ru: 'Рисовая лапша сухая' }, proteinPer100: 7.2, portionG: 75 },
  { id: 'food-buckwheat-dry', bls: 'C322000', names: { en: 'Buckwheat, dry', de: 'Buchweizen, roh', ru: 'Гречка сухая' }, proteinPer100: 13.1, portionG: 70 },
  { id: 'food-buckwheat-cooked', bls: 'C320032', names: { en: 'Buckwheat, cooked', de: 'Buchweizen, gekocht', ru: 'Гречка варёная' }, proteinPer100: 4.4, portionG: 180 },
  { id: 'food-quinoa-dry', bls: 'C118000', names: { en: 'Quinoa, dry', de: 'Quinoa, roh', ru: 'Киноа сухая' }, proteinPer100: 12.6, portionG: 70 },
  { id: 'food-quinoa-cooked', bls: 'C118032', names: { en: 'Quinoa, cooked', de: 'Quinoa, gekocht', ru: 'Киноа варёная' }, proteinPer100: 3.5, portionG: 180 },
  { id: 'food-bulgur-dry', bls: 'C119100', names: { en: 'Bulgur, dry', de: 'Bulgur, roh', ru: 'Булгур сухой' }, proteinPer100: 12.4, portionG: 70 },
  { id: 'food-bulgur-cooked', bls: 'C119132', names: { en: 'Bulgur, cooked', de: 'Bulgur, gekocht', ru: 'Булгур варёный' }, proteinPer100: 5.5, portionG: 180 },
  { id: 'food-couscous-dry', bls: 'C119200', names: { en: 'Couscous, dry', de: 'Couscous, roh', ru: 'Кускус сухой' }, proteinPer100: 11.7, portionG: 70 },
  { id: 'food-couscous-cooked', bls: 'C119232', names: { en: 'Couscous, cooked', de: 'Couscous, gekocht', ru: 'Кускус готовый' }, proteinPer100: 4.9, portionG: 180 },
  { id: 'food-millet-dry', bls: 'C332000', names: { en: 'Millet, dry', de: 'Hirse, roh', ru: 'Пшено сухое' }, proteinPer100: 11.8, portionG: 70 },
  { id: 'food-millet-cooked', bls: 'C334032', names: { en: 'Millet, cooked', de: 'Hirse, gekocht', ru: 'Пшено варёное' }, proteinPer100: 4.7, portionG: 180 },
  { id: 'food-pearl-barley-dry', bls: 'C148000', names: { en: 'Pearl barley, dry', de: 'Graupen, roh', ru: 'Перловка сухая' }, proteinPer100: 10.4, portionG: 70 },
  { id: 'food-pearl-barley-cooked', bls: 'C148032', names: { en: 'Pearl barley, cooked', de: 'Graupen, gekocht', ru: 'Перловка варёная' }, proteinPer100: 3.8, portionG: 180 },
  { id: 'food-wheat-flour', bls: 'C214100', names: { en: 'Wheat flour (plain)', de: 'Weizenmehl Type 405', ru: 'Пшеничная мука' }, proteinPer100: 10.5 },
  // Bread
  { id: 'food-bread-wholemeal', bls: 'B101000', names: { en: 'Wholemeal bread', de: 'Vollkornbrot', ru: 'Цельнозерновой хлеб' }, proteinPer100: 7.2, portionG: 50, tags: ['bread'] },
  { id: 'food-bread-rye-wholemeal', bls: 'B121000', names: { en: 'Wholemeal rye bread', de: 'Roggenvollkornbrot', ru: 'Ржаной цельнозерновой хлеб' }, proteinPer100: 6.0, portionG: 50, tags: ['bread'] },
  { id: 'food-bread-rye-mixed', bls: 'B271000', names: { en: 'Rye-wheat bread', de: 'Roggenmischbrot', ru: 'Ржано-пшеничный хлеб' }, proteinPer100: 7.4, portionG: 50, tags: ['bread'] },
  { id: 'food-bread-wheat-mixed', bls: 'B251000', names: { en: 'Wheat-rye bread', de: 'Weizenmischbrot', ru: 'Пшенично-ржаной хлеб' }, proteinPer100: 8.6, portionG: 50, tags: ['bread'] },
  { id: 'food-bread-spelt', bls: 'B710500', names: { en: 'Spelt bread', de: 'Dinkelbrot', ru: 'Хлеб из полбы' }, proteinPer100: 8.4, portionG: 50, tags: ['bread'] },
  { id: 'food-bread-white', bls: 'B311000', names: { en: 'White bread', de: 'Weißbrot', ru: 'Белый хлеб' }, proteinPer100: 8.7, portionG: 40, tags: ['bread'] },
  { id: 'food-toast', bls: 'B314000', names: { en: 'Toast bread', de: 'Toastbrot', ru: 'Тостовый хлеб' }, proteinPer100: 8.3, portionG: 25, tags: ['bread'] },
  { id: 'food-pumpernickel', bls: 'B780500', names: { en: 'Pumpernickel', de: 'Pumpernickel', ru: 'Пумперникель' }, proteinPer100: 4.8, portionG: 50, tags: ['bread'] },
  { id: 'food-roll', bls: 'B511000', names: { en: 'Bread roll', de: 'Brötchen', ru: 'Булочка пшеничная' }, proteinPer100: 10.1, portionG: 55, tags: ['bread'] },
  { id: 'food-roll-wholemeal', bls: 'B401000', names: { en: 'Wholemeal roll', de: 'Vollkornbrötchen', ru: 'Цельнозерновая булочка' }, proteinPer100: 9.9, portionG: 60, tags: ['bread'] },
  { id: 'food-protein-bread', bls: 'B881100', names: { en: 'Protein bread', de: 'Eiweißbrot', ru: 'Белковый хлеб' }, proteinPer100: 23.4, portionG: 50, tags: ['bread'] },
  { id: 'food-protein-roll', bls: 'B881200', names: { en: 'Protein roll', de: 'Eiweißbrötchen', ru: 'Белковая булочка' }, proteinPer100: 33.9, portionG: 70, tags: ['bread'] },
  { id: 'food-crispbread', bls: 'B6A2100', names: { en: 'Rye crispbread', de: 'Knäckebrot (Roggen)', ru: 'Ржаные хлебцы' }, proteinPer100: 9.4, portionG: 10, tags: ['bread'] },
  { id: 'food-rice-cakes', bls: 'C532700', names: { en: 'Rice cakes', de: 'Reiswaffeln', ru: 'Рисовые хлебцы' }, proteinPer100: 8.0, portionG: 8 },
  { id: 'food-tortilla', bls: 'B783012', names: { en: 'Wheat tortilla', de: 'Weizentortilla', ru: 'Пшеничная тортилья' }, proteinPer100: 8.9, portionG: 60 },
  { id: 'food-flatbread', bls: 'B782100', names: { en: 'Flatbread', de: 'Fladenbrot', ru: 'Пшеничная лепёшка' }, proteinPer100: 8.2, portionG: 100, tags: ['bread'] },
  // Nuts and seeds
  { id: 'food-peanuts', bls: 'H110600', names: { en: 'Peanuts, roasted', de: 'Erdnüsse, geröstet', ru: 'Арахис жареный' }, proteinPer100: 29.0, portionG: 30, tags: ['nuts'] },
  { id: 'food-peanut-butter', bls: 'H110800', names: { en: 'Peanut butter (100 % peanuts)', de: 'Erdnussmus (100 %)', ru: 'Арахисовая паста (100 % арахис)' }, proteinPer100: 29.0, portionG: 15, tags: ['nuts'] },
  { id: 'food-peanut-butter-spread', bls: 'H880200', names: { en: 'Peanut butter', de: 'Erdnussbutter', ru: 'Арахисовое масло (паста)' }, proteinPer100: 24.1, portionG: 15, tags: ['nuts'] },
  { id: 'food-almonds', bls: 'H210100', names: { en: 'Almonds', de: 'Mandeln', ru: 'Миндаль' }, proteinPer100: 22.3, portionG: 30, tags: ['nuts'] },
  { id: 'food-almond-butter', bls: 'H212800', names: { en: 'Almond butter', de: 'Mandelmus', ru: 'Миндальная паста' }, proteinPer100: 25.3, portionG: 15, tags: ['nuts'] },
  { id: 'food-walnuts', bls: 'H120100', names: { en: 'Walnuts', de: 'Walnüsse', ru: 'Грецкие орехи' }, proteinPer100: 16.1, portionG: 30, tags: ['nuts'] },
  { id: 'food-hazelnuts', bls: 'H130100', names: { en: 'Hazelnuts', de: 'Haselnüsse', ru: 'Фундук' }, proteinPer100: 16.3, portionG: 30, tags: ['nuts'] },
  { id: 'food-cashews', bls: 'H170100', names: { en: 'Cashews', de: 'Cashewkerne', ru: 'Кешью' }, proteinPer100: 21.0, portionG: 30, tags: ['nuts'] },
  { id: 'food-pistachios', bls: 'H250600', names: { en: 'Pistachios, roasted', de: 'Pistazien, geröstet', ru: 'Фисташки жареные' }, proteinPer100: 24.2, portionG: 30, tags: ['nuts'] },
  { id: 'food-brazil-nuts', bls: 'H180100', names: { en: 'Brazil nuts', de: 'Paranüsse', ru: 'Бразильский орех' }, proteinPer100: 17.0, portionG: 30, tags: ['nuts'] },
  { id: 'food-pumpkin-seeds', bls: 'H310100', names: { en: 'Pumpkin seeds', de: 'Kürbiskerne', ru: 'Тыквенные семечки' }, proteinPer100: 35.5, portionG: 30, tags: ['seeds'] },
  { id: 'food-sunflower-seeds', bls: 'H430100', names: { en: 'Sunflower seeds', de: 'Sonnenblumenkerne', ru: 'Подсолнечные семечки' }, proteinPer100: 26.1, portionG: 30, tags: ['seeds'] },
  { id: 'food-flaxseed', bls: 'H410100', names: { en: 'Flaxseed', de: 'Leinsamen', ru: 'Льняное семя' }, proteinPer100: 22.3, portionG: 15, tags: ['seeds'] },
  { id: 'food-chia-seeds', bls: 'H480100', names: { en: 'Chia seeds', de: 'Chiasamen', ru: 'Семена чиа' }, proteinPer100: 22.1, portionG: 15, tags: ['seeds'] },
  { id: 'food-sesame', bls: 'H420100', names: { en: 'Sesame seeds', de: 'Sesam', ru: 'Кунжут' }, proteinPer100: 20.9, portionG: 10, tags: ['seeds'] },
  { id: 'food-tahini', bls: 'Q901000', names: { en: 'Tahini', de: 'Tahin (Sesammus)', ru: 'Тахини (кунжутная паста)' }, proteinPer100: 18.0, portionG: 15, tags: ['seeds'] },
  // Vegetables and potatoes
  { id: 'food-broccoli-raw', bls: 'G312100', names: { en: 'Broccoli, raw', de: 'Brokkoli, roh', ru: 'Брокколи сырая' }, proteinPer100: 3.6, portionG: 150 },
  { id: 'food-broccoli-steamed', bls: 'G312152', names: { en: 'Broccoli, steamed', de: 'Brokkoli, gedünstet', ru: 'Брокколи на пару' }, proteinPer100: 3.9, portionG: 150 },
  { id: 'food-spinach-raw', bls: 'G211100', names: { en: 'Spinach, raw', de: 'Spinat, roh', ru: 'Шпинат свежий' }, proteinPer100: 2.1, portionG: 50 },
  { id: 'food-spinach-cooked', bls: 'G210132', names: { en: 'Spinach, cooked', de: 'Spinat, gekocht', ru: 'Шпинат варёный' }, proteinPer100: 2.4, portionG: 150 },
  { id: 'food-brussels-sprouts', bls: 'G332132', names: { en: 'Brussels sprouts, cooked', de: 'Rosenkohl, gekocht', ru: 'Брюссельская капуста варёная' }, proteinPer100: 3.8, portionG: 150 },
  { id: 'food-kale', bls: 'G322132', names: { en: 'Kale, cooked', de: 'Grünkohl, gekocht', ru: 'Кудрявая капуста (кейл) варёная' }, proteinPer100: 2.7, portionG: 150 },
  { id: 'food-cauliflower', bls: 'G311132', names: { en: 'Cauliflower, cooked', de: 'Blumenkohl, gekocht', ru: 'Цветная капуста варёная' }, proteinPer100: 1.9, portionG: 150 },
  { id: 'food-mushrooms-raw', bls: 'K701100', names: { en: 'Mushrooms, raw', de: 'Champignons, roh', ru: 'Шампиньоны свежие' }, proteinPer100: 3.7, portionG: 100 },
  { id: 'food-mushrooms-cooked', bls: 'K701132', names: { en: 'Mushrooms, cooked', de: 'Champignons, gekocht', ru: 'Шампиньоны варёные' }, proteinPer100: 5.0, portionG: 100 },
  { id: 'food-asparagus', bls: 'G450132', names: { en: 'Asparagus, cooked', de: 'Spargel, gekocht', ru: 'Спаржа варёная' }, proteinPer100: 1.7, portionG: 200 },
  { id: 'food-green-beans', bls: 'G710132', names: { en: 'Green beans, cooked', de: 'Grüne Bohnen, gekocht', ru: 'Стручковая фасоль варёная' }, proteinPer100: 2.1, portionG: 150 },
  { id: 'food-sweetcorn-canned', bls: 'G570902', names: { en: 'Sweetcorn, canned, drained', de: 'Mais aus der Dose, abgetropft', ru: 'Кукуруза консервированная' }, proteinPer100: 2.7, portionG: 70 },
  { id: 'food-potatoes-raw', bls: 'K110100', names: { en: 'Potatoes, raw', de: 'Kartoffeln, roh', ru: 'Картофель сырой' }, proteinPer100: 1.9, portionG: 200 },
  { id: 'food-potatoes-boiled', bls: 'K110132', names: { en: 'Potatoes, boiled', de: 'Kartoffeln, gekocht', ru: 'Картофель варёный' }, proteinPer100: 2.0, portionG: 200 },
  { id: 'food-sweet-potato-baked', bls: 'K420162', names: { en: 'Sweet potato, baked', de: 'Süßkartoffel, gebacken', ru: 'Батат запечённый' }, proteinPer100: 2.1, portionG: 200 },
  { id: 'food-fries-oven', bls: 'K130262', names: { en: 'Oven fries', de: 'Pommes aus dem Ofen', ru: 'Картофель фри из духовки' }, proteinPer100: 3.0, portionG: 150 },
  // Other
  { id: 'food-dark-chocolate', bls: 'S570000', names: { en: 'Dark chocolate', de: 'Bitterschokolade', ru: 'Горький шоколад' }, proteinPer100: 9.1, portionG: 20 },
  { id: 'food-milk-chocolate', bls: 'S530000', names: { en: 'Milk chocolate', de: 'Milchschokolade', ru: 'Молочный шоколад' }, proteinPer100: 6.8, portionG: 20 },
  { id: 'food-pizza-margherita', bls: 'X912033', names: { en: 'Pizza margherita', de: 'Pizza Margherita', ru: 'Пицца «Маргарита»' }, proteinPer100: 7.8, portionG: 350 },
];

const BY_ID = new Map(CATALOG_FOODS.map((food) => [food.id, food]));

/** A built-in food by id; undefined for any other id, such as a user's own food. */
export function catalogFood(id: string): CatalogFood | undefined {
  return BY_ID.get(id);
}
