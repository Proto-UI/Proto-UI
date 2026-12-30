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
} from '@proto.ui/prototypes-base/dropdown';
import { createBrutalistMenuExtensions } from '../menu-extensions';
import dropdownContent from './content.proto';
import dropdownGroupProto from './group.proto';
import dropdownItem from './item.proto';
import dropdownLabelProto from './label.proto';
import dropdownRootProto from './root.proto';
import dropdownSeparatorProto from './separator.proto';
import dropdownShortcutProto from './shortcut.proto';
import dropdownTriggerProto from './trigger.proto';
import type {
  BrutalistDropdownRootProps,
  BrutalistDropdownRootExposes,
  BrutalistDropdownLabelProps,
  BrutalistDropdownTriggerExposes,
  BrutalistDropdownTriggerProps,
} from './types';

export type {
  BrutalistDropdownRootProps,
  BrutalistDropdownRootExposes,
  BrutalistDropdownRootAsHookContract,
  BrutalistDropdownTriggerProps,
  BrutalistDropdownTriggerExposes,
  BrutalistDropdownTriggerAsHookContract,
  BrutalistDropdownContentProps,
  BrutalistDropdownContentExposes,
  BrutalistDropdownContentAsHookContract,
  BrutalistDropdownItemProps,
  BrutalistDropdownItemExposes,
  BrutalistDropdownItemAsHookContract,
  BrutalistDropdownLabelProps,
} from './types';
export type {
  DropdownCheckboxItemExposes as BrutalistDropdownCheckboxItemExposes,
  DropdownRadioGroupExposes as BrutalistDropdownRadioGroupExposes,
  DropdownRadioGroupProps as BrutalistDropdownRadioGroupProps,
  DropdownRadioItemExposes as BrutalistDropdownRadioItemExposes,
  DropdownSubContentExposes as BrutalistDropdownSubContentExposes,
  DropdownSubContentProps as BrutalistDropdownSubContentProps,
  DropdownSubExposes as BrutalistDropdownSubExposes,
  DropdownSubProps as BrutalistDropdownSubProps,
  DropdownSubTriggerExposes as BrutalistDropdownSubTriggerExposes,
} from '@proto.ui/prototypes-base/dropdown';
export type {
  BrutalistMenuCheckboxItemProps as BrutalistDropdownCheckboxItemProps,
  BrutalistMenuRadioItemProps as BrutalistDropdownRadioItemProps,
  BrutalistMenuSubTriggerProps as BrutalistDropdownSubTriggerProps,
} from '../menu-extensions';

const dropdownRoot: Prototype<BrutalistDropdownRootProps, BrutalistDropdownRootExposes> =
  dropdownRootProto as Prototype<BrutalistDropdownRootProps, BrutalistDropdownRootExposes>;
const dropdownTrigger: Prototype<BrutalistDropdownTriggerProps, BrutalistDropdownTriggerExposes> =
  dropdownTriggerProto as unknown as Prototype<
    BrutalistDropdownTriggerProps,
    BrutalistDropdownTriggerExposes
  >;

export { dropdownRoot, dropdownTrigger, dropdownContent, dropdownItem };
export { dropdownRoot as brutalistDropdownRoot };
export { dropdownTrigger as brutalistDropdownTrigger };
export { default as brutalistDropdownContent } from './content.proto';
export { default as brutalistDropdownItem } from './item.proto';

const dropdownGroup: Prototype<DropdownGroupProps> =
  dropdownGroupProto as Prototype<DropdownGroupProps>;
const dropdownLabel: Prototype<BrutalistDropdownLabelProps> =
  dropdownLabelProto as Prototype<BrutalistDropdownLabelProps>;
const dropdownSeparator: Prototype<DropdownSeparatorProps> =
  dropdownSeparatorProto as Prototype<DropdownSeparatorProps>;
const dropdownShortcut: Prototype<DropdownShortcutProps> =
  dropdownShortcutProto as Prototype<DropdownShortcutProps>;

export { dropdownGroup, dropdownLabel, dropdownSeparator, dropdownShortcut };

const extensions = createBrutalistMenuExtensions({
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
