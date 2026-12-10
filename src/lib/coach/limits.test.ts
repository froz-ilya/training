import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog/exercises';
import { regionsOf } from '../catalog/regions';
import { stressOn } from '../catalog/joints';
import { toISODate } from '../dates';
import { db } from '../db/schema';
import { dismissPainHint, readPainHintDismissed } from '../limitations';
import { settings } from '../settings.svelte';
import type { Exercise, ExerciseNote, Limitation, WorkoutSet } from '../types';
import { regionStatus } from './balance';
import { loadExerciseView, loadLimitations, loadNextWorkout, loadSkippedRotation, loadProgress, unsuggestedIds } from './data';
import {
  activeOn,
  choiceOf,
  goalsWithPauses,
  limitationPreview,
  limitEffect,
  limitState,
  NO_LIMITS,
  painHint,
  pausedRegions,
  regionsPausedBy,
  ruleChoice,
  SHOULDER_RETURN_SESSIONS,
  notOffered,
  offerPreview,
  shoulderWaiting,
  unsuggested,
  withChoice,
  type DoneSet,
  type LimitState,
} from './limits';
import { nextKey, overdueKey, planNextType, type RotationWorkout } from './next';
import { findStandIn, replacementOptions } from './standIn';
import type { Session } from './strength';
import { suggestSets } from './suggest';

const exercises = new Map<string, Exercise>(CATALOG.map((e) => [e.id, e]));
const get = (id: string) => exercises.get(id)!;

/** A Monday. */
const TODAY = '2026-03-02';
const pace = { today: TODAY, perWeek: 3 };

function daysBefore(days: number, from = TODAY): string {
  const d = new Date(`${from}T12:00:00`);
  d.setDate(d.getDate() - days);
  return toISODate(d);
}

const on = (daysAgo: number, exerciseIds: string[], sets = 3): RotationWorkout => {
  const date = daysBefore(daysAgo);
  return { id: date, date, exerciseIds, workSets: Object.fromEntries(exerciseIds.map((id) => [id, sets])) };
};

const shoulderPause: Limitation = { id: 'l1', joint: 'shoulder', level: 'pause', from: daysBefore(14) };
const shoulderCareful: Limitation = { id: 'l2', joint: 'shoulder', level: 'careful', from: daysBefore(14) };
const kneePause: Limitation = { id: 'l3', joint: 'knee', level: 'pause', from: daysBefore(14) };
/** A pause where the user switched on every medium exercise for the joint, so any of them may stand in. */
const offerMedium = (limitation: Limitation): Limitation => ({
  ...limitation,
  exercises: Object.fromEntries(CATALOG.filter((e) => stressOn(e, limitation.joint) === 'medium').map((e) => [e.id, 'careful' as const])),
});
/** Presses that keep out of the range where the shoulder is loaded most: medium on it, never high. */
const SHORT_RANGE = ['neutral-grip-dumbbell-press', 'dumbbell-floor-press', 'barbell-floor-press'];
/** A shoulder pause where the user switched on two gentle presses. */
const offerTwo: Limitation = { ...shoulderPause, exercises: { 'neutral-grip-dumbbell-press': 'careful', 'dumbbell-floor-press': 'careful' } };
/** All three switched on. */
const offerShortRange: Limitation = { ...shoulderPause, exercises: Object.fromEntries(SHORT_RANGE.map((id) => [id, 'careful' as const])) };
const doneSets = (ids: string[]): DoneSet[] => ids.map((exerciseId) => ({ workoutId: 'w', date: daysBefore(20), exerciseId }));

/** Chest and shoulders, where most of the work loads the shoulder hard and has nothing to stand in. */
const PUSH = ['barbell-bench-press', 'pec-deck', 'overhead-press', 'lateral-raise', 'cable-crossover'];
/** Chest work with machines to stand in for the free weights. */
const CHEST = ['barbell-bench-press', 'incline-dumbbell-press', 'machine-chest-press', 'pec-deck', 'cable-crossover'];
const BACK = ['seated-cable-row', 'close-grip-pulldown', 'chest-supported-row', 'neutral-grip-cable-row', 'barbell-curl'];
const LEGS = ['barbell-squat', 'leg-press', 'lying-leg-curl', 'leg-extension', 'seated-leg-curl'];

const state = (limitations: Limitation[]): LimitState => limitState(limitations, exercises, TODAY);

describe('limitEffect', () => {
  const at = (id: string, active: Limitation[]) => limitEffect(get(id), active);

  it('follows the table: a pause pauses high stress and asks for care on medium', () => {
    expect(stressOn(get('overhead-press'), 'shoulder')).toBe('high');
    expect(at('overhead-press', [shoulderPause])).toEqual({ state: 'pause', joint: 'shoulder', why: 'rule' });
    expect(stressOn(get('lat-pulldown'), 'shoulder')).toBe('medium');
    expect(at('lat-pulldown', [shoulderPause])).toEqual({ state: 'careful', joint: 'shoulder', why: 'rule' });
    expect(stressOn(get('seated-cable-row'), 'shoulder')).toBe('low');
    expect(at('seated-cable-row', [shoulderPause])).toBeNull();
  });

  it('pauses every chest press under a shoulder pause, machines included', () => {
    for (const id of ['machine-chest-press', 'plate-loaded-chest-press', 'plate-loaded-incline-press', 'incline-push-up', 'push-up', 'dips', 'pec-deck']) {
      expect(at(id, [shoulderPause])?.state, id).toBe('pause');
    }
  });

  it('asks for care on high and medium under a careful limitation', () => {
    expect(at('overhead-press', [shoulderCareful])).toEqual({ state: 'careful', joint: 'shoulder', why: 'rule' });
    expect(at('lat-pulldown', [shoulderCareful])).toEqual({ state: 'careful', joint: 'shoulder', why: 'rule' });
    expect(at('seated-cable-row', [shoulderCareful])).toBeNull();
  });

  it('lets the user’s choice win over the rule', () => {
    const own: Limitation = { ...shoulderPause, exercises: { 'machine-chest-press': 'allowed', 'pec-deck': 'careful', 'lat-pulldown': 'pause', 'seated-cable-row': 'careful' } };
    expect(at('machine-chest-press', [own])).toBeNull();
    expect(at('pec-deck', [own])).toEqual({ state: 'careful', joint: 'shoulder', why: 'user' });
    expect(at('lat-pulldown', [own])).toEqual({ state: 'pause', joint: 'shoulder', why: 'user' });
    expect(at('seated-cable-row', [own])).toEqual({ state: 'careful', joint: 'shoulder', why: 'user' });
  });

  it('takes the strongest of several, and names its joint', () => {
    // Back squats load the knee and the lower back.
    const lowerBackCareful: Limitation = { id: 'l4', joint: 'lowerBack', level: 'careful', from: daysBefore(3) };
    expect(at('barbell-squat', [lowerBackCareful, kneePause])).toMatchObject({ state: 'pause', joint: 'knee' });
    expect(at('barbell-squat', [lowerBackCareful])).toMatchObject({ state: 'careful', joint: 'lowerBack' });
  });

  it('counts only limitations active that day, both ends included', () => {
    const ended: Limitation = { ...shoulderPause, from: '2026-02-01', until: '2026-02-20' };
    expect(activeOn([ended], '2026-02-01')).toEqual([ended]);
    expect(activeOn([ended], '2026-02-20')).toEqual([ended]);
    expect(activeOn([ended], '2026-02-21')).toEqual([]);
    expect(limitState([ended], exercises, '2026-02-21')).toBe(NO_LIMITS);
  });
});

