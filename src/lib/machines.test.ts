import { describe, expect, it } from 'vitest';
import { atGym, currentGym, defaultMachine, isPrimaryKey, keyOf, machineIndex, machineList, machineOf, machinesAt, NO_MACHINES, primaryKey, settingOf, splitsByGym, type MachineSummary } from './machines';
import type { Exercise, Gym, Machine } from './types';

const PRESS: Pick<Exercise, 'id' | 'equipment'> = { id: 'leg-press', equipment: 'machine' };
const CURL: Pick<Exercise, 'id' | 'equipment'> = { id: 'dumbbell-curl', equipment: 'dumbbell' };

const gymA: Gym = { id: 'gym-a', name: 'North', since: '2026-01-01' };
const gymB: Gym = { id: 'gym-b', name: '', since: '2026-06-01' };
const machine = (id: string, gymId: string, extra: Partial<Machine> = {}): Machine => ({ id, gymId, exerciseId: PRESS.id, createdAt: 1, ...extra });

describe('machineOf', () => {
  it('reads every set as one primary machine on a device with no gyms or machines', () => {
    const keys = ['2025-01-01', '2026-03-01', '2026-09-01'].map((date) => machineOf({}, { date }, PRESS, NO_MACHINES));
    expect(new Set(keys).size).toBe(1);
    expect(isPrimaryKey(keys[0])).toBe(true);
  });

  it('splits machines by gym, but not free weights', () => {
    const index = machineIndex([gymA, gymB], []);
    expect(machineOf({}, { date: '2026-02-01' }, PRESS, index)).not.toBe(machineOf({}, { date: '2026-07-01' }, PRESS, index));
    expect(machineOf({}, { date: '2026-02-01' }, CURL, index)).toBe(machineOf({}, { date: '2026-07-01' }, CURL, index));
    expect(splitsByGym({ equipment: 'cable' })).toBe(true);
    expect(splitsByGym({ equipment: 'barbell' })).toBe(false);
  });

  it('goes by the workout’s own gym before its date', () => {
    const index = machineIndex([gymA, gymB], []);
    expect(machineOf({}, { date: '2026-07-01', gymId: 'gym-a' }, PRESS, index)).toBe(primaryKey(PRESS, 'gym-a'));
  });

  it('reads a named machine by its row, and a missing or foreign row as primary', () => {
    const index = machineIndex([gymA], [machine('m2', 'gym-a'), { ...machine('other', 'gym-a'), exerciseId: 'hack-squat' }]);
    const workout = { date: '2026-02-01' };
    expect(machineOf({ machineId: 'm2' }, workout, PRESS, index)).toBe('m2');
    expect(machineOf({ machineId: 'gone' }, workout, PRESS, index)).toBe(primaryKey(PRESS, 'gym-a'));
    expect(machineOf({ machineId: 'other' }, workout, PRESS, index)).toBe(primaryKey(PRESS, 'gym-a'));
  });

  it('reads a set on the primary machine’s row as the primary machine', () => {
    const primary = machine('p', 'gym-a', { primary: true, name: 'Old one' });
    const index = machineIndex([gymA], [primary]);
    expect(machineOf({ machineId: 'p' }, { date: '2026-02-01' }, PRESS, index)).toBe(machineOf({}, { date: '2026-02-01' }, PRESS, index));
    expect(keyOf(primary, PRESS)).toBe(primaryKey(PRESS, 'gym-a'));
  });
});

describe('machinesAt', () => {
  it('lists the primary first, then the others in the order they were added, numbered', () => {
    const rows = [machine('late', 'gym-a', { createdAt: 9 }), machine('early', 'gym-a', { createdAt: 3 }), machine('elsewhere', 'gym-b')];
    expect(machinesAt(PRESS, 'gym-a', rows).map((c) => [c.key, c.number, c.primary])).toEqual([
      [primaryKey(PRESS, 'gym-a'), 1, true],
      ['early', 2, false],
      ['late', 3, false],
    ]);
  });

  it('has only the primary for an exercise with no machines', () => {
    expect(machinesAt(PRESS, undefined, [])).toEqual([{ key: primaryKey(PRESS, undefined), primary: true, number: 1 }]);
  });
});

describe('settingOf', () => {
  it('keeps the exercise’s machine setting as the primary machine’s, unless its row has one', () => {
    expect(settingOf({ primary: true }, 'seat 4')).toBe('seat 4');
    expect(settingOf({ primary: true, row: machine('p', 'gym-a', { primary: true }) }, 'seat 4')).toBe('seat 4');
    expect(settingOf({ primary: true, row: machine('p', 'gym-a', { primary: true, setting: 'seat 6' }) }, 'seat 4')).toBe('seat 6');
    expect(settingOf({ primary: false, row: machine('m2', 'gym-a') }, 'seat 4')).toBeUndefined();
  });
});

