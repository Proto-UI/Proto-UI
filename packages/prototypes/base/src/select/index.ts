import type { AsHookCaller, Prototype } from '@proto.ui/core';
import selectSurfaceProto, { asSelectSurface as asSelectSurfaceProto } from './surface.proto';
import selectViewportProto, { asSelectViewport as asSelectViewportProto } from './viewport.proto';
import selectItemTextProto, { asSelectItemText as asSelectItemTextProto } from './item-text.proto';
import selectGroupProto, { asSelectGroup as asSelectGroupProto } from './group.proto';
import selectLabelProto, { asSelectLabel as asSelectLabelProto } from './label.proto';
import selectSeparatorProto, {
  asSelectSeparator as asSelectSeparatorProto,
} from './separator.proto';
import type {
  SelectContentAsHookContract,
  SelectContentHandles,
  SelectContentExposes,
  SelectContentProps,
  SelectGroupAsHookContract,
  SelectGroupExposes,
  SelectGroupProps,
  SelectItemAsHookContract,
  SelectItemExposes,
  SelectItemProps,
  SelectLabelAsHookContract,
  SelectLabelExposes,
  SelectLabelProps,
  SelectRootAsHookContract,
  SelectRootExposes,
  SelectRootProps,
  SelectSeparatorAsHookContract,
  SelectSeparatorExposes,
  SelectSeparatorProps,
  SelectTriggerAsHookContract,
  SelectTriggerExposes,
  SelectTriggerProps,
  SelectValueExposes,
  SelectValueProps,
} from './types';
import selectValueProto from './value.proto';
import selectRootProto, { asSelectRoot as asSelectRootProto } from './root.proto';
import selectTriggerProto, { asSelectTrigger as asSelectTriggerProto } from './trigger.proto';
import selectContentProto, { asSelectContent as asSelectContentProto } from './content.proto';
import selectItemProto, { asSelectItem as asSelectItemProto } from './item.proto';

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
  SELECT_FAMILY,
  SELECT_GROUP_FAMILY,
} from './shared';
import { SELECT_CONTEXT as authoringContext, type SelectContextValue } from "./shared";
import type { ContextKey } from "@proto.ui/types";
export const SELECT_CONTEXT = authoringContext as unknown as ContextKey<SelectContextValue>;
export const asSelectRoot: AsHookCaller<
  SelectRootProps,
  SelectRootExposes,
  SelectRootAsHookContract
> = asSelectRootProto as unknown as AsHookCaller<
  SelectRootProps,
  SelectRootExposes,
  SelectRootAsHookContract
>;
export const selectRoot: Prototype<SelectRootProps, SelectRootExposes> =
  selectRootProto as Prototype<SelectRootProps, SelectRootExposes>;

export const asSelectTrigger: AsHookCaller<
  SelectTriggerProps,
  SelectTriggerExposes,
  SelectTriggerAsHookContract
> = asSelectTriggerProto as unknown as AsHookCaller<
  SelectTriggerProps,
  SelectTriggerExposes,
  SelectTriggerAsHookContract
>;
export const selectTrigger: Prototype<SelectTriggerProps, SelectTriggerExposes> =
  selectTriggerProto as Prototype<SelectTriggerProps, SelectTriggerExposes>;

export const asSelectContent: AsHookCaller<
  SelectContentProps,
  SelectContentExposes,
  SelectContentAsHookContract,SelectContentHandles
> = asSelectContentProto as unknown as AsHookCaller<
  SelectContentProps,
  SelectContentExposes,
  SelectContentAsHookContract,SelectContentHandles
>;
export const selectContent: Prototype<SelectContentProps, SelectContentExposes> =
  selectContentProto as Prototype<SelectContentProps, SelectContentExposes>;

export const asSelectItem: AsHookCaller<
  SelectItemProps,
  SelectItemExposes,
  SelectItemAsHookContract
> = asSelectItemProto as unknown as AsHookCaller<
  SelectItemProps,
  SelectItemExposes,
  SelectItemAsHookContract
>;
export const selectItem: Prototype<SelectItemProps, SelectItemExposes> =
  selectItemProto as Prototype<SelectItemProps, SelectItemExposes>;

export { asSelectValue } from './value.proto';
export type { SelectValueHookResult } from './value.proto';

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
