import type { BodyRegion, Exercise, Muscle } from '../types';

/**
 * Which parts of the body an exercise works. `Muscle` is too coarse for a body map: a lateral raise
 * and a face pull are both "shoulders". This table lives apart from the catalogue and from anything
 * stored, so it can change freely. src/lib/catalog/regions.test.ts keeps it in step with the catalogue.
 */

export const BODY_REGIONS: BodyRegion[] = [
  'chest',
  'frontDelts',
  'sideDelts',
  'rearDelts',
  'upperBack',
  'lats',
  'lowerBack',
  'biceps',
  'triceps',
  'forearms',
  'abs',
  'glutes',
  'quads',
  'hamstrings',
  'calves',
];

/** The muscle each region is part of, as the catalogue files its exercises. */
export const MUSCLE_OF: Record<BodyRegion, Muscle> = {
  chest: 'chest',
  frontDelts: 'shoulders',
  sideDelts: 'shoulders',
  rearDelts: 'shoulders',
  upperBack: 'back',
  lats: 'back',
  lowerBack: 'back',
  biceps: 'biceps',
  triceps: 'triceps',
  forearms: 'forearms',
  abs: 'abs',
  glutes: 'glutes',
  quads: 'legs',
  hamstrings: 'legs',
  calves: 'calves',
};

/**
 * How much of a set counts for a region. 1: what the exercise is for. 0.5: a helper that does real
 * work. 0.25: a region that holds the body steady or grips, and tires a little. Starting values.
 */
export type RegionWeight = 1 | 0.5 | 0.25;
export type RegionWeights = Partial<Record<BodyRegion, RegionWeight>>;

export interface RegionWork {
  /** Every count of sets per region reads these, through weightOf(). */
  weights: RegionWeights;
  /** The regions at 1. */
  main: BodyRegion[];
  /** Regions that do real work but aren't what the exercise is for: the rest. */
  helpers: BodyRegion[];
}

/** `main` and `helpers` come from the weights, in the order they're listed, so the two can never disagree. */
export function fromWeights(weights: RegionWeights): RegionWork {
  const listed = Object.keys(weights) as BodyRegion[];
  return { weights, main: listed.filter((region) => weights[region] === 1), helpers: listed.filter((region) => weights[region] !== 1) };
}

/** What a set of an exercise counts for in a region: 0 when it doesn't work it. */
export const weightOf = (work: RegionWork, region: BodyRegion): number => work.weights[region] ?? 0;

/** Main regions at 1, helpers at 0.5, and `light` ones at 0.25. */
function work(main: BodyRegion[], helpers: BodyRegion[] = [], light: BodyRegion[] = []): RegionWork {
  const weights: RegionWeights = {};
  for (const [regions, weight] of [[main, 1], [helpers, 0.5], [light, 0.25]] as const) {
    for (const region of regions) weights[region] ??= weight;
  }
  return fromWeights(weights);
}

const NONE = work([]);
const CHEST_PRESS = work(['chest'], ['triceps', 'frontDelts']);
const NARROW_PRESS = work(['triceps'], ['chest', 'frontDelts']);
const PULLDOWN = work(['lats'], ['biceps', 'upperBack']);
/** The grip holds the body, so the forearms tire a little. */
const PULL_UP = work(['lats'], ['biceps', 'upperBack'], ['forearms']);
const ROW = work(['lats', 'upperBack'], ['biceps', 'rearDelts']);
/** With nothing under the chest, the lower back holds the torso up through the whole set. */
const BENT_ROW = work(ROW.main, ROW.helpers, ['lowerBack']);
const SQUAT = work(['quads'], ['glutes']);
/** A bar on the back or the front: the lower back holds the torso upright. */
const BAR_SQUAT = work(SQUAT.main, SQUAT.helpers, ['lowerBack']);
/** A deep or wide squat, one leg, a split stance or a step-up: the hip does as much as the knee. */
const HIP_SQUAT = work(['quads', 'glutes']);
const HIP_BAR_SQUAT = work(HIP_SQUAT.main, [], ['lowerBack']);
const SHOULDER_PRESS = work(['frontDelts'], ['sideDelts', 'triceps']);
const UPRIGHT_ROW = work(['sideDelts'], ['upperBack', 'biceps']);
const REAR_DELTS = work(['rearDelts'], ['upperBack']);

