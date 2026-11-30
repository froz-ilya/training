import { describe, expect, it } from 'vitest';
import { CATALOG } from './exercises';
import { CATALOG_GEAR, GEAR_ICONS, GEAR_IDS, GEAR_SECTIONS, gearOf, NEEDS_NOTHING } from './gear';
import { de, en, ru } from '../i18n/messages/gym';

describe('gear', () => {
  it('lists every catalogue exercise, and nothing else', () => {
    expect([...CATALOG_GEAR.keys()].sort()).toEqual(CATALOG.map((e) => e.id).sort());
  });

  it('lists each exercise once', () => {
    const ids = [...CATALOG_GEAR.keys()];
    expect(new Set(ids).size).toBe(CATALOG.length);
  });

  it('needs nothing only for bodyweight work', () => {
    for (const id of NEEDS_NOTHING) expect(CATALOG.find((e) => e.id === id)!.equipment, id).toBe('bodyweight');
    for (const exercise of CATALOG.filter((e) => e.equipment !== 'bodyweight')) expect(gearOf(exercise).length, exercise.id).toBeGreaterThan(0);
  });

  it('matches the catalogue’s equipment where it says one', () => {
    const needs = (id: string) => gearOf({ id });
    for (const exercise of CATALOG) {
      if (exercise.equipment === 'smith') expect(needs(exercise.id), exercise.id).toContain('smith');
      if (exercise.equipment === 'dumbbell') expect(needs(exercise.id), exercise.id).toContain('dumbbells');
    }
  });

  it('has a drawing and a name in three languages for every gear, and uses all of them', () => {
    const names = [en, de, ru] as Record<string, string>[];
    for (const id of GEAR_IDS) {
      expect(GEAR_ICONS[id], id).toMatch(/^M[\d.\s,MLHVCSQTAZmlhvcsqtaz-]+$/);
      for (const lang of names) expect(lang[`gym.gear.${id}`], id).toBeTruthy();
      expect([...CATALOG_GEAR.values()].some((gear) => gear.includes(id)), id).toBe(true);
    }
  });

  it('shows every gear in one checklist section', () => {
    expect(GEAR_SECTIONS.flatMap((s) => s.gear).sort()).toEqual([...GEAR_IDS].sort());
  });

  it('needs nothing it can tell for a user’s own exercise', () => {
    expect(gearOf({ id: 'custom-abc' })).toEqual([]);
  });
});
