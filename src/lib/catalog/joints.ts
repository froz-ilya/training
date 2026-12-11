import type { Exercise, Joint, Muscle } from '../types';

/**
 * How much an exercise loads each joint, for limitations: a sore shoulder pauses what loads it
 * most and asks for care on the rest. These are general starting values, not advice, and the user
 * can move any exercise on a limitation. This table lives apart from the catalogue and from anything
 * stored, so it can change freely. src/lib/catalog/joints.test.ts keeps it in step with the catalogue.
 *
 * Grips of one movement (src/lib/catalog/families.ts) differ where the joint does: a neutral, close or
 * V grip loads the shoulder no more than a wide or overhand one, palms up loads the elbow and the
 * wrist at least as much as palms down, and a machine and its plate-loaded version rate alike.
 * src/lib/catalog/families.test.ts holds every family to that.
 */

export const JOINTS: Joint[] = ['shoulder', 'elbow', 'wrist', 'knee', 'lowerBack', 'hip', 'neck'];

export type Stress = 'high' | 'medium' | 'low';

/** A joint not listed is `low`. */
export type JointStress = Partial<Record<Joint, Stress>>;

/** For ordering: a higher number is more stress. */
export const STRESS_RANK: Record<Stress, number> = { low: 0, medium: 1, high: 2 };