describe('paused regions', () => {
  it('pause where nothing that’s mainly for them is left: chest and the delts for a shoulder', () => {
    const { regions, paused } = state([shoulderPause]);
    expect([...regions].sort()).toEqual(['chest', 'frontDelts', 'rearDelts', 'sideDelts']);
    expect(paused.get('lateral-raise')).toBe('shoulder');
    // Rear-delt work is medium: a pause doesn't bring it in, so they pause too, unless the user does it.
    expect(regions.has('rearDelts')).toBe(true);
    expect(limitState([shoulderPause], exercises, TODAY, doneSets(['face-pull'])).regions.has('rearDelts')).toBe(false);
    expect(state([offerMedium(shoulderPause)]).regions.has('rearDelts')).toBe(false);
    // The gentle presses train the chest again once switched on.
    expect(state([offerTwo]).regions.has('chest')).toBe(false);
  });

  it('take a user’s own chest exercise along', () => {
    const own: Exercise = { id: 'custom-press', names: { en: 'My press', de: 'My press', ru: 'My press' }, muscle: 'chest', equipment: 'machine', load: 'weight', compound: true };
    const all = new Map([...exercises, [own.id, own]]);
    const limits = limitState([shoulderPause], all, TODAY);
    expect(limits.paused.get(own.id)).toBe('shoulder');
    expect(limits.regions.has('chest')).toBe(true);
  });

  it('don’t pause while an exercise the user allowed still trains them', () => {
    const allowed: Limitation = { ...shoulderPause, exercises: { 'machine-chest-press': 'allowed' } };
    const limits = state([allowed]);
    expect(limits.paused.has('machine-chest-press')).toBe(false);
    expect(limits.careful.has('machine-chest-press')).toBe(false);
    expect(pausedRegions(exercises.values(), limits.paused).has('chest')).toBe(false);
  });

  it('read as paused on the body map, never short, whatever the goal', () => {
    expect(regionStatus({ region: 'chest', perWeek: 0, paused: true }, 'focus')).toBe('paused');
    expect(regionStatus({ region: 'chest', perWeek: 0 }, 'focus')).toBe('less');
  });

  it('turn their goals into Ignore for Focus, and leave the others', () => {
    expect(goalsWithPauses({ sideDelts: 'focus', chest: 'maintain', quads: 'focus' }, new Set(['sideDelts', 'chest'] as const))).toEqual({
      sideDelts: 'ignore',
      chest: 'ignore',
      quads: 'focus',
    });
  });
});

describe('stand-ins for a paused exercise', () => {
  it('take less stress on the paused joint first, after shared regions', () => {
    const done = ['close-grip-pulldown', 'machine-pulldown'];
    const avoid = new Set(['lat-pulldown']);
    // Another grip comes before another exercise, however recent that one is.
    expect(findStandIn(get('lat-pulldown'), exercises, avoid, new Set(), done)?.exerciseId).toBe('close-grip-pulldown');
    expect(findStandIn(get('lat-pulldown'), exercises, avoid, new Set(), done, { joint: 'shoulder' })).toEqual({
      exerciseId: 'close-grip-pulldown',
      instead: 'lat-pulldown',
      fresh: false,
      joint: 'shoulder',
    });
  });

  // Legs, with chest days between; a knee pause leaves the hamstrings and lighter squats.
  const legsNext = () => [20, 18, 16, 14, 12, 10].map((daysAgo, i) => on(daysAgo, i % 2 ? BACK : LEGS));

  it('act as avoided in the plan, with the joint on the stand-in', () => {
    const next = planNextType(legsNext(), exercises, pace, {}, {}, new Set(), new Set(), state([offerMedium(kneePause)]))!;
    expect(next.key).toBe('legs');
    for (const id of next.exerciseIds) expect(stressOn(get(id), 'knee')).not.toBe('high');
    expect(next.standIns.map((s) => [s.instead, s.joint])).toEqual([
      ['barbell-squat', 'knee'],
      ['leg-press', 'knee'],
    ]);
    // The leg extension has nothing like it that spares the knee, so it goes, and the card can say why.
    expect(next.limited).toEqual([{ exerciseId: 'leg-extension', joint: 'knee' }]);
    expect(next.skippedTypes).toEqual([]);
  });

  it('work alongside the user’s own avoided exercises, which get no joint', () => {
    const next = planNextType(legsNext(), exercises, pace, {}, {}, new Set(['lying-leg-curl']), new Set(), state([offerMedium(kneePause)]))!;
    expect(next.exerciseIds).not.toContain('lying-leg-curl');
    const byInstead = new Map(next.standIns.map((s) => [s.instead, s]));
    if (byInstead.has('lying-leg-curl')) expect(byInstead.get('lying-leg-curl')!.joint).toBeUndefined();
    expect(byInstead.get('barbell-squat')?.joint).toBe('knee');
  });

  it('change nothing with no limitation', () => {
    const plain = planNextType(legsNext(), exercises, pace)!;
    expect(planNextType(legsNext(), exercises, pace, {}, {}, new Set(), new Set(), NO_LIMITS)).toEqual(plain);
    expect(plain.skippedTypes).toEqual([]);
    expect(plain.limited).toEqual([]);
  });
});

