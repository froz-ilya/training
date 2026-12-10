import Dexie from 'dexie';
import { toISODate } from './dates';
import { settings } from './settings.svelte';

/**
 * What a screen last showed, so that coming back to it shows it at once instead of piece by piece as
 * each read answers. Kept in memory only, and good only while nothing has been written to the
 * database, no setting has changed and the day is the same: a stale screen is never shown.
 */
let version = 0;
Dexie.on('storagemutated', () => void version++);

const kept = new Map<string, { value: unknown; stamp: string }>();

const stamp = () => `${version} ${toISODate()} ${JSON.stringify(settings)}`;

export function remember<T>(key: string, value: T): void {
  kept.set(key, { value, stamp: stamp() });
}

export function recall<T>(key: string): T | undefined {
  const entry = kept.get(key);
  return entry && entry.stamp === stamp() ? (entry.value as T) : undefined;
}
