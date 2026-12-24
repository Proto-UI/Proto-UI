import type { Prototype } from '@proto.ui/core';
import {
  asDropdownCheckboxItem,
  asDropdownRadioGroup,
  asDropdownRadioItem,
  asDropdownSub,
  asDropdownSubContent,
  asDropdownSubTrigger,
  type DropdownGroupProps,
  type DropdownSeparatorProps,
  type DropdownShortcutProps,
  type DropdownTriggerExposes,
} from '@proto.ui/prototypes-base/dropdown';
import { createLiquidGlassMenuExtensions } from '../menu-extensions';
import dropdownGroupProto from './group.proto';
import dropdownLabelProto, { type DropdownLabelProps } from './label.proto';
import dropdownSeparatorProto from './separator.proto';
import dropdownShortcutProto from './shortcut.proto';
import dropdownTriggerProto, { type DropdownTriggerProps } from './trigger.proto';

const dropdownGroup: Prototype<DropdownGroupProps> =
  dropdownGroupProto as Prototype<DropdownGroupProps>;
const dropdownLabel: Prototype<DropdownLabelProps> =
  dropdownLabelProto as Prototype<DropdownLabelProps>;
const dropdownSeparator: Prototype<DropdownSeparatorProps> =
  dropdownSeparatorProto as Prototype<DropdownSeparatorProps>;
const dropdownShortcut: Prototype<DropdownShortcutProps> =
  dropdownShortcutProto as Prototype<DropdownShortcutProps>;

export { dropdownGroup, dropdownLabel, dropdownSeparator, dropdownShortcut };
export type { DropdownLabelProps } from './label.proto';

export { default as dropdownRoot } from './root.proto';

export const dropdownTrigger: Prototype<DropdownTriggerProps, DropdownTriggerExposes> =
  dropdownTriggerProto as Prototype<DropdownTriggerProps, DropdownTriggerExposes>;
export type { DropdownTriggerProps } from './trigger.proto';
export type { DropdownTriggerExposes } from '@proto.ui/prototypes-base/dropdown';

export { default as dropdownContent } from './content.proto';
export type { DropdownContentProps } from './content.proto';

export { default as dropdownItem } from './item.proto';
export type { DropdownItemProps } from './item.proto';

const extensions = createLiquidGlassMenuExtensions({
  slug: 'dropdown',
  hooks: {
    checkboxItem: asDropdownCheckboxItem,
    radioGroup: asDropdownRadioGroup,
    radioItem: asDropdownRadioItem,
    sub: asDropdownSub,
    subTrigger: asDropdownSubTrigger,
    subContent: asDropdownSubContent,
  },
});

export const dropdownCheckboxItem = extensions.checkboxItem;
export const dropdownRadioGroup = extensions.radioGroup;
export const dropdownRadioItem = extensions.radioItem;
export const dropdownSub = extensions.sub;
export const dropdownSubTrigger = extensions.subTrigger;
export const dropdownSubContent = extensions.subContent;
export type {
  DropdownCheckboxItemExposes,
  DropdownRadioGroupExposes,
  DropdownRadioGroupProps,
  DropdownRadioItemExposes,
  DropdownSubContentExposes,
  DropdownSubExposes,
  DropdownSubProps,
  DropdownSubTriggerExposes,
} from '@proto.ui/prototypes-base/dropdown';
export type {
  LiquidGlassMenuCheckboxItemProps as DropdownCheckboxItemProps,
  LiquidGlassMenuRadioItemProps as DropdownRadioItemProps,
  LiquidGlassMenuSubTriggerProps as DropdownSubTriggerProps,
  LiquidGlassMenuSubContentProps as DropdownSubContentProps,
} from '../menu-extensions';
