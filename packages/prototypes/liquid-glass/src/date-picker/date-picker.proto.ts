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
import { asPopoverTrigger } from '@proto.ui/prototypes-base/popover/trigger/proto';
import datePickerContentProto from './content.proto';
import {
  asDatePickerRoot,
  asDatePickerTrigger,
  asDatePickerDay,
  asDatePickerValue,
} from '@proto.ui/prototypes-base/date-picker';
import { COMMAND_FOCUS, COMMAND_DISABLED } from '../interactive-surface';
import { FINE_SIZES, SIZES } from '../button-sizes';
import { setupGlassTrigger } from '../popover/command-paint';
import { baseFact } from '../select/authoring-facts';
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
    const direction = baseFact(def, 'direction', calendar.direction);
    def.rule({
      when: () => true,
      style: tw('inline-grid min-w-0 max-w-full gap-2 font-sans text-foreground'),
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
}) as Prototype<DatePickerRootProps, DatePickerRootExposes>;
export { datePickerRoot as liquidGlassDatePickerRoot };

export const datePickerTrigger = definePrototype({
  name: 'liquid-glass-date-picker-trigger',
  setup(def) {
    asDatePickerTrigger();
    const command = asPopoverTrigger();
    const variant = def.props.define({
      variant: {
        type: 'enum',
        options: ['regular', 'prominent'] as const,
        default: 'regular',
        empty: 'fallback',
      },
    }).variant;
    setupGlassTrigger(def, command, variant);
    // As high as a Button beside it.
    const profile = def.meta.preference('preference.controlProfile');
    def.rule({ when: () => true, style: tw(SIZES.default) });
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw(FINE_SIZES.default),
    });
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full justify-between text-start'),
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
    const date = baseFact(def, 'date', states.date);
    const selected = baseFact(def, 'selected', states.selected);
    const today = baseFact(def, 'today', states.today);
    const hovered = baseFact(def, 'hovered', states.hovered);
    const pressed = baseFact(def, 'pressed', states.pressed);
    const rangePending = baseFact(def, 'rangePending', states.rangePending);
    const rangeMiddle = baseFact(def, 'rangeMiddle', states.rangeMiddle);
    const outside = baseFact(def, 'outside', states.outside);
    const disabled = baseFact(def, 'disabled', states.disabled);
    const focusVisible = baseFact(def, 'focusVisible', states.focusVisible);
    // Concentric circular day cells sit directly on the popup glass layer (never glass-on-glass).
    def.rule({
      when: () => true,
      style: tw(
        'relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-0 bg-transparent p-0 text-center font-sans text-sm font-medium text-foreground select-none cursor-pointer'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(today) &&
        !read.get(selected) &&
        !read.get(hovered) &&
        !read.get(pressed) &&
        !read.get(rangePending) &&
        !read.get(rangeMiddle) &&
        !read.get(disabled),
      style: tw('bg-background text-primary-ink font-semibold'),
    });
    def.rule({
      when: (read) =>
        read.get(hovered) &&
        !read.get(disabled) &&
        !read.get(selected) &&
        !read.get(rangeMiddle),
      style: tw('bg-muted text-foreground shadow-xs'),
    });
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled) && !read.get(selected),
      style: tw('bg-muted shadow-none'),
    });
    def.rule({
      when: (read) =>
        read.get(rangePending) &&
        !read.get(disabled) &&
        !read.get(selected) &&
        !read.get(rangeMiddle),
      style: tw('bg-muted text-foreground'),
    });
    def.rule({
      when: (read) => read.get(selected) && !read.get(rangeMiddle) && !read.get(disabled),
      style: tw('bg-primary text-primary-foreground font-semibold'),
    });
    def.rule({
      when: (read) => read.get(rangeMiddle),
      style: tw('rounded-none bg-muted text-foreground'),
    });
    def.rule({
      when: (read) => read.get(outside) && !read.get(selected),
      style: tw('text-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(COMMAND_DISABLED, 'bg-muted text-muted-foreground'),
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
}) as Prototype<DatePickerDayProps, DatePickerDayExposes>;
export { datePickerDay as liquidGlassDatePickerDay };

export const datePickerValue = definePrototype({
  name: 'liquid-glass-date-picker-value',
  setup(def) {
    const behavior = asDatePickerValue();
    const display = baseFact(def, 'displayValue', behavior.getState!('displayValue')!);
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full font-sans text-sm text-start text-inherit'),
    });
    return (r) => r.el('span', {}, [r.get(display)]);
  },
}) as Prototype<DatePickerValueProps, DatePickerValueExposes>;
export { datePickerValue as liquidGlassDatePickerValue };
