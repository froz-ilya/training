import { daysBetween, fromISODate, isTime, toISODate } from '../dates';
import type { CreatineRoutine, CreatineSlot } from '../types';
import { cycleDay } from './creatine';

/**
 * Creatine reminders as an iCalendar file (RFC 5545) for the phone's own calendar
 * (docs/plan-nutrition.md, N1.4). The app has no server, so the calendar's alarm does the reminding.
 *
 * Only the dose and the time go in: the summary text the caller passes for each slot, and the time.
 * No names, no history.
 *
 * Times are floating local times (no `Z`, no `TZID`): "08:00" rings at 08:00 on the phone's clock
 * wherever it is and on either side of a daylight-saving change, as a dose "every morning at 8" means.
 * A `TZID` would need a `VTIMEZONE` block with the zone's rules, which the device can't produce
 * reliably offline, and a UTC time would drift by an hour across daylight saving.
 */

/** How far ahead a cycle's "on" stretches go: about 6 months. Sharing the file again extends it. */
export const CALENDAR_HORIZON_DAYS = 183;

export interface CreatineIcsOptions {
  /** Local date, YYYY-MM-DD. */
  today: string;
  /** Local time now, HH:MM: a reminder time already past today starts tomorrow. */
  now: string;
  /** When the file was made, for DTSTAMP (UTC). */
  stamp: Date;
  /** The event's title for a slot, in the interface language: "Creatine 5 g". */
  summary: (slot: CreatineSlot) => string;
}

/** The slots that get a calendar event: a reminder time, every day. A training-day dose has the logger's chip. */
export function reminderSlots(routine: CreatineRoutine): CreatineSlot[] {
  return routine.slots.filter((slot) => slot.days === 'every' && isTime(slot.remindAt));
}

function addDays(date: string, days: number): string {
  const day = fromISODate(date);
  day.setDate(day.getDate() + days);
  return toISODate(day);
}

const compact = (date: string) => date.replaceAll('-', '');

/** SEQUENCE counts from here, in seconds: a later file has a higher number, so calendars that compare it update. */
const SEQUENCE_EPOCH = Date.UTC(2026, 0, 1);

/** A TEXT value: backslash, semicolon, comma and newlines escaped (RFC 5545 3.3.11). */
export function escapeText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/**
 * A content line folded at 75 octets (RFC 5545 3.1): continuation lines start with a space, and a
 * multi-byte character is never split.
 */
export function foldLine(line: string): string {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let current = '';
  let octets = 0;
  let limit = 75;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (octets + size > limit) {
      parts.push(current);
      current = '';
      octets = 0;
      limit = 74; // the leading space takes one octet
    }
    current += char;
    octets += size;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

function utcStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** The UID part from a slot id: letters, digits and dashes only. */
const safeId = (id: string) => id.replace(/[^A-Za-z0-9-]/g, '-');

interface Series {
  uid: string;
  start: string;
  count?: number;
}

/**
 * The series for one slot. Without a cycle, one open-ended daily series. With one, a series per "on"
 * stretch starting within the horizon, each with its COUNT, keyed by the stretch's start in the
 * cycle so sharing the file again gives the same UIDs. Days before the cycle's `from` count as on,
 * as the Today card reads them (`creatineRun()`), so they join the first stretch; when that stretch
 * starts past the horizon, the days before it run up to the horizon.
 */
function seriesOf(slot: CreatineSlot, routine: CreatineRoutine, first: string, today: string): Series[] {
  const id = safeId(slot.id);
  const cycle = routine.cycle;
  if (!cycle) return [{ uid: `creatine-${id}@training`, start: first }];
  const period = cycle.onDays + cycle.offDays;
  const series: Series[] = [];
  // The stretch `first` falls in, or the next one when it's in a pause.
  let phaseStart: string;
  const at = cycleDay(cycle, first);
  if (!at) phaseStart = cycle.from;
  else if (at.phase === 'on') phaseStart = addDays(first, -(at.day - 1));
  else phaseStart = addDays(first, at.of - at.day + 1);
  const horizon = addDays(today, CALENDAR_HORIZON_DAYS);
  const uid = (start: string) => `creatine-${id}-${compact(start)}@training`;
  if (!at && first <= horizon) {
    // Before the cycle: every day from `first`, through the first stretch, or up to the horizon.
    const end = cycle.from <= horizon ? addDays(cycle.from, cycle.onDays - 1) : horizon;
    series.push({ uid: uid(cycle.from), start: first, count: daysBetween(first, end) + 1 });
    phaseStart = addDays(cycle.from, period);
  }
  for (; phaseStart <= horizon; phaseStart = addDays(phaseStart, period)) {
    const end = addDays(phaseStart, cycle.onDays - 1);
    const start = first > phaseStart ? first : phaseStart;
    const count = daysBetween(start, end) + 1;
    if (count < 1) continue;
    series.push({ uid: uid(phaseStart), start, count });
  }
  return series;
}

/**
 * The reminders file: one daily series a slot with `remindAt` and `days: 'every'` (or one per "on"
 * stretch with a cycle), each with an alarm at the time. Null when there's nothing to add: no slot has
 * a reminder time, or the cycle has no day on within the horizon.
 */
export function creatineIcs(routine: CreatineRoutine, options: CreatineIcsOptions): string | null {
  const slots = reminderSlots(routine);
  if (!slots.length) return null;
  const stamp = utcStamp(options.stamp);
  const sequence = Math.max(0, Math.floor((options.stamp.getTime() - SEQUENCE_EPOCH) / 1000));
  let events = 0;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//training//creatine reminders//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const slot of slots) {
    const time = slot.remindAt!.replace(':', '') + '00';
    const first = slot.remindAt! > options.now ? options.today : addDays(options.today, 1);
    const summary = escapeText(options.summary(slot));
    for (const series of seriesOf(slot, routine, first, options.today)) {
      events++;
      lines.push(
        'BEGIN:VEVENT',
        `UID:${series.uid}`,
        `DTSTAMP:${stamp}`,
        `LAST-MODIFIED:${stamp}`,
        `SEQUENCE:${sequence}`,
        `DTSTART:${compact(series.start)}T${time}`,
        'DURATION:PT5M',
        series.count ? `RRULE:FREQ=DAILY;COUNT=${series.count}` : 'RRULE:FREQ=DAILY',
        `SUMMARY:${summary}`,
        'TRANSP:TRANSPARENT',
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${summary}`,
        'TRIGGER:PT0M',
        'END:VALARM',
        'END:VEVENT',
      );
    }
  }
  if (!events) return null;
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
