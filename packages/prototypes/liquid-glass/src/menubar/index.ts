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
import { createLiquidGlassMenuExtensions } from '../menu-extensions';

export { default as menubarRoot } from './root.proto';
export { default as menubarTrigger } from './trigger.proto';
export { default as menubarContent } from './content.proto';
export { default as menubarItem } from './item.proto';
export { default as menubarShortcut } from './shortcut.proto';

const extensions = createLiquidGlassMenuExtensions({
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

export { default } from './root.proto';
export type { MenubarContentProps } from './content.proto';
export type { MenubarItemProps } from './item.proto';
export type {
  MenubarRootProps,
  MenubarRootExposes,
  MenubarTriggerProps,
  MenubarTriggerExposes,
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
  MenubarSubContentExposes,
} from '@proto.ui/prototypes-base/menubar';
export type {
  LiquidGlassMenuLabelProps as MenubarLabelProps,
  LiquidGlassMenuCheckboxItemProps as MenubarCheckboxItemProps,
  LiquidGlassMenuRadioItemProps as MenubarRadioItemProps,
  LiquidGlassMenuSubTriggerProps as MenubarSubTriggerProps,
  LiquidGlassMenuSubContentProps as MenubarSubContentProps,
} from '../menu-extensions';
