import { describe, expect, it } from 'vitest';
import type { CreatineRoutine, CreatineSlot } from '../types';
import { CALENDAR_HORIZON_DAYS, creatineIcs, escapeText, foldLine, reminderSlots } from './calendar';

const stamp = new Date(Date.UTC(2026, 10, 30, 9, 15, 0));
const summary = (slot: CreatineSlot) => `Creatine ${slot.grams} g`;
const base = { today: '2026-11-30', now: '07:00', stamp, summary };

const morning: CreatineSlot = { id: 'm1', when: 'morning', days: 'every', grams: 5, remindAt: '08:00' };
const pre: CreatineSlot = { id: 'p1', when: 'preWorkout', days: 'workout', grams: 5, remindAt: '17:30' };
const evening: CreatineSlot = { id: 'e1', when: 'evening', days: 'every', grams: 3, remindAt: '21:45' };

/** Unfolded content lines. */
function lines(ics: string): string[] {
  return ics.replace(/\r\n /g, '').split('\r\n').filter(Boolean);
}

function events(ics: string): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  let current: Record<string, string> | null = null;
  for (const line of lines(ics)) {
    if (line === 'BEGIN:VEVENT') current = {};
    else if (line === 'END:VEVENT') {
      out.push(current!);
      current = null;
    } else if (current && !line.startsWith('BEGIN:') && !line.startsWith('END:')) {
      const at = line.indexOf(':');
      const key = line.slice(0, at);
      if (!(key in current)) current[key] = line.slice(at + 1);
    }
  }
  return out;
}

