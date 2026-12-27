import { CALENDAR_ROOT_PROFILE } from './root-profile';
import { definePrototype, tw } from '@proto.ui/core';
import {
  asCalendarRoot,
  asCalendarCaption,
  asCalendarGrid,
  asCalendarWeekdays,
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
import {
  SHADCN_STYLE_IDS,
  setupShadcnStyleScope,
  setupShadcnStyleSelection,
  type ShadcnStyleProps,
} from '../style-scope';
import {
  CALENDAR_WEEKDAY_WIDTH,
  CALENDAR_CELL_RADIUS,
  CALENDAR_CAPTION_SIZE,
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
  name: 'shadcn-calendar-root',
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

export const calendarCaption = definePrototype<ShadcnCalendarCaptionProps, CalendarCaptionExposes>({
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
  name: 'shadcn-calendar-caption',
  modules: asCalendarCaption.modules,
  setup(def) {
    const behavior = asCalendarCaption();
    const style = setupShadcnStyleSelection(def, 'nova');
    // Base caption composes previous/heading/next instead of the source's
    // absolutely positioned nav sibling. This is the public Proto anatomy.
    def.feedback.style.use(tw('flex w-full items-center justify-between gap-1'));
    for (const profile of SHADCN_STYLE_IDS) {
      def.rule({
        when: (w) => w.state(style).eq(profile),
        intent: (i) => i.feedback.style.use(tw(CALENDAR_CAPTION_SIZE[profile])),
      });
    }
    return behavior.render;
  },
});
export { calendarCaption as shadcnCalendarCaption };

export const calendarGrid = definePrototype<ShadcnCalendarGridProps, CalendarGridExposes>({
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
  name: 'shadcn-calendar-grid',
  modules: asCalendarGrid.modules,
  setup(def) {
    const behavior = asCalendarGrid();
    def.feedback.style.use(tw('grid w-full'));
    return behavior.render;
  },
});
export { calendarGrid as shadcnCalendarGrid };

export const calendarWeekdays = definePrototype<
  ShadcnCalendarWeekdaysProps,
  CalendarWeekdaysExposes
>({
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
  name: 'shadcn-calendar-weekdays',
  modules: asCalendarWeekdays.modules,
  setup(def) {
    const behavior = asCalendarWeekdays();
    def.feedback.style.use(tw('grid w-full grid-cols-7'));
    return behavior.render;
  },
});
export { calendarWeekdays as shadcnCalendarWeekdays };

export const calendarWeekday = definePrototype<ShadcnCalendarWeekdayProps, CalendarWeekdayExposes>({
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
  name: 'shadcn-calendar-weekday',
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
  name: 'shadcn-calendar-row',
  modules: asCalendarRow.modules,
  setup(def) {
    const behavior = asCalendarRow();
    def.feedback.style.use(tw('mt-2 grid w-full grid-cols-7'));
    return behavior.render;
  },
});
export { calendarRow as shadcnCalendarRow };

export const calendarDay = definePrototype<ShadcnCalendarDayProps, CalendarDayExposes>({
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
  name: 'shadcn-calendar-day',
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
  name: 'shadcn-calendar-heading',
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
  name: 'shadcn-calendar-previous',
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
  name: 'shadcn-calendar-next',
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
