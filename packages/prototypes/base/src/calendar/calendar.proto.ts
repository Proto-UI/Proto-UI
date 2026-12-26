import {
  defineAsHook,
  definePrototype,
  type AsHookCaller,
  type Prototype,
  type State,
} from '@proto.ui/core';
import { setupDay } from './day-setup';
import {
  setupCaption,
  setupGrid,
  setupHeading,
  setupRow,
  setupWeekday,
  setupWeekdays,
} from './parts-setup';
import { setupRoot } from './root-setup';
import calendarPreviousProto, {
  asCalendarPrevious as asCalendarPreviousProto,
} from './previous.proto';
import calendarNextProto, { asCalendarNext as asCalendarNextProto } from './next.proto';
import type {
  CalendarCaptionExposes,
  CalendarCaptionProps,
  CalendarDayContract,
  CalendarDayExposes,
  CalendarDayProps,
  CalendarHeadingAsHookContract,
  CalendarHeadingExposes,
  CalendarHeadingProps,
  CalendarNavigationAsHookContract,
  CalendarPreviousExposes,
  CalendarPreviousProps,
  CalendarRootAsHookContract,
  CalendarRootExposes,
  CalendarRootHandles,
  CalendarRootProps,
  CalendarRowAsHookContract,
  CalendarRowExposes,
  CalendarRowProps,
  CalendarWeekdayAsHookContract,
  CalendarWeekdayExposes,
  CalendarWeekdayProps,
} from './types';

export * from './model';
export * from './caption-composition';
export type * from './types';
export { CALENDAR_CONTEXT, CALENDAR_FAMILY } from './shared';

export const asCalendarRoot = defineAsHook<
  CalendarRootProps,
  CalendarRootExposes,
  CalendarRootAsHookContract,
  CalendarRootHandles
>({
  name: 'as-calendar-root',
  setup: setupRoot,
  projectHandle(result) {
    return {
      ...result,
      registerSelectionCapture: result.getMethod!(
        'registerSelectionCapture'
      ) as CalendarRootHandles['registerSelectionCapture'],
    };
  },
});
export const calendarRoot = definePrototype({ name: 'base-calendar-root', setup: setupRoot });

export const asCalendarDay = defineAsHook<
  CalendarDayProps,
  CalendarDayExposes,
  CalendarDayContract
>({ name: 'as-calendar-day', setup: setupDay });
export const calendarDay = definePrototype({ name: 'base-calendar-day', setup: setupDay });

export const asCalendarGrid = defineAsHook({ name: 'as-calendar-grid', setup: setupGrid });
export const asCalendarRow = defineAsHook<
  CalendarRowProps,
  CalendarRowExposes,
  CalendarRowAsHookContract
>({ name: 'as-calendar-row', setup: setupRow });
export const asCalendarHeading = defineAsHook<
  CalendarHeadingProps,
  CalendarHeadingExposes,
  CalendarHeadingAsHookContract
>({ name: 'as-calendar-heading', setup: setupHeading });
export const calendarGrid = definePrototype({ name: 'base-calendar-grid', setup: setupGrid });
export const calendarRow = definePrototype({ name: 'base-calendar-row', setup: setupRow });
export const calendarHeading = definePrototype({
  name: 'base-calendar-heading',
  setup: setupHeading,
});

export const asCalendarPrevious: AsHookCaller<
  CalendarPreviousProps,
  CalendarPreviousExposes,
  CalendarNavigationAsHookContract
> = asCalendarPreviousProto as unknown as AsHookCaller<
  CalendarPreviousProps,
  CalendarPreviousExposes,
  CalendarNavigationAsHookContract
>;
export const asCalendarNext: AsHookCaller<
  CalendarPreviousProps,
  CalendarPreviousExposes,
  CalendarNavigationAsHookContract
> = asCalendarNextProto as unknown as AsHookCaller<
  CalendarPreviousProps,
  CalendarPreviousExposes,
  CalendarNavigationAsHookContract
>;
export const calendarPrevious: Prototype<CalendarPreviousProps, CalendarPreviousExposes> =
  calendarPreviousProto as unknown as Prototype<CalendarPreviousProps, CalendarPreviousExposes>;
export const calendarNext: Prototype<CalendarPreviousProps, CalendarPreviousExposes> =
  calendarNextProto as unknown as Prototype<CalendarPreviousProps, CalendarPreviousExposes>;

export const asCalendarCaption = defineAsHook<
  CalendarCaptionProps,
  CalendarCaptionExposes,
  { state: { a11yLabel: State<string> } }
>({ name: 'as-calendar-caption', setup: setupCaption });
export const calendarCaption = definePrototype({
  name: 'base-calendar-caption',
  setup: setupCaption,
});

export const asCalendarWeekdays = defineAsHook({
  name: 'as-calendar-weekdays',
  setup: setupWeekdays,
});
export const calendarWeekdays = definePrototype({
  name: 'base-calendar-weekdays',
  setup: setupWeekdays,
});

export const asCalendarWeekday = defineAsHook<
  CalendarWeekdayProps,
  CalendarWeekdayExposes,
  CalendarWeekdayAsHookContract
>({ name: 'as-calendar-weekday', setup: setupWeekday });
export const calendarWeekday = definePrototype({
  name: 'base-calendar-weekday',
  setup: setupWeekday,
});
