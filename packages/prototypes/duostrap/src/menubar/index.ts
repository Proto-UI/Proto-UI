import type { Prototype } from '@proto.ui/core';
import {
  type MenubarRootProps,
  type MenubarRootExposes,
  type MenubarTriggerProps,
  type MenubarTriggerExposes,
  type MenubarContentProps,
  type MenubarContentExposes,
  type MenubarItemExposes,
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
import { createDuostrapMenuExtensions } from '../menu-extensions';
import menubarRootProto from './root.proto';
import menubarTriggerProto from './trigger.proto';
import menubarContentProto from './content.proto';
import menubarItemProto, { type MenubarItemProps } from './item.proto';

export const menubarRoot = menubarRootProto as Prototype<MenubarRootProps, MenubarRootExposes>;
export const menubarTrigger = menubarTriggerProto as unknown as Prototype<
  MenubarTriggerProps,
  MenubarTriggerExposes
>;
export const menubarContent = menubarContentProto as unknown as Prototype<
  MenubarContentProps,
  MenubarContentExposes
>;
export const menubarItem = menubarItemProto as Prototype<MenubarItemProps, MenubarItemExposes>;

const extensions = createDuostrapMenuExtensions({
  slug: 'menubar',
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

export default menubarRoot;
export type { MenubarItemProps } from './item.proto';
export type {
  MenubarRootProps,
  MenubarRootExposes,
  MenubarTriggerProps,
  MenubarTriggerExposes,
  MenubarContentProps,
  MenubarContentExposes,
  MenubarItemExposes,
  MenubarGroupProps,
  MenubarGroupExposes,
  MenubarLabelExposes,
  MenubarSeparatorProps,
  MenubarSeparatorExposes,
  MenubarCheckboxItemExposes,
  MenubarRadioGroupProps,
  MenubarRadioGroupExposes,
  MenubarRadioItemExposes,
  MenubarSubProps,
  MenubarSubExposes,
  MenubarSubTriggerExposes,
  MenubarSubContentProps,
  MenubarSubContentExposes,
} from '@proto.ui/prototypes-base/menubar';
export type {
  DuostrapMenuLabelProps as MenubarLabelProps,
  DuostrapMenuCheckboxItemProps as MenubarCheckboxItemProps,
  DuostrapMenuRadioItemProps as MenubarRadioItemProps,
  DuostrapMenuSubTriggerProps as MenubarSubTriggerProps,
} from '../menu-extensions';