const EXERCISES: [RegionWork, string[]][] = [
  [
    CHEST_PRESS,
    [
      'barbell-bench-press',
      'incline-barbell-press',
      'decline-barbell-press',
      'dumbbell-bench-press',
      'neutral-grip-dumbbell-press',
      'dumbbell-floor-press',
      'barbell-floor-press',
      'incline-dumbbell-press',
      'machine-chest-press',
      'plate-loaded-chest-press',
      'plate-loaded-incline-press',
      'dips',
      'push-up',
      'incline-push-up',
    ],
  ],
  [work(['chest']), ['pec-deck', 'dumbbell-fly', 'incline-dumbbell-fly', 'cable-crossover']],
  [PULL_UP, ['pull-up', 'chin-up', 'neutral-grip-pull-up']],
  [PULLDOWN, ['lat-pulldown', 'close-grip-pulldown', 'machine-pulldown', 'selectorized-pulldown', 'neutral-grip-pulldown', 'underhand-pulldown', 'single-arm-pulldown']],
  [work(['lats']), ['straight-arm-pulldown']],
  [
    ROW,
    [
      'inverted-row',
      'trx-row',
      'seated-cable-row',
      'single-arm-cable-row',
      'chest-supported-row',
      'wide-cable-row',
      'neutral-grip-cable-row',
      'close-grip-cable-row',
      'machine-row',
      'single-arm-machine-row',
      'dumbbell-row',
    ],
  ],
  [BENT_ROW, ['barbell-row', 't-bar-row', 'underhand-barbell-row']],
  [work(['upperBack'], ['rearDelts', 'lats', 'biceps']), ['upper-back-row']],
  [work(['upperBack']), ['shrug']],
  [work(['lowerBack', 'glutes', 'hamstrings'], ['quads', 'upperBack', 'forearms']), ['deadlift']],
  [work(['hamstrings', 'glutes'], ['lowerBack']), ['romanian-deadlift']],
  [work(['lowerBack'], ['glutes', 'hamstrings']), ['back-extension']],
  [
    SQUAT,
    [
      'smith-squat',
      'bodyweight-squat',
      'goblet-squat',
      'hack-squat',
      'v-squat',
      'leg-press',
      'leg-press-narrow',
      'plate-loaded-leg-press',
      'single-leg-press',
    ],
  ],
  [BAR_SQUAT, ['front-squat']],
  [HIP_BAR_SQUAT, ['barbell-squat']],
  [HIP_SQUAT, ['plie-squat', 'bulgarian-split-squat', 'lunge', 'smith-lunge', 'pistol-squat', 'step-up']],
  [work(['quads']), ['leg-extension', 'single-leg-extension', 'wall-sit']],
  [work(['hamstrings']), ['lying-leg-curl', 'seated-leg-curl', 'single-leg-lying-curl', 'single-leg-seated-curl']],
  [work(['glutes'], ['hamstrings']), ['hip-thrust']],
  [work(['glutes']), ['hip-abductor']],
  // The inner thigh has no region of its own, and sits beside the quads on the map.
  [work([], ['quads']), ['hip-adductor']],
  [work(['calves']), ['standing-calf-raise', 'smith-calf-raise', 'seated-calf-raise', 'single-leg-calf-raise']],
  [SHOULDER_PRESS, ['overhead-press', 'dumbbell-shoulder-press', 'machine-shoulder-press', 'smith-shoulder-press']],
  [work(['frontDelts']), ['plate-front-raise']],
  [work(['sideDelts']), ['lateral-raise', 'machine-lateral-raise', 'cable-lateral-raise']],
  [REAR_DELTS, ['rear-delt-fly', 'reverse-pec-deck', 'face-pull']],
  [UPRIGHT_ROW, ['upright-row', 'smith-upright-row']],
  [work(['biceps']), ['barbell-curl', 'dumbbell-curl', 'incline-dumbbell-curl', 'preacher-curl', 'ez-bar-curl', 'machine-curl', 'cable-curl', 'single-arm-cable-curl', 'concentration-curl']],
  [work(['biceps'], ['forearms']), ['hammer-curl']],
  [work(['triceps']), ['rope-pushdown', 'cable-pushdown', 'single-arm-pushdown', 'skull-crusher', 'overhead-triceps-extension']],
  [NARROW_PRESS, ['seated-dip-machine', 'close-grip-bench-press', 'close-grip-push-up']],
  [work(['triceps'], ['frontDelts']), ['bench-dip']],
  [work(['forearms']), ['wrist-curl', 'reverse-wrist-curl']],
  [work(['forearms'], ['upperBack']), ['farmers-walk']],
  [
    work(['abs']),
    [
      'crunch',
      'plank-step-up',
      'decline-crunch',
      'cable-crunch',
      'ab-machine',
      'oblique-machine',
      'captains-chair-leg-raise',
      'dragon-flag',
      'dragon-flag-hold',
      'v-up',
      'trx-knee-tuck',
      'mountain-climber',
      'russian-twist',
      'plank',
      'high-plank',
    ],
  ],
  [work(['abs'], [], ['forearms']), ['hanging-leg-raise']],
  [NONE, ['treadmill', 'elliptical', 'exercise-bike', 'rowing-machine', 'jumping-jack']],
  [work([], ['chest', 'quads', 'abs']), ['burpee']],
  [work(['glutes'], ['hamstrings', 'lowerBack']), ['kettlebell-swing']],
  [work([], ['quads', 'glutes', 'lowerBack', 'upperBack', 'frontDelts', 'triceps']), ['clean-and-press']],
];

