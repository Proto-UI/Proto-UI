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
import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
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
import { COMMAND_DISABLED, COMMAND_FOCUS } from '../interactive-surface';
import { baseFact } from '../select/authoring-facts';
import calendarPreviousProto from './previous.proto';
import calendarNextProto from './next.proto';
export type * from '@proto.ui/prototypes-base/calendar';

// Apple-inspired composition, not a public Apple Calendar implementation.
// Calendar is ordinary date content. A containing DatePicker popup, when used,
// owns its own single material surface; these parts do not create nested glass.

export type LiquidGlassCalendarRootProps = CalendarRootProps;

export const calendarRoot = definePrototype({
  name: 'liquid-glass-calendar-root',
  setup(def) {
    const behavior = asCalendarRoot();
    const state = behavior.stateHandles;
    if (!state) throw new Error('Calendar root state unavailable');
    const direction = baseFact(def, 'direction', state.direction);
    def.rule({
      when: () => true,
      style: tw(
        'inline-grid w-fit min-w-0 max-w-full gap-3 rounded-2xl border border-border bg-secondary p-3 font-sans text-secondary-foreground shadow-md'
      ),
    });
    def.rule({
      when: (read) => read.get(direction) === 'ltr',
      style: tw('direction-ltr'),
    });
    def.rule({
      when: (read) => read.get(direction) === 'rtl',
      style: tw('direction-rtl'),
    });
    return (r) => r.slot();
  },
}) as Prototype<LiquidGlassCalendarRootProps, CalendarRootExposes>;
export { calendarRoot as liquidGlassCalendarRoot };

export const calendarCaption: Prototype<CalendarCaptionProps, CalendarCaptionExposes> =
  calendarCaptionProto as Prototype<CalendarCaptionProps, CalendarCaptionExposes>;
export { calendarCaption as liquidGlassCalendarCaption };

export const calendarGrid = definePrototype({
  name: 'liquid-glass-calendar-grid',
  setup(def) {
    asCalendarGrid();
    def.rule({
      when: () => true,
      style: tw('grid w-full gap-1'),
    });
    return (r) => r.slot();
  },
}) as Prototype<CalendarGridProps, CalendarGridExposes>;
export { calendarGrid as liquidGlassCalendarGrid };

export const calendarWeekdays: Prototype<CalendarWeekdaysProps, CalendarWeekdaysExposes> =
  calendarWeekdaysProto as unknown as Prototype<CalendarWeekdaysProps, CalendarWeekdaysExposes>;
export { calendarWeekdays as liquidGlassCalendarWeekdays };

export const calendarWeekday = definePrototype({
  name: 'liquid-glass-calendar-weekday',
  setup(def) {
    const behavior = asCalendarWeekday();
    const label = baseFact(def, 'label', behavior.getState!('label')!);
    def.rule({
      when: () => true,
      style: tw('w-9 py-1 text-center text-xs font-semibold text-muted-foreground select-none'),
    });
    return (r) => r.el('span', {}, [r.get(label)]);
  },
}) as Prototype<CalendarWeekdayProps, CalendarWeekdayExposes>;
export { calendarWeekday as liquidGlassCalendarWeekday };

export const calendarRow = definePrototype({
  name: 'liquid-glass-calendar-row',
  setup(def) {
    asCalendarRow();
    def.rule({
      when: () => true,
      style: tw('grid w-full grid-cols-7'),
    });
    return (r) => r.slot();
  },
}) as Prototype<CalendarRowProps, CalendarRowExposes>;
export { calendarRow as liquidGlassCalendarRow };

