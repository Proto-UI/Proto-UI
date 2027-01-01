import type { Prototype } from '@proto.ui/core';
import datePickerContentProto, {
  asDatePickerContent as asDatePickerContentProto,
} from './content.proto';
import * as parts from './date-picker.proto';
import type * as T from './types';

export type * from './types';
export { asDatePickerValue } from './date-picker.proto';
export const asDatePickerRoot = parts.asDatePickerRoot as T.DatePickerRootHook;
export const asDatePickerTrigger = parts.asDatePickerTrigger as T.DatePickerTriggerHook;
export const asDatePickerDay = parts.asDatePickerDay as T.DatePickerDayHook;
export const asDatePickerContent = asDatePickerContentProto as T.DatePickerContentHook;
export const datePickerContent = datePickerContentProto as Prototype<
  T.DatePickerContentProps,
  T.DatePickerContentExposes
>;
export const datePickerRoot = parts.datePickerRoot as Prototype<
  T.DatePickerRootProps,
  T.DatePickerRootExposes
>;
export const datePickerDay = parts.datePickerDay as Prototype<
  T.DatePickerDayProps,
  T.DatePickerDayExposes
>;
export const datePickerTrigger = parts.datePickerTrigger as Prototype<
  T.DatePickerTriggerProps,
  T.DatePickerTriggerExposes
>;
export const datePickerValue = parts.datePickerValue as Prototype<
  T.DatePickerValueProps,
  T.DatePickerValueExposes
>;