describe('a type a limitation leaves too little of', () => {
  // Push, back, legs in turn; push comes next.
  const rotation = [24, 22, 20, 18, 16, 14, 12, 10, 8].map((daysAgo, i) => on(daysAgo, [PUSH, BACK, LEGS][i % 3]));
  const limits = () => state([shoulderPause]);

  it('isn’t suggested, and the card can say why', () => {
    expect(planNextType(rotation, exercises, pace)!.key).toBe('chest');
    const next = planNextType(rotation, exercises, pace, {}, {}, new Set(), new Set(), limits())!;
    expect(next.key).not.toBe('chest');
    expect(next.skippedTypes).toEqual([{ key: 'chest', joint: 'shoulder' }]);
    expect(next.otherTypes).not.toContain('chest');
  });

  it('pauses a chest day of machine presses too: every press loads the shoulder', () => {
    const chestDays = [20, 18, 16, 14, 12, 10].map((daysAgo, i) => on(daysAgo, i % 2 ? LEGS : CHEST));
    expect(planNextType(chestDays, exercises, pace)!.key).toBe('chest');
    const next = planNextType(chestDays, exercises, pace, {}, {}, new Set(), new Set(), limits())!;
    expect(next.key).toBe('legs');
    expect(next.skippedTypes).toEqual([{ key: 'chest', joint: 'shoulder' }]);
  });

  it('is never overdue, however long it waits', () => {
    // Push last done three weeks ago; back and legs since.
    const left = [on(21, PUSH), ...[16, 14, 12, 10, 8, 6].map((daysAgo, i) => on(daysAgo, i % 2 ? LEGS : BACK)), ...[30, 28].map((d) => on(d, PUSH))].sort((a, b) =>
      a.date.localeCompare(b.date),
    );
    expect(planNextType(left, exercises, pace)!.key).toBe('chest');
    const next = planNextType(left, exercises, pace, {}, {}, new Set(), new Set(), limits())!;
    expect(next.key).toBe('back');
    expect(next.typeReason?.kind).not.toBe('longest');
  });

  it('is skipped by nextKey and overdueKey', () => {
    const keys = ['a', 'b', 'c', 'a', 'b', 'c'];
    const dates = keys.map((_, i) => daysBefore(30 - i * 2));
    expect(nextKey(keys)).toBe('a');
    expect(nextKey(keys, new Set(['a']))).toBe('b');
    expect(nextKey(['a', 'a'], new Set(['a']))).toBeNull();
    expect(overdueKey(keys, dates, pace, new Set(['a']))).toBe('b');
  });

  it('picked by hand, plans only what the user allowed, or nothing', () => {
    expect(planNextType(rotation, exercises, pace, { type: 'chest' }, {}, new Set(), new Set(), limits())).toBeNull();
    const allowed = state([{ ...shoulderPause, exercises: { 'barbell-bench-press': 'allowed' } }]);
    const next = planNextType(rotation, exercises, pace, { type: 'chest' }, {}, new Set(), new Set(), allowed)!;
    expect(next.key).toBe('chest');
    expect(next.exerciseIds).toContain('barbell-bench-press');
    for (const id of next.exerciseIds) expect(allowed.paused.has(id)).toBe(false);
  });

  it('comes back into the rotation when the user allows most of it', () => {
    const allowed = state([{ ...shoulderPause, exercises: { 'barbell-bench-press': 'allowed', 'pec-deck': 'careful', 'cable-crossover': 'careful' } }]);
    const next = planNextType(rotation, exercises, pace, {}, {}, new Set(), new Set(), allowed)!;
    expect(next.skippedTypes).toEqual([]);
    expect(next.key).toBe('chest');
    expect(next.exerciseIds).toEqual(expect.arrayContaining(['barbell-bench-press', 'pec-deck', 'cable-crossover']));
    expect(next.exerciseIds).not.toContain('overhead-press');
  });

  it('leaves nothing to plan when every type is paused', () => {
    const pushOnly = [10, 8, 6].map((d) => on(d, PUSH));
    expect(planNextType(pushOnly, exercises, pace, {}, {}, new Set(), new Set(), limits())).toBeNull();
  });

  it('still plans a type picked by hand when every type is paused', () => {
    const pushOnly = [10, 8, 6].map((d) => on(d, PUSH));
    const allowed = state([{ ...shoulderPause, exercises: { 'barbell-bench-press': 'allowed' } }]);
    const next = planNextType(pushOnly, exercises, pace, { type: 'chest' }, {}, new Set(), new Set(), allowed)!;
    expect(next.key).toBe('chest');
    expect(next.exerciseIds).toContain('barbell-bench-press');
    expect(next.skippedTypes).toEqual([{ key: 'chest', joint: 'shoulder' }]);
    expect(next.otherTypes).toEqual([]);
    expect(next.typeReason).toBeNull();
  });

  it('stays in the rotation when stand-ins cover most of it', () => {
    const history = [20, 18, 16, 14, 12, 10].map((daysAgo, i) => on(daysAgo, i % 2 ? BACK : LEGS));
    expect(planNextType(history, exercises, pace, {}, {}, new Set(), new Set(), state([offerMedium(kneePause)]))!.skippedTypes).toEqual([]);
  });
});

