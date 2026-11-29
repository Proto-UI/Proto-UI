import {
  asMenubarCheckboxItem,
  asMenubarGroup,
  asMenubarLabel,
  asMenubarRadioGroup,
  asMenubarRadioItem,
  asMenubarSeparator,
  asMenubarSub,
  asMenubarSubContent,
  asMenubarSubTrigger,
} from '@proto.ui/prototypes-base/menubar';
import { createShadcnMenuExtensions } from '../menu-extensions';

export { default as menubarRoot } from './root.proto';
export { default as menubarTrigger } from './trigger.proto';
export { default as menubarContent } from './content.proto';
export { default as menubarItem } from './item.proto';

const extensions = createShadcnMenuExtensions({
  slug: 'menubar',
  kind: 'menubar',
  hooks: {
    group: asMenubarGroup,
    label: asMenubarLabel,
    separator: asMenubarSeparator,
    checkboxItem: asMenubarCheckboxItem,
    radioGroup: asMenubarRadioGroup,
    radioItem: asMenubarRadioItem,
    sub: asMenubarSub,
    subTrigger: asMenubarSubTrigger,
    subContent: asMenubarSubContent,
  },
});

export const menubarGroup = extensions.group!;
export const menubarLabel = extensions.label!;
export const menubarSeparator = extensions.separator!;
export const menubarCheckboxItem = extensions.checkboxItem;
export const menubarRadioGroup = extensions.radioGroup;
export const menubarRadioItem = extensions.radioItem;
export const menubarSub = extensions.sub;
export const menubarSubTrigger = extensions.subTrigger;
export const menubarSubContent = extensions.subContent;

export { default } from './root.proto';
export type {
  MenubarRootProps,
  MenubarRootExposes,
  MenubarTriggerProps,
  MenubarTriggerExposes,
  MenubarContentProps,
  MenubarContentExposes,
  MenubarItemProps,
  MenubarItemExposes,
} from './types';
export type {
  MenubarCheckboxItemExposes,
  MenubarGroupExposes,
  MenubarLabelExposes,
  MenubarRadioGroupExposes,
  MenubarRadioItemExposes,
  MenubarSeparatorExposes,
  MenubarSubContentExposes,
  MenubarSubExposes,
  MenubarSubTriggerExposes,
} from '@proto.ui/prototypes-base/menubar';
export type {
  ShadcnMenuCheckboxItemProps as MenubarCheckboxItemProps,
  ShadcnMenuGroupProps as MenubarGroupProps,
  ShadcnMenuLabelProps as MenubarLabelProps,
  ShadcnMenuRadioGroupProps as MenubarRadioGroupProps,
  ShadcnMenuRadioItemProps as MenubarRadioItemProps,
  ShadcnMenuSeparatorProps as MenubarSeparatorProps,
  ShadcnMenuSubContentProps as MenubarSubContentProps,
  ShadcnMenuSubProps as MenubarSubProps,
  ShadcnMenuSubTriggerProps as MenubarSubTriggerProps,
} from '../menu-extensions';
