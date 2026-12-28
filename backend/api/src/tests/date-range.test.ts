import { describe, it, expect } from 'vitest';
import {
  FALLBACK_TIME_ZONE,
  InvalidDateRangeError,
  dayStartInTimeZone,
  isValidCalendarDate,
  parseDateFilterValue,
  resolveDateRangeFilter,
  resolveTimeZone,
} from '../utils/date-range.js';

describe('date-range helper — strict calendar validation', () => {
  it('accepts real leap days and rejects impossible dates', () => {
    expect(isValidCalendarDate(2024, 2, 29)).toBe(true);
    expect(isValidCalendarDate(2000, 2, 29)).toBe(true);
    expect(isValidCalendarDate(2026, 2, 29)).toBe(false);
    expect(isValidCalendarDate(1900, 2, 29)).toBe(false);
    expect(isValidCalendarDate(2026, 2, 30)).toBe(false);
    expect(isValidCalendarDate(2026, 13, 1)).toBe(false);
    expect(isValidCalendarDate(2026, 4, 31)).toBe(false);
    expect(isValidCalendarDate(2026, 4, 30)).toBe(true);
  });

  it('parses strict YYYY-MM-DD and rejects ambiguous/impossible inputs', () => {
    expect(parseDateFilterValue('2026-12-24')).toEqual({ kind: 'date', year: 2026, month: 12, day: 24 });
    expect(parseDateFilterValue('2026-02-30')).toBeNull();
    expect(parseDateFilterValue('2026-13-01')).toBeNull();
    expect(parseDateFilterValue('12/24/2026')).toBeNull();
    expect(parseDateFilterValue('1')).toBeNull();
    expect(parseDateFilterValue('2026-12-24T10:00:00')).toBeNull(); // no offset: ambiguous
    expect(parseDateFilterValue('2026-12-24 10:00:00Z')).toBeNull(); // space separator
    expect(parseDateFilterValue('Dec 24 2026')).toBeNull();
    expect(parseDateFilterValue('')).toBeNull();
  });

  it('parses explicit-offset timestamps exactly and validates components', () => {
    const z = parseDateFilterValue('2026-12-24T00:00:00Z');
    expect(z?.kind).toBe('timestamp');
    if (z?.kind === 'timestamp') expect(z.epochMs).toBe(Date.UTC(2026, 11, 24));

    const ist = parseDateFilterValue('2026-12-24T05:30:00+05:30');
    if (ist?.kind === 'timestamp') expect(ist.epochMs).toBe(Date.UTC(2026, 11, 24));

    const frac = parseDateFilterValue('2026-12-24T18:29:59.999Z');
    if (frac?.kind === 'timestamp') expect(frac.epochMs).toBe(Date.UTC(2026, 11, 24, 18, 29, 59, 999));

    expect(parseDateFilterValue('2026-12-24T24:00:00Z')).toBeNull();
    expect(parseDateFilterValue('2026-12-24T10:60:00Z')).toBeNull();
    expect(parseDateFilterValue('2026-12-24T10:00:60Z')).toBeNull();
    expect(parseDateFilterValue('2026-02-30T10:00:00Z')).toBeNull();
    expect(parseDateFilterValue('2026-12-24T10:00:00+15:00')).toBeNull();
    expect(parseDateFilterValue('2026-12-24T10:00:00+14:30')).toBeNull();
    expect(parseDateFilterValue('2026-12-24T10:00:00+14:00')).not.toBeNull();
  });
});

