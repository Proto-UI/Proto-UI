import type {
  CalendarRootProps,
  CalendarRootExposes,
  CalendarCaptionProps,
  CalendarCaptionExposes,
  CalendarGridProps,
  CalendarGridExposes,
  CalendarWeekdaysProps,
  CalendarWeekdaysExposes,
  CalendarWeekdayProps,
  CalendarWeekdayExposes,
  CalendarRowProps,
  CalendarRowExposes,
  CalendarDayProps,
  CalendarDayExposes,
  CalendarHeadingProps,
  CalendarHeadingExposes,
  CalendarPreviousProps,
  CalendarPreviousExposes,
  CalendarNextProps,
  CalendarNextExposes,
} from '@proto.ui/prototypes-base/calendar';
import { definePrototype, tw, type Prototype } from '@proto.ui/core';
import {
  asCalendarRoot,
  asCalendarCaption,
  asCalendarGrid,
  asCalendarWeekdays,
  asCalendarWeekday,
  asCalendarRow,
  asCalendarDay,
  asCalendarHeading,
} from '@proto.ui/prototypes-base/calendar';
import { applyDuostrapCalendarDayPaint } from './day-paint';
import calendarPreviousProto from './previous.proto';
import calendarNextProto from './next.proto';
export type * from '@proto.ui/prototypes-base/calendar';

// Duostrap did not ship Calendar. This Proto extension uses historical
// button/table copy and px units, not a fictional official Calendar recipe.
// Every public Base owner and its renderer remain distinct and unchanged.
export const calendarRoot = definePrototype<CalendarRootProps, CalendarRootExposes>({
  name: 'duostrap-calendar-root',
  modules: asCalendarRoot.modules,
  setup(def) {
    const behavior = asCalendarRoot();
    const state = behavior.stateHandles!;
    def.feedback.style.use(
      tw(
        'inline-grid w-fit min-w-0 max-w-full gap-[5px] rounded-[4px] border border-border bg-background p-[8px] font-sans text-[14px] leading-[20px] text-foreground shadow-sm'
      )
    );
    def.rule({
      when: (w) => w.state(state.direction).eq('ltr'),
      intent: (i) => i.feedback.style.use(tw('direction-ltr')),
    });
    def.rule({
      when: (w) => w.state(state.direction).eq('rtl'),
      intent: (i) => i.feedback.style.use(tw('direction-rtl')),
    });
    return behavior.render;
  },
});
export { calendarRoot as duostrapCalendarRoot };

export const calendarCaption = definePrototype<CalendarCaptionProps, CalendarCaptionExposes>({
  name: 'duostrap-calendar-caption',
  modules: asCalendarCaption.modules,
  setup(def) {
    const behavior = asCalendarCaption();
    def.feedback.style.use(tw('flex w-full items-center justify-between gap-[5px]'));
    return behavior.render;
  },
});
export { calendarCaption as duostrapCalendarCaption };

export const calendarGrid = definePrototype<CalendarGridProps, CalendarGridExposes>({
  name: 'duostrap-calendar-grid',
  modules: asCalendarGrid.modules,
  setup(def) {
    const behavior = asCalendarGrid();
    def.feedback.style.use(tw('grid w-full'));
    return behavior.render;
  },
});
export { calendarGrid as duostrapCalendarGrid };

export const calendarWeekdays = definePrototype<CalendarWeekdaysProps, CalendarWeekdaysExposes>({
  name: 'duostrap-calendar-weekdays',
  modules: asCalendarWeekdays.modules,
  setup(def) {
    const behavior = asCalendarWeekdays();
    def.feedback.style.use(tw('grid w-full grid-cols-7 border-b border-border'));
    return behavior.render;
  },
});
export { calendarWeekdays as duostrapCalendarWeekdays };

export const calendarWeekday = definePrototype<CalendarWeekdayProps, CalendarWeekdayExposes>({
  name: 'duostrap-calendar-weekday',
  modules: asCalendarWeekday.modules,
  setup(def) {
    const behavior = asCalendarWeekday();
    def.feedback.style.use(
      tw(
        'min-w-[30px] px-[5px] py-[4px] text-center text-[14px] font-bold leading-[20px] text-foreground'
      )
    );
    return behavior.render;
  },
});
export { calendarWeekday as duostrapCalendarWeekday };

export const calendarRow = definePrototype<CalendarRowProps, CalendarRowExposes>({
  name: 'duostrap-calendar-row',
  modules: asCalendarRow.modules,
  setup(def) {
    const behavior = asCalendarRow();
    def.feedback.style.use(tw('grid w-full grid-cols-7'));
    return behavior.render;
  },
});
export { calendarRow as duostrapCalendarRow };

export const calendarDay = definePrototype<CalendarDayProps, CalendarDayExposes>({
  name: 'duostrap-calendar-day',
  modules: asCalendarDay.modules,
  setup(def) {
    const behavior = asCalendarDay();
    const state = behavior.stateHandles;
    if (!state) throw new Error('[duostrap-calendar] Required inherited Day states unavailable.');
    applyDuostrapCalendarDayPaint(def, state);
    return behavior.render;
  },
});
export { calendarDay as duostrapCalendarDay };

export const calendarHeading = definePrototype<CalendarHeadingProps, CalendarHeadingExposes>({
  name: 'duostrap-calendar-heading',
  modules: asCalendarHeading.modules,
  setup(def) {
    const behavior = asCalendarHeading();
    def.feedback.style.use(tw('min-w-0 flex-1 text-center text-[14px] font-bold leading-[20px]'));
    return behavior.render;
  },
});
export { calendarHeading as duostrapCalendarHeading };

export const calendarPrevious: Prototype<CalendarPreviousProps, CalendarPreviousExposes> =
  calendarPreviousProto as unknown as Prototype<CalendarPreviousProps, CalendarPreviousExposes>;
export { calendarPrevious as duostrapCalendarPrevious };

export const calendarNext: Prototype<CalendarNextProps, CalendarNextExposes> =
  calendarNextProto as unknown as Prototype<CalendarNextProps, CalendarNextExposes>;
export { calendarNext as duostrapCalendarNext };