describe('medium stress under a pause', () => {
  const standIn = (limitation: Limitation, id: string, done: string[] = []) =>
    findStandIn(get(id), exercises, notOffered(new Set(), state([limitation])), new Set(), done, { joint: 'shoulder' })?.exerciseId;

  it('stays careful where it is, but isn’t offered until the user switches it on', () => {
    for (const id of SHORT_RANGE) {
      expect(stressOn(get(id), 'shoulder'), id).toBe('medium');
      expect(limitEffect(get(id), [shoulderPause]), id).toEqual({ state: 'careful', joint: 'shoulder', why: 'rule' });
      expect(limitEffect(get(id), [shoulderCareful]), id).toEqual({ state: 'careful', joint: 'shoulder', why: 'rule' });
    }
    const limits = state([shoulderPause]);
    expect([...SHORT_RANGE, 'lat-pulldown'].filter((id) => !limits.unoffered.has(id))).toEqual([]);
    expect(limits.paused.has('lat-pulldown')).toBe(false);
    const two = state([offerTwo]);
    expect(SHORT_RANGE.filter((id) => two.unoffered.has(id))).toEqual(['barbell-floor-press']);
    expect(two.careful.get('dumbbell-floor-press')).toBe('shoulder');
    // A careful limitation, or none, holds nothing back.
    expect(state([shoulderCareful]).unoffered.size).toBe(0);
    expect(NO_LIMITS.unoffered.size).toBe(0);
  });

  it('never stands in by itself: a paused chest press has nothing then', () => {
    for (const id of ['barbell-bench-press', 'dumbbell-bench-press', 'machine-chest-press', 'incline-dumbbell-press']) expect(standIn(shoulderPause, id), id).toBeUndefined();
  });

  it('stands in once switched on, the same family first', () => {
    expect(standIn(offerShortRange, 'barbell-bench-press')).toBe('barbell-floor-press');
    expect(SHORT_RANGE.slice(0, 2)).toContain(standIn(offerShortRange, 'dumbbell-bench-press'));
    // Less stress on the joint wins over what the user has done.
    expect(standIn(offerShortRange, 'barbell-bench-press', ['machine-chest-press', 'dumbbell-floor-press'])).toBe('dumbbell-floor-press');
    // Only what's switched on.
    expect(SHORT_RANGE.slice(0, 2)).toContain(standIn(offerTwo, 'barbell-bench-press'));
    // Nothing like a fly or a dip spares the shoulder.
    for (const id of ['pec-deck', 'dips']) expect(standIn(offerShortRange, id), id).toBeUndefined();
  });

  it('isn’t offered as a replacement until switched on', () => {
    const options = (limitation: Limitation) =>
      replacementOptions(get('barbell-bench-press'), exercises, notOffered(new Set(), state([limitation])), new Set(), [], 20).map((o) => o.exercise.id);
    expect(options(shoulderPause).filter((id) => SHORT_RANGE.includes(id))).toEqual([]);
    expect(options(offerTwo).filter((id) => SHORT_RANGE.includes(id)).sort()).toEqual(['dumbbell-floor-press', 'neutral-grip-dumbbell-press']);
  });

  const chestDays = (day: string[]) => [20, 18, 16, 14, 12, 10].map((daysAgo, i) => on(daysAgo, i % 2 ? LEGS : day));

  it('keeps a chest day paused with nothing switched on', () => {
    const next = planNextType(chestDays(['barbell-bench-press', 'dumbbell-bench-press', 'cable-pushdown']), exercises, pace, {}, {}, new Set(), new Set(), state([shoulderPause]))!;
    expect(next.key).toBe('legs');
    expect(next.skippedTypes).toEqual([{ key: 'chest', joint: 'shoulder' }]);
  });

  it('brings a chest day back with the two switched on, first and careful', () => {
    const limits = state([offerTwo]);
    const next = planNextType(chestDays(['barbell-bench-press', 'dumbbell-bench-press', 'cable-pushdown']), exercises, pace, {}, {}, new Set(), new Set(), limits)!;
    expect(next.key).toBe('chest');
    expect(next.skippedTypes).toEqual([]);
    expect(next.exerciseIds.slice(0, 2).sort()).toEqual(['dumbbell-floor-press', 'neutral-grip-dumbbell-press']);
    expect(next.standIns.map((s) => [s.instead, s.joint])).toEqual([
      ['barbell-bench-press', 'shoulder'],
      ['dumbbell-bench-press', 'shoulder'],
    ]);
    for (const id of next.exerciseIds.slice(0, 2)) expect(limits.careful.get(id), id).toBe('shoulder');
  });

  it('brings a day of machine presses back once all three are switched on', () => {
    const limits = state([offerShortRange]);
    const next = planNextType(chestDays(CHEST), exercises, pace, {}, {}, new Set(), new Set(), limits)!;
    expect(next.key).toBe('chest');
    expect(next.standIns.map((s) => s.instead)).toEqual(['barbell-bench-press', 'incline-dumbbell-press', 'machine-chest-press']);
    for (const s of next.standIns) expect(SHORT_RANGE).toContain(s.exerciseId);
    expect(next.exerciseIds).not.toContain('pec-deck');
  });

  it('leaves a back day its pulldowns and pull-ups, careful', () => {
    const backDays = [20, 18, 16, 14, 12, 10].map((daysAgo, i) => on(daysAgo, i % 2 ? LEGS : ['pull-up', 'lat-pulldown', 'seated-cable-row', 'barbell-curl']));
    const limits = state([shoulderPause]);
    const next = planNextType(backDays, exercises, pace, {}, {}, new Set(), new Set(), limits)!;
    expect(next.key).toBe('back');
    expect(next.exerciseIds).toEqual(expect.arrayContaining(['pull-up', 'lat-pulldown']));
    expect(limits.careful.get('pull-up')).toBe('shoulder');
    expect(limits.careful.get('lat-pulldown')).toBe('shoulder');
    expect(next.standIns).toEqual([]);
  });

  it('pauses a legs day whose only stand-ins load the knee medium, until they’re switched on', () => {
    const days = [20, 18, 16, 14, 12, 10].map((daysAgo, i) => on(daysAgo, i % 2 ? BACK : ['barbell-squat', 'leg-press', 'leg-extension', 'lying-leg-curl']));
    const paused = planNextType(days, exercises, pace, {}, {}, new Set(), new Set(), state([kneePause]))!;
    expect(paused.skippedTypes).toEqual([{ key: 'legs', joint: 'knee' }]);
    expect(state([kneePause]).regions.has('quads')).toBe(true);
    const offered = planNextType(days, exercises, pace, {}, {}, new Set(), new Set(), state([offerMedium(kneePause)]))!;
    expect(offered.skippedTypes).toEqual([]);
    expect(offered.standIns.length).toBeGreaterThan(0);
  });

  it('shows on the sheet as replacements to switch on, the paused exercise’s family first', () => {
    const done = ['barbell-bench-press', 'lat-pulldown', 'seated-cable-row'].map(get);
    const offers = (limitation: Limitation) => offerPreview(limitation, done, exercises).map((o) => [o.exercise.id, o.offered]);
    const off = offers(shoulderPause);
    expect(off[0]).toEqual(['barbell-floor-press', false]);
    expect(off).toEqual(expect.arrayContaining(SHORT_RANGE.map((id) => [id, false])));
    // Only what could replace a paused one: the pulldown is careful, not paused, so nothing for it.
    for (const [id] of off) expect(get(id as string).muscle, id as string).toBe('chest');
    expect(offers(offerTwo)).toEqual(expect.arrayContaining([['neutral-grip-dumbbell-press', true], ['dumbbell-floor-press', true], ['barbell-floor-press', false]]));
    expect(offerPreview(shoulderCareful, done, exercises)).toEqual([]);
  });

  it('counts a region as paused when only medium work nobody switched on is left', () => {
    const later: Limitation = { ...shoulderPause, id: 'new', from: daysBefore(-10, TODAY) };
    expect(regionsPausedBy(later, [], exercises, TODAY)).toEqual(expect.arrayContaining(['chest', 'rearDelts']));
    expect(regionsPausedBy({ ...offerTwo, id: 'new' }, [], exercises, TODAY)).not.toContain('chest');
    expect(regionsPausedBy(later, [], exercises, TODAY, new Set(['face-pull']))).not.toContain('rearDelts');
  });
});

