/**
 * Strict date-range parsing and timezone-aware day-boundary resolution.
 *
 * Two accepted input shapes (validated here, not via permissive Date.parse):
 *  - Date-only `YYYY-MM-DD`: interpreted as a whole local calendar day in the
 *    authorized shop's IANA timezone.
 *    `from` -> inclusive start of day ($gte)
 *    `to`   -> exclusive start of the following local day ($lt)
 *  - Explicit-offset ISO-8601 timestamps (offset or `Z` required):
 *    exact instants, preserving legacy inclusive semantics ($gte/$lte).
 *
 * Timezone conversion uses only `Intl.DateTimeFormat` (no dependencies).
 * Missing/invalid stored timezones fall back to Asia/Kolkata; this never
 * mutates stored shop settings.
 *
 * Deterministic edge behaviour:
 *  - Ambiguous local times (fall-back) resolve deterministically to an
 *    instant whose wall time matches exactly, found by iterative offset
 *    refinement.
 *  - Nonexistent local midnight (spring-forward gap at midnight) and
 *    whole skipped local dates resolve, via binary search, to the first
 *    instant of the requested local date (or of the next local date that
 *    exists in the zone when the requested date is skipped entirely).
 */

export const FALLBACK_TIME_ZONE = 'Asia/Kolkata';

export type ParsedDateFilter =
  | { kind: 'date'; year: number; month: number; day: number }
  | { kind: 'timestamp'; epochMs: number };

export interface DateRangeFilter {
  $gte?: Date;
  $lt?: Date;
  $lte?: Date;
}

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIMESTAMP_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|([+-]\d{2}):(\d{2}))$/;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 0 || year > 9999) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > daysInMonth(year, month)) return false;
  return true;
}

/** Epoch ms for UTC components without the Date.UTC 0-99 year remapping. */
function utcEpoch(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  millisecond = 0
): number {
  const d = new Date(0);
  d.setUTCFullYear(year, month - 1, day);
  d.setUTCHours(hour, minute, second, millisecond);
  return d.getTime();
}

/**
 * Strictly parse a filter value. Returns null for anything that is not a
 * valid calendar date-only string or a valid explicit-offset timestamp.
 */
export function parseDateFilterValue(value: string): ParsedDateFilter | null {
  if (typeof value !== 'string') return null;
  const v = value.trim();

  const dateMatch = DATE_ONLY_RE.exec(v);
  if (dateMatch) {
    const year = Number(dateMatch[1]);
    const month = Number(dateMatch[2]);
    const day = Number(dateMatch[3]);
    if (!isValidCalendarDate(year, month, day)) return null;
    return { kind: 'date', year, month, day };
  }

  const tsMatch = TIMESTAMP_RE.exec(v);
  if (!tsMatch) return null;
  const year = Number(tsMatch[1]);
  const month = Number(tsMatch[2]);
  const day = Number(tsMatch[3]);
  const hour = Number(tsMatch[4]);
  const minute = Number(tsMatch[5]);
  const second = tsMatch[6] === undefined ? 0 : Number(tsMatch[6]);
  const fraction = tsMatch[7] ?? '';
  const millisecond = fraction.length ? Number((fraction + '000').slice(0, 3)) : 0;

  if (!isValidCalendarDate(year, month, day)) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;

  let offsetMinutes = 0;
  if (tsMatch[8] !== 'Z') {
    const sign = tsMatch[8].startsWith('-') ? -1 : 1;
    const offsetHour = Number(tsMatch[9]);
    const offsetMinute = Number(tsMatch[10]);
    // Real-world UTC offsets never exceed 14 hours.
    if (offsetHour > 14 || offsetMinute > 59) return null;
    if (offsetHour === 14 && offsetMinute !== 0) return null;
    offsetMinutes = sign * (offsetHour * 60 + offsetMinute);
  }

  return { kind: 'timestamp', epochMs: utcEpoch(year, month, day, hour, minute, second, millisecond) - offsetMinutes * 60_000 };
}

export function isValidDateFilterValue(value: string): boolean {
  return parseDateFilterValue(value) !== null;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let fmt = formatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatterCache.set(timeZone, fmt);
  }
  return fmt;
}

