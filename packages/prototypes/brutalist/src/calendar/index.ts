import type { Prototype } from '@proto.ui/core';
import type * as Contracts from '@proto.ui/prototypes-base/calendar';
import * as calendar from './calendar.proto';

export * from './calendar.proto';

export const calendarGrid = calendar.calendarGrid as unknown as Prototype<
  Contracts.CalendarGridProps,
  Contracts.CalendarGridExposes
>;
export { calendarGrid as brutalistCalendarGrid };

export const calendarWeekdays = calendar.calendarWeekdays as unknown as Prototype<
  Contracts.CalendarWeekdaysProps,
  Contracts.CalendarWeekdaysExposes
>;
export { calendarWeekdays as brutalistCalendarWeekdays };

export const calendarHeading = calendar.calendarHeading as unknown as Prototype<
  Contracts.CalendarHeadingProps,
  Contracts.CalendarHeadingExposes
>;
export { calendarHeading as brutalistCalendarHeading };
