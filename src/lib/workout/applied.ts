import type { WorkoutSet } from '../types';

type Numbers = Pick<WorkoutSet, 'kind' | 'weightKg' | 'reps' | 'seconds' | 'level' | 'extra'> & Partial<Pick<WorkoutSet, 'done'>>;

/**
 * Whether a suggestion is already in the card, so that using it would change nothing: the open sets,
 * leaving out Focus's sets more, are the suggestion's sets less the ones done, number for number.
 */
export function isApplied(sets: readonly Numbers[], suggested: readonly Numbers[]): boolean {
  return (['warmup', 'work'] as const).every((kind) => {
    const of = (list: readonly Numbers[]) => list.filter((s) => s.kind === kind && !s.extra);
    const mine = of(sets);
    const open = mine.filter((s) => !s.done);
    const left = of(suggested).slice(mine.length - open.length);
    return (
      open.length === left.length &&
      open.every((s, i) => s.weightKg === left[i]!.weightKg && s.reps === left[i]!.reps && s.seconds === left[i]!.seconds && s.level === left[i]!.level)
    );
  });
}
