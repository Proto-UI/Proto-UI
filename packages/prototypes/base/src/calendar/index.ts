import type { Prototype } from '@proto.ui/core';
import * as parts from './calendar.proto';
import previous, { asCalendarPrevious as previousHook } from './previous.proto';
import next, { asCalendarNext as nextHook } from './next.proto';
import caption, { asCalendarCaption as captionHook } from './caption.proto';
import weekdays from './weekdays.proto';
import type * as T from './types';

export * from './model';
export * from './caption-composition';
export type * from './types';
export { CALENDAR_CONTEXT, CALENDAR_FAMILY } from './shared';
export {
  asCalendarRoot,
  asCalendarDay,
  asCalendarGrid,
  asCalendarRow,
  asCalendarHeading,
  asCalendarWeekday,
} from './calendar.proto';
export { asCalendarWeekdays } from './weekdays.proto';

export const calendarRoot = parts.calendarRoot as Prototype<
  T.CalendarRootProps,
  T.CalendarRootExposes
>;
export const calendarDay = parts.calendarDay as Prototype<T.CalendarDayProps, T.CalendarDayExposes>;
export const calendarGrid = parts.calendarGrid as unknown as Prototype<
  T.CalendarGridProps,
  T.CalendarGridExposes
>;
export const calendarRow = parts.calendarRow as Prototype<T.CalendarRowProps, T.CalendarRowExposes>;
export const calendarHeading = parts.calendarHeading as unknown as Prototype<
  T.CalendarHeadingProps,
  T.CalendarHeadingExposes
>;
export const calendarWeekday = parts.calendarWeekday as Prototype<
  T.CalendarWeekdayProps,
  T.CalendarWeekdayExposes
>;
export const calendarPrevious = previous as Prototype<
  T.CalendarPreviousProps,
  T.CalendarPreviousExposes
>;
export const calendarNext = next as Prototype<T.CalendarNextProps, T.CalendarNextExposes>;
export const calendarCaption = caption as Prototype<
  T.CalendarCaptionProps,
  T.CalendarCaptionExposes
>;
export const calendarWeekdays = weekdays as unknown as Prototype<
  T.CalendarWeekdaysProps,
  T.CalendarWeekdaysExposes
>;

// 保留组合调用方使用的嵌套 Button 句柄和 Caption 捕获类型。
export const asCalendarPrevious = previousHook as unknown as T.CalendarNavigationHook;
export const asCalendarNext = nextHook as unknown as T.CalendarNavigationHook;
export const asCalendarCaption = captionHook;