export const CATALOG_REGIONS = new Map(EXERCISES.flatMap(([regions, ids]) => ids.map((id) => [id, regions] as const)));

/** A user's own exercise has only a muscle to go by, so this is the usual way of training it. */
const BY_MUSCLE: Record<Muscle, RegionWork> = {
  chest: work(['chest']),
  back: work(['lats'], ['upperBack']),
  shoulders: work(['sideDelts'], ['frontDelts', 'rearDelts']),
  biceps: work(['biceps']),
  triceps: work(['triceps']),
  forearms: work(['forearms']),
  legs: work(['quads'], ['hamstrings', 'glutes']),
  glutes: work(['glutes']),
  calves: work(['calves']),
  abs: work(['abs']),
  cardio: NONE,
  fullBody: NONE,
};

export function regionsOf(exercise: Pick<Exercise, 'id' | 'muscle' | 'helpers'>): RegionWork {
  const listed = CATALOG_REGIONS.get(exercise.id);
  if (listed) return listed;
  const { main, helpers } = BY_MUSCLE[exercise.muscle];
  // This runs while a page draws, and a damaged backup can put anything in `helpers`.
  const own = Array.isArray(exercise.helpers) ? exercise.helpers : [];
  const extra = own.flatMap((muscle) => BY_MUSCLE[muscle]?.main ?? []);
  return work(main, [...helpers, ...extra].filter((region) => !main.includes(region)));
}

/** What several exercises come to together: each region at the most any of them gives it, so it's main if any is mainly for it. */
export function combinedWork(list: RegionWork[]): RegionWork {
  const weights: RegionWeights = {};
  for (const region of BODY_REGIONS) {
    const most = Math.max(0, ...list.map((one) => weightOf(one, region)));
    if (most) weights[region] = most as RegionWeight;
  }
  return fromWeights(weights);
}

/** How hard an exercise works a region. A region with no level isn't worked. */
export type RegionLevel = 'main' | 'helper';
export type RegionLevels = Partial<Record<BodyRegion, RegionLevel>>;

export function regionLevels({ main, helpers }: Pick<RegionWork, 'main' | 'helpers'>): RegionLevels {
  const levels: RegionLevels = {};
  for (const region of helpers) levels[region] = 'helper';
  for (const region of main) levels[region] = 'main';
  return levels;
}
