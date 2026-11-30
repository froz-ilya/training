import { fmtDate, toISODate } from '../dates';
import { fmtNumber, locale, t, tn } from '../i18n.svelte';
import type { CreatineDose, CreatineSlot, Food, ProteinEntry } from '../types';
import type { CreatineCycleDay } from './creatine';
import type { TargetReason } from './protein';

/** Text for the nutrition screens. Numbers go through fmtNumber(), and "g" is a message key. */

/** Grams, to a tenth: "12.5 g", "12,5 г". */
export function fmtG(grams: number): string {
  return t('nutrition.g', { n: Math.round(grams * 10) / 10 });
}

/** A creatine dose of the routine, as its row reads: "Creatine before training, 5 g". */
export function slotLabel(slot: Pick<CreatineSlot, 'when' | 'grams'>): string {
  return t(`nutrition.dose.${slot.when}`, { g: fmtG(slot.grams) });
}

/** A dose as logged: its slot's words when it has one in the routine, else "logged by hand". */
export function doseLabel(dose: CreatineDose, slots: CreatineSlot[]): string {
  const slot = dose.slot ? slots.find((s) => s.id === dose.slot) : undefined;
  return slot ? slotLabel({ when: slot.when, grams: dose.grams }) : t('nutrition.dose.hand', { g: fmtG(dose.grams) });
}

/** "Day 12 of 30", or "Pause: 9 days left" (today counts as a day of the pause). */
export function cycleText(cycle: CreatineCycleDay): string {
  return cycle.phase === 'on' ? t('nutrition.cycle.on', { day: cycle.day, of: cycle.of }) : tn('nutrition.cycle.pause', cycle.of - cycle.day + 1);
}

/** What an entry came from: "Quark, 250 g", "Shake, 2 × portion", or "Protein". */
export function entryLabel(entry: ProteinEntry): string {
  const food = entry.food;
  if (!food) return t('nutrition.entry.plain');
  if (food.portions) return t('nutrition.entry.portions', { name: food.label, n: food.portions });
  if (food.amountG) return t('nutrition.entry.grams', { name: food.label, g: fmtG(food.amountG) });
  return food.label;
}

/** A food's protein figures, as its row in a list shows them. */
export function foodFacts(food: Food): string {
  const parts: string[] = [];
  if (food.proteinPer100) parts.push(t('nutrition.food.per100Short', { g: fmtG(food.proteinPer100) }));
  if (food.proteinPerPortion) {
    parts.push(
      food.portionG
        ? t('nutrition.food.portionShort', { g: fmtG(food.proteinPerPortion), size: fmtG(food.portionG) })
        : t('nutrition.food.perPortionShort', { g: fmtG(food.proteinPerPortion) }),
    );
  }
  return parts.join(' · ');
}

function yesterday(today: string): string {
  const day = new Date(`${today}T12:00:00`);
  day.setDate(day.getDate() - 1);
  return toISODate(day);
}

/** A day as a heading: "Today", "Yesterday", or the date with its weekday. */
export function dayLabel(date: string, today = toISODate()): string {
  if (date === today) return t('nutrition.day.today');
  if (date === yesterday(today)) return t('nutrition.day.yesterday');
  return fmtDate(date, { weekday: 'short', day: 'numeric', month: 'short' });
}

/** A stored 'HH:MM' as the language writes a time of day: "14:05", "2:05 PM". Empty stays empty. */
export function fmtTime(time: string | undefined): string {
  const match = time ? /^(\d{2}):(\d{2})$/.exec(time) : null;
  if (!match) return '';
  return new Date(2000, 0, 1, Number(match[1]), Number(match[2])).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
}

/** The add sheet's date-and-time chip: "Today, 14:05", or just the day for an entry with no time. */
export function whenLabel(date: string, stored: string, today = toISODate()): string {
  const time = fmtTime(stored);
  if (!time) return dayLabel(date, today);
  if (date === today) return t('nutrition.when.today', { time });
  if (date === yesterday(today)) return t('nutrition.when.yesterday', { time });
  return t('nutrition.when.day', { date: fmtDate(date, { day: 'numeric', month: 'short' }), time });
}

/** The reason under the target: "1.6 g × 81 kg (weigh-in 12 Nov)", or "Your own number". */
export function reasonText(reason: TargetReason): string {
  switch (reason.kind) {
    case 'fixed':
      return t('nutrition.reason.fixed');
    case 'noWeight':
      return t('nutrition.card.noWeight');
    case 'perKg': {
      const f = fmtNumber(reason.gPerKg);
      const kg = fmtNumber(Math.round(reason.bodyKg * 10) / 10);
      return reason.weighIn
        ? t('nutrition.reason.perKg', { f, kg, date: fmtDate(reason.weighIn, { day: 'numeric', month: 'short' }) })
        : t('nutrition.reason.perKgNoDate', { f, kg });
    }
  }
}