describe('Focus with a paused region', () => {
  // Legs come next, after chest and back days.
  const history = [22, 20, 18, 16, 14, 12, 10].map((daysAgo, i) => on(daysAgo, [LEGS, CHEST, BACK][i % 3]));
  const trainsChest = (id: string) => get(id).muscle === 'chest' || regionsOf(get(id)).main.includes('chest');

  it('adds nothing for a paused chest goal, and holds nothing back for it', () => {
    const limits = state([shoulderPause]);
    const withGoal = planNextType(history, exercises, pace, {}, { chest: 'focus' }, new Set(), new Set(), limits)!;
    const without = planNextType(history, exercises, pace, {}, {}, new Set(), new Set(), limits)!;
    expect(withGoal.focus).toEqual([]);
    expect(withGoal.focusHeld).toBeUndefined();
    expect(withGoal.exerciseIds).toEqual(without.exerciseIds);
    expect(withGoal.exerciseIds.filter(trainsChest)).toEqual([]);
  });

  it('never picks for a paused region at all, even an exercise the limitation leaves alone', () => {
    // A region read as paused with every one of its exercises still open: Focus still stays away.
    const onlyRegion: LimitState = { ...NO_LIMITS, regions: new Set(['chest']) };
    // Chest comes next here.
    const chestNext = [24, 22, 20, 18, 16, 14, 12, 10].map((daysAgo, i) => on(daysAgo, [BACK, LEGS, CHEST.slice(0, 3)][i % 3]));
    const plain = planNextType(chestNext, exercises, pace, {}, { chest: 'focus' }, new Set(), new Set())!;
    const next = planNextType(chestNext, exercises, pace, {}, { chest: 'focus' }, new Set(), new Set(), onlyRegion)!;
    expect(next.key).toBe('chest');
    expect(plain.focus.map((pick) => pick.region)).toContain('chest');
    expect(next.focus).toEqual([]);
    expect(next.extraSets).toEqual([]);
  });

  it('still adds for a region the limitation leaves alone, with nothing paused', () => {
    const limits = state([offerMedium(shoulderPause)]);
    const next = planNextType(history, exercises, pace, {}, { rearDelts: 'focus' }, new Set(), new Set(), limits)!;
    expect(next.focus.map((pick) => pick.region)).toEqual(['rearDelts']);
    for (const id of next.exerciseIds) expect(limits.paused.has(id)).toBe(false);
  });
});

describe('Sometimes and a pause', () => {
  const history = [20, 18, 16, 14, 12, 10].map((daysAgo, i) => on(daysAgo, i % 2 ? BACK : LEGS));

  it('keeps a paused Sometimes exercise out, even when it’s due', () => {
    const plain = planNextType(history, exercises, pace, {}, {}, new Set(), new Set(['bulgarian-split-squat']))!;
    expect(plain.exerciseIds).toContain('bulgarian-split-squat');
    const paused = planNextType(history, exercises, pace, {}, {}, new Set(), new Set(['bulgarian-split-squat']), state([kneePause]))!;
    expect(paused.exerciseIds).not.toContain('bulgarian-split-squat');
    expect(paused.sometimes).toBeUndefined();
  });

  it('brings it in when the user allows it on the limitation', () => {
    const allowed = { ...kneePause, exercises: { ...offerMedium(kneePause).exercises, 'bulgarian-split-squat': 'allowed' as const } };
    const next = planNextType(history, exercises, pace, {}, {}, new Set(), new Set(['bulgarian-split-squat']), state([allowed]))!;
    expect(next.exerciseIds).toContain('bulgarian-split-squat');
  });
});

