import type { Prototype } from '@proto.ui/core';
import selectRootProto from './root.proto';
import selectTriggerProto from './trigger.proto';
import selectContentProto from './content.proto';
import selectItemProto from './item.proto';
import selectSurfaceProto from './surface.proto';
import selectViewportProto from './viewport.proto';
import selectItemTextProto from './item-text.proto';
import selectGroupProto from './group.proto';
import selectLabelProto from './label.proto';
import selectSeparatorProto from './separator.proto';
import selectValueProto from './value.proto';
import type {
  LiquidGlassSelectContentExposes,
  LiquidGlassSelectContentProps,
  LiquidGlassSelectGroupExposes,
  LiquidGlassSelectGroupProps,
  LiquidGlassSelectItemExposes,
  LiquidGlassSelectItemProps,
  LiquidGlassSelectItemTextProps,
  LiquidGlassSelectLabelExposes,
  LiquidGlassSelectLabelProps,
  LiquidGlassSelectRootExposes,
  LiquidGlassSelectRootProps,
  LiquidGlassSelectSeparatorExposes,
  LiquidGlassSelectSeparatorProps,
  LiquidGlassSelectSurfaceProps,
  LiquidGlassSelectTriggerExposes,
  LiquidGlassSelectTriggerProps,
  LiquidGlassSelectValueExposes,
  LiquidGlassSelectValueProps,
  LiquidGlassSelectViewportProps,
} from './types';

export const selectRoot: Prototype<LiquidGlassSelectRootProps, LiquidGlassSelectRootExposes> =
  selectRootProto as Prototype<LiquidGlassSelectRootProps, LiquidGlassSelectRootExposes>;
export const liquidGlassSelectRoot = selectRoot;
export const selectTrigger: Prototype<
  LiquidGlassSelectTriggerProps,
  LiquidGlassSelectTriggerExposes
> = selectTriggerProto as Prototype<
  LiquidGlassSelectTriggerProps,
  LiquidGlassSelectTriggerExposes
>;
export const liquidGlassSelectTrigger = selectTrigger;
export const selectContent: Prototype<
  LiquidGlassSelectContentProps,
  LiquidGlassSelectContentExposes
> = selectContentProto as Prototype<
  LiquidGlassSelectContentProps,
  LiquidGlassSelectContentExposes
>;
export const liquidGlassSelectContent = selectContent;
export const selectItem: Prototype<LiquidGlassSelectItemProps, LiquidGlassSelectItemExposes> =
  selectItemProto as Prototype<LiquidGlassSelectItemProps, LiquidGlassSelectItemExposes>;
export const liquidGlassSelectItem = selectItem;

const selectValue: Prototype<LiquidGlassSelectValueProps, LiquidGlassSelectValueExposes> =
  selectValueProto as Prototype<LiquidGlassSelectValueProps, LiquidGlassSelectValueExposes>;

const selectSurface: Prototype<LiquidGlassSelectSurfaceProps> =
  selectSurfaceProto as Prototype<LiquidGlassSelectSurfaceProps>;
const selectViewport: Prototype<LiquidGlassSelectViewportProps> =
  selectViewportProto as Prototype<LiquidGlassSelectViewportProps>;
const selectItemText: Prototype<LiquidGlassSelectItemTextProps> =
  selectItemTextProto as Prototype<LiquidGlassSelectItemTextProps>;
const selectGroup: Prototype<LiquidGlassSelectGroupProps, LiquidGlassSelectGroupExposes> =
  selectGroupProto as Prototype<LiquidGlassSelectGroupProps, LiquidGlassSelectGroupExposes>;
const selectLabel: Prototype<LiquidGlassSelectLabelProps, LiquidGlassSelectLabelExposes> =
  selectLabelProto as Prototype<LiquidGlassSelectLabelProps, LiquidGlassSelectLabelExposes>;
const selectSeparator: Prototype<
  LiquidGlassSelectSeparatorProps,
  LiquidGlassSelectSeparatorExposes
> = selectSeparatorProto as Prototype<
  LiquidGlassSelectSeparatorProps,
  LiquidGlassSelectSeparatorExposes
>;

export {
  selectValue,
  selectValue as liquidGlassSelectValue,
  selectSurface,
  selectSurface as liquidGlassSelectSurface,
  selectViewport,
  selectViewport as liquidGlassSelectViewport,
  selectItemText,
  selectItemText as liquidGlassSelectItemText,
  selectGroup,
  selectGroup as liquidGlassSelectGroup,
  selectLabel,
  selectLabel as liquidGlassSelectLabel,
  selectSeparator,
  selectSeparator as liquidGlassSelectSeparator,
};

export type {
  LiquidGlassSelectRootProps,
  LiquidGlassSelectRootExposes,
  LiquidGlassSelectRootAsHookContract,
  LiquidGlassSelectTriggerProps,
  LiquidGlassSelectTriggerExposes,
  LiquidGlassSelectTriggerAsHookContract,
  LiquidGlassSelectValueProps,
  LiquidGlassSelectValueExposes,
  LiquidGlassSelectValueAsHookContract,
  LiquidGlassSelectContentProps,
  LiquidGlassSelectContentExposes,
  LiquidGlassSelectContentAsHookContract,
  LiquidGlassSelectItemProps,
  LiquidGlassSelectItemExposes,
  LiquidGlassSelectItemAsHookContract,
  LiquidGlassSelectSurfaceProps,
  LiquidGlassSelectViewportProps,
  LiquidGlassSelectItemTextProps,
  LiquidGlassSelectGroupProps,
  LiquidGlassSelectGroupExposes,
  LiquidGlassSelectGroupAsHookContract,
  LiquidGlassSelectLabelProps,
  LiquidGlassSelectLabelExposes,
  LiquidGlassSelectLabelAsHookContract,
  LiquidGlassSelectSeparatorProps,
  LiquidGlassSelectSeparatorExposes,
  LiquidGlassSelectSeparatorAsHookContract,
} from './types';
