import type { RuTranslation, Translation } from './translation';

/** Built-in foods (src/lib/catalog/foods.ts): their place in the add sheet and the credit for their values. */
export const en = {
  'foods.builtIn': 'From the food table',
  'foods.search': 'Search foods',
  'foods.noMatch': 'Nothing found',
  'foods.credit.short': 'Values: {source} ({license})',
  'foods.credit.full':
    'Protein values of the built-in foods: {citation} DOI: {doi}. Licence: {license}. This is an excerpt with values rounded to 0.1 g; the names are shortened and translated, and portions are the app’s own estimates.',
} as const;

export const de: Translation<typeof en> = {
  'foods.builtIn': 'Aus der Lebensmitteltabelle',
  'foods.search': 'Lebensmittel suchen',
  'foods.noMatch': 'Nichts gefunden',
  'foods.credit.short': 'Werte: {source} ({license})',
  'foods.credit.full':
    'Eiweißwerte der eingebauten Lebensmittel: {citation} DOI: {doi}. Lizenz: {license}. Ein Auszug: Werte auf 0,1 g gerundet, Namen gekürzt und übersetzt. Die Portionen sind Schätzungen der App.',
};

export const ru: RuTranslation<typeof en> = {
  'foods.builtIn': 'Из справочника продуктов',
  'foods.search': 'Поиск продуктов',
  'foods.noMatch': 'Ничего не нашлось',
  'foods.credit.short': 'Значения: {source} ({license})',
  'foods.credit.full':
    'Содержание белка во встроенных продуктах: {citation} DOI: {doi}. Лицензия: {license}. Это выборка: значения округлены до 0,1 г, названия сокращены и переведены. Размеры порций — оценки самого приложения.',
};
