import {
  defineAsHook,
  definePrototype,
  type AsHookCaller,
  type Prototype,
  type State,
} from '@proto.ui/core';
import { setupDay } from './day-setup';
import {
  setupCalendarNavigation,
  setupGrid,
  setupHeading,
  setupRow,
  setupWeekday,
} from './parts-setup';
import { setupRoot } from './root-setup';
import calendarCaptionProto, { asCalendarCaption as asCalendarCaptionProto } from './caption.proto';
import calendarWeekdaysProto, {
  asCalendarWeekdays as asCalendarWeekdaysProto,
} from './weekdays.proto';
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
export const calendarRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-calendar-root',
  setup: setupRoot,
});

export const asCalendarDay = defineAsHook<
  CalendarDayProps,
  CalendarDayExposes,
  CalendarDayContract
>({ name: 'as-calendar-day', setup: setupDay });
export const calendarDay = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-calendar-day',
  setup: setupDay,
});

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
export const calendarGrid = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-calendar-grid',
  setup: setupGrid,
});
export const calendarRow = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-calendar-row',
  setup: setupRow,
});
export const calendarHeading = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-calendar-heading',
  setup: setupHeading,
});

export const asCalendarPrevious = defineAsHook<
  CalendarPreviousProps,
  CalendarPreviousExposes,
  CalendarNavigationAsHookContract
>({ name: 'as-calendar-previous', setup: (def) => setupCalendarNavigation(def, -1) });
export const asCalendarNext = defineAsHook<
  CalendarPreviousProps,
  CalendarPreviousExposes,
  CalendarNavigationAsHookContract
>({ name: 'as-calendar-next', setup: (def) => setupCalendarNavigation(def, 1) });
export const calendarPrevious = definePrototype<CalendarPreviousProps, CalendarPreviousExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-calendar-previous',
  setup: (def) => setupCalendarNavigation(def, -1),
});
export const calendarNext = definePrototype<CalendarPreviousProps, CalendarPreviousExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-calendar-next',
  setup: (def) => setupCalendarNavigation(def, 1),
});

export const asCalendarCaption: AsHookCaller<
  CalendarCaptionProps,
  CalendarCaptionExposes,
  { state: { a11yLabel: State<string> } }
> = asCalendarCaptionProto as unknown as AsHookCaller<
  CalendarCaptionProps,
  CalendarCaptionExposes,
  { state: { a11yLabel: State<string> } }
>;
export const calendarCaption: Prototype<CalendarCaptionProps, CalendarCaptionExposes> =
  calendarCaptionProto as Prototype<CalendarCaptionProps, CalendarCaptionExposes>;

export const asCalendarWeekdays: AsHookCaller<
  Record<string, never>,
  Record<string, never>,
  {}
> = asCalendarWeekdaysProto as unknown as AsHookCaller<
  Record<string, never>,
  Record<string, never>,
  {}
>;
export const calendarWeekdays: Prototype<
  Record<string, never>,
  Record<string, never>
> = calendarWeekdaysProto as unknown as Prototype<Record<string, never>, Record<string, never>>;

export const asCalendarWeekday = defineAsHook<
  CalendarWeekdayProps,
  CalendarWeekdayExposes,
  CalendarWeekdayAsHookContract
>({ name: 'as-calendar-weekday', setup: setupWeekday });
export const calendarWeekday = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-calendar-weekday',
  setup: setupWeekday,
});
