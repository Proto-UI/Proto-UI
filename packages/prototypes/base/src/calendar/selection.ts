import { equals, list } from '@proto.ui/core/authoring';
import { dateAvailable, ordinal } from './civil';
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
  if (typeof to !== 'undefined' && (typeof from === 'undefined' || typeof to !== 'string' || ordinal(to) < 0)) return false;
  const fields = { ...('from' in range ? { from } : {}), ...('to' in range ? { to } : {}) };
  return equals(value, fields);
}

export function normalizeCalendarValues(value: readonly string[]): string[] {
  const unique = list.unique(value);
  let sorted: string[] = [];
  for (let i = 0; i < unique.length; i++) {
    const date = unique[i];
    const day = ordinal(date);
    let index = sorted.length;
    while (index > 0 && ordinal(sorted[index - 1]) > day) index--;
    if (index === sorted.length) sorted = list.append(sorted, date);
    else {
      const earlier = list.take(sorted, index);
      sorted = list.concat(list.append(earlier, date), list.withoutAll(sorted, earlier));
    }
  }
  return sorted;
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

export function calendarValuesAvailable(
  values: readonly string[],
  props: CalendarRootProps,
  allowMinimumProgress = false
): boolean {
  const min = props.minSelected ?? 0;
  const max = props.maxSelected ?? Infinity;
  if (!(min <= max && (allowMinimumProgress || values.length >= min) && values.length <= max))
    return false;
  for (let i = 0; i < values.length; i++) {
    if (!dateAvailable(values[i], props.min, props.max, props.unavailable)) return false;
  }
  return true;
}

export function calendarRangeAvailable(range: CalendarRange, props: CalendarRootProps): boolean {
  const min = props.minNights ?? 0;
  const max = props.maxNights ?? Infinity;
  if (!(min <= max)) return false;
  const from = range.from ?? '';
  const to = range.to ?? '';
  if (from === '') return true;
  if (!dateAvailable(from, props.min, props.max, props.unavailable)) return false;
  if (to === '') return true;
  if (!dateAvailable(to, props.min, props.max, props.unavailable)) return false;
  const first = ordinal(from);
  const last = ordinal(to);
  const nights = last - first;
  if (nights < min || nights > max) return false;
  const unavailable = props.unavailable ?? [];
  for (let i = 0; i < unavailable.length; i++) {
    const day = ordinal(unavailable[i]);
    if (day >= first && day <= last) return false;
  }
  return true;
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