describe('creatineIcs', () => {
  it('holds one daily series per remindAt slot with a fixed UID and an alarm', () => {
    const ics = creatineIcs({ slots: [morning, evening] }, base)!;
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    const list = events(ics);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({
      UID: 'creatine-m1@training',
      DTSTART: '20261130T080000',
      RRULE: 'FREQ=DAILY',
      SUMMARY: 'Creatine 5 g',
      DTSTAMP: '20261130T091500Z',
    });
    expect(list[1]).toMatchObject({ UID: 'creatine-e1@training', DTSTART: '20261130T214500', RRULE: 'FREQ=DAILY' });
    expect(lines(ics).filter((line) => line === 'BEGIN:VALARM')).toHaveLength(2);
    expect(lines(ics)).toContain('ACTION:DISPLAY');
    expect(lines(ics)).toContain('TRIGGER:PT0M');
  });

  it('marks each event with LAST-MODIFIED and a SEQUENCE that grows with time', () => {
    const a = events(creatineIcs({ slots: [morning] }, base)!)[0];
    const later = new Date(stamp.getTime() + 60_000);
    const b = events(creatineIcs({ slots: [morning] }, { ...base, stamp: later })!)[0];
    expect(a['LAST-MODIFIED']).toBe('20261130T091500Z');
    expect(Number(a.SEQUENCE)).toBeGreaterThan(0);
    expect(Number(b.SEQUENCE)).toBe(Number(a.SEQUENCE) + 60);
  });

  it('keeps the same UIDs when the file is made again on another day', () => {
    const a = events(creatineIcs({ slots: [morning] }, base)!);
    const b = events(creatineIcs({ slots: [morning] }, { ...base, today: '2027-01-15' })!);
    expect(a[0].UID).toBe(b[0].UID);
  });

  it('starts tomorrow when today’s time has passed', () => {
    const ics = creatineIcs({ slots: [morning] }, { ...base, now: '08:00' })!;
    expect(events(ics)[0].DTSTART).toBe('20261201T080000');
  });

  it('uses floating local times, the same on both sides of a daylight-saving change', () => {
    // Late March: clocks change in Europe, but the reminder stays at 08:00 on the phone's clock.
    const ics = creatineIcs({ slots: [morning] }, { ...base, today: '2027-03-27', now: '09:00' })!;
    const start = events(ics)[0].DTSTART;
    expect(start).toBe('20270328T080000');
    expect(ics).not.toMatch(/DTSTART[^\r]*Z\r/);
    expect(ics).not.toContain('TZID');
  });

  it('leaves out training-day slots and slots with no time', () => {
    const plain: CreatineSlot = { id: 'x', when: 'any', days: 'every', grams: 5 };
    const ics = creatineIcs({ slots: [plain, pre, morning] }, base)!;
    expect(events(ics).map((event) => event.UID)).toEqual(['creatine-m1@training']);
  });

  it('gives nothing to add when no every-day slot has a time', () => {
    const routine: CreatineRoutine = { slots: [{ id: 'x', when: 'any', days: 'every', grams: 5 }, pre] };
    expect(reminderSlots(routine)).toEqual([]);
    expect(creatineIcs(routine, base)).toBeNull();
  });

  it('puts in no text but the dose and the time', () => {
    const ics = creatineIcs({ slots: [{ ...morning, id: 'a-b' }] }, base)!;
    const allowed = /^(BEGIN|END|VERSION|PRODID|CALSCALE|METHOD|UID|DTSTAMP|LAST-MODIFIED|SEQUENCE|DTSTART|DURATION|RRULE|SUMMARY|TRANSP|ACTION|DESCRIPTION|TRIGGER):/;
    for (const line of lines(ics)) expect(line).toMatch(allowed);
    const texts = lines(ics).filter((line) => /^(SUMMARY|DESCRIPTION):/.test(line));
    expect(texts).toEqual(['SUMMARY:Creatine 5 g', 'DESCRIPTION:Creatine 5 g']);
  });

  it('gives a cycle its "on" stretches only, as separate series', () => {
    const routine: CreatineRoutine = { slots: [morning], cycle: { onDays: 30, offDays: 30, from: '2026-11-21' } };
    const list = events(creatineIcs(routine, base)!);
    // Day 10 of the first stretch today: the rest of it, then one stretch every 60 days.
    expect(list[0]).toMatchObject({ UID: 'creatine-m1-20261121@training', DTSTART: '20261130T080000', RRULE: 'FREQ=DAILY;COUNT=21' });
    expect(list[1]).toMatchObject({ UID: 'creatine-m1-20270120@training', DTSTART: '20270120T080000', RRULE: 'FREQ=DAILY;COUNT=30' });
    expect(list[2]).toMatchObject({ UID: 'creatine-m1-20270321@training', DTSTART: '20270321T080000', RRULE: 'FREQ=DAILY;COUNT=30' });
    // Each stretch starts within about 6 months of today.
    expect(list.length).toBe(4);
    expect(list.every((event) => event.DTSTART <= '20270601T235959')).toBe(true);
    expect(CALENDAR_HORIZON_DAYS).toBeGreaterThanOrEqual(180);
  });

  it('keeps a stretch’s UID when the file is made again later in it', () => {
    const routine: CreatineRoutine = { slots: [morning], cycle: { onDays: 30, offDays: 30, from: '2026-11-21' } };
    const later = events(creatineIcs(routine, { ...base, today: '2026-12-05' })!);
    expect(later[0]).toMatchObject({ UID: 'creatine-m1-20261121@training', DTSTART: '20261205T080000', RRULE: 'FREQ=DAILY;COUNT=16' });
  });

  it('starts at the next on-day when the cycle is in its pause', () => {
    const routine: CreatineRoutine = { slots: [morning], cycle: { onDays: 20, offDays: 10, from: '2026-11-05' } };
    // 5–24 Nov on, 25 Nov – 4 Dec off: today is day 6 of the pause.
    const list = events(creatineIcs(routine, base)!);
    expect(list[0]).toMatchObject({ UID: 'creatine-m1-20261205@training', DTSTART: '20261205T080000', RRULE: 'FREQ=DAILY;COUNT=20' });
    expect(list[1].DTSTART).toBe('20270104T080000');
  });

  it('reminds every day until a cycle that starts in the future, as the Today card does', () => {
    const routine: CreatineRoutine = { slots: [morning], cycle: { onDays: 10, offDays: 20, from: '2026-12-10' } };
    const list = events(creatineIcs(routine, base)!);
    // Today to 9 Dec (before the cycle), then 10–19 Dec on: one series of 20 days.
    expect(list[0]).toMatchObject({ UID: 'creatine-m1-20261210@training', DTSTART: '20261130T080000', RRULE: 'FREQ=DAILY;COUNT=20' });
    expect(list[1]).toMatchObject({ UID: 'creatine-m1-20270109@training', DTSTART: '20270109T080000', RRULE: 'FREQ=DAILY;COUNT=10' });
  });

  it('reminds up to the horizon when the cycle starts more than 6 months ahead', () => {
    const routine: CreatineRoutine = { slots: [morning], cycle: { onDays: 30, offDays: 30, from: '2027-07-01' } };
    const list = events(creatineIcs(routine, base)!);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      UID: 'creatine-m1-20270701@training',
      DTSTART: '20261130T080000',
      RRULE: `FREQ=DAILY;COUNT=${CALENDAR_HORIZON_DAYS + 1}`,
    });
  });

  it('reaches the next day on after the longest pause the settings allow', () => {
    // 1 on, 180 off: 29 Nov was the day on, so the pause runs to 28 May and the next day on, 29 May, is in the file.
    const routine: CreatineRoutine = { slots: [morning], cycle: { onDays: 1, offDays: 180, from: '2026-11-29' } };
    const list = events(creatineIcs(routine, { ...base, now: '09:00' })!);
    expect(list[0]).toMatchObject({ UID: 'creatine-m1-20270529@training', DTSTART: '20270529T080000', RRULE: 'FREQ=DAILY;COUNT=1' });
  });

  it('gives nothing to add when no day on falls within the horizon', () => {
    const routine: CreatineRoutine = { slots: [morning], cycle: { onDays: 1, offDays: 400, from: '2026-11-29' } };
    expect(creatineIcs(routine, base)).toBeNull();
  });

  it('skips a stretch whose last day is today when today’s time has passed', () => {
    const routine: CreatineRoutine = { slots: [morning], cycle: { onDays: 10, offDays: 5, from: '2026-11-21' } };
    // 21–30 Nov on: today is the last day, but 08:00 has passed.
    const list = events(creatineIcs(routine, { ...base, now: '09:00' })!);
    expect(list[0]).toMatchObject({ UID: 'creatine-m1-20261206@training', DTSTART: '20261206T080000', RRULE: 'FREQ=DAILY;COUNT=10' });
  });

  it('escapes and folds the summary, never splitting a character', () => {
    const long = (slot: CreatineSlot) => `Креатин; ${slot.grams} г, утром\\вечером\nи ещё очень длинный текст для проверки переноса строк`;
    const ics = creatineIcs({ slots: [morning] }, { ...base, summary: long })!;
    const encoder = new TextEncoder();
    for (const line of ics.split('\r\n')) expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    expect(ics.split('\r\n').some((line) => line.startsWith(' '))).toBe(true);
    const unfolded = lines(ics).find((line) => line.startsWith('SUMMARY:'))!;
    expect(unfolded).toBe('SUMMARY:Креатин\\; 5 г\\, утром\\\\вечером\\nи ещё очень длинный текст для проверки переноса строк');
    expect(ics).not.toContain('�');
    expect(/[^\r]\n/.test(ics)).toBe(false);
  });
});

describe('escapeText and foldLine', () => {
  it('escapes backslash, semicolon, comma and newlines', () => {
    expect(escapeText('a\\b;c,d\ne\r\nf')).toBe('a\\\\b\\;c\\,d\\ne\\nf');
  });

  it('folds at 75 octets with a leading space on continuation lines', () => {
    const folded = foldLine('X'.repeat(160));
    const parts = folded.split('\r\n');
    expect(parts[0]).toHaveLength(75);
    expect(parts[1]).toBe(' ' + 'X'.repeat(74));
    expect(parts[2]).toBe(' ' + 'X'.repeat(11));
    expect(foldLine('short')).toBe('short');
  });
});
