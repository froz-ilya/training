import type { Exercise } from '../types';

/**
 * Gym equipment, and what each catalogue exercise needs of it. The ids are stored as the keys of a
 * gym's checklist answers (`Gym.gear`), so an id never changes and is never reused; names live in
 * src/lib/i18n/messages/gym.ts (`gym.gear.<id>`). Which exercises need what lives apart from
 * anything stored, so it can change freely. src/lib/catalog/gear.test.ts keeps it in step with the
 * catalogue.
 */

export const GEAR_IDS = [
  'dumbbells',
  'barbell',
  'kettlebells',
  'squat-rack',
  'flat-bench',
  'adjustable-bench',
  'decline-bench',
  'preacher-bench',
  'back-extension',
  'cable',
  'lat-pulldown',
  'cable-row',
  'smith',
  'leg-press',
  'hack-squat',
  'leg-extension',
  'leg-curl',
  'hip-machine',
  'calf-machine',
  'chest-press',
  'pec-deck',
  'shoulder-machines',
  'back-machines',
  'arm-machines',
  'ab-machine',
  'pull-up-bar',
  'dip-bars',
  'trx',
  'cardio',
] as const;

export type GearId = (typeof GEAR_IDS)[number];

/** The checklist's sections, in the order the gym screen shows them. */
export const GEAR_SECTIONS: { id: 'free' | 'benches' | 'cable' | 'legs' | 'upper' | 'other'; gear: GearId[] }[] = [
  { id: 'free', gear: ['dumbbells', 'barbell', 'kettlebells'] },
  { id: 'benches', gear: ['squat-rack', 'flat-bench', 'adjustable-bench', 'decline-bench', 'preacher-bench', 'back-extension'] },
  { id: 'cable', gear: ['cable', 'lat-pulldown', 'cable-row', 'smith'] },
  { id: 'legs', gear: ['leg-press', 'hack-squat', 'leg-extension', 'leg-curl', 'hip-machine', 'calf-machine'] },
  { id: 'upper', gear: ['chest-press', 'pec-deck', 'shoulder-machines', 'back-machines', 'arm-machines', 'ab-machine'] },
  { id: 'other', gear: ['pull-up-bar', 'dip-bars', 'trx', 'cardio'] },
];

