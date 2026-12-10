import type { SetKind } from '../types';

/**
 * «Сегодня мало времени»: which open sets to take out so what's left of a workout fits the time.
 * Done sets are never touched. In order, only as far as needed: Focus's extra sets; the other lifts
 * down to `KEPT_SETS`; the other lifts not started yet; the main (compound) lifts down to
 * `KEPT_SETS`; the main lifts not started yet. Later cards go first, and one exercise always stays.
 */

export const KEPT_SETS = 2;

export interface ShortenSet {
  id: string;
  kind: SetKind;
  done: boolean;
  extra?: boolean;
}

export interface ShortenEntry {
  compound: boolean;
  sets: ShortenSet[];
}

export interface Shortened {
  /** Sets to remove, warm-ups of a dropped exercise included. */
  remove: string[];
  /** Exercises dropped altogether. */
  dropped: number;
  /** Roughly how long what's left takes. */
  minutes: number;
  /** False when what's left still runs over, as nothing more may go. */
  fits: boolean;
}

/** `perSet`: the user's minutes a work set, warm-ups and rest included (`planMinutesPerSet()`). */
export function shorten(entries: ShortenEntry[], minutes: number, perSet: number): Shortened {
  const budget = Math.floor(minutes / perSet);
  const gone = new Set<string>();
  const left = (entry: ShortenEntry) => entry.sets.filter((s) => !gone.has(s.id));
  const open = () => entries.flatMap(left).filter((s) => s.kind === 'work' && !s.done).length;
  const backwards = [...entries].reverse();
  let dropped = 0;
  /** Sets cut from an exercise that stays, in the order they went. */
  const trimmed: ShortenSet[] = [];

  for (const entry of backwards) {
    for (const set of [...entry.sets].reverse()) {
      if (open() > budget && set.extra && !set.done) gone.add(set.id);
    }
  }
  for (const compound of [false, true]) {
    const group = backwards.filter((e) => e.compound === compound);
    // A set at a time round the group, so no one exercise gives them all.
    for (let cut = true; cut && open() > budget; ) {
      cut = false;
      for (const entry of group) {
        const work = left(entry).filter((s) => s.kind === 'work');
        const set = [...work].reverse().find((s) => !s.done);
        if (open() <= budget || work.length <= KEPT_SETS || !set) continue;
        gone.add(set.id);
        trimmed.push(set);
        cut = true;
      }
    }
    for (const entry of group) {
      const sets = left(entry);
      const others = entries.some((e) => e !== entry && left(e).length);
      if (open() <= budget || !sets.length || !others || sets.some((s) => s.done)) continue;
      for (const set of sets) gone.add(set.id);
      dropped++;
    }
  }
  // Dropping a whole exercise can free more than was needed: the last sets trimmed come back.
  for (const set of trimmed.reverse()) {
    const owner = entries.find((e) => e.sets.includes(set))!;
    if (open() < budget && left(owner).length) gone.delete(set.id);
  }
  return { remove: [...gone], dropped, minutes: Math.round(open() * perSet), fits: open() <= budget };
}
