import type { RuTranslation, Translation } from './translation';

/** The Weight tab (`/body`): weight, protein and creatine at a glance. */
export const en = {
  'body.settings': 'Protein and creatine settings',
  'body.weight.all': 'All weigh-ins',
  'body.weight.hint': 'It also counts in bodyweight exercises such as pull-ups and dips.',
  'body.nutrition': 'Protein and creatine',
  'body.nutrition.days': 'Days and foods',
  'body.nutrition.weeks': 'By week',
  'body.nutrition.invite': 'Track protein and creatine',
  'body.nutrition.inviteHint': 'Log them next to your training. Off until you turn them on.',
} as const;

export const de: Translation<typeof en> = {
  'body.settings': 'Einstellungen für Protein und Kreatin',
  'body.weight.all': 'Alle Einträge',
  'body.weight.hint': 'Es zählt auch bei Übungen mit Körpergewicht wie Klimmzügen und Dips.',
  'body.nutrition': 'Protein und Kreatin',
  'body.nutrition.days': 'Tage und Lebensmittel',
  'body.nutrition.weeks': 'Nach Wochen',
  'body.nutrition.invite': 'Protein und Kreatin erfassen',
  'body.nutrition.inviteHint': 'Trag sie neben deinem Training ein. Aus, bis du sie einschaltest.',
};

export const ru: RuTranslation<typeof en> = {
  'body.settings': 'Настройки белка и креатина',
  'body.weight.all': 'Все записи',
  'body.weight.hint': 'Он также учитывается в упражнениях с весом тела, например в подтягиваниях и брусьях.',
  'body.nutrition': 'Белок и креатин',
  'body.nutrition.days': 'Дни и продукты',
  'body.nutrition.weeks': 'По неделям',
  'body.nutrition.invite': 'Отмечать белок и креатин',
  'body.nutrition.inviteHint': 'Записывайте их рядом с тренировками. Выключено, пока вы их не включите.',
};
