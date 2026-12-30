import {
  BRUTALIST_CONTROL_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_PRESS_TOKENS,
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_MOTION_HIT_TOKENS,
} from '../style';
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
import {
  baseFact,
  setupBrutalistActionMotion04,
  setupBrutalistFlatMotion04,
} from '../select/authoring-facts';
export type * from '@proto.ui/prototypes-base/date-picker';

export const datePickerRoot = definePrototype({
  name: 'brutalist-date-picker-root',
  setup(def) {
    const behavior = asDatePickerRoot();
    const calendar = behavior.getAsHookHandle?.('as-calendar-root')?.stateHandles;
    if (!calendar)
      throw new Error('[brutalist-date-picker] Required inherited state is unavailable.');
    const direction = baseFact(def, 'direction', calendar.direction);
    def.rule({
      when: () => true,
      style: tw('inline-grid min-w-0 max-w-full gap-2 font-sans font-medium text-foreground'),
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
}) as unknown as Prototype<DatePickerRootProps, DatePickerRootExposes>;
export { datePickerRoot as brutalistDatePickerRoot };

export const datePickerTrigger = definePrototype({
  name: 'brutalist-date-picker-trigger',
  setup(def) {
    const behavior = asDatePickerTrigger();
    const states = behavior.getAsHookHandle?.('as-popover-trigger')?.stateHandles;
    if (!states)
      throw new Error('[brutalist-date-picker] Required inherited state is unavailable.');
    const focusVisible = baseFact(def, 'focusVisible', states.focusVisible);
    const disabled = baseFact(def, 'disabled', states.disabled);
    const pressed = baseFact(def, 'pressed', states.pressed);
    def.rule({
      when: () => true,
      style: tw(
        BRUTALIST_CONTROL_TOKENS,
        'min-w-0 max-w-full inline-flex h-10 items-center justify-between gap-2 px-3 py-2 text-sm text-start cursor-pointer select-none'
      ),
    });
    setupBrutalistActionMotion04(def);
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(BRUTALIST_FOCUS_TOKENS, 'forced-colors-focus-outline'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(BRUTALIST_DISABLED_TOKENS, 'cursor-default shadow-none'),
    });
    // Raised control collapses its 4px resting shadow on press; no second interaction hook.
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled),
      style: tw(BRUTALIST_PRESS_TOKENS, BRUTALIST_MOTION_HIT_TOKENS),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<DatePickerTriggerProps, DatePickerTriggerExposes>;
export { datePickerTrigger as brutalistDatePickerTrigger };

export const datePickerContent: Prototype<DatePickerContentProps, DatePickerContentExposes> =
  datePickerContentProto as Prototype<DatePickerContentProps, DatePickerContentExposes>;
export { datePickerContent as brutalistDatePickerContent };

export const datePickerDay = definePrototype({
  name: 'brutalist-date-picker-day',
  setup(def) {
    const behavior = asDatePickerDay();
    const states = behavior.getAsHookHandle?.('as-calendar-day')?.stateHandles;
    if (!states)
      throw new Error('[brutalist-date-picker] Required inherited state is unavailable.');
    const date = baseFact(def, 'date', states.date);
    const today = baseFact(def, 'today', states.today);
    const selected = baseFact(def, 'selected', states.selected);
    const hovered = baseFact(def, 'hovered', states.hovered);
    const rangePending = baseFact(def, 'rangePending', states.rangePending);
    const rangeMiddle = baseFact(def, 'rangeMiddle', states.rangeMiddle);
    const outside = baseFact(def, 'outside', states.outside);
    const disabled = baseFact(def, 'disabled', states.disabled);
    const focusVisible = baseFact(def, 'focusVisible', states.focusVisible);
    // Flat grid day cell aligned with brutalist-calendar-day; no raised press translation.
    def.rule({
      when: () => true,
      style: tw(
        'relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-base border-2 border-border bg-secondary-background p-0 text-center text-sm font-medium text-foreground select-none cursor-pointer'
      ),
    });
    setupBrutalistFlatMotion04(def);
    def.rule({
      when: (read) => read.get(today) && !read.get(selected),
      style: tw('font-heading font-bold'),
    });
    def.rule({
      when: (read) =>
        read.get(today) &&
        !read.get(selected) &&
        !read.get(hovered) &&
        !read.get(rangePending) &&
        !read.get(rangeMiddle),
      style: tw('bg-transparent'),
    });
    def.rule({
      when: (read) =>
        !(
          (read.get(selected) && !read.get(rangeMiddle)) ||
          (read.get(today) && !read.get(selected))
        ),
      style: tw('font-sans'),
    });
    def.rule({
      when: (read) =>
        read.get(hovered) &&
        !read.get(disabled) &&
        !read.get(selected) &&
        !read.get(rangeMiddle),
      style: tw('bg-main/20 text-foreground'),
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
      when: (read) => read.get(selected) && !read.get(rangeMiddle),
      style: tw('bg-main text-main-foreground font-heading font-bold'),
    });
    def.rule({
      when: (read) => read.get(rangeMiddle),
      style: tw('rounded-none bg-main/20 text-foreground'),
    });
    def.rule({
      when: (read) => read.get(outside) && !read.get(selected),
      style: tw('opacity-50'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-50 cursor-default pointer-events-none'),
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
}) as unknown as Prototype<DatePickerDayProps, DatePickerDayExposes>;
export { datePickerDay as brutalistDatePickerDay };

export const datePickerValue = definePrototype({
  name: 'brutalist-date-picker-value',
  setup(def) {
    const behavior = asDatePickerValue();
    const display = baseFact(def, 'displayValue', behavior.getState!('displayValue')!);
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full font-sans font-medium text-sm text-start text-inherit'),
    });
    return (r) => r.el('span', {}, [r.get(display)]);
  },
}) as unknown as Prototype<DatePickerValueProps, DatePickerValueExposes>;
export { datePickerValue as brutalistDatePickerValue };
