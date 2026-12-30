import { CALENDAR_ROOT_PROFILE } from './root-profile';
import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { baseFact, setupBaseStyleScope } from '../combobox/base-facts';
import {
  asCalendarRoot,
  asCalendarGrid,
  asCalendarWeekday,
  asCalendarRow,
  asCalendarDay,
  asCalendarHeading,
  type CalendarRootProps,
  type CalendarRootExposes,
  type CalendarCaptionProps,
  type CalendarCaptionExposes,
  type CalendarGridProps,
  type CalendarGridExposes,
  type CalendarWeekdaysProps,
  type CalendarWeekdaysExposes,
  type CalendarWeekdayProps,
  type CalendarWeekdayExposes,
  type CalendarRowProps,
  type CalendarRowExposes,
  type CalendarDayProps,
  type CalendarDayExposes,
  type CalendarHeadingExposes,
  type CalendarPreviousExposes,
  type CalendarNextExposes,
} from '@proto.ui/prototypes-base/calendar';
import calendarCaptionProto from './caption.proto';
import calendarWeekdaysProto from './weekdays.proto';
import {
  SHADCN_STYLE_IDS,
  setupShadcnStyleSelection04,
  type ShadcnStyleProps,
} from '../style-scope';
import {
  CALENDAR_WEEKDAY_WIDTH,
  CALENDAR_CELL_RADIUS,
  setupCalendarDayVisual,
  type ShadcnCalendarButtonVariant,
  type ShadcnCalendarNavProps,
} from './visual';
import calendarPreviousProto from './previous.proto';
import calendarNextProto from './next.proto';
export type * from '@proto.ui/prototypes-base/calendar';
export type { ShadcnCalendarButtonVariant };
export type ShadcnCalendarRootProps = CalendarRootProps & ShadcnStyleProps;
export type ShadcnCalendarCaptionProps = CalendarCaptionProps & ShadcnStyleProps;
export type ShadcnCalendarGridProps = CalendarGridProps;
export type ShadcnCalendarWeekdaysProps = CalendarWeekdaysProps;
export type ShadcnCalendarWeekdayProps = CalendarWeekdayProps & ShadcnStyleProps;
export type ShadcnCalendarRowProps = CalendarRowProps;
export type ShadcnCalendarDayProps = CalendarDayProps & ShadcnStyleProps;
export type ShadcnCalendarHeadingProps = ShadcnStyleProps;
export type ShadcnCalendarPreviousProps = ShadcnCalendarNavProps;
export type ShadcnCalendarNextProps = ShadcnCalendarNavProps;

export const calendarRoot = definePrototype({
  name: 'shadcn-calendar-root',
  setup(def) {
    const behavior = asCalendarRoot();
    const state = behavior.stateHandles;
    if (!state) throw new Error('[shadcn-calendar] Root state unavailable.');
    const direction = baseFact(def, 'direction', state.direction);
    const scope = setupBaseStyleScope(def);
    const style = def.derive('calendarStyle', (read) => {
      const id = read.get(scope);
      return id === 'inherit' ? 'nova' : id;
    });
    def.rule({
      when: () => true,
      style: tw('inline-grid w-fit min-w-0 max-w-full gap-4 bg-background text-foreground'),
    });
    for (const profile of SHADCN_STYLE_IDS) {
      def.rule({
        when: (w) => w.get(style) === profile,
        style: tw(CALENDAR_ROOT_PROFILE[profile]),
      });
    }
    def.rule({
      when: (w) => w.get(direction) === 'ltr',
      style: tw('direction-ltr'),
    });
    def.rule({
      when: (w) => w.get(direction) === 'rtl',
      style: tw('direction-rtl'),
    });
    return (r) => r.slot();
  },
}) as Prototype<ShadcnCalendarRootProps, CalendarRootExposes>;
export { calendarRoot as shadcnCalendarRoot };

export const calendarCaption: Prototype<ShadcnCalendarCaptionProps, CalendarCaptionExposes> =
  calendarCaptionProto as Prototype<ShadcnCalendarCaptionProps, CalendarCaptionExposes>;
