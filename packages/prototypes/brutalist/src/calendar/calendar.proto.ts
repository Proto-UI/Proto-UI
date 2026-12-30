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
import { BRUTALIST_DISABLED_TOKENS, BRUTALIST_FOCUS_TOKENS } from '../style';
import { baseFact, setupBrutalistFlatMotion04 } from '../select/authoring-facts';
import calendarPreviousProto from './previous.proto';
import calendarNextProto from './next.proto';
export type * from '@proto.ui/prototypes-base/calendar';

// Visual recipe: neobrutalism-components Calendar at 3306a802.
// The root has a hard 4px adaptive shadow; day and navigation controls use noShadow geometry.
// Upstream font-base maps to the family sans/medium pair; see THIRD_PARTY_NOTICES.md.

export const calendarRoot = definePrototype({
  name: 'brutalist-calendar-root',
  setup(def) {
    const behavior = asCalendarRoot();
    const state = behavior.stateHandles;
    if (!state) throw new Error('Calendar root state unavailable');
    const direction = baseFact(def, 'direction', state.direction);
    def.rule({
      when: () => true,
      style: tw(
        'inline-grid w-fit min-w-0 max-w-full gap-4 rounded-base border-2 border-border bg-background p-3 font-heading font-bold text-foreground shadow-[4px_4px_0_0_var(--pui-foreground)]'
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
}) as unknown as Prototype<CalendarRootProps, CalendarRootExposes>;
export { calendarRoot as brutalistCalendarRoot };

export const calendarCaption: Prototype<CalendarCaptionProps, CalendarCaptionExposes> =
  calendarCaptionProto as Prototype<CalendarCaptionProps, CalendarCaptionExposes>;
export { calendarCaption as brutalistCalendarCaption };

export const calendarGrid = definePrototype({
  name: 'brutalist-calendar-grid',
  setup(def) {
    asCalendarGrid();
    def.rule({
      when: () => true,
      style: tw('grid w-full'),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<CalendarGridProps, CalendarGridExposes>;
export { calendarGrid as brutalistCalendarGrid };

export const calendarWeekdays: Prototype<CalendarWeekdaysProps, CalendarWeekdaysExposes> =
  calendarWeekdaysProto as unknown as Prototype<CalendarWeekdaysProps, CalendarWeekdaysExposes>;
export { calendarWeekdays as brutalistCalendarWeekdays };

export const calendarWeekday = definePrototype({
  name: 'brutalist-calendar-weekday',
  setup(def) {
    const behavior = asCalendarWeekday();
    const label = baseFact(def, 'label', behavior.getState!('label')!);
    def.rule({
      when: () => true,
      style: tw(
        'w-9 rounded-base text-center text-[0.8rem] font-sans font-medium text-foreground select-none'
      ),
    });
    return (r) => r.el('span', {}, [r.get(label)]);
  },
}) as unknown as Prototype<CalendarWeekdayProps, CalendarWeekdayExposes>;
export { calendarWeekday as brutalistCalendarWeekday };

export const calendarRow = definePrototype({
  name: 'brutalist-calendar-row',
  setup(def) {
    asCalendarRow();
    def.rule({
      when: () => true,
      style: tw('mt-2 grid w-full grid-cols-7'),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<CalendarRowProps, CalendarRowExposes>;
export { calendarRow as brutalistCalendarRow };

export const calendarDay = definePrototype({
  name: 'brutalist-calendar-day',
  setup(def) {
    const behavior = asCalendarDay();
    const state = behavior.stateHandles;
    if (!state) throw new Error('Calendar day state unavailable');
    const date = baseFact(def, 'date', state.date);
    const selected = baseFact(def, 'selected', state.selected);
    const today = baseFact(def, 'today', state.today);
    const disabled = baseFact(def, 'disabled', state.disabled);
    const hovered = baseFact(def, 'hovered', state.hovered);
    const pressed = baseFact(def, 'pressed', state.pressed);
    const outside = baseFact(def, 'outside', state.outside);
    const focusVisible = baseFact(def, 'focusVisible', state.focusVisible);
    const rangeStart = baseFact(def, 'rangeStart', state.rangeStart);
    const rangeEnd = baseFact(def, 'rangeEnd', state.rangeEnd);
    const rangeMiddle = baseFact(def, 'rangeMiddle', state.rangeMiddle);
    const rangePending = baseFact(def, 'rangePending', state.rangePending);
    def.rule({
      when: () => true,
      style: tw(
        'relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-base border-2 p-0 text-center text-sm font-sans font-medium select-none cursor-pointer'
      ),
    });
    setupBrutalistFlatMotion04(def);
    def.rule({
      when: (read) =>
        !read.get(selected) &&
        !read.get(today) &&
        (read.get(disabled) || (!read.get(hovered) && !read.get(pressed))),
      style: tw('border-transparent bg-transparent text-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(today) &&
        !read.get(selected) &&
        (read.get(disabled) || (!read.get(hovered) && !read.get(pressed))),
      style: tw('border-border bg-secondary-background font-bold text-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(hovered) &&
        !read.get(pressed) &&
        !read.get(disabled) &&
        !read.get(selected),
      style: tw('border-border bg-main/20 text-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(pressed) && !read.get(disabled) && !read.get(selected),
      style: tw('border-border bg-main text-main-foreground'),
    });
    def.rule({
      when: (read) => read.get(selected) && !read.get(rangeMiddle),
      style: tw('border-border bg-main text-main-foreground font-bold'),
    });
    def.rule({
      when: (read) =>
        read.get(rangeStart) && !read.get(rangeEnd) && !read.get(rangePending),
      style: tw('rounded-none rounded-l-[5px]'),
    });
    def.rule({
      when: (read) => read.get(rangeEnd) && !read.get(rangeStart),
      style: tw('rounded-none rounded-r-[5px]'),
    });
    def.rule({
      when: (read) => read.get(rangeMiddle),
      style: tw('rounded-none border-transparent bg-main/25 text-foreground'),
    });
    def.rule({
      when: (read) => read.get(rangePending),
      style: tw('ring-2 ring-ring ring-offset-2 ring-offset-background'),
    });
    def.rule({
      when: (read) => read.get(outside) && !read.get(selected),
      style: tw('opacity-50'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(BRUTALIST_DISABLED_TOKENS, 'cursor-default'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('z-10', BRUTALIST_FOCUS_TOKENS, 'forced-colors-focus-outline'),
    });
    return (r) => {
      const value = r.get(date);
      return value ? r.el('span', {}, [String(Number(value.slice(-2)))]) : null;
    };
  },
}) as unknown as Prototype<CalendarDayProps, CalendarDayExposes>;
export { calendarDay as brutalistCalendarDay };

export const calendarHeading = definePrototype({
  name: 'brutalist-calendar-heading',
  setup(def) {
    const behavior = asCalendarHeading();
    const display = baseFact(def, 'displayValue', behavior.getState!('displayValue')!);
    def.rule({
      when: () => true,
      style: tw('min-w-0 flex-1 text-center text-sm font-heading font-bold select-none'),
    });
    return (r) => r.el('span', {}, [r.get(display)]);
  },
}) as unknown as Prototype<CalendarHeadingProps, CalendarHeadingExposes>;
export { calendarHeading as brutalistCalendarHeading };

export const calendarPrevious: Prototype<CalendarPreviousProps, CalendarPreviousExposes> =
  calendarPreviousProto as unknown as Prototype<CalendarPreviousProps, CalendarPreviousExposes>;
export { calendarPrevious as brutalistCalendarPrevious };

export const calendarNext: Prototype<CalendarNextProps, CalendarNextExposes> =
  calendarNextProto as unknown as Prototype<CalendarNextProps, CalendarNextExposes>;
export { calendarNext as brutalistCalendarNext };