describe('careful', () => {
  const press = get('machine-chest-press');
  const session = (date: string, weightKg: number, reps: number, position = 1): Session => ({
    workoutId: date,
    date,
    position,
    sets: [1, 2, 3].map(() => ({ kind: 'work' as const, weightKg, reps })),
  });
  const history = [session(daysBefore(7), 60, 12), session(daysBefore(4), 60, 12)];

  it('never raises the weight, and says which joint', () => {
    const plain = suggestSets(press, history, { today: TODAY })!;
    expect(plain.reason).toBe('up');
    const held = suggestSets(press, history, { today: TODAY, careful: 'shoulder' })!;
    expect(held.reason).toBe('careful');
    expect(held.params.joint).toBe('shoulder');
    expect(held.weightKg).toBe(60);
    expect(held.sets.filter((s) => s.kind === 'work').every((s) => s.weightKg <= 60)).toBe(true);
  });

  it('lets reps climb to the top of the range, never past it', () => {
    const below = [session(daysBefore(7), 60, 8), session(daysBefore(4), 60, 8)];
    const plain = suggestSets(press, below, { today: TODAY })!;
    const held = suggestSets(press, below, { today: TODAY, careful: 'shoulder' })!;
    expect(held.weightKg).toBe(60);
    expect(held.reps).toBe(Math.min(9, held.params.high));
    expect(held.reps).toBeLessThanOrEqual(Math.max(plain.reps, held.params.high));
  });

  it('keeps bodyweight reps at the top of the range', () => {
    const pushUp = get('push-up');
    const top = [session(daysBefore(7), 0, 30), session(daysBefore(4), 0, 30)];
    expect(suggestSets(pushUp, top, { today: TODAY })!.reps).toBe(31);
    const held = suggestSets(pushUp, top, { today: TODAY, careful: 'shoulder' })!;
    expect(held).toMatchObject({ reason: 'careful', reps: 30 });
  });

  it('leaves a pain hold and a break as they are', () => {
    const hurt = [history[0], { ...history[1], pain: true }];
    expect(suggestSets(press, hurt, { today: TODAY, careful: 'shoulder' })!.reason).toBe('pain');
    const away = [session('2026-01-05', 60, 12), session('2026-01-08', 60, 12)];
    expect(suggestSets(press, away, { today: TODAY, careful: 'shoulder' })!.reason).toBe('afterBreak');
  });
});

describe('after a limitation ends', () => {
  it('brings the weights back through the break ramp', () => {
    const press = get('barbell-bench-press');
    const ended: Limitation = { ...shoulderPause, from: '2026-01-20', until: '2026-02-26' };
    const last = Array.from({ length: 4 }, (_, i): Session => ({
      workoutId: `w${i}`,
      date: daysBefore(60 - i * 3),
      position: 1,
      sets: [{ kind: 'work', weightKg: 80, reps: 8 }],
    }));
    const limits = limitState([ended], exercises, TODAY);
    expect(limits.paused.has(press.id)).toBe(false);
    const back = suggestSets(press, last, { today: TODAY, careful: limits.careful.get(press.id) })!;
    expect(back.reason).toBe('afterBreak');
    expect(back.weightKg).toBeLessThan(80);
  });
});

describe('chest pressing before delt work after a shoulder pause', () => {
  const ended: Limitation = { ...shoulderPause, from: '2026-02-01', until: '2026-02-20' };
  const press = (date: string, exerciseId = 'machine-chest-press'): DoneSet => ({ workoutId: `w-${date}-${exerciseId}`, date, exerciseId });
  const before = press('2026-01-20');
  const waiting = (work: DoneSet[], notes: Pick<ExerciseNote, 'workoutId' | 'exerciseId' | 'tags'>[] = [], limitations = [ended]) =>
    shoulderWaiting(limitations, exercises, work, notes, TODAY);

  it('holds overhead presses and front raises, not side raises, until chest pressing is back', () => {
    const held = waiting([before]);
    expect(held.has('overhead-press')).toBe(true);
    expect(held.has('plate-front-raise')).toBe(true);
    expect(held.has('lateral-raise')).toBe(false);
    expect(held.has('barbell-bench-press')).toBe(false);
  });

  it(`lets them back after ${SHOULDER_RETURN_SESSIONS} chest-press sessions since the end`, () => {
    expect(waiting([before, press('2026-02-22')]).size).toBeGreaterThan(0);
    expect(waiting([before, press('2026-02-22'), press('2026-02-25', 'dumbbell-bench-press')]).size).toBe(0);
  });

  it('doesn’t count a session tagged with pain, or one before the end', () => {
    const hurt = press('2026-02-25');
    expect(waiting([press('2026-02-15'), press('2026-02-22'), hurt], [{ workoutId: hurt.workoutId, exerciseId: hurt.exerciseId, tags: ['pain'] }]).size).toBeGreaterThan(0);
  });

  it('skips the wait for an exercise the user allowed', () => {
    const allowed = { ...ended, exercises: { 'overhead-press': 'allowed' as const } };
    expect(waiting([before], [], [allowed]).has('overhead-press')).toBe(false);
  });

  it('has nothing to wait for while the pause is on, after a careful limitation, or for someone who never presses for the chest', () => {
    expect(waiting([before], [], [ended, { ...shoulderPause, id: 'again', from: daysBefore(2) }]).size).toBe(0);
    expect(waiting([before], [], [{ ...ended, level: 'careful' }]).size).toBe(0);
    expect(waiting([{ workoutId: 'x', date: '2026-01-20', exerciseId: 'seated-cable-row' }]).size).toBe(0);
  });

  it('keeps them out of the plan, without pausing the type', () => {
    const rotation = [24, 22, 20, 18, 16, 14, 12, 10, 8].map((daysAgo, i) => on(daysAgo, [PUSH, BACK, LEGS][i % 3]));
    const limits = limitState([ended], exercises, TODAY, [before]);
    expect(limits.paused.size).toBe(0);
    const next = planNextType(rotation, exercises, pace, {}, {}, new Set(), new Set(), limits)!;
    expect(next.key).toBe('chest');
    expect(next.exerciseIds).not.toContain('overhead-press');
    expect(next.exerciseIds).toContain('barbell-bench-press');
    const out = [...next.limited, ...next.standIns.map((s) => ({ exerciseId: s.instead, joint: s.joint, waits: s.waits }))];
    expect(out).toContainEqual({ exerciseId: 'overhead-press', joint: 'shoulder', waits: true });
    expect(unsuggested(new Set(), limits).has('overhead-press')).toBe(true);
  });
});

