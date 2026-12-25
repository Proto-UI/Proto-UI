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
  type DropdownTriggerProps,
} from '@proto.ui/prototypes-base/dropdown';
import { createDuostrapMenuExtensions } from '../menu-extensions';
import dropdownGroupProto from './group.proto';
import dropdownTriggerProto from './trigger.proto';
import dropdownLabelProto, { type DuostrapDropdownLabelProps } from './label.proto';
import dropdownSeparatorProto from './separator.proto';
import dropdownShortcutProto from './shortcut.proto';

const dropdownGroup: Prototype<DropdownGroupProps> =
  dropdownGroupProto as Prototype<DropdownGroupProps>;
const dropdownLabel: Prototype<DuostrapDropdownLabelProps> =
  dropdownLabelProto as Prototype<DuostrapDropdownLabelProps>;
const dropdownSeparator: Prototype<DropdownSeparatorProps> =
  dropdownSeparatorProto as Prototype<DropdownSeparatorProps>;
const dropdownShortcut: Prototype<DropdownShortcutProps> =
  dropdownShortcutProto as Prototype<DropdownShortcutProps>;

export { dropdownGroup, dropdownLabel, dropdownSeparator, dropdownShortcut };
export type { DuostrapDropdownLabelProps } from './label.proto';

export { default as dropdownRoot } from './root.proto';

const dropdownTrigger: Prototype<DropdownTriggerProps, DropdownTriggerExposes> =
  dropdownTriggerProto as unknown as Prototype<DropdownTriggerProps, DropdownTriggerExposes>;

export { dropdownTrigger };

export { default as dropdownContent } from './content.proto';

export { default as dropdownItem } from './item.proto';
export type { DuostrapDropdownItemProps } from './item.proto';

const extensions = createDuostrapMenuExtensions({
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
  DropdownSubContentProps,
  DropdownSubExposes,
  DropdownSubProps,
  DropdownSubTriggerExposes,
} from '@proto.ui/prototypes-base/dropdown';
export type {
  DuostrapMenuCheckboxItemProps as DuostrapDropdownCheckboxItemProps,
  DuostrapMenuRadioItemProps as DuostrapDropdownRadioItemProps,
  DuostrapMenuSubTriggerProps as DuostrapDropdownSubTriggerProps,
} from '../menu-extensions';