const EXERCISES: [JointStress, string[]][] = [
  // Chest
  // The upper arm goes behind the body under the heaviest loads the shoulder takes; a bar fixes the wrists.
  [{ shoulder: 'high', elbow: 'medium', wrist: 'medium' }, ['barbell-bench-press', 'incline-barbell-press', 'decline-barbell-press']],
  [{ shoulder: 'high', elbow: 'medium' }, ['dumbbell-bench-press', 'incline-dumbbell-press']],
  // Two presses that keep out of the range where the shoulder is loaded most, so they're medium, never
  // low: still a press with the front of the shoulder under load. Palms facing each other let the
  // elbows stay in at about 45°, so the upper arm doesn't flare out and back. From the floor, the
  // upper arms stop on the floor before they go behind the body; the bar still fixes the wrists.
  [{ shoulder: 'medium', elbow: 'medium' }, ['neutral-grip-dumbbell-press', 'dumbbell-floor-press']],
  [{ shoulder: 'medium', elbow: 'medium', wrist: 'medium' }, ['barbell-floor-press']],
  // A machine guides the path, but the upper arm still goes back under the load the same way, so a
  // sore shoulder feels it just as much. Every full-range chest press is high on the shoulder, whatever
  // the kit.
  [{ shoulder: 'high', elbow: 'low' }, ['machine-chest-press', 'plate-loaded-chest-press', 'plate-loaded-incline-press']],
  // The arm opens wide with the weight far from the shoulder.
  [{ shoulder: 'high', elbow: 'low' }, ['pec-deck', 'dumbbell-fly', 'incline-dumbbell-fly', 'cable-crossover']],
  [{ shoulder: 'high', elbow: 'medium', wrist: 'low' }, ['dips']],
  // A press with the body as the weight: the shoulder works as in a bench press, and the hands carry
  // the body bent back at the wrist. Hands up on a bench makes it lighter, not a different movement.
  [{ shoulder: 'high', elbow: 'low', wrist: 'medium' }, ['push-up']],
  [{ shoulder: 'high', wrist: 'medium' }, ['incline-push-up']],

  // Back
  // Hanging with the arms overhead; a wide grip turns the shoulder out the most.
  [{ shoulder: 'medium', elbow: 'medium' }, ['pull-up']],
  [{ shoulder: 'medium', elbow: 'medium', wrist: 'medium' }, ['chin-up']],
  [{ shoulder: 'low', elbow: 'medium' }, ['neutral-grip-pull-up']],
  [{ shoulder: 'low', elbow: 'low' }, ['inverted-row', 'trx-row']],
  [{ shoulder: 'medium', elbow: 'low' }, ['lat-pulldown', 'single-arm-pulldown', 'machine-pulldown', 'selectorized-pulldown']],
  [{ shoulder: 'low', elbow: 'low' }, ['close-grip-pulldown', 'neutral-grip-pulldown']],
  // Palms up loads the elbow and the wrist more than the shoulder.
  [{ shoulder: 'low', elbow: 'medium', wrist: 'medium' }, ['underhand-pulldown']],
  // Straight arms pull down from overhead.
  [{ shoulder: 'medium', elbow: 'low' }, ['straight-arm-pulldown']],
  // Elbows near the body and the chest or the seat holding the torso.
  [{ shoulder: 'low', elbow: 'low' }, ['chest-supported-row', 'neutral-grip-cable-row', 'close-grip-cable-row', 'machine-row', 'single-arm-machine-row']],
  [{ shoulder: 'low', elbow: 'low', lowerBack: 'low' }, ['seated-cable-row', 'single-arm-cable-row', 'dumbbell-row']],
  // Elbows flared out to the side.
  [{ shoulder: 'medium', elbow: 'low' }, ['wide-cable-row', 'upper-back-row']],
  // Bent over with nothing under the chest, the lower back holds the torso up through the set.
  [{ lowerBack: 'high', shoulder: 'low', elbow: 'low' }, ['barbell-row', 't-bar-row']],
  [{ lowerBack: 'high', shoulder: 'low', elbow: 'medium', wrist: 'medium' }, ['underhand-barbell-row']],
  [{ lowerBack: 'high', hip: 'medium', knee: 'low' }, ['deadlift']],
  [{ lowerBack: 'high', hip: 'medium' }, ['romanian-deadlift']],
  [{ lowerBack: 'medium', hip: 'low' }, ['back-extension']],
  [{ neck: 'medium', shoulder: 'low' }, ['shrug']],

  // Legs
  // A bar on the back: the knees bend deep under load and the spine carries all of it.
  [{ knee: 'high', lowerBack: 'high', hip: 'medium' }, ['barbell-squat']],
  [{ knee: 'high', lowerBack: 'medium', wrist: 'medium' }, ['front-squat']],
  // The Smith bar still sits on the spine; a hack squat's pad takes it on the back instead.
  [{ knee: 'high', lowerBack: 'medium' }, ['smith-squat']],
  [{ knee: 'high', lowerBack: 'low' }, ['hack-squat', 'v-squat']],
  [{ knee: 'medium' }, ['bodyweight-squat', 'goblet-squat', 'wall-sit']],
  [{ knee: 'medium', hip: 'medium' }, ['plie-squat']],
  // Deep in the press the pelvis tucks under and the lower back rounds.
  [{ knee: 'high', lowerBack: 'medium', hip: 'medium' }, ['leg-press', 'leg-press-narrow', 'plate-loaded-leg-press']],
  [{ knee: 'high', hip: 'medium' }, ['single-leg-press']],
  // The load sits at the shin, far from the knee.
  [{ knee: 'high' }, ['leg-extension', 'single-leg-extension']],
  [{ knee: 'medium' }, ['lying-leg-curl', 'seated-leg-curl', 'single-leg-lying-curl', 'single-leg-seated-curl']],
  // One leg takes the load with the knee in front of the foot.
  [{ knee: 'high', hip: 'medium' }, ['bulgarian-split-squat', 'lunge', 'smith-lunge', 'pistol-squat']],
  [{ knee: 'medium', hip: 'low' }, ['step-up']],
  [{ hip: 'medium', lowerBack: 'low' }, ['hip-thrust']],
  [{ hip: 'medium' }, ['hip-adductor', 'hip-abductor']],
  // Standing under pads, the spine carries the weight.
  [{ lowerBack: 'medium' }, ['standing-calf-raise', 'smith-calf-raise']],
  [{ knee: 'low' }, ['seated-calf-raise', 'single-leg-calf-raise']],

  // Shoulders
  [{ shoulder: 'high', elbow: 'medium', lowerBack: 'medium', wrist: 'medium' }, ['overhead-press']],
  [{ shoulder: 'high', elbow: 'medium' }, ['dumbbell-shoulder-press', 'machine-shoulder-press', 'smith-shoulder-press']],
  // A long lever straight out from the shoulder.
  [{ shoulder: 'high' }, ['plate-front-raise', 'lateral-raise', 'machine-lateral-raise', 'cable-lateral-raise']],
  [{ shoulder: 'medium' }, ['reverse-pec-deck', 'face-pull']],
  [{ shoulder: 'medium', lowerBack: 'low' }, ['rear-delt-fly']],
  // The arm lifts while turned in, and a fixed bar bends the wrists.
  [{ shoulder: 'high', wrist: 'medium' }, ['upright-row', 'smith-upright-row']],

  // Arms
  [{ elbow: 'medium', wrist: 'medium' }, ['barbell-curl']],
  [{ elbow: 'medium' }, ['dumbbell-curl', 'hammer-curl', 'ez-bar-curl', 'machine-curl', 'cable-curl', 'single-arm-cable-curl', 'concentration-curl']],
  // The arm hangs behind the body, stretching the front of the shoulder.
  [{ elbow: 'medium', shoulder: 'medium' }, ['incline-dumbbell-curl']],
  // The bottom of the curl loads a fully straight elbow.
  [{ elbow: 'high' }, ['preacher-curl']],
  [{ elbow: 'medium' }, ['rope-pushdown', 'cable-pushdown', 'single-arm-pushdown']],
  // Still a dip or a press for the shoulder, with the chest helping.
  [{ elbow: 'medium', shoulder: 'high' }, ['seated-dip-machine']],
  // The elbow bends fully under load; overhead, the shoulder is stretched as well.
  [{ elbow: 'high', wrist: 'medium' }, ['skull-crusher']],
  [{ elbow: 'high', shoulder: 'medium' }, ['overhead-triceps-extension']],
  [{ elbow: 'medium', wrist: 'medium', shoulder: 'high' }, ['close-grip-bench-press']],
  [{ elbow: 'medium', wrist: 'medium', shoulder: 'high' }, ['close-grip-push-up']],
  // The hands behind the body push the shoulder far back and turned in.
  [{ shoulder: 'high', elbow: 'medium', wrist: 'medium' }, ['bench-dip']],
  // The wrist is the joint that moves under the load.
  [{ wrist: 'high' }, ['wrist-curl']],
  [{ wrist: 'high', elbow: 'medium' }, ['reverse-wrist-curl']],
  [{ wrist: 'medium', lowerBack: 'medium', shoulder: 'low' }, ['farmers-walk']],

  // Abs
  // Hands behind the head pull on the neck.
  [{ neck: 'medium', lowerBack: 'low' }, ['crunch', 'decline-crunch']],
  [{ lowerBack: 'low' }, ['cable-crunch', 'ab-machine', 'plank']],
  [{ lowerBack: 'medium' }, ['oblique-machine', 'russian-twist', 'v-up']],
  [{ shoulder: 'medium', hip: 'low', wrist: 'low' }, ['hanging-leg-raise']],
  [{ shoulder: 'low', hip: 'low', lowerBack: 'low' }, ['captains-chair-leg-raise']],
  // The whole body held straight from the shoulders, the lower back holding the line.
  [{ lowerBack: 'high', shoulder: 'medium', neck: 'medium' }, ['dragon-flag', 'dragon-flag-hold']],
  [{ wrist: 'medium', shoulder: 'medium' }, ['trx-knee-tuck', 'plank-step-up']],
  [{ wrist: 'medium', shoulder: 'low', hip: 'low' }, ['mountain-climber']],
  [{ wrist: 'medium', shoulder: 'low' }, ['high-plank']],

  // Cardio
  [{ knee: 'medium', hip: 'low' }, ['treadmill', 'jumping-jack']],
  [{ knee: 'low' }, ['elliptical', 'exercise-bike']],
  [{ lowerBack: 'medium', knee: 'low' }, ['rowing-machine']],

  // Whole body
  // Each rep has a push-up in it.
  [{ wrist: 'medium', knee: 'medium', shoulder: 'high', lowerBack: 'low' }, ['burpee']],
  [{ lowerBack: 'high', hip: 'medium' }, ['kettlebell-swing']],
  [{ shoulder: 'high', lowerBack: 'high', elbow: 'medium', wrist: 'medium', knee: 'medium' }, ['clean-and-press']],
];

