import type { Prototype } from '@proto.ui/core';
import selectSurfaceProto from './surface.proto';
import selectViewportProto from './viewport.proto';
import selectItemTextProto from './item-text.proto';
import selectGroupProto from './group.proto';
import selectLabelProto from './label.proto';
import selectSeparatorProto from './separator.proto';
import selectValueProto from './value.proto';
import type {
  ShadcnSelectGroupExposes,
  ShadcnSelectGroupProps,
  ShadcnSelectItemTextProps,
  ShadcnSelectLabelExposes,
  ShadcnSelectLabelProps,
  ShadcnSelectSeparatorExposes,
  ShadcnSelectSeparatorProps,
  ShadcnSelectValueExposes,
  ShadcnSelectValueProps,
  ShadcnSelectSurfaceProps,
  ShadcnSelectViewportProps,
} from './types';

export { default as selectRoot } from './root.proto';
export { default as selectTrigger } from './trigger.proto';
export { default as selectContent } from './content.proto';
export { webRetainedSelectContent } from './content.proto';
export { default as selectItem } from './item.proto';
export { default as shadcnSelectRoot } from './root.proto';
export { default as shadcnSelectTrigger } from './trigger.proto';
export { default as shadcnSelectContent } from './content.proto';
export { default as shadcnSelectItem } from './item.proto';

const selectValue: Prototype<ShadcnSelectValueProps, ShadcnSelectValueExposes> =
  selectValueProto as Prototype<ShadcnSelectValueProps, ShadcnSelectValueExposes>;

export { selectValue, selectValue as shadcnSelectValue };

export type {
  ShadcnSelectRootProps,
  ShadcnSelectRootExposes,
  ShadcnSelectRootAsHookContract,
  ShadcnSelectTriggerProps,
  ShadcnSelectTriggerExposes,
  ShadcnSelectTriggerAsHookContract,
  ShadcnSelectValueProps,
  ShadcnSelectValueExposes,
  ShadcnSelectValueAsHookContract,
  ShadcnSelectContentProps,
  ShadcnSelectContentExposes,
  ShadcnSelectContentAsHookContract,
  ShadcnSelectItemProps,
  ShadcnSelectItemExposes,
  ShadcnSelectItemAsHookContract,
} from './types';

const selectSurface: Prototype<ShadcnSelectSurfaceProps> =
  selectSurfaceProto as Prototype<ShadcnSelectSurfaceProps>;
export { selectSurface, selectSurface as shadcnSelectSurface };

const selectViewport: Prototype<ShadcnSelectViewportProps> =
  selectViewportProto as Prototype<ShadcnSelectViewportProps>;
const selectItemText: Prototype<ShadcnSelectItemTextProps> =
  selectItemTextProto as Prototype<ShadcnSelectItemTextProps>;
const selectGroup: Prototype<ShadcnSelectGroupProps, ShadcnSelectGroupExposes> =
  selectGroupProto as Prototype<ShadcnSelectGroupProps, ShadcnSelectGroupExposes>;
const selectLabel: Prototype<ShadcnSelectLabelProps, ShadcnSelectLabelExposes> =
  selectLabelProto as Prototype<ShadcnSelectLabelProps, ShadcnSelectLabelExposes>;
const selectSeparator: Prototype<ShadcnSelectSeparatorProps, ShadcnSelectSeparatorExposes> =
  selectSeparatorProto as Prototype<ShadcnSelectSeparatorProps, ShadcnSelectSeparatorExposes>;

export {
  selectViewport,
  selectViewport as shadcnSelectViewport,
  selectItemText,
  selectItemText as shadcnSelectItemText,
  selectGroup,
  selectGroup as shadcnSelectGroup,
  selectLabel,
  selectLabel as shadcnSelectLabel,
  selectSeparator,
  selectSeparator as shadcnSelectSeparator,
};

export type {
  ShadcnSelectGroupProps,
  ShadcnSelectGroupExposes,
  ShadcnSelectGroupAsHookContract,
} from './types';

export type {
  ShadcnSelectLabelProps,
  ShadcnSelectLabelExposes,
  ShadcnSelectLabelAsHookContract,
} from './types';

export type {
  ShadcnSelectSeparatorProps,
  ShadcnSelectSeparatorExposes,
  ShadcnSelectSeparatorAsHookContract,
} from './types';

export type {
  ShadcnSelectSurfaceProps,
  ShadcnSelectViewportProps,
  ShadcnSelectItemTextProps,
} from './types';
