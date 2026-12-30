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
import type { Prototype } from '@proto.ui/core';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asCalendarRoot,
  asCalendarGrid,
  asCalendarWeekday,
  asCalendarRow,
  asCalendarDay,
  asCalendarHeading,
} from '@proto.ui/prototypes-base/calendar';
import calendarCaptionProto from './caption.proto';
import calendarWeekdaysProto from './weekdays.proto';
import { applyDuostrapCalendarDayPaint } from './day-paint';
import calendarPreviousProto from './previous.proto';
import calendarNextProto from './next.proto';
import { baseFact, useVisualRules } from '../select/visual-authoring';
export type * from '@proto.ui/prototypes-base/calendar';

// Duostrap did not ship Calendar. This Proto extension uses historical
// button/table copy and px units, not a fictional official Calendar recipe.
// Every public Base owner and its renderer remain distinct and unchanged.
export const calendarRoot = definePrototype({
  name: 'duostrap-calendar-root',
  setup(def) {
    const behavior = asCalendarRoot();
    const state = behavior.stateHandles!;
    def.rule({
      when: () => true,
      style: tw(
        'inline-grid w-fit min-w-0 max-w-full gap-[5px] rounded-[4px] border border-border bg-background p-[8px] font-sans text-[14px] leading-[20px] text-foreground shadow-sm'
      ),
    });
    useVisualRules([
      {
        when: (w) => w.state(state.direction).eq('ltr'),
        style: tw('direction-ltr'),
      },
      {
        when: (w) => w.state(state.direction).eq('rtl'),
        style: tw('direction-rtl'),
      },
    ]);
    return (r) => r.slot();
  },
}) as Prototype<CalendarRootProps, CalendarRootExposes>;
export { calendarRoot as duostrapCalendarRoot };

export const calendarCaption: Prototype<CalendarCaptionProps, CalendarCaptionExposes> =
  calendarCaptionProto as Prototype<CalendarCaptionProps, CalendarCaptionExposes>;
export { calendarCaption as duostrapCalendarCaption };

export const calendarGrid = definePrototype({
  name: 'duostrap-calendar-grid',
  setup(def) {
    asCalendarGrid();
    def.rule({ when: () => true, style: tw('grid w-full') });
    return (r) => r.slot();
  },
}) as unknown as Prototype<CalendarGridProps, CalendarGridExposes>;
export { calendarGrid as duostrapCalendarGrid };

export const calendarWeekdays: Prototype<CalendarWeekdaysProps, CalendarWeekdaysExposes> =
  calendarWeekdaysProto as unknown as Prototype<CalendarWeekdaysProps, CalendarWeekdaysExposes>;
export { calendarWeekdays as duostrapCalendarWeekdays };

export const calendarWeekday = definePrototype({
  name: 'duostrap-calendar-weekday',
  setup(def) {
    const behavior = asCalendarWeekday();
    const label = baseFact(def, 'label', behavior.getState!('label')!);
    def.rule({
      when: () => true,
      style: tw(
        'min-w-[30px] px-[5px] py-[4px] text-center text-[14px] font-bold leading-[20px] text-foreground'
      ),
    });
    return (r) => r.el('span', {}, [r.get(label)]);
  },
}) as Prototype<CalendarWeekdayProps, CalendarWeekdayExposes>;
export { calendarWeekday as duostrapCalendarWeekday };

export const calendarRow = definePrototype({
  name: 'duostrap-calendar-row',
  setup(def) {
    asCalendarRow();
    def.rule({ when: () => true, style: tw('grid w-full grid-cols-7') });
    return (r) => r.slot();
  },
}) as Prototype<CalendarRowProps, CalendarRowExposes>;
export { calendarRow as duostrapCalendarRow };

export const calendarDay = definePrototype({
  name: 'duostrap-calendar-day',
  setup(def) {
    const behavior = asCalendarDay();
    const state = behavior.stateHandles;
    if (!state) throw new Error('[duostrap-calendar] Required inherited Day states unavailable.');
    return applyDuostrapCalendarDayPaint(def, state).render;
  },
}) as Prototype<CalendarDayProps, CalendarDayExposes>;
export { calendarDay as duostrapCalendarDay };

export const calendarHeading = definePrototype({
  name: 'duostrap-calendar-heading',
  setup(def) {
    const behavior = asCalendarHeading();
    const display = baseFact(def, 'displayValue', behavior.getState!('displayValue')!);
    def.rule({
      when: () => true,
      style: tw('min-w-0 flex-1 text-center text-[14px] font-bold leading-[20px]'),
    });
    return (r) => r.el('span', {}, [r.get(display)]);
  },
}) as unknown as Prototype<CalendarHeadingProps, CalendarHeadingExposes>;
export { calendarHeading as duostrapCalendarHeading };

export const calendarPrevious: Prototype<CalendarPreviousProps, CalendarPreviousExposes> =
  calendarPreviousProto as unknown as Prototype<CalendarPreviousProps, CalendarPreviousExposes>;
export { calendarPrevious as duostrapCalendarPrevious };

export const calendarNext: Prototype<CalendarNextProps, CalendarNextExposes> =
  calendarNextProto as unknown as Prototype<CalendarNextProps, CalendarNextExposes>;
export { calendarNext as duostrapCalendarNext };