export const calendarDay = definePrototype({
  name: 'liquid-glass-calendar-day',
  setup(def) {
    const behavior = asCalendarDay();
    const state = behavior.stateHandles;
    if (!state) throw new Error('Calendar day state unavailable');
    const date = baseFact(def, 'date', state.date);
    const selected = baseFact(def, 'selected', state.selected);
    const today = baseFact(def, 'today', state.today);
    const hovered = baseFact(def, 'hovered', state.hovered);
    const pressed = baseFact(def, 'pressed', state.pressed);
    const outside = baseFact(def, 'outside', state.outside);
    const disabled = baseFact(def, 'disabled', state.disabled);
    const focusVisible = baseFact(def, 'focusVisible', state.focusVisible);
    const rangeStart = baseFact(def, 'rangeStart', state.rangeStart);
    const rangeEnd = baseFact(def, 'rangeEnd', state.rangeEnd);
    const rangeMiddle = baseFact(def, 'rangeMiddle', state.rangeMiddle);
    const rangePending = baseFact(def, 'rangePending', state.rangePending);
    def.rule({
      when: () => true,
      style: tw(
        'relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-0 p-0 text-center text-sm font-medium select-none cursor-pointer transition-all'
      ),
    });
    def.rule({
      when: (read) =>
        !read.get(selected) &&
        !read.get(today) &&
        (read.get(disabled) || (!read.get(hovered) && !read.get(pressed))),
      style: tw('bg-transparent'),
    });
    def.rule({
      when: (read) =>
        !read.get(selected) &&
        !read.get(today) &&
        !read.get(outside) &&
        !read.get(disabled) &&
        !read.get(pressed),
      style: tw('text-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(today) &&
        !read.get(selected) &&
        (read.get(disabled) || (!read.get(hovered) && !read.get(pressed))),
      style: tw('bg-primary/10 text-primary-ink font-semibold'),
    });
    def.rule({
      when: (read) =>
        read.get(today) &&
        !read.get(selected) &&
        !read.get(focusVisible) &&
        (read.get(disabled) || (!read.get(hovered) && !read.get(pressed))),
      style: tw('ring-1 ring-inset ring-primary/30'),
    });
    def.rule({
      when: (read) =>
        read.get(hovered) && !read.get(pressed) && !read.get(disabled) && !read.get(selected),
      style: tw('bg-muted text-foreground'),
    });
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled) && !read.get(selected),
      style: tw('bg-primary/15 text-primary-ink'),
    });
    def.rule({
      when: (read) => read.get(selected) && !read.get(rangeMiddle) && !read.get(disabled),
      style: tw('bg-primary text-primary-foreground font-semibold shadow-xs'),
    });
    def.rule({
      when: (read) =>
        read.get(rangeStart) && !read.get(rangeEnd) && !read.get(rangePending),
      style: tw('rounded-none rounded-l-xl'),
    });
    def.rule({
      when: (read) => read.get(rangeEnd) && !read.get(rangeStart),
      style: tw('rounded-none rounded-r-xl'),
    });
    def.rule({
      when: (read) => read.get(rangeMiddle),
      style: tw('rounded-none bg-primary/15 text-primary-ink font-medium'),
    });
    def.rule({
      when: (read) => read.get(rangePending),
      style: tw('ring-2 ring-primary/40'),
    });
    def.rule({
      when: (read) => read.get(outside) && !read.get(selected) && !read.get(disabled),
      style: tw('text-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(COMMAND_DISABLED, 'bg-muted text-muted-foreground/50'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('z-10', COMMAND_FOCUS),
    });
    return (r) => {
      const value = r.get(date);
      return value ? r.el('span', {}, [String(Number(value.slice(-2)))]) : null;
    };
  },
}) as Prototype<CalendarDayProps, CalendarDayExposes>;
export { calendarDay as liquidGlassCalendarDay };

export const calendarHeading = definePrototype({
  name: 'liquid-glass-calendar-heading',
  setup(def) {
    const behavior = asCalendarHeading();
    const display = baseFact(def, 'displayValue', behavior.getState!('displayValue')!);
    def.rule({
      when: () => true,
      style: tw('min-w-0 flex-1 text-center text-sm font-semibold tracking-tight'),
    });
    return (r) => r.el('span', {}, [r.get(display)]);
  },
}) as Prototype<CalendarHeadingProps, CalendarHeadingExposes>;
export { calendarHeading as liquidGlassCalendarHeading };

export const calendarPrevious: Prototype<CalendarPreviousProps, CalendarPreviousExposes> =
  calendarPreviousProto as unknown as Prototype<CalendarPreviousProps, CalendarPreviousExposes>;
export { calendarPrevious as liquidGlassCalendarPrevious };

export const calendarNext: Prototype<CalendarNextProps, CalendarNextExposes> =
  calendarNextProto as unknown as Prototype<CalendarNextProps, CalendarNextExposes>;
export { calendarNext as liquidGlassCalendarNext };
