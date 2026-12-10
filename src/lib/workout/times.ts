import { fromISODate, isTime } from '../dates';
import type { Workout } from '../types';

/** The local time of day of a timestamp, as a time input takes it. */
export function clockTime(at: number | undefined): string {
  if (at === undefined) return '';
  const date = new Date(at);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** A local time on a day, as a timestamp; `later` days after it. */
function at(day: string, time: string, later = 0): number {
  const date = fromISODate(day);
  const [hours, minutes] = time.split(':').map(Number);
  date.setDate(date.getDate() + later);
  date.setHours(hours, minutes, 0, 0);
  return date.getTime();
}

/**
 * What to store when the user sets a workout's start or end time by hand. Both fall on the workout's
 * date, and an end earlier in the day than the start is after midnight. Nothing for a value that
 * isn't a time, such as a cleared field.
 */
export function timeChanges(
  workout: Pick<Workout, 'date' | 'startedAt' | 'finishedAt'>,
  field: 'start' | 'end',
  value: string,
): Partial<Pick<Workout, 'startedAt' | 'finishedAt'>> {
  const time = value.slice(0, 5);
  if (!isTime(time)) return {};
  const start = field === 'start' ? time : clockTime(workout.startedAt);
  const end = field === 'end' ? time : clockTime(workout.finishedAt);
  return {
    ...(start && { startedAt: at(workout.date, start) }),
    ...(end && { finishedAt: at(workout.date, end, start && end < start ? 1 : 0) }),
  };
}