export const CATALOG_JOINTS = new Map(EXERCISES.flatMap(([stress, ids]) => ids.map((id) => [id, stress] as const)));

/** The ids listed more than once, which the test keeps empty: a later entry would hide an earlier one. */
export const DUPLICATE_JOINT_IDS = EXERCISES.flatMap(([, ids]) => ids).filter((id, i, all) => all.indexOf(id) !== i);

/** A user's own exercise has only a muscle and `compound` to go by, so this is the usual way of training it. */
const BY_MUSCLE: Record<Muscle, { compound: JointStress; isolation: JointStress }> = {
  // Chest work is mostly full-range pressing or flying, both high on the shoulder, so a shoulder pause
  // stops a user's own chest exercise: the app can't tell a floor press from a bench press by its name.
  chest: { compound: { shoulder: 'high', elbow: 'medium' }, isolation: { shoulder: 'high' } },
  back: { compound: { shoulder: 'medium', elbow: 'low', lowerBack: 'medium' }, isolation: { shoulder: 'low' } },
  shoulders: { compound: { shoulder: 'medium', elbow: 'medium' }, isolation: { shoulder: 'medium' } },
  biceps: { compound: { elbow: 'medium' }, isolation: { elbow: 'medium' } },
  triceps: { compound: { elbow: 'medium', shoulder: 'medium' }, isolation: { elbow: 'medium' } },
  forearms: { compound: { wrist: 'medium' }, isolation: { wrist: 'medium' } },
  legs: { compound: { knee: 'medium', hip: 'medium', lowerBack: 'low' }, isolation: { knee: 'medium' } },
  glutes: { compound: { hip: 'medium', lowerBack: 'low' }, isolation: { hip: 'medium' } },
  calves: { compound: {}, isolation: {} },
  abs: { compound: { lowerBack: 'low' }, isolation: { lowerBack: 'low' } },
  cardio: { compound: { knee: 'low' }, isolation: { knee: 'low' } },
  fullBody: { compound: { shoulder: 'medium', knee: 'medium', lowerBack: 'medium' }, isolation: { lowerBack: 'low' } },
};

