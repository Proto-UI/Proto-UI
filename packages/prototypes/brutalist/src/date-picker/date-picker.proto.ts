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
import type { State } from '@proto.ui/core';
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
  useBaseVisual,
} from '../select/authoring-facts';
export type * from '@proto.ui/prototypes-base/date-picker';

export const datePickerRoot = definePrototype({
  name: 'brutalist-date-picker-root',
  setup(def) {
    const behavior = asDatePickerRoot();
    const calendar = behavior.getAsHookHandle?.('as-calendar-root')?.stateHandles;
    if (!calendar)
      throw new Error('[brutalist-date-picker] Required inherited state is unavailable.');
    def.rule({
      when: () => true,
      style: tw('inline-grid min-w-0 max-w-full gap-2 font-sans font-medium text-foreground'),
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
}) as unknown as Prototype<DatePickerRootProps, DatePickerRootExposes>;
export { datePickerRoot as brutalistDatePickerRoot };

export const datePickerTrigger = definePrototype({
  name: 'brutalist-date-picker-trigger',
  setup(def) {
    const behavior = asDatePickerTrigger();
    // Base 的 trigger hook 只转发给 Popover trigger hook。后者是 0.4 hook：在 0.4 owner 下
    // 会安装进当前 owner，而不是嵌套 as-hook 子节点，因此 getAsHookHandle 读不到它；
    // 命令状态由 trigger hook 自己的捕获携带，通过 getState 读取。
    const getState = behavior.getState as unknown as
      | ((name: string) => State<boolean> | undefined)
      | undefined;
    if (!getState?.('disabled'))
      throw new Error('[brutalist-date-picker] Required inherited state is unavailable.');
    const states = {
      disabled: getState('disabled')!,
      hovered: getState('hovered')!,
      pressed: getState('pressed')!,
      focused: getState('focused')!,
      focusVisible: getState('focusVisible')!,
    };
    def.rule({
      when: () => true,
      style: tw(
        BRUTALIST_CONTROL_TOKENS,
        'min-w-0 max-w-full inline-flex h-10 items-center justify-between gap-2 px-3 py-2 text-sm text-start cursor-pointer select-none'
      ),
    });
    setupBrutalistActionMotion04(def);
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(states.focusVisible).eq(true),
        intent: (i) =>
          i.feedback.style.use(tw(BRUTALIST_FOCUS_TOKENS, 'forced-colors-focus-outline')),
      });
      base.rule({
        when: (w) => w.state(states.disabled).eq(true),
        intent: (i) =>
          i.feedback.style.use(tw(BRUTALIST_DISABLED_TOKENS, 'cursor-default shadow-none')),
      });
      // Raised control collapses its 4px resting shadow on press; no second interaction hook.
      base.rule({
        when: (w) => w.all(w.state(states.pressed).eq(true), w.state(states.disabled).eq(false)),
        intent: (i) =>
          i.feedback.style.use(tw(BRUTALIST_PRESS_TOKENS, BRUTALIST_MOTION_HIT_TOKENS)),
      });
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
    const dateFact = baseFact(def, 'date', states.date);
    // Flat grid day cell aligned with brutalist-calendar-day; no raised press translation.
    def.rule({
      when: () => true,
      style: tw(
        'relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-base border-2 border-border bg-secondary-background p-0 text-center text-sm font-medium text-foreground select-none cursor-pointer'
      ),
    });
    setupBrutalistFlatMotion04(def);
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.all(w.state(states.today).eq(true), w.state(states.selected).eq(false)),
        intent: (i) => i.feedback.style.use(tw('font-heading font-bold')),
      });
      base.rule({
        when: (w) =>
          w.all(
            w.state(states.today).eq(true),
            w.state(states.selected).eq(false),
            w.state(states.hovered).eq(false),
            w.state(states.rangePending).eq(false),
            w.state(states.rangeMiddle).eq(false)
          ),
        intent: (i) => i.feedback.style.use(tw('bg-transparent')),
      });
      base.rule({
        when: (w) =>
          w.not(
            w.any(
              w.all(w.state(states.selected).eq(true), w.state(states.rangeMiddle).eq(false)),
              w.all(w.state(states.today).eq(true), w.state(states.selected).eq(false))
            )
          ),
        intent: (i) => i.feedback.style.use(tw('font-sans')),
      });
      base.rule({
        when: (w) =>
          w.all(
            w.state(states.hovered).eq(true),
            w.state(states.disabled).eq(false),
            w.state(states.selected).eq(false),
            w.state(states.rangeMiddle).eq(false)
          ),
        intent: (i) => i.feedback.style.use(tw('bg-main/20 text-foreground')),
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
        when: (w) => w.all(w.state(states.selected).eq(true), w.state(states.rangeMiddle).eq(false)),
        intent: (i) =>
          i.feedback.style.use(tw('bg-main text-main-foreground font-heading font-bold')),
      });
      base.rule({
        when: (w) => w.state(states.rangeMiddle).eq(true),
        intent: (i) => i.feedback.style.use(tw('rounded-none bg-main/20 text-foreground')),
      });
      base.rule({
        when: (w) => w.all(w.state(states.outside).eq(true), w.state(states.selected).eq(false)),
        intent: (i) => i.feedback.style.use(tw('opacity-50')),
      });
      base.rule({
        when: (w) => w.state(states.disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw('opacity-50 cursor-default pointer-events-none')),
      });
      base.rule({
        when: (w) => w.state(states.focusVisible).eq(true),
        intent: (i) =>
          i.feedback.style.use(tw('z-10', BRUTALIST_FOCUS_TOKENS, 'forced-colors-focus-outline')),
      });
    });
    return (r) => {
      const value = r.get(dateFact);
      return value ? r.el('span', {}, [String(Number(value.slice(-2)))]) : null;
    };
  },
}) as unknown as Prototype<DatePickerDayProps, DatePickerDayExposes>;
export { datePickerDay as brutalistDatePickerDay };

export const datePickerValue = definePrototype({
  name: 'brutalist-date-picker-value',
  setup(def) {
    const behavior = asDatePickerValue();
    const displayFact = baseFact(def, 'displayValue', behavior.getState!('displayValue')!);
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full font-sans font-medium text-sm text-start text-inherit'),
    });
    return (r) => r.el('span', {}, [r.get(displayFact)]);
  },
}) as unknown as Prototype<DatePickerValueProps, DatePickerValueExposes>;
export { datePickerValue as brutalistDatePickerValue };
