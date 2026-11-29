import {
  asDropdownCheckboxItem,
  asDropdownRadioGroup,
  asDropdownRadioItem,
  asDropdownSub,
  asDropdownSubContent,
  asDropdownSubTrigger,
} from '@proto.ui/prototypes-base/dropdown';
import { createBrutalistMenuExtensions } from '../menu-extensions';
import dropdownContent from './content.proto';
import dropdownItem from './item.proto';
import dropdownRoot from './root.proto';
import dropdownTrigger from './trigger.proto';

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

export { dropdownRoot, dropdownTrigger, dropdownContent, dropdownItem };
export { default as brutalistDropdownRoot } from './root.proto';
export { default as brutalistDropdownTrigger } from './trigger.proto';
export { default as brutalistDropdownContent } from './content.proto';
export { default as brutalistDropdownItem } from './item.proto';

export { default as dropdownGroup } from './group.proto';

export { default as dropdownLabel } from './label.proto';

export { default as dropdownSeparator } from './separator.proto';

export { default as dropdownShortcut } from './shortcut.proto';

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
