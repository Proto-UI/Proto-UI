import type { AsHookCaller, Prototype } from '@proto.ui/core';
import checkboxGroupAllProto, { asCheckboxGroupAll as asCheckboxGroupAllProto } from './all.proto';
import checkboxGroupItemProto, {
  asCheckboxGroupItem as asCheckboxGroupItemProto,
} from './item.proto';
import type {
  CheckboxGroupItemAsHookContract,
  CheckboxGroupItemExposes,
  CheckboxGroupItemProps,
} from './types';
export * from './types';
export * from './shared';
export { default as checkboxGroupRoot, asCheckboxGroupRoot } from './root.proto';
export const asCheckboxGroupItem: AsHookCaller<
  CheckboxGroupItemProps,
  CheckboxGroupItemExposes,
  CheckboxGroupItemAsHookContract
> = asCheckboxGroupItemProto as unknown as AsHookCaller<
  CheckboxGroupItemProps,
  CheckboxGroupItemExposes,
  CheckboxGroupItemAsHookContract
>;
export const checkboxGroupItem: Prototype<CheckboxGroupItemProps, CheckboxGroupItemExposes> =
  checkboxGroupItemProto as Prototype<CheckboxGroupItemProps, CheckboxGroupItemExposes>;
export const asCheckboxGroupAll: AsHookCaller<
  CheckboxGroupItemProps,
  CheckboxGroupItemExposes,
  CheckboxGroupItemAsHookContract
> = asCheckboxGroupAllProto as unknown as AsHookCaller<
  CheckboxGroupItemProps,
  CheckboxGroupItemExposes,
  CheckboxGroupItemAsHookContract
>;
export const checkboxGroupAll: Prototype<CheckboxGroupItemProps, CheckboxGroupItemExposes> =
  checkboxGroupAllProto as Prototype<CheckboxGroupItemProps, CheckboxGroupItemExposes>;
