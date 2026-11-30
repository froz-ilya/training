import { catalogExercise } from './exercises';

/**
 * The single-leg or single-arm version of an exercise, by exercise id. At a machine's cap, one limb
 * at a time is the second way forward (src/lib/coach/plateau.ts, `capOptions()`), offered only when
 * the exercise has one here. Step 2.5 of docs/plan-week.md adds the single-limb exercises to the
 * catalogue and fills this table; until then it's empty and the option is skipped.
 */
export const SINGLE_LIMB: Readonly<Record<string, string>> = {};

/** The single-limb version of an exercise, when the catalogue has one. */
export function singleLimbOf(id: string, table: Readonly<Record<string, string>> = SINGLE_LIMB): string | undefined {
  const other = table[id];
  return other && catalogExercise(other) ? other : undefined;
}