export function jointStress(exercise: Pick<Exercise, 'id' | 'muscle' | 'compound'>): JointStress {
  const listed = CATALOG_JOINTS.get(exercise.id);
  if (listed) return listed;
  // This runs while a page draws, and a damaged backup can put anything in `muscle`.
  const usual = BY_MUSCLE[exercise.muscle];
  if (!usual) return {};
  return exercise.compound ? usual.compound : usual.isolation;
}

/** The stress on one joint; a joint not listed is `low`. */
export function stressOn(exercise: Pick<Exercise, 'id' | 'muscle' | 'compound'>, joint: Joint): Stress {
  return jointStress(exercise)[joint] ?? 'low';
}

export function atLeast(stress: Stress, min: Stress): boolean {
  return STRESS_RANK[stress] >= STRESS_RANK[min];
}

/** The joints an exercise loads at `min` or more, in `JOINTS` order. */
export function stressedJoints(exercise: Pick<Exercise, 'id' | 'muscle' | 'compound'>, min: Stress): Joint[] {
  return JOINTS.filter((joint) => atLeast(stressOn(exercise, joint), min));
}

/** The exercises that load `joint` at `min` or more, in their own order. */
export function stressing<E extends Pick<Exercise, 'id' | 'muscle' | 'compound'>>(exercises: E[], joint: Joint, min: Stress): E[] {
  return exercises.filter((exercise) => atLeast(stressOn(exercise, joint), min));
}