describe('defaultMachine', () => {
  const index = machineIndex([gymA, gymB], [machine('m2', 'gym-a'), machine('b2', 'gym-b')]);

  it('takes the machine of the latest session at the gym', () => {
    const sessions = [{ machine: primaryKey(PRESS, 'gym-a') }, { machine: 'm2' }, { machine: 'b2' }];
    expect(defaultMachine(PRESS, sessions, 'gym-a', index)).toBe('m2');
    expect(defaultMachine(PRESS, sessions, 'gym-b', index)).toBe('b2');
  });

  it('starts at the gym’s primary machine when nothing was done there', () => {
    expect(defaultMachine(PRESS, [{ machine: 'm2' }], 'gym-b', index)).toBe(primaryKey(PRESS, 'gym-b'));
    expect(atGym(primaryKey(CURL, 'gym-a'), CURL, 'gym-b', index)).toBe(true);
  });
});

describe('currentGym', () => {
  it('is the gym the user picked, else the latest by date', () => {
    expect(currentGym([gymA, gymB], '', '2026-07-01')?.id).toBe('gym-b');
    expect(currentGym([gymA, gymB], 'gym-a', '2026-07-01')?.id).toBe('gym-a');
    expect(currentGym([gymA, gymB], 'gone', '2026-07-01')?.id).toBe('gym-b');
    expect(currentGym([], '', '2026-07-01')).toBeUndefined();
  });
});

describe('machineList', () => {
  const gymC: Gym = { id: 'gym-c', name: 'South', since: '2026-09-01' };
  const gyms = [gymA, gymB, gymC];
  const summary = (machine: string, gymId: string | undefined, best: number): MachineSummary<number> => ({ machine, gymId, sessions: 3, best, lastDate: '2026-05-01' });

  it('lists the gyms the exercise was done at, the current one first, then newest first', () => {
    const histories = [summary(primaryKey(PRESS, 'gym-a'), 'gym-a', 100), summary(primaryKey(PRESS, 'gym-c'), 'gym-c', 90), summary(primaryKey(PRESS, undefined), undefined, 80)];
    const groups = machineList(PRESS, histories, [], gyms, 'seat 3', 'gym-a');
    expect(groups.map((g) => [g.gymId, g.current])).toEqual([
      ['gym-a', true],
      ['gym-c', false],
      [undefined, false],
    ]);
    // Gym B never had it, so it isn't listed.
    expect(groups.every((g) => g.lines.every((l) => l.history))).toBe(true);
    expect(groups.map((g) => g.lines[0].history?.best)).toEqual([100, 90, 80]);
  });

  it('shows the exercise’s machine setting only on the current gym’s primary machine', () => {
    const histories = [summary(primaryKey(PRESS, 'gym-a'), 'gym-a', 100), summary(primaryKey(PRESS, 'gym-b'), 'gym-b', 90)];
    const groups = machineList(PRESS, histories, [], gyms, 'seat 3', 'gym-b');
    expect(groups.map((g) => [g.gymId, g.lines[0].setting])).toEqual([
      ['gym-b', 'seat 3'],
      ['gym-a', undefined],
    ]);
  });

  it('keeps a named machine’s own setting, and lists a new one with no sessions only at the current gym', () => {
    const rows = [machine('m2', 'gym-a', { setting: 'pin 2' }), machine('new', 'gym-b')];
    const histories = [summary(primaryKey(PRESS, 'gym-a'), 'gym-a', 100), summary('m2', 'gym-a', 60)];
    const groups = machineList(PRESS, histories, rows, gyms, undefined, 'gym-b');
    expect(groups.map((g) => [g.gymId, g.lines.map((l) => [l.choice.key, l.choice.number, l.setting])])).toEqual([
      ['gym-b', [['new', 2, undefined]]],
      [
        'gym-a',
        [
          [primaryKey(PRESS, 'gym-a'), 1, undefined],
          ['m2', 2, 'pin 2'],
        ],
      ],
    ]);
  });

  it('lists a free-weight exercise’s shared machine once, under the current gym', () => {
    const groups = machineList(CURL, [summary(primaryKey(CURL, undefined), 'gym-a', 20)], [], gyms, 'bench 2', 'gym-c');
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ gymId: 'gym-c', current: true, lines: [{ setting: 'bench 2' }] });
  });
});
