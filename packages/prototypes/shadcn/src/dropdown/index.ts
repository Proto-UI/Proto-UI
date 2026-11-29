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
import dropdownItem from './item.proto';
import dropdownRoot from './root.proto';
import dropdownTrigger from './trigger.proto';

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

export { dropdownRoot, dropdownTrigger, dropdownContent, dropdownItem };
export { default as shadcnDropdownRoot } from './root.proto';
export { default as shadcnDropdownTrigger } from './trigger.proto';
export { default as shadcnDropdownContent } from './content.proto';
export { default as shadcnDropdownItem } from './item.proto';

export { default as dropdownGroup } from './group.proto';

export { default as dropdownLabel } from './label.proto';

export { default as dropdownSeparator } from './separator.proto';

export { default as dropdownShortcut } from './shortcut.proto';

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
