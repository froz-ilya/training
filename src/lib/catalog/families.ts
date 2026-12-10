/**
 * Families: catalogue exercises that are one movement done with another grip, handle or machine.
 * Each stays its own exercise id with its own progression, records and suggestions; a family only
 * links them, so the exercise page can show the others and a stand-in or a replacement can prefer
 * one. What changes the muscles is a family member; what only changes the numbers is a machine
 * (src/lib/machines.ts). Catalogue ids that only differ in the numbers (a selectorized and a
 * plate-loaded press) stay separate ids, since ids never change, and join here as `'machine'` and
 * `'plateLoaded'`.
 *
 * Single-limb versions (src/lib/catalog/singleLimb.ts) aren't members: they're the same exercise on
 * the same machine, and never stand in for it. Nothing here is stored, so the table can change
 * freely. src/lib/catalog/families.test.ts keeps it in step with the catalogue.
 */

export type Grip =
  | 'wide'
  | 'close'
  | 'neutral'
  | 'underhand'
  | 'overhand'
  | 'vBar'
  | 'bar'
  | 'ez'
  | 'hammer'
  | 'rope'
  | 'dumbbell'
  | 'cable'
  | 'narrow'
  | 'machine'
  | 'plateLoaded'
  | 'floor';

export const GRIPS: Grip[] = ['wide', 'close', 'neutral', 'underhand', 'overhand', 'vBar', 'bar', 'ez', 'hammer', 'rope', 'dumbbell', 'cable', 'narrow', 'machine', 'plateLoaded', 'floor'];

export interface Family {
  id: string;
  members: { exerciseId: string; grip: Grip }[];
}

const family = (id: string, members: [exerciseId: string, grip: Grip][]): Family => ({
  id,
  members: members.map(([exerciseId, grip]) => ({ exerciseId, grip })),
});

export const FAMILIES: Family[] = [
  family('pull-up', [
    ['pull-up', 'overhand'],
    ['chin-up', 'underhand'],
    ['neutral-grip-pull-up', 'neutral'],
  ]),
  // Grips on the cable station only: a pulldown machine, selectorized or plate-loaded, is another exercise.
  family('pulldown', [
    ['lat-pulldown', 'wide'],
    ['close-grip-pulldown', 'close'],
    ['neutral-grip-pulldown', 'neutral'],
    ['underhand-pulldown', 'underhand'],
  ]),
  family('cable-row', [
    ['seated-cable-row', 'vBar'],
    ['wide-cable-row', 'wide'],
    ['close-grip-cable-row', 'close'],
    ['neutral-grip-cable-row', 'neutral'],
  ]),
  family('machine-row', [
    ['chest-supported-row', 'machine'],
    ['machine-row', 'plateLoaded'],
  ]),
  family('barbell-row', [
    ['barbell-row', 'overhand'],
    ['underhand-barbell-row', 'underhand'],
  ]),
  // A neutral grip and a floor press keep the shoulder out of the end of the range.
  family('dumbbell-press', [
    ['dumbbell-bench-press', 'overhand'],
    ['neutral-grip-dumbbell-press', 'neutral'],
    ['dumbbell-floor-press', 'floor'],
  ]),
  family('barbell-press', [
    ['barbell-bench-press', 'overhand'],
    ['barbell-floor-press', 'floor'],
  ]),
  family('chest-press', [
    ['machine-chest-press', 'machine'],
    ['plate-loaded-chest-press', 'plateLoaded'],
  ]),
  family('leg-press', [
    ['leg-press', 'machine'],
    ['leg-press-narrow', 'narrow'],
    ['plate-loaded-leg-press', 'plateLoaded'],
  ]),
  family('curl', [
    ['barbell-curl', 'bar'],
    ['ez-bar-curl', 'ez'],
    ['dumbbell-curl', 'dumbbell'],
    ['hammer-curl', 'hammer'],
    ['cable-curl', 'cable'],
  ]),
  family('pushdown', [
    ['cable-pushdown', 'bar'],
    ['rope-pushdown', 'rope'],
  ]),
];

const BY_EXERCISE = new Map(FAMILIES.flatMap((f) => f.members.map((m) => [m.exerciseId, f] as const)));

/** The family an exercise belongs to; none for most, and for every user's own exercise. */
export function familyOf(id: string): Family | undefined {
  return BY_EXERCISE.get(id);
}

/** The other members of an exercise's family, in the family's order. */
export function siblings(id: string): string[] {
  return familyOf(id)?.members.flatMap((m) => (m.exerciseId === id ? [] : [m.exerciseId])) ?? [];
}

/** The grip an exercise is done with, when it's in a family. */
export function gripOf(id: string): Grip | undefined {
  return familyOf(id)?.members.find((m) => m.exerciseId === id)?.grip;
}
