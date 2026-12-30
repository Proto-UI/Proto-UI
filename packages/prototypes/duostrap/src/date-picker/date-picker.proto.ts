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
import type { Prototype, State } from '@proto.ui/core';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import datePickerContentProto from './content.proto';
import {
  asDatePickerRoot,
  asDatePickerTrigger,
  asDatePickerDay,
  asDatePickerValue,
} from '@proto.ui/prototypes-base/date-picker';
import {
  duostrapButtonRestFill,
  duostrapButtonInteractiveFill,
  duostrapButtonFlatFill,
  duostrapButtonPressedFill,
  duostrapButtonRaised,
  duostrapButtonPressed,
} from '../button/paint';
import { applyDuostrapCalendarDayPaint } from '../calendar/day-paint';
import { baseFact, useVisualRules } from '../select/visual-authoring';
export type * from '@proto.ui/prototypes-base/date-picker';

// DatePicker is a Proto extension, not an official Duostrap widget.
// Its single Base hook composes Calendar selection and Popover open ownership.
export const datePickerRoot = definePrototype({
  name: 'duostrap-date-picker-root',
  setup(def) {
    const behavior = asDatePickerRoot();
    const state = behavior.getAsHookHandle?.('as-calendar-root')?.stateHandles;
    if (!state)
      throw new Error('[duostrap-date-picker] Required inherited Calendar states unavailable.');
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full font-sans text-[14px] leading-[20px] text-foreground'),
    });
    useVisualRules([
      {
        when: (w) => w.state(state.direction).eq('ltr'),
        style: tw('direction-ltr'),
      },
      {
        when: (w) => w.state(state.direction).eq('rtl'),
        style: tw('direction-rtl'),
      },
    ]);
    return (r) => r.slot();
  },
}) as Prototype<DatePickerRootProps, DatePickerRootExposes>;
export { datePickerRoot as duostrapDatePickerRoot };

export const datePickerTrigger = definePrototype({
  name: 'duostrap-date-picker-trigger',
  setup(def) {
    const behavior = asDatePickerTrigger();
    // Base's trigger hook only forwards to its Popover trigger hook. That hook is
    // a 0.4 hook: under a 0.4 owner it installs into this owner instead of a
    // nested as-hook child, so the trigger hook itself captures its command states.
    // The trigger hook declares no state of its own, so its capture is typed as empty.
    const getState = behavior.getState as unknown as
      | ((name: string) => State<boolean> | undefined)
      | undefined;
    if (!getState?.('disabled'))
      throw new Error(
        '[duostrap-date-picker] Required inherited Popover command states unavailable.'
      );
    const disabled = getState('disabled')!;
    const hovered = getState('hovered')!;
    const pressed = getState('pressed')!;
    const focused = getState('focused')!;
    const focusVisible = getState('focusVisible')!;
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex shrink-0 items-center justify-between gap-2 text-left rounded-[4px] border px-[12px] py-[4px] text-[14px] font-normal leading-[20px] select-none cursor-pointer min-w-0 max-w-full whitespace-normal wrap-anywhere text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)]'
      ),
    });
    def.rule({ when: () => true, style: tw(duostrapButtonRaised) });
    useVisualRules([
      {
        when: (w) =>
          w.all(
            w.state(disabled).eq(false),
            w.state(pressed).eq(false),
            w.state(hovered).eq(false),
            w.not(w.state(focused).eq(true))
          ),
        style: tw(duostrapButtonRestFill.default),
      },
      {
        when: (w) =>
          w.all(
            w.state(disabled).eq(false),
            w.state(pressed).eq(false),
            w.any(w.state(hovered).eq(true), w.state(focused).eq(true))
          ),
        style: tw(duostrapButtonInteractiveFill.default),
      },
      {
        when: (w) =>
          w.any(
            w.state(disabled).eq(true),
            w.all(
              w.state(pressed).eq(true),
              w.state(hovered).eq(false),
              w.not(w.state(focused).eq(true))
            )
          ),
        style: tw(duostrapButtonFlatFill.default),
      },
      {
        when: (w) =>
          w.all(
            w.state(disabled).eq(false),
            w.state(pressed).eq(true),
            w.any(w.state(hovered).eq(true), w.state(focused).eq(true))
          ),
        style: tw(duostrapButtonPressedFill.default),
      },
      {
        when: (w) => w.all(w.state(pressed).eq(true), w.state(disabled).eq(false)),
        style: tw(duostrapButtonPressed),
      },
      {
        when: (w) => w.state(focusVisible).eq(true),
        style: tw('outline-none ring-2 ring-ring forced-colors-focus-outline'),
      },
      {
        when: (w) => w.state(disabled).eq(true),
        style: tw('opacity-65 cursor-default shadow-none'),
      },
    ]);
    return (r) => r.slot();
  },
}) as Prototype<DatePickerTriggerProps, DatePickerTriggerExposes>;
export { datePickerTrigger as duostrapDatePickerTrigger };

export const datePickerContent: Prototype<DatePickerContentProps, DatePickerContentExposes> =
  datePickerContentProto as Prototype<DatePickerContentProps, DatePickerContentExposes>;
export { datePickerContent as duostrapDatePickerContent };

export const datePickerDay = definePrototype({
  name: 'duostrap-date-picker-day',
  setup(def) {
    const behavior = asDatePickerDay();
    const state = behavior.getAsHookHandle?.('as-calendar-day')?.stateHandles;
    if (!state)
      throw new Error('[duostrap-date-picker] Required inherited Calendar Day states unavailable.');
    return applyDuostrapCalendarDayPaint(def, state).render;
  },
}) as Prototype<DatePickerDayProps, DatePickerDayExposes>;
export { datePickerDay as duostrapDatePickerDay };

export const datePickerValue = definePrototype({
  name: 'duostrap-date-picker-value',
  setup(def) {
    const behavior = asDatePickerValue();
    const display = baseFact(def, 'displayValue', behavior.getState!('displayValue')!);
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full text-[14px] leading-[20px] text-inherit'),
    });
    return (r) => r.el('span', {}, [r.get(display)]);
  },
}) as Prototype<DatePickerValueProps, DatePickerValueExposes>;
export { datePickerValue as duostrapDatePickerValue };
