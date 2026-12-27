import { CALENDAR_ROOT_PROFILE } from './root-profile';
import { definePrototype, tw, type Prototype } from '@proto.ui/core';
import {
  asCalendarRoot,
  asCalendarGrid,
  asCalendarWeekday,
  asCalendarRow,
  asCalendarDay,
  asCalendarHeading,
  asCalendarPrevious,
  asCalendarNext,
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
  setupShadcnStyleScope,
  setupShadcnStyleSelection,
  type ShadcnStyleProps,
} from '../style-scope';
import {
  CALENDAR_WEEKDAY_WIDTH,
  CALENDAR_CELL_RADIUS,
  setupCalendarDayVisual,
  setupCalendarNavVisual,
  type ShadcnCalendarButtonVariant,
  type ShadcnCalendarNavProps,
} from './visual';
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

export const calendarRoot = definePrototype<ShadcnCalendarRootProps, CalendarRootExposes>({
  name: 'shadcn-calendar-root',
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-grid',
        vue3: 'inline-grid',
        vue2: 'inline-grid',
        'web-components': 'inline-grid',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  modules: asCalendarRoot.modules,
  setup(def) {
    const behavior = asCalendarRoot();
    const state = behavior.stateHandles;
    if (!state) throw new Error('[shadcn-calendar] Root state unavailable.');
    setupShadcnStyleScope(def);
    const style = setupShadcnStyleSelection(def, 'nova');
    def.feedback.style.use(
      tw('inline-grid w-fit min-w-0 max-w-full gap-4 bg-background text-foreground')
    );
    for (const profile of SHADCN_STYLE_IDS) {
      def.rule({
        when: (w) => w.state(style).eq(profile),
        intent: (i) => i.feedback.style.use(tw(CALENDAR_ROOT_PROFILE[profile])),
      });
    }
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
export { calendarRoot as shadcnCalendarRoot };

export const calendarCaption: Prototype<ShadcnCalendarCaptionProps, CalendarCaptionExposes> =
  calendarCaptionProto as Prototype<ShadcnCalendarCaptionProps, CalendarCaptionExposes>;
export { calendarCaption as shadcnCalendarCaption };

export const calendarGrid = definePrototype<ShadcnCalendarGridProps, CalendarGridExposes>({
  name: 'shadcn-calendar-grid',
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'grid',
        vue3: 'grid',
        vue2: 'grid',
        'web-components': 'grid',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  modules: asCalendarGrid.modules,
  setup(def) {
    const behavior = asCalendarGrid();
    def.feedback.style.use(tw('grid w-full'));
    return behavior.render;
  },
});
export { calendarGrid as shadcnCalendarGrid };

export const calendarWeekdays: Prototype<ShadcnCalendarWeekdaysProps, CalendarWeekdaysExposes> =
  calendarWeekdaysProto as unknown as Prototype<
    ShadcnCalendarWeekdaysProps,
    CalendarWeekdaysExposes
  >;
export { calendarWeekdays as shadcnCalendarWeekdays };

export const calendarWeekday = definePrototype<ShadcnCalendarWeekdayProps, CalendarWeekdayExposes>({
  name: 'shadcn-calendar-weekday',
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  modules: asCalendarWeekday.modules,
  setup(def) {
    const behavior = asCalendarWeekday();
    const style = setupShadcnStyleSelection(def, 'nova');
    def.feedback.style.use(
      tw('flex-1 text-center text-[0.8rem] font-normal text-muted-foreground select-none')
    );
    for (const profile of SHADCN_STYLE_IDS) {
      def.rule({
        when: (w) => w.state(style).eq(profile),
        intent: (i) => i.feedback.style.use(tw(CALENDAR_WEEKDAY_WIDTH[profile])),
      });
      def.rule({
        when: (w) => w.state(style).eq(profile),
        intent: (i) => i.feedback.style.use(tw(CALENDAR_CELL_RADIUS[profile])),
      });
    }
    return behavior.render;
  },
});
export { calendarWeekday as shadcnCalendarWeekday };

export const calendarRow = definePrototype<ShadcnCalendarRowProps, CalendarRowExposes>({
  name: 'shadcn-calendar-row',
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'grid',
        vue3: 'grid',
        vue2: 'grid',
        'web-components': 'grid',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  modules: asCalendarRow.modules,
  setup(def) {
    const behavior = asCalendarRow();
    def.feedback.style.use(tw('mt-2 grid w-full grid-cols-7'));
    return behavior.render;
  },
});
export { calendarRow as shadcnCalendarRow };

export const calendarDay = definePrototype<ShadcnCalendarDayProps, CalendarDayExposes>({
  name: 'shadcn-calendar-day',
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  modules: asCalendarDay.modules,
  setup(def) {
    const behavior = asCalendarDay();
    const state = behavior.stateHandles;
    if (!state) throw new Error('[shadcn-calendar] Day state unavailable.');
    setupCalendarDayVisual(def, state);
    return behavior.render;
  },
});
export { calendarDay as shadcnCalendarDay };

export const calendarHeading = definePrototype<ShadcnCalendarHeadingProps, CalendarHeadingExposes>({
  name: 'shadcn-calendar-heading',
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  modules: asCalendarHeading.modules,
  setup(def) {
    const behavior = asCalendarHeading();
    const style = setupShadcnStyleSelection(def, 'nova');
    def.feedback.style.use(tw('min-w-0 flex-1 text-center font-medium select-none'));
    def.rule({
      when: (w) => w.not(w.state(style).eq('sera')),
      intent: (i) => i.feedback.style.use(tw('text-sm')),
    });
    def.rule({
      when: (w) => w.state(style).eq('sera'),
      intent: (i) => i.feedback.style.use(tw('text-xs font-semibold uppercase tracking-wide')),
    });
    return behavior.render;
  },
});
export { calendarHeading as shadcnCalendarHeading };

export const calendarPrevious = definePrototype<
  ShadcnCalendarPreviousProps,
  CalendarPreviousExposes
>({
  name: 'shadcn-calendar-previous',
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  modules: asCalendarPrevious.modules,
  setup(def) {
    const behavior = asCalendarPrevious();
    const state = behavior.getAsHookHandle?.('as-button')?.stateHandles;
    if (!state) throw new Error('[shadcn-calendar] Navigation state unavailable.');
    setupCalendarNavVisual(def, state);
    return behavior.render;
  },
});
export { calendarPrevious as shadcnCalendarPrevious };

export const calendarNext = definePrototype<ShadcnCalendarNextProps, CalendarNextExposes>({
  name: 'shadcn-calendar-next',
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  modules: asCalendarNext.modules,
  setup(def) {
    const behavior = asCalendarNext();
    const state = behavior.getAsHookHandle?.('as-button')?.stateHandles;
    if (!state) throw new Error('[shadcn-calendar] Navigation state unavailable.');
    setupCalendarNavVisual(def, state);
    return behavior.render;
  },
});
export { calendarNext as shadcnCalendarNext };