describe('painHint', () => {
  const note = (date: string, exerciseId: string, tags = ['pain']) => ({ exerciseId, date, tags });

  it('offers a joint after pain on 2 days within 28 on exercises that load it', () => {
    expect(painHint([note(daysBefore(20), 'overhead-press'), note(daysBefore(3), 'machine-chest-press')], exercises, [], TODAY)).toBe('shoulder');
  });

  it('needs two different days, both recent, and the pain tag', () => {
    expect(painHint([note(daysBefore(3), 'overhead-press'), note(daysBefore(3), 'dips')], exercises, [], TODAY)).toBeNull();
    expect(painHint([note(daysBefore(30), 'overhead-press'), note(daysBefore(3), 'dips')], exercises, [], TODAY)).toBeNull();
    expect(painHint([note(daysBefore(9), 'overhead-press', ['tired']), note(daysBefore(3), 'dips')], exercises, [], TODAY)).toBeNull();
  });

  it('ignores exercises with low stress on the joint', () => {
    expect(painHint([note(daysBefore(9), 'seated-cable-row'), note(daysBefore(3), 'chest-supported-row')], exercises, [], TODAY)).toBeNull();
  });

  it('counts both joints of an exercise that loads two', () => {
    // Dips load the shoulder hard and the elbow a fair bit; pushdowns only the elbow.
    const notes = [note(daysBefore(9), 'dips'), note(daysBefore(3), 'rope-pushdown')];
    expect(stressOn(get('rope-pushdown'), 'elbow')).not.toBe('low');
    expect(painHint(notes, exercises, [], TODAY)).toBe('elbow');
  });

  it('stays quiet with an active limitation on the joint, or for 28 days after a dismissal', () => {
    // Flyes load the shoulder and nothing else much.
    const notes = [note(daysBefore(9), 'pec-deck'), note(daysBefore(3), 'pec-deck')];
    expect(painHint(notes, exercises, [shoulderPause], TODAY)).toBeNull();
    expect(painHint(notes, exercises, [{ ...shoulderPause, until: daysBefore(20) }], TODAY)).toBe('shoulder');
    expect(painHint(notes, exercises, [], TODAY, { shoulder: daysBefore(5) })).toBeNull();
    expect(painHint(notes, exercises, [], TODAY, { shoulder: daysBefore(28) })).toBe('shoulder');
  });
});

describe('the dismissed pain hint', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
    });
  });

  it('is remembered per joint', () => {
    dismissPainHint('shoulder', '2026-03-01');
    dismissPainHint('knee', '2026-03-02');
    expect(readPainHintDismissed()).toEqual({ shoulder: '2026-03-01', knee: '2026-03-02' });
  });

  it('drops anything it can’t read', () => {
    store.set('limits.painHint', '{"shoulder":"yesterday","toe":"2026-03-01","knee":"2026-03-01"}');
    expect(readPainHintDismissed()).toEqual({ knee: '2026-03-01' });
    store.set('limits.painHint', 'not json');
    expect(readPainHintDismissed()).toEqual({});
    store.set('limits.painHint', '[1]');
    expect(readPainHintDismissed()).toEqual({});
  });
});

describe('the stored limitation', () => {
  let n = 0;
  const now = new Date();
  const ago = (days: number) => toISODate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days));

  async function finished(daysAgo: number, exerciseIds: string[]) {
    const id = `w${n++}`;
    const date = ago(daysAgo);
    await db.workouts.add({ id, date, status: 'done', source: 'app', updatedAt: 1 });
    await db.sets.bulkAdd(
      exerciseIds.flatMap((exerciseId, entry) =>
        [1, 2, 3].map((order): WorkoutSet => ({ id: `s${n++}`, workoutId: id, exerciseId, date, entry: entry + 1, order, kind: 'work', weightKg: 40, reps: 12, done: true })),
      ),
    );
  }

  beforeEach(async () => {
    await db.delete();
    await db.open();
    for (const [i, daysAgo] of [24, 22, 20, 18, 16, 14, 12, 10, 8].entries()) await finished(daysAgo, [PUSH, BACK, LEGS][i % 3]);
    await db.limitations.put({ id: 'l1', joint: 'shoulder', level: 'pause', from: ago(5) });
  });

  afterEach(() => {
    settings.regionGoals = {};
    settings.planMode = 'history';
  });

  it('reaches the next workout: no high shoulder stress, and the push day waits', async () => {
    // Plan mode, where Focus may pick, so the empty Focus below is the limitation's doing (mode.ts).
    settings.planMode = 'plan';
    settings.regionGoals = { chest: 'focus', sideDelts: 'focus' };
    const next = (await loadNextWorkout())!;
    for (const { exercise } of next.exercises) expect(stressOn(exercise, 'shoulder')).not.toBe('high');
    expect(next.skippedTypes.map((t) => [t.key, t.joint])).toEqual([['chest', 'shoulder']]);
    expect(next.otherTypes.map((t) => t.key)).not.toContain('chest');
    expect(next.focus).toEqual([]);
  });

  it('marks a careful exercise and holds its weight', async () => {
    await finished(3, ['lat-pulldown', 'seated-cable-row', 'barbell-curl']);
    await finished(2, ['dips']);
    const next = (await loadNextWorkout({ type: 'back' }))!;
    const pulldown = next.exercises.find((e) => e.exercise.id === 'lat-pulldown');
    expect(pulldown?.careful).toBe('shoulder');
    expect(next.exercises.find((e) => e.exercise.id === 'seated-cable-row')?.careful).toBeUndefined();
    // 12 reps at 40 kg would otherwise go up. Paused but added by hand gets the same care.
    const careful = (await loadExerciseView('lat-pulldown'))!;
    expect(careful.limit).toEqual({ state: 'careful', joint: 'shoulder', why: 'rule' });
    expect(careful.suggestion).toMatchObject({ reason: 'careful', weightKg: 40 });
    const paused = (await loadExerciseView('dips'))!;
    expect(paused.limit).toEqual({ state: 'pause', joint: 'shoulder', why: 'rule' });
    expect(paused.suggestion?.reason).toBe('careful');
  });

  it('shows paused regions as paused on the body map, and offers none of what it pauses', async () => {
    const { body } = await loadProgress();
    const chest = body.regions.find((row) => row.region === 'chest')!;
    expect(chest.paused).toBe(true);
    expect(regionStatus(chest, 'focus')).toBe('paused');
    // Nothing done for the rear delts, and a pause brings in nothing medium the user didn't switch on.
    expect(body.regions.find((row) => row.region === 'rearDelts')!.paused).toBe(true);
    expect(body.regions.find((row) => row.region === 'lats')!.paused).toBeUndefined();
    for (const row of body.regions) for (const e of row.others) expect(stressOn(e, 'shoulder')).not.toBe('high');
    expect((await unsuggestedIds()).has('overhead-press')).toBe(true);
  });
});

