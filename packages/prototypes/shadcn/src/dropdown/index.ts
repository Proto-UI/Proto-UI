import type { Prototype } from '@proto.ui/core';
import {
  asDropdownCheckboxItem,
  asDropdownRadioGroup,
  asDropdownRadioItem,
  asDropdownSub,
  asDropdownSubContent,
  asDropdownSubTrigger,
} from '@proto.ui/prototypes-base/dropdown';
import { createShadcnMenuExtensions } from '../menu-extensions';
import dropdownContent from './content.proto';
import dropdownGroupProto from './group.proto';
import dropdownItem from './item.proto';
import dropdownLabelProto from './label.proto';
import dropdownRoot from './root.proto';
import dropdownSeparatorProto from './separator.proto';
import dropdownShortcutProto from './shortcut.proto';
import dropdownTriggerProto from './trigger.proto';
import type {
  ShadcnDropdownTriggerExposes,
  ShadcnDropdownTriggerProps,
  ShadcnDropdownGroupProps,
  ShadcnDropdownLabelProps,
  ShadcnDropdownSeparatorProps,
  ShadcnDropdownShortcutProps,
} from './types';

export type {
  ShadcnDropdownRootProps,
  ShadcnDropdownRootExposes,
  ShadcnDropdownRootAsHookContract,
  ShadcnDropdownTriggerProps,
  ShadcnDropdownTriggerExposes,
  ShadcnDropdownTriggerAsHookContract,
  ShadcnDropdownContentProps,
  ShadcnDropdownContentExposes,
  ShadcnDropdownContentAsHookContract,
  ShadcnDropdownItemProps,
  ShadcnDropdownItemExposes,
  ShadcnDropdownItemAsHookContract,
  ShadcnDropdownLabelProps,
  ShadcnDropdownGroupProps,
  ShadcnDropdownSeparatorProps,
  ShadcnDropdownShortcutProps,
} from './types';
export type {
  DropdownCheckboxItemExposes as ShadcnDropdownCheckboxItemExposes,
  DropdownRadioGroupExposes as ShadcnDropdownRadioGroupExposes,
  DropdownRadioItemExposes as ShadcnDropdownRadioItemExposes,
  DropdownSubContentExposes as ShadcnDropdownSubContentExposes,
  DropdownSubExposes as ShadcnDropdownSubExposes,
  DropdownSubTriggerExposes as ShadcnDropdownSubTriggerExposes,
} from '@proto.ui/prototypes-base/dropdown';
export type {
  ShadcnMenuCheckboxItemProps as ShadcnDropdownCheckboxItemProps,
  ShadcnMenuRadioGroupProps as ShadcnDropdownRadioGroupProps,
  ShadcnMenuRadioItemProps as ShadcnDropdownRadioItemProps,
  ShadcnMenuSubContentProps as ShadcnDropdownSubContentProps,
  ShadcnMenuSubProps as ShadcnDropdownSubProps,
  ShadcnMenuSubTriggerProps as ShadcnDropdownSubTriggerProps,
} from '../menu-extensions';

const dropdownTrigger: Prototype<ShadcnDropdownTriggerProps, ShadcnDropdownTriggerExposes> =
  dropdownTriggerProto as unknown as Prototype<
    ShadcnDropdownTriggerProps,
    ShadcnDropdownTriggerExposes
  >;

export { dropdownRoot, dropdownTrigger, dropdownContent, dropdownItem };
export { default as shadcnDropdownRoot } from './root.proto';
export { dropdownTrigger as shadcnDropdownTrigger };
export { default as shadcnDropdownContent } from './content.proto';
export { default as shadcnDropdownItem } from './item.proto';

const dropdownGroup: Prototype<ShadcnDropdownGroupProps> =
  dropdownGroupProto as Prototype<ShadcnDropdownGroupProps>;
const dropdownLabel: Prototype<ShadcnDropdownLabelProps> =
  dropdownLabelProto as Prototype<ShadcnDropdownLabelProps>;
const dropdownSeparator: Prototype<ShadcnDropdownSeparatorProps> =
  dropdownSeparatorProto as Prototype<ShadcnDropdownSeparatorProps>;
const dropdownShortcut: Prototype<ShadcnDropdownShortcutProps> =
  dropdownShortcutProto as Prototype<ShadcnDropdownShortcutProps>;

export { dropdownGroup, dropdownLabel, dropdownSeparator, dropdownShortcut };

const extensions = createShadcnMenuExtensions({
  slug: 'dropdown',
  kind: 'dropdown',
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