/** Resolve a candidate timezone to a valid IANA name or the documented fallback. */
export function resolveTimeZone(candidate?: string | null): string {
  const tz = typeof candidate === 'string' ? candidate.trim() : '';
  if (!tz) return FALLBACK_TIME_ZONE;
  try {
    // Throws RangeError for unknown/invalid zone identifiers.
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return FALLBACK_TIME_ZONE;
  }
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function zonedParts(instantMs: number, timeZone: string): ZonedParts {
  const parts = formatterFor(timeZone).formatToParts(new Date(instantMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? NaN);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour') % 24,
    minute: get('minute'),
    second: get('second'),
  };
}

/** Milliseconds the zone is ahead of UTC at the given instant. */
function timeZoneOffsetMs(instantMs: number, timeZone: string): number {
  const p = zonedParts(instantMs, timeZone);
  const localAsUtc = utcEpoch(p.year, p.month, p.day, p.hour, p.minute, p.second);
  return localAsUtc - Math.floor(instantMs / 1000) * 1000;
}

/**
 * Instant at which the given local calendar day starts in `timeZone`.
 * Iteratively refines the UTC offset around transitions, so DST days come
 * out at their true 23/25-hour lengths. See module doc for gap/skip rules.
 */
function compareLocalDate(parts: ZonedParts, year: number, month: number, day: number): number {
  if (parts.year !== year) return parts.year - year;
  if (parts.month !== month) return parts.month - month;
  return parts.day - day;
}

export function dayStartInTimeZone(year: number, month: number, day: number, timeZone: string): Date {
  const tz = resolveTimeZone(timeZone);
  const wallAsUtc = utcEpoch(year, month, day, 0, 0, 0);
  let guess = wallAsUtc;
  for (let i = 0; i < 4; i += 1) {
    const candidate = wallAsUtc - timeZoneOffsetMs(guess, tz);
    if (candidate === guess) break;
    guess = candidate;
  }
  const refined = zonedParts(guess, tz);
  if (
    refined.year === year &&
    refined.month === month &&
    refined.day === day &&
    refined.hour === 0 &&
    refined.minute === 0 &&
    refined.second === 0
  ) {
    return new Date(guess);
  }
  // Gap/skip/ambiguous midnight: the iterative offset oscillates instead of
  // settling. Fall back to the first instant whose local calendar date
  // reaches the requested date (local date is non-decreasing in instant for
  // DST transitions), found by binary search over a ±48h window.
  const reaches = (t: number) => compareLocalDate(zonedParts(t, tz), year, month, day) >= 0;
  let lo = wallAsUtc - 48 * 60 * 60 * 1000;
  let hi = wallAsUtc + 48 * 60 * 60 * 1000;
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (reaches(mid)) hi = mid;
    else lo = mid + 1;
  }
  return new Date(lo);
}

export function nextCalendarDate(
  year: number,
  month: number,
  day: number
): { year: number; month: number; day: number } {
  let y = year;
  let m = month;
  let d = day + 1;
  if (d > daysInMonth(y, m)) {
    d = 1;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return { year: y, month: m, day: d };
}

export class InvalidDateRangeError extends Error {
  readonly code = 'INVALID_DATE_RANGE';
  constructor(message: string) {
    super(message);
    this.name = 'InvalidDateRangeError';
  }
}

/**
 * Build the MongoDB `purchaseDate` range fragment for `from`/`to` inputs
 * resolved against the shop timezone. Throws InvalidDateRangeError when the
 * effective interval is empty/reversed (mixed formats are compared via
 * resolved epoch boundaries, never by string ordering).
 */
export function resolveDateRangeFilter(
  fromRaw: string | undefined,
  toRaw: string | undefined,
  timeZoneCandidate?: string | null
): DateRangeFilter {
  const timeZone = resolveTimeZone(timeZoneCandidate);
  const filter: DateRangeFilter = {};
  let fromBoundMs: number | undefined;
  let endExclusiveMs: number | undefined;

  if (fromRaw !== undefined && fromRaw !== '') {
    const parsed = parseDateFilterValue(fromRaw);
    if (!parsed) throw new InvalidDateRangeError('Invalid from date');
    if (parsed.kind === 'date') {
      fromBoundMs = dayStartInTimeZone(parsed.year, parsed.month, parsed.day, timeZone).getTime();
    } else {
      fromBoundMs = parsed.epochMs;
    }
    filter.$gte = new Date(fromBoundMs);
  }

  if (toRaw !== undefined && toRaw !== '') {
    const parsed = parseDateFilterValue(toRaw);
    if (!parsed) throw new InvalidDateRangeError('Invalid to date');
    if (parsed.kind === 'date') {
      const next = nextCalendarDate(parsed.year, parsed.month, parsed.day);
      endExclusiveMs = dayStartInTimeZone(next.year, next.month, next.day, timeZone).getTime();
      filter.$lt = new Date(endExclusiveMs);
    } else {
      filter.$lte = new Date(parsed.epochMs);
      endExclusiveMs = parsed.epochMs + 1;
    }
  }

  if (fromBoundMs !== undefined && endExclusiveMs !== undefined && fromBoundMs >= endExclusiveMs) {
    throw new InvalidDateRangeError('Invalid date range: "from" must be on or before "to"');
  }

  return filter;
}
