import { db } from '../db/schema';
import { live } from '../live.svelte';
import { settings } from '../settings.svelte';
import { today } from '../today.svelte';
import { creatineRun } from './creatine';

/**
 * The first day of the current creatine run (`creatineRun().since`), for the body weight and
 * exercise charts to mark. Null while creatine is off or with no run. Call during component
 * initialisation, as live().
 */
export function creatineSince(): { readonly value: string | null | undefined } {
  return live(
    async ({ on, date }) => {
      if (!on) return null;
      const doses = await db.creatineDoses.toArray();
      // The run doesn't depend on the routine or on today's workout, only on the dates of the doses.
      return creatineRun(doses, settings.nutrition.creatineRoutine, date, false).since ?? null;
    },
    () => ({ on: settings.nutrition.creatine, date: today.date }),
  );
}
