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
import {
  baseFact,
  setupBrutalistFlatMotion04,
  useBaseVisual,
} from '../select/authoring-facts';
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
    def.rule({
      when: () => true,
      style: tw(
        'inline-grid w-fit min-w-0 max-w-full gap-4 rounded-base border-2 border-border bg-background p-3 font-heading font-bold text-foreground shadow-[4px_4px_0_0_var(--pui-foreground)]'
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
    const labelFact = baseFact(def, 'label', behavior.getState!('label')!);
    def.rule({
      when: () => true,
      style: tw(
        'w-9 rounded-base text-center text-[0.8rem] font-sans font-medium text-foreground select-none'
      ),
    });
    return (r) => r.el('span', {}, [r.get(labelFact)]);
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
    const dateFact = baseFact(def, 'date', state.date);
    def.rule({
      when: () => true,
      style: tw(
        'relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-base border-2 p-0 text-center text-sm font-sans font-medium select-none cursor-pointer'
      ),
    });
    setupBrutalistFlatMotion04(def);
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
        intent: (i) => i.feedback.style.use(tw('border-transparent bg-transparent text-foreground')),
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
        intent: (i) =>
          i.feedback.style.use(tw('border-border bg-secondary-background font-bold text-foreground')),
      });
      base.rule({
        when: (w) =>
          w.all(
            w.state(state.hovered).eq(true),
            w.state(state.pressed).eq(false),
            w.state(state.disabled).eq(false),
            w.state(state.selected).eq(false)
          ),
        intent: (i) => i.feedback.style.use(tw('border-border bg-main/20 text-foreground')),
      });
      base.rule({
        when: (w) =>
          w.all(
            w.state(state.pressed).eq(true),
            w.state(state.disabled).eq(false),
            w.state(state.selected).eq(false)
          ),
        intent: (i) => i.feedback.style.use(tw('border-border bg-main text-main-foreground')),
      });
      base.rule({
        when: (w) => w.all(w.state(state.selected).eq(true), w.state(state.rangeMiddle).eq(false)),
        intent: (i) =>
          i.feedback.style.use(tw('border-border bg-main text-main-foreground font-bold')),
      });
      base.rule({
        when: (w) =>
          w.all(
            w.state(state.rangeStart).eq(true),
            w.state(state.rangeEnd).eq(false),
            w.state(state.rangePending).eq(false)
          ),
        intent: (i) => i.feedback.style.use(tw('rounded-none rounded-l-[5px]')),
      });
      base.rule({
        when: (w) => w.all(w.state(state.rangeEnd).eq(true), w.state(state.rangeStart).eq(false)),
        intent: (i) => i.feedback.style.use(tw('rounded-none rounded-r-[5px]')),
      });
      base.rule({
        when: (w) => w.state(state.rangeMiddle).eq(true),
        intent: (i) =>
          i.feedback.style.use(tw('rounded-none border-transparent bg-main/25 text-foreground')),
      });
      base.rule({
        when: (w) => w.state(state.rangePending).eq(true),
        intent: (i) =>
          i.feedback.style.use(tw('ring-2 ring-ring ring-offset-2 ring-offset-background')),
      });
      base.rule({
        when: (w) => w.all(w.state(state.outside).eq(true), w.state(state.selected).eq(false)),
        intent: (i) => i.feedback.style.use(tw('opacity-50')),
      });
      base.rule({
        when: (w) => w.state(state.disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw(BRUTALIST_DISABLED_TOKENS, 'cursor-default')),
      });
      base.rule({
        when: (w) => w.state(state.focusVisible).eq(true),
        intent: (i) =>
          i.feedback.style.use(tw('z-10', BRUTALIST_FOCUS_TOKENS, 'forced-colors-focus-outline')),
      });
    });
    return (r) => {
      const value = r.get(dateFact);
      return value ? r.el('span', {}, [String(Number(value.slice(-2)))]) : null;
    };
  },
}) as unknown as Prototype<CalendarDayProps, CalendarDayExposes>;
export { calendarDay as brutalistCalendarDay };

export const calendarHeading = definePrototype({
  name: 'brutalist-calendar-heading',
  setup(def) {
    const behavior = asCalendarHeading();
    const displayFact = baseFact(def, 'displayValue', behavior.getState!('displayValue')!);
    def.rule({
      when: () => true,
      style: tw('min-w-0 flex-1 text-center text-sm font-heading font-bold select-none'),
    });
    return (r) => r.el('span', {}, [r.get(displayFact)]);
  },
}) as unknown as Prototype<CalendarHeadingProps, CalendarHeadingExposes>;
export { calendarHeading as brutalistCalendarHeading };

export const calendarPrevious: Prototype<CalendarPreviousProps, CalendarPreviousExposes> =
  calendarPreviousProto as unknown as Prototype<CalendarPreviousProps, CalendarPreviousExposes>;
export { calendarPrevious as brutalistCalendarPrevious };

export const calendarNext: Prototype<CalendarNextProps, CalendarNextExposes> =
  calendarNextProto as unknown as Prototype<CalendarNextProps, CalendarNextExposes>;
export { calendarNext as brutalistCalendarNext };
