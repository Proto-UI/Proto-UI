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
import { createShadcnMenuExtensions } from '../menu-extensions';

export { default as contextMenuRoot } from './root.proto';
export { default as contextMenuTrigger } from './trigger.proto';
export { default as contextMenuContent } from './content.proto';
export { default as contextMenuItem } from './item.proto';

const extensions = createShadcnMenuExtensions({
  slug: 'context-menu',
  kind: 'context-menu',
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
  ContextMenuItemProps,
  ContextMenuItemExposes,
} from './types';
export type {
  ContextMenuCheckboxItemExposes,
  ContextMenuGroupExposes,
  ContextMenuLabelExposes,
  ContextMenuRadioGroupExposes,
  ContextMenuRadioItemExposes,
  ContextMenuSeparatorExposes,
  ContextMenuSubContentExposes,
  ContextMenuSubExposes,
  ContextMenuSubTriggerExposes,
} from '@proto.ui/prototypes-base/context-menu';
export type {
  ShadcnMenuCheckboxItemProps as ContextMenuCheckboxItemProps,
  ShadcnMenuGroupProps as ContextMenuGroupProps,
  ShadcnMenuLabelProps as ContextMenuLabelProps,
  ShadcnMenuRadioGroupProps as ContextMenuRadioGroupProps,
  ShadcnMenuRadioItemProps as ContextMenuRadioItemProps,
  ShadcnMenuSeparatorProps as ContextMenuSeparatorProps,
  ShadcnMenuSubContentProps as ContextMenuSubContentProps,
  ShadcnMenuSubProps as ContextMenuSubProps,
  ShadcnMenuSubTriggerProps as ContextMenuSubTriggerProps,
} from '../menu-extensions';
