import type { AsHookCaller, Prototype } from '@proto.ui/core';
import selectRoot from './root.proto';
import selectSurfaceProto, { asSelectSurface as asSelectSurfaceProto } from './surface.proto';
import selectViewportProto, { asSelectViewport as asSelectViewportProto } from './viewport.proto';
import selectItemTextProto, { asSelectItemText as asSelectItemTextProto } from './item-text.proto';
import selectGroupProto, { asSelectGroup as asSelectGroupProto } from './group.proto';
import selectLabelProto, { asSelectLabel as asSelectLabelProto } from './label.proto';
import selectSeparatorProto, {
  asSelectSeparator as asSelectSeparatorProto,
} from './separator.proto';
import type {
  SelectGroupAsHookContract,
  SelectGroupExposes,
  SelectGroupProps,
  SelectLabelAsHookContract,
  SelectLabelExposes,
  SelectLabelProps,
  SelectSeparatorAsHookContract,
  SelectSeparatorExposes,
  SelectSeparatorProps,
  SelectValueExposes,
  SelectValueProps,
} from './types';
import selectValueProto from './value.proto';

export type {
  SelectContentAsHookContract,
  SelectContentExposes,
  SelectContentProps,
  SelectContentStateHandles,
  SelectItemAsHookContract,
  SelectItemExposes,
  SelectItemProps,
  SelectItemSnapshot,
  SelectRootAsHookContract,
  SelectRootExposes,
  SelectRootProps,
  SelectRootStateHandles,
  SelectTriggerAsHookContract,
  SelectTriggerExposes,
  SelectTriggerProps,
  SelectValueAsHookContract,
  SelectValueExposes,
  SelectValueProps,
  SelectValueStateHandles,
} from './types';
export type {
  SelectAuthoringContextValue,
  SelectContextValue,
  SelectFocusReason,
  SelectOpenEntry,
  SelectOpenRequest,
  SelectValueRequest,
} from './shared';

export {
  SELECT_AUTHORING_CONTEXT,
  SELECT_CONTEXT,
  SELECT_FAMILY,
  SELECT_GROUP_FAMILY,
} from './shared';
export { asSelectRoot, default as selectRoot } from './root.proto';
export { asSelectTrigger, default as selectTrigger } from './trigger.proto';
export { asSelectValue } from './value.proto';
export type { SelectValueHookResult } from './value.proto';
export { asSelectContent, default as selectContent } from './content.proto';
export { asSelectItem, default as selectItem } from './item.proto';

export const selectValue: Prototype<SelectValueProps, SelectValueExposes> =
  selectValueProto as Prototype<SelectValueProps, SelectValueExposes>;

export default selectRoot;

export const asSelectSurface: AsHookCaller<{}> =
  asSelectSurfaceProto as unknown as AsHookCaller<{}>;
export const selectSurface: Prototype<{}> = selectSurfaceProto as Prototype<{}>;

export const asSelectViewport: AsHookCaller<{}> =
  asSelectViewportProto as unknown as AsHookCaller<{}>;
export const selectViewport: Prototype<{}> = selectViewportProto as Prototype<{}>;

export const asSelectItemText: AsHookCaller<{}> =
  asSelectItemTextProto as unknown as AsHookCaller<{}>;
export const selectItemText: Prototype<{}> = selectItemTextProto as Prototype<{}>;

export const asSelectGroup: AsHookCaller<
  SelectGroupProps,
  SelectGroupExposes,
  SelectGroupAsHookContract
> = asSelectGroupProto as unknown as AsHookCaller<
  SelectGroupProps,
  SelectGroupExposes,
  SelectGroupAsHookContract
>;
export const selectGroup: Prototype<SelectGroupProps, SelectGroupExposes> =
  selectGroupProto as Prototype<SelectGroupProps, SelectGroupExposes>;
export type { SelectGroupProps, SelectGroupExposes, SelectGroupAsHookContract } from './types';

export const asSelectLabel: AsHookCaller<
  SelectLabelProps,
  SelectLabelExposes,
  SelectLabelAsHookContract
> = asSelectLabelProto as unknown as AsHookCaller<
  SelectLabelProps,
  SelectLabelExposes,
  SelectLabelAsHookContract
>;
export const selectLabel: Prototype<SelectLabelProps, SelectLabelExposes> =
  selectLabelProto as Prototype<SelectLabelProps, SelectLabelExposes>;
export type { SelectLabelProps, SelectLabelExposes, SelectLabelAsHookContract } from './types';

export const asSelectSeparator: AsHookCaller<
  SelectSeparatorProps,
  SelectSeparatorExposes,
  SelectSeparatorAsHookContract
> = asSelectSeparatorProto as unknown as AsHookCaller<
  SelectSeparatorProps,
  SelectSeparatorExposes,
  SelectSeparatorAsHookContract
>;
export const selectSeparator: Prototype<SelectSeparatorProps, SelectSeparatorExposes> =
  selectSeparatorProto as Prototype<SelectSeparatorProps, SelectSeparatorExposes>;
export type {
  SelectSeparatorProps,
  SelectSeparatorExposes,
  SelectSeparatorAsHookContract,
} from './types';
