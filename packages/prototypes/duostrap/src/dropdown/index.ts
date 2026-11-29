import {
  asDropdownCheckboxItem,
  asDropdownRadioGroup,
  asDropdownRadioItem,
  asDropdownSub,
  asDropdownSubContent,
  asDropdownSubTrigger,
} from '@proto.ui/prototypes-base/dropdown';
import { createDuostrapMenuExtensions } from '../menu-extensions';

export { default as dropdownGroup } from './group.proto';

export { default as dropdownLabel } from './label.proto';
export type { DuostrapDropdownLabelProps } from './label.proto';

export { default as dropdownSeparator } from './separator.proto';

export { default as dropdownShortcut } from './shortcut.proto';

export { default as dropdownRoot } from './root.proto';

export { default as dropdownTrigger } from './trigger.proto';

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
