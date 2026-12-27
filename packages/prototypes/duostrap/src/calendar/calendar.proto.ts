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
} from '@proto.ui/prototypes-base/calendar';
import {
  duostrapButtonRestFill,
  duostrapButtonInteractiveFill,
  duostrapButtonFlatFill,
  duostrapButtonPressedFill,
  duostrapButtonRaised,
  duostrapButtonPressed,
} from '../button/paint';
import { applyDuostrapCalendarDayPaint } from './day-paint';
export type * from '@proto.ui/prototypes-base/calendar';

// Duostrap did not ship Calendar. This Proto extension uses historical
// button/table copy and px units, not a fictional official Calendar recipe.
// Every public Base owner and its renderer remain distinct and unchanged.
export const calendarRoot = definePrototype<CalendarRootProps, CalendarRootExposes>({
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
  name: 'duostrap-calendar-heading',
  modules: asCalendarHeading.modules,
  setup(def) {
    const behavior = asCalendarHeading();
    def.feedback.style.use(tw('min-w-0 flex-1 text-center text-[14px] font-bold leading-[20px]'));
    return behavior.render;
  },
});
export { calendarHeading as duostrapCalendarHeading };

export const calendarPrevious = definePrototype<CalendarPreviousProps, CalendarPreviousExposes>({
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
  name: 'duostrap-calendar-previous',
  modules: asCalendarPrevious.modules,
  setup(def) {
    const behavior = asCalendarPrevious();
    const state = behavior.getAsHookHandle?.('as-button')?.stateHandles;
    if (!state)
      throw new Error('[duostrap-calendar] Required inherited Button states unavailable.');
    def.feedback.style.use(
      tw(
        'inline-flex min-w-[30px] shrink-0 items-center justify-center rounded-[4px] border px-[6px] py-[4px] text-[14px] font-normal leading-[20px] select-none cursor-pointer text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)]'
      )
    );
    def.feedback.style.use(tw(duostrapButtonRaised));
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.disabled).eq(false),
          w.state(state.pressed).eq(false),
          w.state(state.hovered).eq(false),
          w.not(w.state(state.focused).eq(true))
        ),
      intent: (i) => i.feedback.style.use(tw(duostrapButtonRestFill.default)),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.disabled).eq(false),
          w.state(state.pressed).eq(false),
          w.any(w.state(state.hovered).eq(true), w.state(state.focused).eq(true))
        ),
      intent: (i) => i.feedback.style.use(tw(duostrapButtonInteractiveFill.default)),
    });
    def.rule({
      when: (w) =>
        w.any(
          w.state(state.disabled).eq(true),
          w.all(
            w.state(state.pressed).eq(true),
            w.state(state.hovered).eq(false),
            w.not(w.state(state.focused).eq(true))
          )
        ),
      intent: (i) => i.feedback.style.use(tw(duostrapButtonFlatFill.default)),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.disabled).eq(false),
          w.state(state.pressed).eq(true),
          w.any(w.state(state.hovered).eq(true), w.state(state.focused).eq(true))
        ),
      intent: (i) => i.feedback.style.use(tw(duostrapButtonPressedFill.default)),
    });
    def.rule({
      when: (w) => w.all(w.state(state.pressed).eq(true), w.state(state.disabled).eq(false)),
      intent: (i) => i.feedback.style.use(tw(duostrapButtonPressed)),
    });
    def.rule({
      when: (w) => w.state(state.focusVisible).eq(true),
      intent: (i) =>
        i.feedback.style.use(
          tw(
            'outline-none ring-2 ring-ring ring-offset-2 ring-offset-background forced-colors-focus-outline'
          )
        ),
    });
    def.rule({
      when: (w) => w.state(state.disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('opacity-65 cursor-default shadow-none')),
    });
    return behavior.render;
  },
});
export { calendarPrevious as duostrapCalendarPrevious };

export const calendarNext = definePrototype<CalendarNextProps, CalendarNextExposes>({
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
  name: 'duostrap-calendar-next',
  modules: asCalendarNext.modules,
  setup(def) {
    const behavior = asCalendarNext();
    const state = behavior.getAsHookHandle?.('as-button')?.stateHandles;
    if (!state)
      throw new Error('[duostrap-calendar] Required inherited Button states unavailable.');
    def.feedback.style.use(
      tw(
        'inline-flex min-w-[30px] shrink-0 items-center justify-center rounded-[4px] border px-[6px] py-[4px] text-[14px] font-normal leading-[20px] select-none cursor-pointer text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)]'
      )
    );
    def.feedback.style.use(tw(duostrapButtonRaised));
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.disabled).eq(false),
          w.state(state.pressed).eq(false),
          w.state(state.hovered).eq(false),
          w.not(w.state(state.focused).eq(true))
        ),
      intent: (i) => i.feedback.style.use(tw(duostrapButtonRestFill.default)),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.disabled).eq(false),
          w.state(state.pressed).eq(false),
          w.any(w.state(state.hovered).eq(true), w.state(state.focused).eq(true))
        ),
      intent: (i) => i.feedback.style.use(tw(duostrapButtonInteractiveFill.default)),
    });
    def.rule({
      when: (w) =>
        w.any(
          w.state(state.disabled).eq(true),
          w.all(
            w.state(state.pressed).eq(true),
            w.state(state.hovered).eq(false),
            w.not(w.state(state.focused).eq(true))
          )
        ),
      intent: (i) => i.feedback.style.use(tw(duostrapButtonFlatFill.default)),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.disabled).eq(false),
          w.state(state.pressed).eq(true),
          w.any(w.state(state.hovered).eq(true), w.state(state.focused).eq(true))
        ),
      intent: (i) => i.feedback.style.use(tw(duostrapButtonPressedFill.default)),
    });
    def.rule({
      when: (w) => w.all(w.state(state.pressed).eq(true), w.state(state.disabled).eq(false)),
      intent: (i) => i.feedback.style.use(tw(duostrapButtonPressed)),
    });
    def.rule({
      when: (w) => w.state(state.focusVisible).eq(true),
      intent: (i) =>
        i.feedback.style.use(
          tw(
            'outline-none ring-2 ring-ring ring-offset-2 ring-offset-background forced-colors-focus-outline'
          )
        ),
    });
    def.rule({
      when: (w) => w.state(state.disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('opacity-65 cursor-default shadow-none')),
    });
    return behavior.render;
  },
});
export { calendarNext as duostrapCalendarNext };