export { calendarCaption as shadcnCalendarCaption };

export const calendarGrid = definePrototype({
  name: 'shadcn-calendar-grid',
  setup(def) {
    asCalendarGrid();
    def.rule({ when: () => true, style: tw('grid w-full') });
    return (r) => r.slot();
  },
}) as unknown as Prototype<ShadcnCalendarGridProps, CalendarGridExposes>;
export { calendarGrid as shadcnCalendarGrid };

export const calendarWeekdays: Prototype<ShadcnCalendarWeekdaysProps, CalendarWeekdaysExposes> =
  calendarWeekdaysProto as unknown as Prototype<
    ShadcnCalendarWeekdaysProps,
    CalendarWeekdaysExposes
  >;
export { calendarWeekdays as shadcnCalendarWeekdays };

export const calendarWeekday = definePrototype({
  name: 'shadcn-calendar-weekday',
  setup(def) {
    const behavior = asCalendarWeekday();
    const label = baseFact(def, 'label', behavior.getState!('label')!);
    const style = setupShadcnStyleSelection04(def, 'nova');
    def.rule({
      when: () => true,
      style: tw('flex-1 text-center text-[0.8rem] font-normal text-muted-foreground select-none'),
    });
    for (const profile of SHADCN_STYLE_IDS) {
      def.rule({
        when: (w) => w.get(style) === profile,
        style: tw(CALENDAR_WEEKDAY_WIDTH[profile]),
      });
      def.rule({
        when: (w) => w.get(style) === profile,
        style: tw(CALENDAR_CELL_RADIUS[profile]),
      });
    }
    return (r) => r.el('span', {}, [r.get(label)]);
  },
}) as Prototype<ShadcnCalendarWeekdayProps, CalendarWeekdayExposes>;
export { calendarWeekday as shadcnCalendarWeekday };

export const calendarRow = definePrototype({
  name: 'shadcn-calendar-row',
  setup(def) {
    asCalendarRow();
    def.rule({ when: () => true, style: tw('mt-2 grid w-full grid-cols-7') });
    return (r) => r.slot();
  },
}) as Prototype<ShadcnCalendarRowProps, CalendarRowExposes>;
export { calendarRow as shadcnCalendarRow };

export const calendarDay = definePrototype({
  name: 'shadcn-calendar-day',
  setup(def) {
    const behavior = asCalendarDay();
    const state = behavior.stateHandles;
    if (!state) throw new Error('[shadcn-calendar] Day state unavailable.');
    return setupCalendarDayVisual(def, state).render;
  },
}) as Prototype<ShadcnCalendarDayProps, CalendarDayExposes>;
export { calendarDay as shadcnCalendarDay };

export const calendarHeading = definePrototype({
  name: 'shadcn-calendar-heading',
  setup(def) {
    const behavior = asCalendarHeading();
    const display = baseFact(def, 'displayValue', behavior.getState!('displayValue')!);
    const style = setupShadcnStyleSelection04(def, 'nova');
    def.rule({ when: () => true, style: tw('min-w-0 flex-1 text-center font-medium select-none') });
    def.rule({
      when: (w) => w.get(style) !== 'sera',
      style: tw('text-sm'),
    });
    def.rule({
      when: (w) => w.get(style) === 'sera',
      style: tw('text-xs font-semibold uppercase tracking-wide'),
    });
    return (r) => r.el('span', {}, [r.get(display)]);
  },
}) as Prototype<ShadcnCalendarHeadingProps, CalendarHeadingExposes>;
export { calendarHeading as shadcnCalendarHeading };

export const calendarPrevious: Prototype<ShadcnCalendarPreviousProps, CalendarPreviousExposes> =
  calendarPreviousProto as unknown as Prototype<
    ShadcnCalendarPreviousProps,
    CalendarPreviousExposes
  >;
export { calendarPrevious as shadcnCalendarPrevious };

export const calendarNext: Prototype<ShadcnCalendarNextProps, CalendarNextExposes> =
  calendarNextProto as unknown as Prototype<ShadcnCalendarNextProps, CalendarNextExposes>;
export { calendarNext as shadcnCalendarNext };
