import type { AsHookCaller, Prototype } from '@proto.ui/core';
import checkboxGroupAllProto, { asCheckboxGroupAll as asCheckboxGroupAllProto } from './all.proto';
import checkboxGroupItemProto, {
  asCheckboxGroupItem as asCheckboxGroupItemProto,
} from './item.proto';
import type {
  CheckboxGroupItemAsHookContract,
  CheckboxGroupItemExposes,
  CheckboxGroupItemProps,
  CheckboxGroupRootProps,
  CheckboxGroupRootExposes,
  CheckboxGroupRootAsHookContract,
} from './types';
import checkboxGroupRootProto, {
  asCheckboxGroupRoot as asCheckboxGroupRootProto,
} from './root.proto';
export * from './types';
export * from './shared';
export const asCheckboxGroupRoot: AsHookCaller<
  CheckboxGroupRootProps,
  CheckboxGroupRootExposes,
  CheckboxGroupRootAsHookContract
> = asCheckboxGroupRootProto as unknown as AsHookCaller<
  CheckboxGroupRootProps,
  CheckboxGroupRootExposes,
  CheckboxGroupRootAsHookContract
>;
export const checkboxGroupRoot: Prototype<CheckboxGroupRootProps, CheckboxGroupRootExposes> =
  checkboxGroupRootProto as unknown as Prototype<CheckboxGroupRootProps, CheckboxGroupRootExposes>;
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
