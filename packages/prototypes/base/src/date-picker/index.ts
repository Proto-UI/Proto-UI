import type { AsHookCaller, Prototype } from '@proto.ui/core';
import datePickerContentProto, {
  asDatePickerContent as asDatePickerContentProto,
} from './content.proto';
import type {
  DatePickerContentAsHookContract,
  DatePickerContentExposes,
  DatePickerContentProps,
} from './types';
export * from './date-picker.proto';

export const asDatePickerContent: AsHookCaller<
  DatePickerContentProps,
  DatePickerContentExposes,
  DatePickerContentAsHookContract
> = asDatePickerContentProto as unknown as AsHookCaller<
  DatePickerContentProps,
  DatePickerContentExposes,
  DatePickerContentAsHookContract
>;
export const datePickerContent: Prototype<DatePickerContentProps, DatePickerContentExposes> =
  datePickerContentProto as Prototype<DatePickerContentProps, DatePickerContentExposes>;
