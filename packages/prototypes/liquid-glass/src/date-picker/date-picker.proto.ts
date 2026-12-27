import { COMMAND_FOCUS, COMMAND_DISABLED } from '../interactive-surface';
import { setupGlassCommand } from '../glass-command';
import type {
  DatePickerRootProps,
  DatePickerRootExposes,
  DatePickerTriggerProps,
  DatePickerTriggerExposes,
  DatePickerContentProps,
  DatePickerContentExposes,
  DatePickerDayProps,
  DatePickerDayExposes,
  DatePickerValueProps,
  DatePickerValueExposes,
} from '@proto.ui/prototypes-base/date-picker';
import { definePrototype, tw, type Prototype } from '@proto.ui/core';
import datePickerContentProto from './content.proto';
import {
  asDatePickerRoot,
  asDatePickerTrigger,
  asDatePickerDay,
  asDatePickerValue,
} from '@proto.ui/prototypes-base/date-picker';
export type * from '@proto.ui/prototypes-base/date-picker';

export interface LiquidGlassDatePickerTriggerProps extends DatePickerTriggerProps {
  variant?: 'regular' | 'prominent';
  /** Auto enhances only when all live preference/support inputs are affirmative. */
  material?: 'auto' | 'opaque';
}

export interface LiquidGlassDatePickerContentProps extends Omit<
  DatePickerContentProps,
  'enterDuration' | 'leaveDuration'
> {
  /** Auto enhances only when all live preference/support inputs are affirmative. */
  material?: 'auto' | 'opaque';
}

export const datePickerRoot = definePrototype<DatePickerRootProps, DatePickerRootExposes>({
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
  name: 'liquid-glass-date-picker-root',
  modules: asDatePickerRoot.modules,
  setup(def) {
    const behavior = asDatePickerRoot();
    const calendar = behavior.getAsHookHandle?.('as-calendar-root')?.stateHandles;
    if (!calendar)
      throw new Error('[liquid-glass-date-picker] Required inherited state is unavailable.');
    def.feedback.style.use(tw('inline-grid min-w-0 max-w-full gap-2 font-sans text-foreground'));
    def.rule({
      when: (w) => w.state(calendar.direction).eq('ltr'),
      intent: (i) => i.feedback.style.use(tw('direction-ltr')),
    });
    def.rule({
      when: (w) => w.state(calendar.direction).eq('rtl'),
      intent: (i) => i.feedback.style.use(tw('direction-rtl')),
    });
    return behavior.render;
  },
});
export { datePickerRoot as liquidGlassDatePickerRoot };

export const datePickerTrigger = definePrototype<
  LiquidGlassDatePickerTriggerProps,
  DatePickerTriggerExposes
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
  name: 'liquid-glass-date-picker-trigger',
  modules: asDatePickerTrigger.modules,
  setup(def) {
    const behavior = asDatePickerTrigger();
    const states = behavior.getAsHookHandle?.('as-popover-trigger')?.stateHandles;
    if (!states)
      throw new Error('[liquid-glass-date-picker] Required inherited state is unavailable.');
    setupGlassCommand(def, states, 'variant');
    def.feedback.style.use(tw('min-w-0 max-w-full justify-between text-start'));
    return behavior.render;
  },
});
export { datePickerTrigger as liquidGlassDatePickerTrigger };

export const datePickerContent: Prototype<
  LiquidGlassDatePickerContentProps,
  DatePickerContentExposes
> = datePickerContentProto as Prototype<
  LiquidGlassDatePickerContentProps,
  DatePickerContentExposes
>;
export { datePickerContent as liquidGlassDatePickerContent };

export const datePickerDay = definePrototype<DatePickerDayProps, DatePickerDayExposes>({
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
  name: 'liquid-glass-date-picker-day',
  modules: asDatePickerDay.modules,
  setup(def) {
    const behavior = asDatePickerDay();
    const states = behavior.getAsHookHandle?.('as-calendar-day')?.stateHandles;
    if (!states)
      throw new Error('[liquid-glass-date-picker] Required inherited state is unavailable.');
    // Concentric circular day cells sit directly on the popup glass layer (never glass-on-glass).
    def.feedback.style.use(
      tw(
        'relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-0 bg-transparent p-0 text-center font-sans text-sm font-medium text-foreground select-none cursor-pointer'
      )
    );
    def.rule({
      when: (w) =>
        w.all(
          w.state(states.today).eq(true),
          w.state(states.selected).eq(false),
          w.state(states.hovered).eq(false),
          w.state(states.pressed).eq(false),
          w.state(states.rangePending).eq(false),
          w.state(states.rangeMiddle).eq(false),
          w.state(states.disabled).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('bg-background text-primary-ink font-semibold')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(states.hovered).eq(true),
          w.state(states.disabled).eq(false),
          w.state(states.selected).eq(false),
          w.state(states.rangeMiddle).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('bg-muted text-foreground shadow-xs')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(states.pressed).eq(true),
          w.state(states.disabled).eq(false),
          w.state(states.selected).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('bg-muted shadow-none')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(states.rangePending).eq(true),
          w.state(states.disabled).eq(false),
          w.state(states.selected).eq(false),
          w.state(states.rangeMiddle).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('bg-muted text-foreground')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(states.selected).eq(true),
          w.state(states.rangeMiddle).eq(false),
          w.state(states.disabled).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('bg-primary text-primary-foreground font-semibold')),
    });
    def.rule({
      when: (w) => w.state(states.rangeMiddle).eq(true),
      intent: (i) => i.feedback.style.use(tw('rounded-none bg-muted text-foreground')),
    });
    def.rule({
      when: (w) => w.all(w.state(states.outside).eq(true), w.state(states.selected).eq(false)),
      intent: (i) => i.feedback.style.use(tw('text-muted-foreground')),
    });
    def.rule({
      when: (w) => w.state(states.disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_DISABLED, 'bg-muted text-muted-foreground')),
    });
    def.rule({
      when: (w) => w.state(states.focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw('z-10', COMMAND_FOCUS)),
    });
    return behavior.render;
  },
});
export { datePickerDay as liquidGlassDatePickerDay };

export const datePickerValue = definePrototype<DatePickerValueProps, DatePickerValueExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'liquid-glass-date-picker-value',
  modules: asDatePickerValue.modules,
  setup(def) {
    const behavior = asDatePickerValue();
    def.feedback.style.use(tw('min-w-0 max-w-full font-sans text-sm text-start text-inherit'));
    return behavior.render;
  },
});
export { datePickerValue as liquidGlassDatePickerValue };
