import type { MuscleGroup } from '../catalog/groups';
import { fmtDate } from '../dates';
import { nameOf } from '../exercises.svelte';
import { locale, t, tn } from '../i18n.svelte';
import type { BodyRegion, Exercise, Joint } from '../types';
import type { HeldWhy, LabelPart, PlanItem, PlanReason, ReplaceFit } from './planner';
import type { RepRange } from './strength';

/** The planner's results as text, for Сколько ходить and План недели. Lists go through Intl.ListFormat. */

const list = (names: string[]) => new Intl.ListFormat(locale(), { type: 'conjunction' }).format(names);

export const regionName = (region: BodyRegion) => t(`exercises.region.${region}`);

export const regionList = (regions: readonly BodyRegion[]) => list(regions.map(regionName));

const groupList = (groups: readonly MuscleGroup[]) => list(groups.map((group) => t(`exercises.group.${group}`)));

/** What an option covers and what it doesn't, as one plain sentence. */
export function labelText(parts: LabelPart[]): string {
  const text = parts
    .map((part) =>
      part.code === 'onceEach' ? t('planner.label.onceEach') : part.code === 'twice' ? t('planner.label.twice', { groups: groupList(part.groups) }) : t('planner.label.short', { regions: regionList(part.regions) }),
    )
    .join('; ');
  return text ? text.charAt(0).toLocaleUpperCase(locale()) + text.slice(1) + '.' : '';
}

/** Why an item is in the plan. `exercises` names the exercise a swap or headroom pick stands in for. */
export function reasonText(reason: PlanReason, exercises: ReadonlyMap<string, Exercise>): string {
  const exerciseName = (id: string) => {
    const exercise = exercises.get(id);
    return exercise ? nameOf(exercise) : id;
  };
  switch (reason.code) {
    case 'mainLift':
      return t('planner.reason.mainLift', { region: regionName(reason.region) });
    case 'focus':
      return t('planner.reason.focus', { region: regionName(reason.region) });
    case 'short':
      return tn('planner.reason.short', Math.max(1, Math.round(reason.sets)), { region: regionName(reason.region) });
    case 'topUp':
      return t('planner.reason.topUp', { region: regionName(reason.region) });
    case 'headroom':
      return t('planner.reason.headroom', { exercise: exerciseName(reason.instead) });
    case 'sometimes':
      return reason.last ? t('planner.reason.sometimes', { date: fmtDate(reason.last, { day: 'numeric', month: 'long' }) }) : t('planner.reason.sometimesNever');
    case 'locked':
      return t('planner.reason.locked');
    case 'added':
      return t('planner.reason.added');
    case 'swapped':
      return t('planner.reason.swapped', { exercise: exerciseName(reason.instead) });
    case 'moved':
      return t('planner.reason.moved', { letter: reason.from, region: regionName(reason.region) });
    case 'rare':
      return t('planner.reason.rare', { region: regionName(reason.region) });
    case 'recovering':
      return tn('planner.reason.recovering', reason.days, { region: regionName(reason.region) });
  }
}

export const jointName = (joint: Joint) => t(`limits.joint.${joint}`);

export const heldText = (why: HeldWhy) => t(`planner.held.${why}`);

/** "3 × 8–12", or "3 sets" for a timed exercise or one with no rep range known. */
export function setsText(item: Pick<PlanItem, 'sets'>, exercise: Exercise | undefined, reps: RepRange | undefined): string {
  if (!exercise || exercise.load === 'time' || !reps) return tn('common.sets', item.sets);
  return t('weekPlan.reps', { sets: item.sets, low: reps.low, high: reps.high });
}

/** How a replacement does for what the slot's item was meant to cover this week (`rankForSlot()`). */
export function fitText(fit: ReplaceFit): string {
  if (fit.code === 'short') return t('planner.replace.short', { region: regionName(fit.region) });
  if (fit.code === 'harder') return t('planner.replace.harder');
  return tn('planner.replace.covers', Math.max(1, Math.round(fit.sets)), { region: regionName(fit.region) });
}
