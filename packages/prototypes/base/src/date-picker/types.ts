import type { ExposeState, State } from '@proto.ui/core';
import type { AsHook } from '@proto.ui/core/authoring';
export type DatePickerRootProps = import('../calendar').CalendarRootProps &
  import('../popover').PopoverRootProps;
export type DatePickerRootExposes = import('../calendar').CalendarRootExposes &
  import('../popover').PopoverRootExposes;
export type DatePickerRootAsHookContract = {
  asHooks: {
    'as-calendar-root': ReturnType<typeof import('../calendar').asCalendarRoot>;
    'as-popover-root': ReturnType<typeof import('../popover').asPopoverRoot>;
  };
};
export type DatePickerTriggerProps = import('../popover').PopoverTriggerProps;
export type DatePickerTriggerExposes = import('../popover').PopoverTriggerExposes;
export type DatePickerTriggerAsHookContract = {
  asHooks: { 'as-popover-trigger': ReturnType<typeof import('../popover').asPopoverTrigger> };
};
export type DatePickerContentProps = import('../popover').PopoverContentProps;
export type DatePickerContentExposes = import('../popover').PopoverContentExposes;
export type DatePickerContentAsHookContract = {
  asHooks: { 'as-popover-content': ReturnType<typeof import('../popover').asPopoverContent> };
};
export type DatePickerDayProps = import('../calendar').CalendarDayProps;
export type DatePickerDayExposes = import('../calendar').CalendarDayExposes;
export type DatePickerDayAsHookContract = {
  asHooks: { 'as-calendar-day': ReturnType<typeof import('../calendar').asCalendarDay> };
};
export interface DatePickerValueProps {
  placeholder?: string;
}
export type DatePickerValueExposes = { displayValue: ExposeState<string> };
export type DatePickerValueAsHookContract = { state: { displayValue: State<string> } };

type WithChildren<H extends () => unknown, C extends { asHooks: object }> = AsHook<
  ReturnType<H> & {
    getAsHookHandle?<K extends keyof C['asHooks']>(name: K): C['asHooks'][K] | undefined;
    getAsHookHandle?<Handle = unknown>(name: string): Handle | undefined;
  }
>;
export type DatePickerRootHook = WithChildren<
  typeof import('./date-picker.proto').asDatePickerRoot,
  DatePickerRootAsHookContract
>;
export type DatePickerTriggerHook = WithChildren<
  typeof import('./date-picker.proto').asDatePickerTrigger,
  DatePickerTriggerAsHookContract
>;
export type DatePickerDayHook = WithChildren<
  () => ReturnType<typeof import('./date-picker.proto').asDatePickerDay> & {
    getState?(key: string): undefined;
  },
  DatePickerDayAsHookContract
>;
export type DatePickerContentHook = WithChildren<
  typeof import('./content.proto').asDatePickerContent,
  DatePickerContentAsHookContract
>;
