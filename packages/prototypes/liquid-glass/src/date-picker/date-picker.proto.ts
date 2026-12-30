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
import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import datePickerContentProto from './content.proto';
import {
  asDatePickerRoot,
  asDatePickerTrigger,
  asDatePickerDay,
  asDatePickerValue,
} from '@proto.ui/prototypes-base/date-picker';
import { setupGlassCommand } from '../glass-command';
import { COMMAND_FOCUS, COMMAND_DISABLED } from '../interactive-surface';
import { baseFact, useBaseVisual } from '../select/authoring-facts';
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

export const datePickerRoot = definePrototype({
  name: 'liquid-glass-date-picker-root',
  setup(def) {
    const behavior = asDatePickerRoot();
    const calendar = behavior.getAsHookHandle?.('as-calendar-root')?.stateHandles;
    if (!calendar)
      throw new Error('[liquid-glass-date-picker] Required inherited state is unavailable.');
    def.rule({
      when: () => true,
      style: tw('inline-grid min-w-0 max-w-full gap-2 font-sans text-foreground'),
    });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(calendar.direction).eq('ltr'),
        intent: (i) => i.feedback.style.use(tw('direction-ltr')),
      });
      base.rule({
        when: (w) => w.state(calendar.direction).eq('rtl'),
        intent: (i) => i.feedback.style.use(tw('direction-rtl')),
      });
    });
    return (r) => r.slot();
  },
}) as Prototype<DatePickerRootProps, DatePickerRootExposes>;
export { datePickerRoot as liquidGlassDatePickerRoot };

export const datePickerTrigger = definePrototype({
  name: 'liquid-glass-date-picker-trigger',
  setup() {
    const behavior = asDatePickerTrigger();
    // Base's trigger hook forwards to the Popover trigger hook, which is already an
    // Authoring hook. Read its captured states instead of looking up a nested as-hook.
    const getState = behavior.getState as unknown as
      | ((name: string) => { get(): boolean } | undefined)
      | undefined;
    const disabled = getState?.('disabled');
    const pressed = getState?.('pressed');
    const focusVisible = getState?.('focusVisible');
    if (!disabled || !pressed || !focusVisible)
      throw new Error('[liquid-glass-date-picker] Required inherited state is unavailable.');
    const states = {
      disabled,
      pressed,
      focusVisible,
    } as unknown as Parameters<typeof setupGlassCommand>[1];
    useBaseVisual((base) => {
      setupGlassCommand(base, states, 'variant');
      base.feedback.style.use(tw('min-w-0 max-w-full justify-between text-start'));
    });
    return (r) => r.slot();
  },
}) as Prototype<LiquidGlassDatePickerTriggerProps, DatePickerTriggerExposes>;
export { datePickerTrigger as liquidGlassDatePickerTrigger };

export const datePickerContent: Prototype<
  LiquidGlassDatePickerContentProps,
  DatePickerContentExposes
> = datePickerContentProto as Prototype<
  LiquidGlassDatePickerContentProps,
  DatePickerContentExposes
>;
export { datePickerContent as liquidGlassDatePickerContent };

export const datePickerDay = definePrototype({
  name: 'liquid-glass-date-picker-day',
  setup(def) {
    const behavior = asDatePickerDay();
    const states = behavior.getAsHookHandle?.('as-calendar-day')?.stateHandles;
    if (!states)
      throw new Error('[liquid-glass-date-picker] Required inherited state is unavailable.');
    const dateFact = baseFact(def, 'date', states.date);
    // Concentric circular day cells sit directly on the popup glass layer (never glass-on-glass).
    def.rule({
      when: () => true,
      style: tw(
        'relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-0 bg-transparent p-0 text-center font-sans text-sm font-medium text-foreground select-none cursor-pointer'
      ),
    });
    useBaseVisual((base) => {
      base.rule({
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
      base.rule({
        when: (w) =>
          w.all(
            w.state(states.hovered).eq(true),
            w.state(states.disabled).eq(false),
            w.state(states.selected).eq(false),
            w.state(states.rangeMiddle).eq(false)
          ),
        intent: (i) => i.feedback.style.use(tw('bg-muted text-foreground shadow-xs')),
      });
      base.rule({
        when: (w) =>
          w.all(
            w.state(states.pressed).eq(true),
            w.state(states.disabled).eq(false),
            w.state(states.selected).eq(false)
          ),
        intent: (i) => i.feedback.style.use(tw('bg-muted shadow-none')),
      });
      base.rule({
        when: (w) =>
          w.all(
            w.state(states.rangePending).eq(true),
            w.state(states.disabled).eq(false),
            w.state(states.selected).eq(false),
            w.state(states.rangeMiddle).eq(false)
          ),
        intent: (i) => i.feedback.style.use(tw('bg-muted text-foreground')),
      });
      base.rule({
        when: (w) =>
          w.all(
            w.state(states.selected).eq(true),
            w.state(states.rangeMiddle).eq(false),
            w.state(states.disabled).eq(false)
          ),
        intent: (i) => i.feedback.style.use(tw('bg-primary text-primary-foreground font-semibold')),
      });
      base.rule({
        when: (w) => w.state(states.rangeMiddle).eq(true),
        intent: (i) => i.feedback.style.use(tw('rounded-none bg-muted text-foreground')),
      });
      base.rule({
        when: (w) => w.all(w.state(states.outside).eq(true), w.state(states.selected).eq(false)),
        intent: (i) => i.feedback.style.use(tw('text-muted-foreground')),
      });
      base.rule({
        when: (w) => w.state(states.disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw(COMMAND_DISABLED, 'bg-muted text-muted-foreground')),
      });
      base.rule({
        when: (w) => w.state(states.focusVisible).eq(true),
        intent: (i) => i.feedback.style.use(tw('z-10', COMMAND_FOCUS)),
      });
    });
    return (r) => {
      const value = r.get(dateFact);
      return value ? r.el('span', {}, [String(Number(value.slice(-2)))]) : null;
    };
  },
}) as Prototype<DatePickerDayProps, DatePickerDayExposes>;
export { datePickerDay as liquidGlassDatePickerDay };

export const datePickerValue = definePrototype({
  name: 'liquid-glass-date-picker-value',
  setup(def) {
    const behavior = asDatePickerValue();
    const displayFact = baseFact(def, 'displayValue', behavior.getState!('displayValue')!);
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full font-sans text-sm text-start text-inherit'),
    });
    return (r) => r.el('span', {}, [r.get(displayFact)]);
  },
}) as Prototype<DatePickerValueProps, DatePickerValueExposes>;
export { datePickerValue as liquidGlassDatePickerValue };