/** Exercises by everything they need. Bodyweight work on the floor needs nothing and isn't listed. */
const NEEDS: [GearId[], string[]][] = [
  [['barbell', 'flat-bench'], ['barbell-bench-press', 'close-grip-bench-press', 'skull-crusher', 'hip-thrust']],
  [['barbell', 'adjustable-bench'], ['incline-barbell-press']],
  [['barbell', 'decline-bench'], ['decline-barbell-press']],
  // A floor press starts from the rack's safeties set low, since the bar can't be pulled off the floor.
  [['barbell', 'squat-rack'], ['barbell-squat', 'front-squat', 'overhead-press', 'inverted-row', 'barbell-floor-press']],
  [['barbell', 'preacher-bench'], ['preacher-curl']],
  [['barbell'], ['barbell-row', 't-bar-row', 'underhand-barbell-row', 'deadlift', 'romanian-deadlift', 'upright-row', 'barbell-curl', 'ez-bar-curl', 'clean-and-press', 'plate-front-raise']],

  [['dumbbells', 'flat-bench'], ['dumbbell-bench-press', 'neutral-grip-dumbbell-press', 'dumbbell-fly', 'dumbbell-row', 'bulgarian-split-squat', 'step-up']],
  [['dumbbells', 'adjustable-bench'], ['incline-dumbbell-press', 'incline-dumbbell-fly', 'dumbbell-shoulder-press', 'incline-dumbbell-curl']],
  [
    ['dumbbells'],
    [
      // On the floor, so no bench.
      'dumbbell-floor-press',
      'shrug',
      'plie-squat',
      'goblet-squat',
      'lunge',
      'lateral-raise',
      'rear-delt-fly',
      'dumbbell-curl',
      'hammer-curl',
      'concentration-curl',
      'overhead-triceps-extension',
      'wrist-curl',
      'reverse-wrist-curl',
      'farmers-walk',
    ],
  ],
  [['kettlebells'], ['kettlebell-swing']],

  [['flat-bench'], ['bench-dip', 'dragon-flag', 'dragon-flag-hold']],
  [['decline-bench'], ['decline-crunch']],
  [['back-extension'], ['back-extension']],

  [['cable'], ['cable-crossover', 'straight-arm-pulldown', 'cable-lateral-raise', 'face-pull', 'cable-curl', 'single-arm-cable-curl', 'rope-pushdown', 'cable-pushdown', 'single-arm-pushdown', 'cable-crunch']],
  [['lat-pulldown'], ['lat-pulldown', 'single-arm-pulldown', 'close-grip-pulldown', 'neutral-grip-pulldown', 'underhand-pulldown']],
  [['cable-row'], ['seated-cable-row', 'single-arm-cable-row', 'wide-cable-row', 'neutral-grip-cable-row', 'close-grip-cable-row']],
  [['smith'], ['smith-squat', 'smith-lunge', 'smith-calf-raise', 'smith-shoulder-press', 'smith-upright-row']],

  [['leg-press'], ['leg-press', 'leg-press-narrow', 'plate-loaded-leg-press', 'single-leg-press']],
  [['hack-squat'], ['hack-squat', 'v-squat']],
  [['leg-extension'], ['leg-extension', 'single-leg-extension']],
  [['leg-curl'], ['lying-leg-curl', 'seated-leg-curl', 'single-leg-lying-curl', 'single-leg-seated-curl']],
  [['hip-machine'], ['hip-adductor', 'hip-abductor']],
  [['calf-machine'], ['standing-calf-raise', 'seated-calf-raise', 'single-leg-calf-raise']],

  [['chest-press'], ['machine-chest-press', 'plate-loaded-chest-press', 'plate-loaded-incline-press']],
  [['pec-deck'], ['pec-deck', 'reverse-pec-deck']],
  [['shoulder-machines'], ['machine-shoulder-press', 'machine-lateral-raise']],
  [['back-machines'], ['machine-pulldown', 'selectorized-pulldown', 'chest-supported-row', 'upper-back-row', 'machine-row', 'single-arm-machine-row']],
  [['arm-machines'], ['machine-curl', 'seated-dip-machine']],
  [['ab-machine'], ['ab-machine', 'oblique-machine']],

  [['pull-up-bar'], ['pull-up', 'chin-up', 'neutral-grip-pull-up', 'hanging-leg-raise']],
  [['dip-bars'], ['dips', 'captains-chair-leg-raise']],
  [['trx'], ['trx-row', 'trx-knee-tuck']],
  [['cardio'], ['treadmill', 'elliptical', 'exercise-bike', 'rowing-machine']],
];

/** Catalogue exercises that need nothing a gym has: work on the floor or against a wall. */
export const NEEDS_NOTHING: readonly string[] = [
  'push-up',
  'close-grip-push-up',
  'incline-push-up',
  'bodyweight-squat',
  'pistol-squat',
  'wall-sit',
  'crunch',
  'plank-step-up',
  'v-up',
  'mountain-climber',
  'russian-twist',
  'plank',
  'high-plank',
  'jumping-jack',
  'burpee',
];

export const CATALOG_GEAR: ReadonlyMap<string, readonly GearId[]> = new Map([
  ...NEEDS.flatMap(([gear, ids]) => ids.map((id): [string, GearId[]] => [id, gear])),
  ...NEEDS_NOTHING.map((id): [string, GearId[]] => [id, []]),
]);

/**
 * What an exercise needs, all of it. A user's own exercise needs nothing the checklist can tell:
 * only its history and "This gym doesn't have it" say where it can be done.
 */
export const gearOf = (exercise: Pick<Exercise, 'id'>): readonly GearId[] => CATALOG_GEAR.get(exercise.id) ?? [];

export const isGearId = (id: string): id is GearId => (GEAR_IDS as readonly string[]).includes(id);

