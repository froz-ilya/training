import { afterEach, describe, expect, it } from 'vitest';
import { setUiLang } from '../i18n.svelte';
import { doseLabel, fmtTime, whenLabel } from './text';

afterEach(() => setUiLang('en'));

describe('nutrition text', () => {
  it('writes a stored time the way the language does, and nothing for none', () => {
    setUiLang('de');
    expect(fmtTime('07:05')).toBe('07:05');
    expect(fmtTime(undefined)).toBe('');
    expect(fmtTime('7:5')).toBe('');
  });

  it('names only the day for an entry with no time', () => {
    expect(whenLabel('2026-03-04', '', '2026-03-04')).toBe('Today');
    expect(whenLabel('2026-03-03', '', '2026-03-04')).toBe('Yesterday');
    expect(whenLabel('2026-03-04', '20:00', '2026-03-04')).toMatch(/^Today, /);
  });

  it('reads a dose for a slot the routine no longer has as logged by hand', () => {
    const slots = [{ id: 'm', when: 'morning' as const, days: 'every' as const, grams: 5 }];
    expect(doseLabel({ id: 'd', date: '2026-03-04', grams: 5, slot: 'gone' }, slots)).toBe('Creatine 5 g, logged by hand');
    expect(doseLabel({ id: 'd', date: '2026-03-04', grams: 5, slot: 'm' }, slots)).toBe('Creatine in the morning, 5 g');
  });
});
