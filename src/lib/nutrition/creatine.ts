import { daysBetween, fromISODate, toISODate } from '../dates';
import type { CreatineDose, CreatineRoutine, CreatineSlot, CreatineWhen } from '../types';

/**
 * The user's creatine routine against the doses taken (docs/plan-nutrition.md, N1). The routine and
 * its cycle are settings; the doses are the facts, so changing the routine never rewrites history.
 * Pure: callers pass the rows, the routine and what they know about today.
 */

/** The display window for the habit, in days: about how long the muscles take to fill up or empty. */
export const CREATINE_WINDOW_DAYS = 28;

export interface CreatineCycleDay {
  phase: 'on' | 'off';
  /** Day of the phase, from 1. */
  day: number;
  /** Length of the phase. */
  of: number;
}

export interface CreatineRun {
  /** The routine's slots due today: one check each. Empty during a cycle's pause. */
  due: CreatineSlot[];
  /** Of `due`, the ones no dose today fills. */
  open: CreatineSlot[];
  /** The dose that fills each filled slot today, by slot id: its own, or one logged by hand. */
  filled: Record<string, CreatineDose>;
  /** Every dose dated today, logged for a slot or by hand. */
  taken: CreatineDose[];
  /** Days with any dose in the window ending today, today included (of 28). */
  lastDays: number;
  /** First day of the current run: the first dose after 28 days or more without one. */
  since?: string;
  /** Where today falls in the user's cycle, once it has started. */
  cycle?: CreatineCycleDay;
}

function addDays(date: string, days: number): string {
  const day = fromISODate(date);
  day.setDate(day.getDate() + days);
  return toISODate(day);
}

/** Today's place in the cycle, or undefined before `from` (the cycle hasn't started). */
export function cycleDay(cycle: CreatineRoutine['cycle'], today: string): CreatineCycleDay | undefined {
  if (!cycle) return undefined;
  const elapsed = daysBetween(cycle.from, today);
  if (elapsed < 0) return undefined;
  const at = elapsed % (cycle.onDays + cycle.offDays);
  return at < cycle.onDays
    ? { phase: 'on', day: at + 1, of: cycle.onDays }
    : { phase: 'off', day: at - cycle.onDays + 1, of: cycle.offDays };
}

/**
 * Where the routine stands today. `workoutToday` says a workout has started today: a `'workout'`
 * slot is due only then, or once a dose has been logged for it today.
 */
export function creatineRun(
  doses: CreatineDose[],
  routine: CreatineRoutine,
  today: string,
  workoutToday: boolean,
): CreatineRun {
  const taken = doses.filter((dose) => dose.date === today);
  const cycle = cycleDay(routine.cycle, today);
  const due =
    cycle?.phase === 'off'
      ? []
      : routine.slots.filter(
          (slot) => slot.days === 'every' || workoutToday || taken.some((dose) => dose.slot === slot.id),
        );
  const filled: Record<string, CreatineDose> = {};
  for (const slot of due) {
    const own = taken.find((dose) => dose.slot === slot.id);
    if (own) filled[slot.id] = own;
  }
  // A dose logged by hand fills the first open slot, 'every' before 'workout', one slot a dose, so
  // the check and the pre-workout chip don't invite a second dose. A dose for a slot the routine no
  // longer has (the user removed it) counts as logged by hand.
  const known = new Set(routine.slots.map((slot) => slot.id));
  const order = [...due.filter((slot) => slot.days === 'every'), ...due.filter((slot) => slot.days !== 'every')];
  for (const dose of taken.filter((dose) => !dose.slot || !known.has(dose.slot))) {
    const slot = order.find((slot) => !filled[slot.id]);
    if (!slot) break;
    filled[slot.id] = dose;
  }
  const open = due.filter((slot) => !filled[slot.id]);

  const days = [...new Set(doses.map((dose) => dose.date))].filter((date) => date <= today).sort();
  const windowStart = addDays(today, -(CREATINE_WINDOW_DAYS - 1));
  const lastDays = days.filter((date) => date >= windowStart).length;

  // A run ends after 28 days in a row with no dose, counting today when nothing is logged yet.
  let since: string | undefined;
  if (lastDays) {
    since = days[days.length - 1];
    for (let i = days.length - 2; i >= 0; i--) {
      if (daysBetween(days[i], since) - 1 >= CREATINE_WINDOW_DAYS) break;
      since = days[i];
    }
  }

  return { due, open, filled, taken, lastDays, ...(since ? { since } : {}), ...(cycle ? { cycle } : {}) };
}

/**
 * The open slot a tap logs: with `when` (the logger's pre-workout chip), the first open one for it;
 * without, the first open one. Undefined when nothing fits, so the chip doesn't show.
 */
export function slotToLog(run: CreatineRun, when?: CreatineWhen): CreatineSlot | undefined {
  return when ? run.open.find((slot) => slot.when === when) : run.open[0];
}

export type CreatineTap =
  | { kind: 'add'; dose: Omit<CreatineDose, 'id'> }
  | { kind: 'remove'; id: string };

/**
 * What a tap on a slot's check does: logs a dose for the slot at `time`, or, when a dose fills it
 * today (its own or one logged by hand), removes that one. `run` is today's. The caller writes it
 * and gives a new dose its id.
 */
export function tapSlot(slot: CreatineSlot, run: CreatineRun, today: string, time: string): CreatineTap {
  const logged = run.filled[slot.id];
  if (logged) return { kind: 'remove', id: logged.id };
  return { kind: 'add', dose: { date: today, time, grams: slot.grams, slot: slot.id } };
}
