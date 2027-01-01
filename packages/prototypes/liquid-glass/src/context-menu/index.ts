import {
  asContextMenuCheckboxItem,
  asContextMenuGroup,
  asContextMenuLabel,
  asContextMenuRadioGroup,
  asContextMenuRadioItem,
  asContextMenuSeparator,
  asContextMenuSub,
  asContextMenuSubContent,
  asContextMenuSubTrigger,
} from '@proto.ui/prototypes-base/context-menu';
import { createLiquidGlassMenuExtensions } from '../menu-extensions';

export { default as contextMenuRoot } from './root.proto';
export { default as contextMenuTrigger } from './trigger.proto';
export { default as contextMenuContent, type ContextMenuContentProps } from './content.proto';
export { default as contextMenuItem, type ContextMenuItemProps } from './item.proto';
export { default as contextMenuShortcut } from './shortcut.proto';

const extensions = createLiquidGlassMenuExtensions({
  slug: 'context-menu',
  hooks: {
    group: asContextMenuGroup,
    label: asContextMenuLabel,
    separator: asContextMenuSeparator,
    checkboxItem: asContextMenuCheckboxItem,
    radioGroup: asContextMenuRadioGroup,
    radioItem: asContextMenuRadioItem,
    sub: asContextMenuSub,
    subTrigger: asContextMenuSubTrigger,
    subContent: asContextMenuSubContent,
  },
});

export const contextMenuGroup = extensions.group!;
export const contextMenuLabel = extensions.label!;
export const contextMenuSeparator = extensions.separator!;
export const contextMenuCheckboxItem = extensions.checkboxItem;
export const contextMenuRadioGroup = extensions.radioGroup;
export const contextMenuRadioItem = extensions.radioItem;
export const contextMenuSub = extensions.sub;
export const contextMenuSubTrigger = extensions.subTrigger;
export const contextMenuSubContent = extensions.subContent;

export { default } from './root.proto';
export type {
  ContextMenuRootProps,
  ContextMenuRootExposes,
  ContextMenuTriggerProps,
  ContextMenuTriggerExposes,
  ContextMenuContentExposes,
  ContextMenuItemExposes,
  ContextMenuGroupProps,
  ContextMenuGroupExposes,
  ContextMenuLabelExposes,
  ContextMenuSeparatorProps,
  ContextMenuSeparatorExposes,
  ContextMenuCheckboxItemExposes,
  ContextMenuRadioGroupProps,
  ContextMenuRadioGroupExposes,
  ContextMenuRadioItemExposes,
  ContextMenuSubProps,
  ContextMenuSubExposes,
  ContextMenuSubTriggerExposes,
  ContextMenuSubContentExposes,
} from '@proto.ui/prototypes-base/context-menu';
export type {
  LiquidGlassMenuLabelProps as ContextMenuLabelProps,
  LiquidGlassMenuCheckboxItemProps as ContextMenuCheckboxItemProps,
  LiquidGlassMenuRadioItemProps as ContextMenuRadioItemProps,
  LiquidGlassMenuSubTriggerProps as ContextMenuSubTriggerProps,
  LiquidGlassMenuSubContentProps as ContextMenuSubContentProps,
} from '../menu-extensions';