describe('the limitation sheet', () => {
  const done = ['barbell-bench-press', 'lat-pulldown', 'neutral-grip-pulldown', 'seated-cable-row', 'barbell-squat', 'dumbbell-curl'].map(get);
  const byChoice = (limitation: Limitation) => Object.fromEntries(limitationPreview(limitation, done).map((i) => [i.exercise.id, i.choice]));

  it('lists what loads the joint, in the order given, with what the rule does to each', () => {
    expect(limitationPreview(shoulderPause, done).map((i) => [i.exercise.id, i.choice, i.stress])).toEqual([
      ['barbell-bench-press', 'pause', 'high'],
      ['lat-pulldown', 'careful', 'medium'],
      ['neutral-grip-pulldown', 'allowed', 'low'],
      ['seated-cable-row', 'allowed', 'low'],
    ]);
    expect(byChoice(shoulderCareful)['barbell-bench-press']).toBe('careful');
  });

  it('keeps only real exceptions as the user’s choices', () => {
    const moved = withChoice(shoulderPause, get('lat-pulldown'), 'allowed');
    expect(moved).toEqual({ 'lat-pulldown': 'allowed' });
    expect(withChoice({ ...shoulderPause, exercises: moved }, get('lat-pulldown'), 'pause')).toEqual({ 'lat-pulldown': 'pause' });
    // Careful is the rule for medium stress, but chosen under a pause it also lets the exercise stand in.
    expect(withChoice({ ...shoulderPause, exercises: moved }, get('lat-pulldown'), 'careful')).toEqual({ 'lat-pulldown': 'careful' });
    expect(withChoice({ ...shoulderCareful, exercises: moved }, get('lat-pulldown'), 'careful')).toBeUndefined();
    const curl = withChoice(shoulderPause, get('dumbbell-curl'), 'pause');
    const preview = limitationPreview({ ...shoulderPause, exercises: curl }, done);
    // The curl doesn't load the shoulder, but the user's choice puts it on the list.
    expect(preview.find((i) => i.exercise.id === 'dumbbell-curl')).toMatchObject({ choice: 'pause', own: true });
    expect(preview.find((i) => i.exercise.id === 'barbell-bench-press')!.own).toBe(false);
    expect(ruleChoice(get('dumbbell-curl'), shoulderPause)).toBe('allowed');
    expect(choiceOf(get('dumbbell-curl'), { ...shoulderPause, exercises: curl })).toBe('pause');
  });

  it('names the regions it would leave with nothing, beyond what other limitations already pause', () => {
    const later: Limitation = { ...shoulderPause, id: 'new', from: daysBefore(-10, TODAY) };
    expect(regionsPausedBy(later, [], exercises, TODAY)).toContain('chest');
    expect(regionsPausedBy(later, [shoulderPause], exercises, TODAY)).toEqual([]);
    expect(regionsPausedBy({ ...later, level: 'careful' }, [], exercises, TODAY)).toEqual([]);
  });
});

describe('loading limitations', () => {
  let n = 0;
  const now = new Date();
  const ago = (days: number) => toISODate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days));

  async function finished(daysAgo: number, exerciseIds: string[]) {
    const id = `w${n++}`;
    const date = ago(daysAgo);
    await db.workouts.add({ id, date, status: 'done', source: 'app', updatedAt: 1 });
    await db.sets.bulkAdd(
      exerciseIds.flatMap((exerciseId, entry) =>
        [1, 2, 3].map((order): WorkoutSet => ({ id: `s${n++}`, workoutId: id, exerciseId, date, entry: entry + 1, order, kind: 'work', weightKg: 40, reps: 12, done: true })),
      ),
    );
  }

  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('lists what the user did, latest first, the active ones and the pain hint', async () => {
    await finished(10, ['barbell-squat']);
    await finished(3, ['overhead-press']);
    await db.exerciseNotes.bulkAdd([
      { id: 'n1', workoutId: 'w0', exerciseId: 'barbell-squat', date: ago(10), tags: ['pain'] },
      { id: 'n2', workoutId: 'w4', exerciseId: 'barbell-squat', date: ago(3), tags: ['pain'] },
    ]);
    await db.limitations.bulkPut([
      { id: 'a', joint: 'shoulder', level: 'careful', from: ago(5) },
      { id: 'b', joint: 'elbow', level: 'pause', from: ago(40), until: ago(20) },
    ]);
    const data = await loadLimitations();
    expect(data.done.map((e) => e.id)).toEqual(['overhead-press', 'barbell-squat']);
    expect(data.active.map((l) => l.id)).toEqual(['a']);
    expect(data.all.map((l) => l.id)).toEqual(['a', 'b']);
    expect(data.hint).toBe('knee');
  });

  it('says which types are paused when the rotation has nothing else, and a type picked by hand still plans', async () => {
    for (const daysAgo of [12, 9, 6, 3]) await finished(daysAgo, [...PUSH, 'rope-pushdown']);
    expect(await loadSkippedRotation()).toEqual([]);
    await db.limitations.put({ id: 'l1', joint: 'shoulder', level: 'pause', from: ago(1) });
    expect(await loadNextWorkout()).toBeNull();
    const paused = await loadSkippedRotation();
    expect(paused.map((t) => [t.key, t.joint])).toEqual([['chest', 'shoulder']]);
    expect(paused[0].plannable).toBe(true);
    expect((await loadNextWorkout({ type: 'chest' }))!.exercises.map((e) => e.exercise.id)).toContain('rope-pushdown');
  });
});
