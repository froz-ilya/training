import { catalogExercise } from './exercises';

/**
 * The single-leg or single-arm version of an exercise, by exercise id. At a machine's cap, one limb
 * at a time is the second way forward (src/lib/coach/plateau.ts, `capOptions()`), offered only when
 * the exercise has one here. Only machines and cables are listed: their stack caps the weight for
 * both limbs together, so one limb gets nearly twice the load per side. A dumbbell or a barbell gives
 * nothing more that way. Both ids are permanent catalogue ids; src/lib/catalog/singleLimb.test.ts
 * keeps the table in step with the catalogue.
 */
export const SINGLE_LIMB: Readonly<Record<string, string>> = {
  'leg-press': 'single-leg-press',
  'leg-press-narrow': 'single-leg-press',
  'plate-loaded-leg-press': 'single-leg-press',
  'leg-extension': 'single-leg-extension',
  'lying-leg-curl': 'single-leg-lying-curl',
  'seated-leg-curl': 'single-leg-seated-curl',
  'standing-calf-raise': 'single-leg-calf-raise',
  'lat-pulldown': 'single-arm-pulldown',
  'close-grip-pulldown': 'single-arm-pulldown',
  'neutral-grip-pulldown': 'single-arm-pulldown',
  'underhand-pulldown': 'single-arm-pulldown',
  'seated-cable-row': 'single-arm-cable-row',
  'neutral-grip-cable-row': 'single-arm-cable-row',
  'close-grip-cable-row': 'single-arm-cable-row',
  'machine-row': 'single-arm-machine-row',
  'chest-supported-row': 'single-arm-machine-row',
  'cable-curl': 'single-arm-cable-curl',
  'cable-pushdown': 'single-arm-pushdown',
  'rope-pushdown': 'single-arm-pushdown',
};

/** The single-limb version of an exercise, when the catalogue has one. */
export function singleLimbOf(id: string, table: Readonly<Record<string, string>> = SINGLE_LIMB): string | undefined {
  const other = table[id];
  return other && catalogExercise(other) ? other : undefined;
}