describe('date-range helper — timezone resolution', () => {
  it('falls back to Asia/Kolkata for missing/invalid zones without throwing', () => {
    expect(resolveTimeZone(undefined)).toBe(FALLBACK_TIME_ZONE);
    expect(resolveTimeZone(null)).toBe(FALLBACK_TIME_ZONE);
    expect(resolveTimeZone('')).toBe(FALLBACK_TIME_ZONE);
    expect(resolveTimeZone('Not/AZone')).toBe(FALLBACK_TIME_ZONE);
    expect(resolveTimeZone('Asia/Dubai')).toBe('Asia/Dubai');
    expect(resolveTimeZone(' America/New_York ')).toBe('America/New_York');
  });

  it('resolves Asia/Kolkata day boundaries', () => {
    expect(dayStartInTimeZone(2026, 12, 24, 'Asia/Kolkata').toISOString()).toBe('2026-12-23T18:30:00.000Z');
    const f = resolveDateRangeFilter('2026-12-24', '2026-12-24', 'Asia/Kolkata');
    expect(f.$gte?.toISOString()).toBe('2026-12-23T18:30:00.000Z');
    expect(f.$lt?.toISOString()).toBe('2026-12-24T18:30:00.000Z');
  });

  it('falls back to Asia/Kolkata boundaries for an invalid stored timezone', () => {
    const f = resolveDateRangeFilter(undefined, '2026-12-24', 'Invalid/Zone');
    expect(f.$lt?.toISOString()).toBe('2026-12-24T18:30:00.000Z');
  });

  it('resolves Asia/Dubai day boundaries (UTC+04:00)', () => {
    const f = resolveDateRangeFilter('2026-12-24', '2026-12-24', 'Asia/Dubai');
    expect(f.$gte?.toISOString()).toBe('2026-12-23T20:00:00.000Z');
    expect(f.$lt?.toISOString()).toBe('2026-12-24T20:00:00.000Z');
  });

  it('handles America/New_York DST spring-forward (23-hour day)', () => {
    // 2026-03-08: EST (UTC-5) until 02:00, then EDT (UTC-4).
    expect(dayStartInTimeZone(2026, 3, 8, 'America/New_York').toISOString()).toBe('2026-03-08T05:00:00.000Z');
    const f = resolveDateRangeFilter(undefined, '2026-03-08', 'America/New_York');
    expect(f.$lt?.toISOString()).toBe('2026-03-09T04:00:00.000Z');
    const start = dayStartInTimeZone(2026, 3, 8, 'America/New_York').getTime();
    const end = f.$lt!.getTime();
    expect(end - start).toBe(23 * 60 * 60 * 1000);
  });

  it('handles America/New_York DST fall-back (25-hour day)', () => {
    // 2026-11-01: EDT (UTC-4) until 02:00, then EST (UTC-5).
    expect(dayStartInTimeZone(2026, 11, 1, 'America/New_York').toISOString()).toBe('2026-11-01T04:00:00.000Z');
    const f = resolveDateRangeFilter(undefined, '2026-11-01', 'America/New_York');
    expect(f.$lt?.toISOString()).toBe('2026-11-02T05:00:00.000Z');
    const start = dayStartInTimeZone(2026, 11, 1, 'America/New_York').getTime();
    const end = f.$lt!.getTime();
    expect(end - start).toBe(25 * 60 * 60 * 1000);
  });

  it('resolves a nonexistent local midnight to the first valid instant of that local date', () => {
    // America/Santiago springs forward at 24:00 local: 2026-09-06 00:00 does not exist.
    const start = dayStartInTimeZone(2026, 9, 6, 'America/Santiago');
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Santiago',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(start);
    const get = (type: string) => parts.find((p) => p.type === type)?.value;
    expect(get('year')).toBe('2026');
    expect(get('month')).toBe('09');
    expect(get('day')).toBe('06');
    expect(get('hour')).toBe('01');
    expect(get('minute')).toBe('00');
  });
});

describe('date-range helper — effective interval semantics', () => {
  it('keeps same-day date-only ranges valid', () => {
    expect(() => resolveDateRangeFilter('2026-12-24', '2026-12-24', 'Asia/Kolkata')).not.toThrow();
  });

  it('rejects reversed date-only ranges', () => {
    expect(() => resolveDateRangeFilter('2026-12-25', '2026-12-24', 'Asia/Kolkata')).toThrow(InvalidDateRangeError);
  });

  it('compares mixed formats by resolved boundaries, not strings', () => {
    // from = 2026-12-25 00:00 IST instant; to day ends 2026-12-24 24:00 IST -> empty.
    expect(() => resolveDateRangeFilter('2026-12-24T18:30:00Z', '2026-12-24', 'Asia/Kolkata')).toThrow(
      InvalidDateRangeError
    );
    // from date-only; to = 12:00 IST same day as timestamp -> valid, inclusive $lte.
    const f = resolveDateRangeFilter('2026-12-24', '2026-12-24T06:30:00Z', 'Asia/Kolkata');
    expect(f.$gte?.toISOString()).toBe('2026-12-23T18:30:00.000Z');
    expect(f.$lte?.toISOString()).toBe('2026-12-24T06:30:00.000Z');
    expect(f.$lt).toBeUndefined();
  });

  it('preserves inclusive timestamp boundaries (exact millisecond instants)', () => {
    const f = resolveDateRangeFilter('2026-12-24T00:00:00.000Z', '2026-12-24T23:59:59.999Z', 'Asia/Kolkata');
    expect(f.$gte?.getTime()).toBe(Date.UTC(2026, 11, 24, 0, 0, 0, 0));
    expect(f.$lte?.getTime()).toBe(Date.UTC(2026, 11, 24, 23, 59, 59, 999));
    // Equal instants form a valid (single-instant) interval.
    expect(() =>
      resolveDateRangeFilter('2026-12-24T00:00:00Z', '2026-12-24T00:00:00Z', 'Asia/Kolkata')
    ).not.toThrow();
    expect(() => resolveDateRangeFilter('2026-12-24T00:00:00.001Z', '2026-12-24T00:00:00Z', 'Asia/Kolkata')).toThrow(
      InvalidDateRangeError
    );
  });

  it('throws for unparseable inputs passed straight to the resolver', () => {
    expect(() => resolveDateRangeFilter('2026-02-30', undefined, 'Asia/Kolkata')).toThrow(InvalidDateRangeError);
    expect(() => resolveDateRangeFilter(undefined, '12/24/2026', 'Asia/Kolkata')).toThrow(InvalidDateRangeError);
  });
});
