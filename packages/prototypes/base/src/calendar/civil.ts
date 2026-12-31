import { list, text } from '@proto.ui/core/authoring';

export function truncate(value: number) {
  return value - (value % 1);
}

export function weekIndex(value: number) {
  const remainder = truncate(value) % 7;
  return remainder >= 0 ? remainder : remainder < 0 ? remainder + 7 : 0;
}

function decimal(value: string, start: number, end: number, result = 0): number {
  if (start === end) return result;
  const digit = text.sliceUtf16(value, start, start + 1);
  const n = list.indexOf(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'], digit);
  return n < 0 ? -1 : decimal(value, start + 1, end, result * 10 + n);
}

function daysInMonth(year: number, month: number) {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

// 以 0000-01-01（星期六）为第 0 天。计入第 0 年的闰日。
function yearStart(year: number) {
  return (
    year * 365 +
    truncate((year + 3) / 4) -
    truncate((year + 99) / 100) +
    truncate((year + 399) / 400)
  );
}

function monthStart(year: number, month: number): number {
  return month === 1 ? yearStart(year) : monthStart(year, month - 1) + daysInMonth(year, month - 1);
}

export function ordinal(value: string): number {
  if (
    text.utf16Length(value) !== 10 ||
    text.sliceUtf16(value, 4, 5) !== '-' ||
    text.sliceUtf16(value, 7, 8) !== '-'
  )
    return -1;
  const year = decimal(value, 0, 4);
  const month = decimal(value, 5, 7);
  const day = decimal(value, 8, 10);
  if (year < 0 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return -1;
  return monthStart(year, month) + day - 1;
}

function key(year: number, month: number, day: number) {
  const yyyy = text.sliceUtf16(text.fromNumber(10000 + year), 1, 5);
  const mm = text.sliceUtf16(text.fromNumber(100 + month), 1, 3);
  const dd = text.sliceUtf16(text.fromNumber(100 + day), 1, 3);
  return yyyy + '-' + mm + '-' + dd;
}

function yearOf(day: number, start: number, end: number): number {
  if (end - start <= 1) return start;
  const middle = truncate((start + end) / 2);
  return yearStart(middle) <= day ? yearOf(day, middle, end) : yearOf(day, start, middle);
}

function dateInYear(year: number, month: number, remaining: number): string {
  const length = daysInMonth(year, month);
  return remaining < length
    ? key(year, month, remaining + 1)
    : dateInYear(year, month + 1, remaining - length);
}

function fromOrdinal(day: number) {
  if (day < 0 || day >= yearStart(10000)) return '';
  const year = yearOf(day, 0, 10000);
  return dateInYear(year, 1, day - yearStart(year));
}

export function addDays(value: string, count: number): string {
  const day = ordinal(value);
  if (day < 0 || count % 1 !== 0) return value;
  const next = fromOrdinal(day + count);
  return next === '' ? value : next;
}

export function addMonths(value: string, count: number): string {
  if (ordinal(value) < 0 || count % 1 !== 0) return value;
  const index = decimal(value, 0, 4) * 12 + decimal(value, 5, 7) - 1 + count;
  if (index < 0 || index >= 120000) return value;
  const year = truncate(index / 12);
  const month = (index % 12) + 1;
  const last = daysInMonth(year, month);
  const day = decimal(value, 8, 10);
  return key(year, month, day > last ? last : day);
}

function gridDays(first: number, length: number, days: string[]): string[] {
  return length === 0
    ? days
    : gridDays(first + 1, length - 1, list.append(days, fromOrdinal(first)));
}

export function monthDays(month: string, weekStartsOn = 0, fixedWeeks = false): string[] {
  const first = ordinal(month + '-01');
  if (first < 0) return [];
  const offset = (first + 6 - weekIndex(weekStartsOn) + 7) % 7;
  const occupied = offset + daysInMonth(decimal(month, 0, 4), decimal(month, 5, 7));
  const length = fixedWeeks ? 42 : truncate((occupied + 6) / 7) * 7;
  return gridDays(first - offset, length, []);
}

export function dateAvailable(
  date: string,
  min = '',
  max = '',
  unavailable: readonly string[] = []
): boolean {
  const day = ordinal(date);
  const upper = ordinal(max);
  return (
    day >= 0 &&
    day >= ordinal(min) &&
    (upper < 0 || day <= upper) &&
    !list.contains(unavailable, date)
  );
}
