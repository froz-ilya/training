import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db/schema';
import { activeLimitations, deleteLimitation, endLimitation, isActiveOn, saveLimitation } from './limitations';
import type { Limitation } from './types';

const knee: Limitation = { id: 'l1', joint: 'knee', level: 'careful', from: '2026-03-10', until: '2026-03-20' };

beforeEach(async () => {
  await db.limitations.clear();
});

describe('isActiveOn', () => {
  it('counts both ends', () => {
    expect(isActiveOn(knee, '2026-03-09')).toBe(false);
    expect(isActiveOn(knee, '2026-03-10')).toBe(true);
    expect(isActiveOn(knee, '2026-03-20')).toBe(true);
    expect(isActiveOn(knee, '2026-03-21')).toBe(false);
  });

  it('goes on with no end', () => {
    expect(isActiveOn({ ...knee, until: undefined }, '2030-01-01')).toBe(true);
  });
});

describe('stored limitations', () => {
  it('adds one with a new id and saves changes to it', async () => {
    const id = await saveLimitation({ joint: 'shoulder', level: 'pause', from: '2026-03-01' });
    expect(await db.limitations.get(id)).toEqual({ id, joint: 'shoulder', level: 'pause', from: '2026-03-01' });
    await saveLimitation({ id, joint: 'shoulder', level: 'careful', from: '2026-03-01', note: 'Easy on it' });
    expect(await db.limitations.toArray()).toEqual([{ id, joint: 'shoulder', level: 'careful', from: '2026-03-01', note: 'Easy on it' }]);
  });

  it('lists the ones active on a day, earliest first', async () => {
    await db.limitations.bulkPut([
      { id: 'a', joint: 'wrist', level: 'pause', from: '2026-03-15' },
      knee,
      { id: 'b', joint: 'hip', level: 'pause', from: '2026-04-01' },
    ]);
    expect((await activeLimitations('2026-03-16')).map((l) => l.id)).toEqual(['l1', 'a']);
    expect((await activeLimitations('2026-03-25')).map((l) => l.id)).toEqual(['a']);
  });

  it('ends one as of yesterday', async () => {
    await db.limitations.put({ ...knee, until: undefined });
    await endLimitation('l1', '2026-04-01');
    expect(await db.limitations.get('l1')).toEqual({ ...knee, until: '2026-03-31' });
    expect(await activeLimitations('2026-04-01')).toEqual([]);
  });

  it('leaves an end that already came alone', async () => {
    await db.limitations.put(knee);
    await endLimitation('l1', '2026-04-01');
    expect(await db.limitations.get('l1')).toEqual(knee);
  });

  it('removes one that starts today when it ends, since it never applied', async () => {
    await db.limitations.put(knee);
    await endLimitation('l1', '2026-03-10');
    expect(await db.limitations.count()).toBe(0);
  });

  it('deletes one', async () => {
    await db.limitations.put(knee);
    await deleteLimitation('l1');
    expect(await db.limitations.count()).toBe(0);
  });
});
