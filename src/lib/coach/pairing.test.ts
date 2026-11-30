import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog/exercises';
import { ANY_DAY_REGIONS, CHAINS, mainGroups } from '../catalog/groups';
import { BODY_REGIONS } from '../catalog/regions';
import type { BodyRegion, Exercise } from '../types';
import { applyFocus, type FocusPlan } from './focus';
import { planNextType, type RotationWorkout } from './next';
import { chainLoad, dayIssues, HEAVY_HELPER_SETS, orderForDay, pairingReasons, PAIR_REST_DAYS, recoveringRegions, type PairingReason } from './pairing';

const exercises = new Map<string, Exercise>(CATALOG.map((e) => [e.id, e]));

/** A Wednesday. All data here is invented. */
const TODAY = '2026-04-15';

function daysBefore(days: number): string {
  const d = new Date(`${TODAY}T12:00:00`);
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const on = (daysAgo: number, exerciseIds: string[], sets: Record<string, number> = {}): RotationWorkout => {
  const date = daysBefore(daysAgo);
  return { id: `${date}-${exerciseIds[0]}`, date, exerciseIds, workSets: Object.fromEntries(exerciseIds.map((id) => [id, sets[id] ?? 3])) };
};

const reasons = (workouts: RotationWorkout[], today: string[]) => pairingReasons(workouts, exercises, TODAY, today);
const kinds = (list: PairingReason[]) => list.map((r) => r.kind);

describe('chains', () => {
  it('lists only regions that exist', () => {
    for (const region of [...Object.values(CHAINS).flat(), ...ANY_DAY_REGIONS]) expect(BODY_REGIONS).toContain(region);
  });

  it('48 hours is two days', () => {
    expect(PAIR_REST_DAYS).toBe(2);
  });
});

describe('chainLoad', () => {
  it('counts helpers at their weight: 6 sets of rows yesterday are 3 for biceps', () => {
    const load = chainLoad([on(1, ['seated-cable-row'], { 'seated-cable-row': 6 })], exercises, TODAY);
    expect(load.get('biceps')).toEqual({ sets: HEAVY_HELPER_SETS, days: 1, from: ['seated-cable-row'] });
    expect(load.get('lats')?.sets).toBe(6);
    expect([...recoveringRegions(load).keys()]).toEqual(expect.arrayContaining(['biceps', 'lats', 'upperBack']));
  });

  it('leaves out today and what is PAIR_REST_DAYS or more ago', () => {
    expect(chainLoad([on(0, ['seated-cable-row'], { 'seated-cable-row': 6 })], exercises, TODAY).size).toBe(0);
    expect(chainLoad([on(2, ['seated-cable-row'], { 'seated-cable-row': 6 })], exercises, TODAY).size).toBe(0);
  });

  it('reads yesterday by local date across a month and a year', () => {
    const row = (date: string): RotationWorkout => ({ id: date, date, exerciseIds: ['barbell-row'], workSets: { 'barbell-row': 6 } });
    expect(chainLoad([row('2026-02-28')], exercises, '2026-03-01').get('biceps')?.days).toBe(1);
    expect(chainLoad([row('2025-12-31')], exercises, '2026-01-01').get('biceps')?.days).toBe(1);
    expect(chainLoad([row('2026-02-27')], exercises, '2026-03-01').size).toBe(0);
  });

  it('needs HEAVY_HELPER_SETS: 4 sets of rows are a light day for biceps', () => {
    const load = chainLoad([on(1, ['seated-cable-row'], { 'seated-cable-row': 4 })], exercises, TODAY);
    expect(recoveringRegions(load).has('biceps')).toBe(false);
  });

  it('never holds back a muscle that can join any day', () => {
    const load = chainLoad([on(1, ['face-pull', 'lateral-raise', 'standing-calf-raise'], { 'face-pull': 8, 'lateral-raise': 8, 'standing-calf-raise': 8 })], exercises, TODAY);
    for (const region of ANY_DAY_REGIONS) expect(recoveringRegions(load).has(region)).toBe(false);
  });
});

describe('no helper the day before the target', () => {
  const rowDay = on(1, ['barbell-row', 'lat-pulldown'], { 'barbell-row': 4, 'lat-pulldown': 4 });

  it('gives biceps work today a reason after a day of rows', () => {
    const list = reasons([rowDay], ['barbell-bench-press', 'dumbbell-curl']);
    expect(list).toEqual([{ kind: 'recovering', region: 'biceps', days: 1, from: ['barbell-row', 'lat-pulldown'], exerciseIds: ['dumbbell-curl'] }]);
  });

  it('keeps a back and biceps day one day: the same day never counts', () => {
    expect(reasons([on(0, ['barbell-row'], { 'barbell-row': 8 })], ['dumbbell-curl'])).toEqual([]);
  });

  it('is fine two days later', () => {
    expect(reasons([on(2, ['barbell-row', 'lat-pulldown'], { 'barbell-row': 4, 'lat-pulldown': 4 })], ['dumbbell-curl'])).toEqual([]);
  });

  it('gives a shoulder press a reason the day after a lot of chest pressing', () => {
    const benchDay = on(1, ['barbell-bench-press', 'incline-dumbbell-press'], { 'barbell-bench-press': 4, 'incline-dumbbell-press': 3 });
    const list = reasons([benchDay], ['barbell-squat', 'dumbbell-shoulder-press']);
    expect(list).toMatchObject([{ kind: 'recovering', region: 'frontDelts', exerciseIds: ['dumbbell-shoulder-press'] }]);
  });

  it('names an exercise once, under the first region it holds back', () => {
    const backDay = on(1, ['barbell-row', 'lat-pulldown'], { 'barbell-row': 5, 'lat-pulldown': 5 });
    const list = reasons([backDay], ['seated-cable-row', 'dumbbell-curl']);
    expect(list.map((r) => (r.kind === 'recovering' ? [r.region, r.exerciseIds] : r.kind))).toEqual([
      ['lats', ['seated-cable-row']],
      ['biceps', ['dumbbell-curl']],
    ]);
  });
});

describe('no overlap, no limit', () => {
  it('lets legs and shoulders share a day when chest pressing was 2 or more days earlier', () => {
    const benchDay = on(2, ['barbell-bench-press', 'incline-dumbbell-press'], { 'barbell-bench-press': 5, 'incline-dumbbell-press': 4 });
    expect(reasons([benchDay], ['leg-press', 'lying-leg-curl', 'dumbbell-shoulder-press', 'lateral-raise'])).toEqual([]);
  });

  it('lets shoulders follow a leg day straight away', () => {
    const legDay = on(1, ['leg-press', 'leg-extension', 'lying-leg-curl'], { 'leg-press': 5, 'leg-extension': 4, 'lying-leg-curl': 4 });
    expect(reasons([legDay], ['dumbbell-shoulder-press', 'lateral-raise', 'face-pull'])).toEqual([]);
  });

  it('lets small muscles join any day, even after a lot of work for them', () => {
    const armsDay = on(1, ['lateral-raise', 'standing-calf-raise', 'crunch'], { 'lateral-raise': 6, 'standing-calf-raise': 6, crunch: 6 });
    expect(reasons([armsDay], ['cable-lateral-raise', 'seated-calf-raise', 'cable-crunch'])).toEqual([]);
  });
});

describe('lower back', () => {
  it('flags deadlift, bent rows and back squats stacked on one day', () => {
    expect(kinds(dayIssues(['deadlift', 'barbell-row', 'lat-pulldown'], exercises))).toEqual(['spineStack']);
    expect(dayIssues(['deadlift', 'lat-pulldown', 'seated-cable-row'], exercises)).toEqual([]);
  });

  it('flags a squat the day after deadlifts, not a leg press', () => {
    const pullDay = [on(1, ['deadlift', 'lat-pulldown'])];
    expect(reasons(pullDay, ['barbell-squat', 'leg-extension'])).toEqual([{ kind: 'spineAfter', days: 1, from: ['deadlift'], exerciseIds: ['barbell-squat'] }]);
    expect(reasons(pullDay, ['leg-press', 'leg-extension'])).toEqual([]);
    expect(reasons([on(2, ['deadlift', 'lat-pulldown'])], ['barbell-squat'])).toEqual([]);
  });
});

describe('order within a day', () => {
  it('flags triceps before the bench press, not after', () => {
    expect(dayIssues(['rope-pushdown', 'barbell-bench-press'], exercises)).toEqual([{ kind: 'isolationFirst', exerciseId: 'rope-pushdown', before: 'barbell-bench-press' }]);
    expect(dayIssues(['barbell-bench-press', 'rope-pushdown'], exercises)).toEqual([]);
  });

  it('leaves alone isolation for the lift’s own main muscle', () => {
    expect(dayIssues(['leg-extension', 'barbell-squat'], exercises)).toEqual([]);
  });

  it('flags a hard overhead press straight after a hard squat', () => {
    expect(dayIssues(['barbell-squat', 'overhead-press'], exercises)).toEqual([{ kind: 'pressAfterSquat', exerciseId: 'overhead-press', after: 'barbell-squat' }]);
    expect(dayIssues(['barbell-squat', 'lying-leg-curl', 'overhead-press'], exercises)).toEqual([]);
    expect(dayIssues(['barbell-squat', 'dumbbell-shoulder-press'], exercises)).toEqual([]);
  });

  it('orders a day for the planner: triceps after the bench, something between squat and press', () => {
    expect(orderForDay(['rope-pushdown', 'barbell-bench-press', 'pec-deck'], exercises)).toEqual(['barbell-bench-press', 'rope-pushdown', 'pec-deck']);
    expect(orderForDay(['barbell-squat', 'overhead-press', 'lateral-raise', 'lying-leg-curl'], exercises)).toEqual(['barbell-squat', 'lying-leg-curl', 'overhead-press', 'lateral-raise']);
    expect(orderForDay(['leg-press', 'barbell-squat', 'overhead-press'], exercises)).toEqual(['barbell-squat', 'leg-press', 'overhead-press']);
    const fine = ['barbell-squat', 'leg-press', 'dumbbell-shoulder-press', 'lateral-raise'];
    expect(orderForDay(fine, exercises)).toEqual(fine);
    for (const day of [['rope-pushdown', 'barbell-bench-press'], ['barbell-squat', 'overhead-press', 'lying-leg-curl']]) {
      expect(dayIssues(orderForDay(day, exercises), exercises)).toEqual([]);
    }
  });
});

describe('in the rotation', () => {
  /** A chest day that starts with triceps and ends with curls, the user's own habit, and a heavy back day. */
  const CHEST = ['rope-pushdown', 'barbell-bench-press', 'incline-dumbbell-press', 'pec-deck', 'dumbbell-curl'];
  const BACK = ['barbell-row', 'lat-pulldown', 'seated-cable-row', 'face-pull'];
  const heavy = { 'barbell-row': 4, 'lat-pulldown': 4, 'seated-cable-row': 4 };
  const history = [10, 8, 6, 4, 2].map((daysAgo, i) => (i % 2 ? on(daysAgo, BACK, heavy) : on(daysAgo, CHEST)));
  const yesterday = [...history.slice(0, -1), on(1, BACK, heavy)];
  const pace = { today: TODAY, perWeek: 3 };

  it('only adds reasons: the type, the exercises, their order and the title stay', () => {
    const rested = planNextType(history.slice(0, -1).concat(on(3, BACK, heavy)), exercises, pace)!;
    const plan = planNextType(yesterday, exercises, pace)!;
    expect(plan.exerciseIds).toEqual(CHEST);
    expect(rested.exerciseIds).toEqual(CHEST);
    expect(plan.key).toBe(rested.key);
    const title = (ids: string[]) => mainGroups(ids.map((id) => ({ exercise: exercises.get(id)!, sets: 3 })));
    expect(title(plan.exerciseIds)).toEqual(title(rested.exerciseIds));
    expect(kinds(plan.pairing!)).toEqual(['recovering', 'isolationFirst']);
    expect(plan.pairing![0]).toMatchObject({ region: 'biceps', exerciseIds: ['dumbbell-curl'] });
    // Two days after the back day, only the order is left to say.
    expect(kinds(rested.pairing!)).toEqual(['isolationFirst']);
  });

  it('has no reasons without a date to read them by, or when nothing applies', () => {
    expect(planNextType(yesterday, exercises)!.pairing).toBeUndefined();
    const plain = [10, 8, 6, 4, 2].map((daysAgo, i) => on(daysAgo, i % 2 ? ['leg-press', 'lying-leg-curl', 'leg-extension'] : ['barbell-bench-press', 'pec-deck', 'rope-pushdown']));
    expect(planNextType(plain, exercises, pace)!.pairing).toBeUndefined();
  });
});

describe('Focus waits on a muscle worked hard yesterday', () => {
  const CHEST = ['barbell-bench-press', 'incline-dumbbell-press', 'pec-deck'];
  const chestDay: FocusPlan = { exerciseIds: CHEST, anchors: CHEST, groups: ['chest'], partners: [], leftOut: [], max: 5, recent: [...CHEST, 'dumbbell-curl'], older: [], usualPoints: 30 };
  const fit = (recovering?: Set<BodyRegion>) => applyFocus({ ...chestDay, recovering }, { biceps: 'focus' }, new Map(), exercises);

  it('brings in no curl the day after a heavy back day, and does once it has rested', () => {
    expect(fit().picks.map((p) => p.exerciseId)).toEqual(['dumbbell-curl']);
    expect(fit(new Set(['biceps'])).picks).toEqual([]);
  });

  it('still works a small muscle that partners today’s type: biceps on a back day after another', () => {
    const BACK = ['lat-pulldown', 'seated-cable-row', 'face-pull'];
    const backDay: FocusPlan = { ...chestDay, exerciseIds: BACK, anchors: BACK, groups: ['back'], partners: ['biceps'], recent: [...BACK, 'dumbbell-curl'] };
    const goals = { biceps: 'focus' } as const;
    const plain = applyFocus(backDay, goals, new Map(), exercises);
    expect(plain.picks.map((p) => p.exerciseId)).toEqual(['dumbbell-curl']);
    expect(applyFocus({ ...backDay, recovering: new Set<BodyRegion>(['biceps']) }, goals, new Map(), exercises)).toEqual(plain);
  });

  it('still works a muscle today’s type trains', () => {
    const goals = { chest: 'focus' } as const;
    const plain = applyFocus(chestDay, goals, new Map(), exercises);
    expect(applyFocus({ ...chestDay, recovering: new Set<BodyRegion>(['chest']) }, goals, new Map(), exercises)).toEqual(plain);
  });
});
