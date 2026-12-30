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
import { baseFact, useBaseVisual } from '../select/authoring-facts';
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
    def.rule({
      when: () => true,
      style: tw(
        'inline-grid w-fit min-w-0 max-w-full gap-3 rounded-2xl border border-border bg-secondary p-3 font-sans text-secondary-foreground shadow-md'
      ),
    });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(state.direction).eq('ltr'),
        intent: (i) => i.feedback.style.use(tw('direction-ltr')),
      });
      base.rule({
        when: (w) => w.state(state.direction).eq('rtl'),
        intent: (i) => i.feedback.style.use(tw('direction-rtl')),
      });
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
}) as unknown as Prototype<CalendarGridProps, CalendarGridExposes>;
export { calendarGrid as liquidGlassCalendarGrid };

export const calendarWeekdays: Prototype<CalendarWeekdaysProps, CalendarWeekdaysExposes> =
  calendarWeekdaysProto as unknown as Prototype<CalendarWeekdaysProps, CalendarWeekdaysExposes>;
export { calendarWeekdays as liquidGlassCalendarWeekdays };

export const calendarWeekday = definePrototype({
  name: 'liquid-glass-calendar-weekday',
  setup(def) {
    const behavior = asCalendarWeekday();
    const labelFact = baseFact(def, 'label', behavior.getState!('label')!);
    def.rule({
      when: () => true,
      style: tw('w-9 py-1 text-center text-xs font-semibold text-muted-foreground select-none'),
    });
    return (r) => r.el('span', {}, [r.get(labelFact)]);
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
    const dateFact = baseFact(def, 'date', state.date);
    def.rule({
      when: () => true,
      style: tw(
        'relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-0 p-0 text-center text-sm font-medium select-none cursor-pointer transition-all'
      ),
    });
    useBaseVisual((base) => {
      base.rule({
        when: (w) =>
          w.all(
            w.state(state.selected).eq(false),
            w.state(state.today).eq(false),
            w.any(
              w.state(state.disabled).eq(true),
              w.all(w.state(state.hovered).eq(false), w.state(state.pressed).eq(false))
            )
          ),
        intent: (i) => i.feedback.style.use(tw('bg-transparent')),
      });
      base.rule({
        when: (w) =>
          w.all(
            w.state(state.selected).eq(false),
            w.state(state.today).eq(false),
            w.state(state.outside).eq(false),
            w.state(state.disabled).eq(false),
            w.state(state.pressed).eq(false)
          ),
        intent: (i) => i.feedback.style.use(tw('text-foreground')),
      });
      base.rule({
        when: (w) =>
          w.all(
            w.state(state.today).eq(true),
            w.state(state.selected).eq(false),
            w.any(
              w.state(state.disabled).eq(true),
              w.all(w.state(state.hovered).eq(false), w.state(state.pressed).eq(false))
            )
          ),
        intent: (i) => i.feedback.style.use(tw('bg-primary/10 text-primary-ink font-semibold')),
      });
      base.rule({
        when: (w) =>
          w.all(
            w.state(state.today).eq(true),
            w.state(state.selected).eq(false),
            w.state(state.focusVisible).eq(false),
            w.any(
              w.state(state.disabled).eq(true),
              w.all(w.state(state.hovered).eq(false), w.state(state.pressed).eq(false))
            )
          ),
        intent: (i) => i.feedback.style.use(tw('ring-1 ring-inset ring-primary/30')),
      });
      base.rule({
        when: (w) =>
          w.all(
            w.state(state.hovered).eq(true),
            w.state(state.pressed).eq(false),
            w.state(state.disabled).eq(false),
            w.state(state.selected).eq(false)
          ),
        intent: (i) => i.feedback.style.use(tw('bg-muted text-foreground')),
      });
      base.rule({
        when: (w) =>
          w.all(
            w.state(state.pressed).eq(true),
            w.state(state.disabled).eq(false),
            w.state(state.selected).eq(false)
          ),
        intent: (i) => i.feedback.style.use(tw('bg-primary/15 text-primary-ink')),
      });
      base.rule({
        when: (w) =>
          w.all(
            w.state(state.selected).eq(true),
            w.state(state.rangeMiddle).eq(false),
            w.state(state.disabled).eq(false)
          ),
        intent: (i) =>
          i.feedback.style.use(tw('bg-primary text-primary-foreground font-semibold shadow-xs')),
      });
      base.rule({
        when: (w) =>
          w.all(
            w.state(state.rangeStart).eq(true),
            w.state(state.rangeEnd).eq(false),
            w.state(state.rangePending).eq(false)
          ),
        intent: (i) => i.feedback.style.use(tw('rounded-none rounded-l-xl')),
      });
      base.rule({
        when: (w) => w.all(w.state(state.rangeEnd).eq(true), w.state(state.rangeStart).eq(false)),
        intent: (i) => i.feedback.style.use(tw('rounded-none rounded-r-xl')),
      });
      base.rule({
        when: (w) => w.state(state.rangeMiddle).eq(true),
        intent: (i) =>
          i.feedback.style.use(tw('rounded-none bg-primary/15 text-primary-ink font-medium')),
      });
      base.rule({
        when: (w) => w.state(state.rangePending).eq(true),
        intent: (i) => i.feedback.style.use(tw('ring-2 ring-primary/40')),
      });
      base.rule({
        when: (w) =>
          w.all(
            w.state(state.outside).eq(true),
            w.state(state.selected).eq(false),
            w.state(state.disabled).eq(false)
          ),
        intent: (i) => i.feedback.style.use(tw('text-muted-foreground')),
      });
      base.rule({
        when: (w) => w.state(state.disabled).eq(true),
        intent: (i) =>
          i.feedback.style.use(tw(COMMAND_DISABLED, 'bg-muted text-muted-foreground/50')),
      });
      base.rule({
        when: (w) => w.state(state.focusVisible).eq(true),
        intent: (i) => i.feedback.style.use(tw('z-10', COMMAND_FOCUS)),
      });
    });
    return (r) => {
      const value = r.get(dateFact);
      return value ? r.el('span', {}, [String(Number(value.slice(-2)))]) : null;
    };
  },
}) as Prototype<CalendarDayProps, CalendarDayExposes>;
export { calendarDay as liquidGlassCalendarDay };

export const calendarHeading = definePrototype({
  name: 'liquid-glass-calendar-heading',
  setup(def) {
    const behavior = asCalendarHeading();
    const displayFact = baseFact(def, 'displayValue', behavior.getState!('displayValue')!);
    def.rule({
      when: () => true,
      style: tw('min-w-0 flex-1 text-center text-sm font-semibold tracking-tight'),
    });
    return (r) => r.el('span', {}, [r.get(displayFact)]);
  },
}) as unknown as Prototype<CalendarHeadingProps, CalendarHeadingExposes>;
export { calendarHeading as liquidGlassCalendarHeading };

export const calendarPrevious: Prototype<CalendarPreviousProps, CalendarPreviousExposes> =
  calendarPreviousProto as unknown as Prototype<CalendarPreviousProps, CalendarPreviousExposes>;
export { calendarPrevious as liquidGlassCalendarPrevious };

export const calendarNext: Prototype<CalendarNextProps, CalendarNextExposes> =
  calendarNextProto as unknown as Prototype<CalendarNextProps, CalendarNextExposes>;
export { calendarNext as liquidGlassCalendarNext };