/**
 * Line drawings, one per gear: SVG path data on a 24 × 24 grid, drawn with a 1.75 stroke, round
 * caps and joins, no fill. Made for the app; never a manufacturer's picture (CLAUDE.md).
 */
export const GEAR_ICONS: Record<GearId, string> = {
  dumbbells: 'M4 10v4M7 8v8M17 8v8M20 10v4M7 12h10',
  barbell: 'M2 12h20M5 8v8M8 6v12M16 6v12M19 8v8',
  kettlebells: 'M9 8a3 3 0 016 0M8.5 8h7M12 9.5a5.5 5.5 0 105.5 5.5A5.5 5.5 0 0012 9.5z',
  'squat-rack': 'M6 3v18M18 3v18M3 21h6M15 21h6M3 9h18M6 13h3M15 13h3',
  'flat-bench': 'M3 12h18M6 12v7M18 12v7M4 19h4M16 19h4',
  'adjustable-bench': 'M3 15h9l6-8M6 15v5M11 15v5M15 11l3 9',
  'decline-bench': 'M3 9l12 5h6M6 10v10M15 14v6M18 14v6',
  'preacher-bench': 'M5 20V12h6l5-6M8 12v8M14 20l2-6M16 6l3 2',
  'back-extension': 'M4 20l6-10h6M10 10l-2 10M16 10l2 4M18 14v6M13 6h4',
  cable: 'M4 3v18M20 3v18M4 3h16M8 3v7M16 3v7M6.5 12h3M14.5 12h3M4 21h16',
  'lat-pulldown': 'M6 21V3M6 3h12M15 3v6M11 9h8M8 15h6M8 21h8',
  'cable-row': 'M3 18h18M5 18V8M5 10h8M13 10l3 4M9 14h6M19 18v-6',
  smith: 'M5 3v18M19 3v18M3 21h18M2 10h20M7 7.5v5M17 7.5v5',
  'leg-press': 'M3 20h18M5 20l3-6h5M13 14l4-7 3 1.5-4 7M10 14v-3',
  'hack-squat': 'M4 20h16M7 20l6-14M10 13h6M16 13l2 7M13 6h4',
  'leg-extension': 'M5 4v10h7M5 14v6M12 14v6M12 14l5 3M17 17h2.5',
  'leg-curl': 'M3 13h12M5 13v7M13 13v7M15 13l4-3M19 10v-2M3 10h3',
  'hip-machine': 'M12 4v8M8 12h8M8 12l-4 7M16 12l4 7M3 19h3M18 19h3',
  'calf-machine': 'M8 3v6h8V3M8 9l1 9M16 9l-1 9M5 18h14M7 21h10',
  'chest-press': 'M6 21V5h4v8M6 13h4M10 9h6M16 6v6M4 21h8M18 4v10',
  'pec-deck': 'M12 3v18M8 21h8M12 7c-4 0-7 2-8 5M12 7c4 0 7 2 8 5M4 12v3M20 12v3',
  'shoulder-machines': 'M8 21V9h4M8 13h4M12 9V5h6M18 3v6M14 5V3M5 21h8',
  'back-machines': 'M5 21V5M5 9h6M11 9l5 4M16 13h3M5 15h6M3 21h10M19 9v8',
  'arm-machines': 'M5 20v-8h7M8 12v8M12 12l4-6M16 6h3M3 20h10M14 14l4 2',
  'ab-machine': 'M6 21V8M6 8h6M12 8l4 6M6 14h6M4 21h6M16 14h3',
  'pull-up-bar': 'M3 5h18M6 5v16M18 5v16M10 5v4M14 5v4M10 9h4',
  'dip-bars': 'M3 4h18M6 4v17M18 4v17M9 12h6M9 12v9M15 12v9',
  trx: 'M12 2v4M12 6l-4 12M12 6l4 12M6 18h4M14 18h4',
  cardio: 'M3 18h18M5 18l2-10h8l4 10M9 8V5h4M10 13h6',
};
