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

// 外部列表没有网格的 42 项上限，按区间二分限制递归栈深度。
function datesValidBetween(values: readonly string[], start: number, end: number): boolean {
  if (start === end) return true;
  if (end === start + 1) return ordinal(list.atOr(values, start, '')) >= 0;
  const middle = start + truncate((end - start) / 2);
  return datesValidBetween(values, start, middle) && datesValidBetween(values, middle, end);
}

export function validDates(values: readonly string[]): boolean {
  return datesValidBetween(values, 0, values.length);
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

// 两段来自同一个已经去重的列表，按左段中点切分时，右段不会包含相同日期。
function mergeDates(left: readonly string[], right: readonly string[]): string[] {
  if (left.length === 0) return list.copy(right);
  if (right.length === 0) return list.copy(left);
  const middle = truncate(left.length / 2);
  const pivot = list.atOr(left, middle, '');
  const split = insertionPoint(right, ordinal(pivot), 0, right.length);
  const earlier = list.take(right, split);
  return list.concat(
    list.append(mergeDates(list.take(left, middle), earlier), pivot),
    mergeDates(list.withoutAll(left, list.take(left, middle + 1)), list.withoutAll(right, earlier))
  );
}

function sortDates(dates: readonly string[], start: number, end: number): string[] {
  if (start === end) return [];
  if (end === start + 1) return [list.atOr(dates, start, '')];
  const middle = start + truncate((end - start) / 2);
  return mergeDates(sortDates(dates, start, middle), sortDates(dates, middle, end));
}

export function normalizeCalendarValues(value: readonly string[]): string[] {
  const dates = list.unique(value);
  return sortDates(dates, 0, dates.length);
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

function allAvailable(
  values: readonly string[],
  p: SelectionPolicy,
  start: number,
  end: number
): boolean {
  if (start === end) return true;
  if (end === start + 1)
    return dateAvailable(list.atOr(values, start, ''), p.min, p.max, p.unavailable);
  const middle = start + truncate((end - start) / 2);
  return allAvailable(values, p, start, middle) && allAvailable(values, p, middle, end);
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
    allAvailable(values, p, 0, values.length)
  );
}

function excludesRange(
  dates: readonly string[],
  first: number,
  last: number,
  start: number,
  end: number
): boolean {
  if (start === end) return true;
  if (end === start + 1) {
    const day = ordinal(list.atOr(dates, start, ''));
    return day < first || day > last;
  }
  const middle = start + truncate((end - start) / 2);
  return (
    excludesRange(dates, first, last, start, middle) &&
    excludesRange(dates, first, last, middle, end)
  );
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
    nights >= p.minNights &&
    nights <= p.maxNights &&
    excludesRange(p.unavailable, first, last, 0, p.unavailable.length)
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
