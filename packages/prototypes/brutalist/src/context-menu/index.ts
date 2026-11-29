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
import { createBrutalistMenuExtensions } from '../menu-extensions';

export { default as contextMenuRoot } from './root.proto';
export { default as contextMenuTrigger } from './trigger.proto';
export { default as contextMenuContent } from './content.proto';
export { default as contextMenuItem, type ContextMenuItemProps } from './item.proto';

const extensions = createBrutalistMenuExtensions({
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
  ContextMenuContentProps,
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
  ContextMenuSubContentProps,
  ContextMenuSubContentExposes,
} from '@proto.ui/prototypes-base/context-menu';
export type {
  BrutalistMenuLabelProps as ContextMenuLabelProps,
  BrutalistMenuCheckboxItemProps as ContextMenuCheckboxItemProps,
  BrutalistMenuRadioItemProps as ContextMenuRadioItemProps,
  BrutalistMenuSubTriggerProps as ContextMenuSubTriggerProps,
} from '../menu-extensions';
