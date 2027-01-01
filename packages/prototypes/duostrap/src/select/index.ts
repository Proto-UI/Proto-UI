import selectTriggerProto from './trigger.proto';
import selectItemProto from './item.proto';
import type { Prototype } from '@proto.ui/core';
import selectRootProto from './root.proto';
import selectContentProto from './content.proto';
import selectSurfaceProto from './surface.proto';
import selectViewportProto from './viewport.proto';
import selectItemTextProto from './item-text.proto';
import selectGroupProto from './group.proto';
import selectLabelProto from './label.proto';
import selectSeparatorProto from './separator.proto';
import selectValueProto from './value.proto';
import type {
  DuostrapSelectItemProps,
  DuostrapSelectItemExposes,
  DuostrapSelectTriggerProps,
  DuostrapSelectTriggerExposes,
  DuostrapSelectRootProps,
  DuostrapSelectRootExposes,
  DuostrapSelectContentProps,
  DuostrapSelectContentExposes,
  DuostrapSelectGroupExposes,
  DuostrapSelectGroupProps,
  DuostrapSelectItemTextProps,
  DuostrapSelectLabelExposes,
  DuostrapSelectLabelProps,
  DuostrapSelectSeparatorExposes,
  DuostrapSelectSeparatorProps,
  DuostrapSelectSurfaceProps,
  DuostrapSelectValueExposes,
  DuostrapSelectValueProps,
  DuostrapSelectViewportProps,
} from './types';

const selectRoot: Prototype<DuostrapSelectRootProps, DuostrapSelectRootExposes> =
  selectRootProto as Prototype<DuostrapSelectRootProps, DuostrapSelectRootExposes>;
export { selectRoot, selectRoot as duostrapSelectRoot };
const selectTrigger = selectTriggerProto as Prototype<
  DuostrapSelectTriggerProps,
  DuostrapSelectTriggerExposes
>;
export { selectTrigger, selectTrigger as duostrapSelectTrigger };
const selectContent: Prototype<DuostrapSelectContentProps, DuostrapSelectContentExposes> =
  selectContentProto as Prototype<DuostrapSelectContentProps, DuostrapSelectContentExposes>;
export { selectContent, selectContent as duostrapSelectContent };
const selectItem = selectItemProto as Prototype<DuostrapSelectItemProps, DuostrapSelectItemExposes>;
export { selectItem, selectItem as duostrapSelectItem };

const selectValue: Prototype<DuostrapSelectValueProps, DuostrapSelectValueExposes> =
  selectValueProto as Prototype<DuostrapSelectValueProps, DuostrapSelectValueExposes>;

const selectSurface: Prototype<DuostrapSelectSurfaceProps> =
  selectSurfaceProto as Prototype<DuostrapSelectSurfaceProps>;
const selectViewport: Prototype<DuostrapSelectViewportProps> =
  selectViewportProto as Prototype<DuostrapSelectViewportProps>;
const selectItemText: Prototype<DuostrapSelectItemTextProps> =
  selectItemTextProto as Prototype<DuostrapSelectItemTextProps>;
const selectGroup: Prototype<DuostrapSelectGroupProps, DuostrapSelectGroupExposes> =
  selectGroupProto as Prototype<DuostrapSelectGroupProps, DuostrapSelectGroupExposes>;
const selectLabel: Prototype<DuostrapSelectLabelProps, DuostrapSelectLabelExposes> =
  selectLabelProto as Prototype<DuostrapSelectLabelProps, DuostrapSelectLabelExposes>;
const selectSeparator: Prototype<DuostrapSelectSeparatorProps, DuostrapSelectSeparatorExposes> =
  selectSeparatorProto as Prototype<DuostrapSelectSeparatorProps, DuostrapSelectSeparatorExposes>;

export {
  selectValue,
  selectValue as duostrapSelectValue,
  selectSurface,
  selectSurface as duostrapSelectSurface,
  selectViewport,
  selectViewport as duostrapSelectViewport,
  selectItemText,
  selectItemText as duostrapSelectItemText,
  selectGroup,
  selectGroup as duostrapSelectGroup,
  selectLabel,
  selectLabel as duostrapSelectLabel,
  selectSeparator,
  selectSeparator as duostrapSelectSeparator,
};

export type {
  DuostrapSelectRootProps,
  DuostrapSelectRootExposes,
  DuostrapSelectRootAsHookContract,
  DuostrapSelectTriggerProps,
  DuostrapSelectTriggerExposes,
  DuostrapSelectTriggerAsHookContract,
  DuostrapSelectValueProps,
  DuostrapSelectValueExposes,
  DuostrapSelectValueAsHookContract,
  DuostrapSelectContentProps,
  DuostrapSelectContentExposes,
  DuostrapSelectContentAsHookContract,
  DuostrapSelectItemProps,
  DuostrapSelectItemExposes,
  DuostrapSelectItemAsHookContract,
  DuostrapSelectGroupProps,
  DuostrapSelectGroupExposes,
  DuostrapSelectGroupAsHookContract,
  DuostrapSelectLabelProps,
  DuostrapSelectLabelExposes,
  DuostrapSelectLabelAsHookContract,
  DuostrapSelectSeparatorProps,
  DuostrapSelectSeparatorExposes,
  DuostrapSelectSeparatorAsHookContract,
  DuostrapSelectSurfaceProps,
  DuostrapSelectViewportProps,
  DuostrapSelectItemTextProps,
} from './types';
