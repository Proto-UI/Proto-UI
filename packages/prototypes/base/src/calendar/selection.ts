import { equals, list } from '@proto.ui/core/authoring';
import { dateAvailable, ordinal, truncate } from './civil';
import type { CalendarRange, CalendarRootProps, CalendarSelectionMode } from './types';

export function isCalendarValues(value: unknown): value is readonly string[] {
  const input = value ?? {};
  if (typeof input !== 'object' || !('length' in input)) return false;
  const length = input.length;
  if (typeof length !== 'number' || length < 0 || length % 1 !== 0) return false;
  // 只读取自身的日期项。结构比较还会区分列表和具有相同数字键的记录。
  const entries: Record<number, unknown> = { ...input };
  let dates: string[] = [];
  for (let index = 0; index < length; index++) {
    const date = entries[index];
    if (typeof date !== 'string' || ordinal(date) < 0) return false;
    dates = list.append(dates, date);
  }
  return equals(value, dates);
}

export function isCalendarRange(value: unknown): value is CalendarRange {
  if (typeof value !== 'object' || equals(value, null)) return false;
  const range = value as CalendarRange;
  const { from, to } = range;
  if (typeof from !== 'undefined' && (typeof from !== 'string' || ordinal(from) < 0)) return false;
  if (
    typeof to !== 'undefined' &&
    (typeof from === 'undefined' || typeof to !== 'string' || ordinal(to) < 0)
  )
    return false;
  const fields = { ...('from' in range ? { from } : {}), ...('to' in range ? { to } : {}) };
  return equals(value, fields);
}

export function validDates(values: readonly string[], index = 0): boolean {
  return (
    index === list.length(values) ||
    (ordinal(list.atOr(values, index, '')) >= 0 && validDates(values, index + 1))
  );
}

export function validRange(range: CalendarRange): boolean {
  const from = range.from ?? '';
  const to = range.to ?? '';
  if (from === '') return equals(range, {});
  if (ordinal(from) < 0) return false;
  return to === '' ? equals(range, { from }) : ordinal(to) >= 0 && equals(range, { from, to });
}

function insertionPoint(
  sorted: readonly string[],
  day: number,
  start: number,
  end: number
): number {
  if (start === end) return start;
  const middle = start + truncate((end - start) / 2);
  return ordinal(list.atOr(sorted, middle, '')) > day
    ? insertionPoint(sorted, day, start, middle)
    : insertionPoint(sorted, day, middle + 1, end);
}

function sortDates(dates: readonly string[], sorted: string[]): string[] {
  const length = list.length(sorted);
  if (length === list.length(dates)) return sorted;
  const date = list.atOr(dates, length, '');
  const index = insertionPoint(sorted, ordinal(date), 0, length);
  const earlier = list.take(sorted, index);
  const next =
    index === length
      ? list.append(sorted, date)
      : list.concat(list.append(earlier, date), list.withoutAll(sorted, earlier));
  return sortDates(dates, next);
}

export function normalizeCalendarValues(value: readonly string[]): string[] {
  return sortDates(list.unique(value), []);
}

export function normalizeCalendarRange(value: CalendarRange): CalendarRange {
  const from = value.from ?? '';
  const to = value.to ?? '';
  if (from === '') return {};
  if (to === '') return { from };
  return ordinal(from) <= ordinal(to) ? { from, to } : { from: to, to: from };
}

export function calendarRangeNights(range: CalendarRange): number {
  const from = ordinal(range.from ?? '');
  const to = ordinal(range.to ?? '');
  return from >= 0 && to >= 0 ? to - from : 0;
}

export type SelectionPolicy = {
  min: string;
  max: string;
  unavailable: readonly string[];
  minSelected: number;
  maxSelected: number;
  minNights: number;
  maxNights: number;
};

function allAvailable(values: readonly string[], p: SelectionPolicy, index: number): boolean {
  return (
    index === values.length ||
    (dateAvailable(list.atOr(values, index, ''), p.min, p.max, p.unavailable) &&
      allAvailable(values, p, index + 1))
  );
}

export function valuesAllowed(
  values: readonly string[],
  p: SelectionPolicy,
  allowMinimumProgress: boolean
): boolean {
  return (
    p.minSelected <= p.maxSelected &&
    (allowMinimumProgress || values.length >= p.minSelected) &&
    values.length <= p.maxSelected &&
    allAvailable(values, p, 0)
  );
}

function excludesRange(
  dates: readonly string[],
  first: number,
  last: number,
  index: number
): boolean {
  if (index === dates.length) return true;
  const day = ordinal(list.atOr(dates, index, ''));
  return (day < first || day > last) && excludesRange(dates, first, last, index + 1);
}

export function rangeAllowed(range: CalendarRange, p: SelectionPolicy): boolean {
  if (!(p.minNights <= p.maxNights)) return false;
  const from = range.from ?? '';
  const to = range.to ?? '';
  if (from === '') return true;
  if (!dateAvailable(from, p.min, p.max, p.unavailable)) return false;
  if (to === '') return true;
  if (!dateAvailable(to, p.min, p.max, p.unavailable)) return false;
  const first = ordinal(from);
  const last = ordinal(to);
  const nights = last - first;
  return (
    nights >= p.minNights && nights <= p.maxNights && excludesRange(p.unavailable, first, last, 0)
  );
}

function policyDefaults(props: CalendarRootProps): SelectionPolicy {
  return {
    min: props.min ?? '',
    max: props.max ?? '',
    unavailable: props.unavailable ?? [],
    minSelected: props.minSelected ?? 0,
    maxSelected: props.maxSelected ?? Infinity,
    minNights: props.minNights ?? 0,
    maxNights: props.maxNights ?? Infinity,
  };
}

export function calendarValuesAvailable(
  values: readonly string[],
  props: CalendarRootProps,
  allowMinimumProgress = false
): boolean {
  return valuesAllowed(values, policyDefaults(props), allowMinimumProgress);
}

export function calendarRangeAvailable(range: CalendarRange, props: CalendarRootProps): boolean {
  return rangeAllowed(range, policyDefaults(props));
}

export function calendarSelectionKey(
  mode: CalendarSelectionMode,
  value: string,
  values: readonly string[],
  range: CalendarRange
): string[] {
  if (mode === 'multiple') return list.concat([mode], values);
  if (mode === 'range') return [mode, range.from ?? '', range.to ?? ''];
  return [mode, value];
}

export function calendarDaySelection(
  date: string,
  mode: CalendarSelectionMode,
  value: string,
  values: readonly string[],
  range: CalendarRange
) {
  const from = range.from ?? '';
  const to = range.to ?? '';
  const inRange = date !== '' && mode === 'range';
  const rangeStart = inRange && date === from;
  const rangeEnd = inRange && date === to;
  const day = ordinal(date);
  const rangeMiddle =
    inRange && from !== '' && to !== '' && day > ordinal(from) && day < ordinal(to);
  return {
    selected:
      date !== '' &&
      (mode === 'range'
        ? rangeStart || rangeEnd || rangeMiddle
        : mode === 'multiple'
          ? list.contains(values, date)
          : date === value),
    rangeStart,
    rangeEnd,
    rangeMiddle,
    rangePending: rangeStart && to === '',
  };
}
