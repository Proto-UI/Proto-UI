import type { Prototype } from '@proto.ui/core';
import selectSurfaceProto from './surface.proto';
import selectViewportProto from './viewport.proto';
import selectItemTextProto from './item-text.proto';
import selectGroupProto from './group.proto';
import selectLabelProto from './label.proto';
import selectSeparatorProto from './separator.proto';
import selectValueProto from './value.proto';
import type {
  LiquidGlassSelectGroupExposes,
  LiquidGlassSelectGroupProps,
  LiquidGlassSelectItemTextProps,
  LiquidGlassSelectLabelExposes,
  LiquidGlassSelectLabelProps,
  LiquidGlassSelectSeparatorExposes,
  LiquidGlassSelectSeparatorProps,
  LiquidGlassSelectSurfaceProps,
  LiquidGlassSelectValueExposes,
  LiquidGlassSelectValueProps,
  LiquidGlassSelectViewportProps,
} from './types';

export { default as selectRoot, default as liquidGlassSelectRoot } from './root.proto';
export { default as selectTrigger, default as liquidGlassSelectTrigger } from './trigger.proto';
export { default as selectContent, default as liquidGlassSelectContent } from './content.proto';
export { default as selectItem, default as liquidGlassSelectItem } from './item.proto';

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
