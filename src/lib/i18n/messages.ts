import type { UiLang } from '../types';
import * as body from './messages/body';
import * as coach from './messages/coach';
import * as common from './messages/common';
import * as exercises from './messages/exercises';
import * as foods from './messages/foods';
import * as gym from './messages/gym';
import * as importing from './messages/import';
import * as limits from './messages/limits';
import * as lookup from './messages/lookup';
import * as notes from './messages/notes';
import * as nutrition from './messages/nutrition';
import * as nutritionContext from './messages/nutritionContext';
import * as planner from './messages/planner';
import * as progress from './messages/progress';
import * as settings from './messages/settings';
import * as shell from './messages/shell';
import * as week from './messages/week';
import * as workout from './messages/workout';

/** One flat catalog per language, made of one file per area of the app. */
const en = {
  ...common.en,
  ...shell.en,
  ...settings.en,
  ...exercises.en,
  ...importing.en,
  ...workout.en,
  ...progress.en,
  ...coach.en,
  ...notes.en,
  ...limits.en,
  ...gym.en,
  ...week.en,
  ...planner.en,
  ...nutrition.en,
  ...nutritionContext.en,
  ...body.en,
  ...foods.en,
  ...lookup.en,
};

export type Messages = typeof en;
export type MsgKey = keyof Messages;

const de: Record<MsgKey, string> = {
  ...common.de,
  ...shell.de,
  ...settings.de,
  ...exercises.de,
  ...importing.de,
  ...workout.de,
  ...progress.de,
  ...coach.de,
  ...notes.de,
  ...limits.de,
  ...gym.de,
  ...week.de,
  ...planner.de,
  ...nutrition.de,
  ...nutritionContext.de,
  ...body.de,
  ...foods.de,
  ...lookup.de,
};

const ru: Record<MsgKey, string> = {
  ...common.ru,
  ...shell.ru,
  ...settings.ru,
  ...exercises.ru,
  ...importing.ru,
  ...workout.ru,
  ...progress.ru,
  ...coach.ru,
  ...notes.ru,
  ...limits.ru,
  ...gym.ru,
  ...week.ru,
  ...planner.ru,
  ...nutrition.ru,
  ...nutritionContext.ru,
  ...body.ru,
  ...foods.ru,
  ...lookup.ru,
};

export const catalogs: Record<UiLang, Record<MsgKey, string>> = { en, de, ru };
