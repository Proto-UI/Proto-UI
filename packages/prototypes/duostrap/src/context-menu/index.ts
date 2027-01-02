import type { Prototype } from '@proto.ui/core';
import {
  type ContextMenuRootProps,
  type ContextMenuRootExposes,
  type ContextMenuTriggerProps,
  type ContextMenuTriggerExposes,
  type ContextMenuContentProps,
  type ContextMenuContentExposes,
  type ContextMenuItemExposes,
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
import { createDuostrapMenuExtensions } from '../menu-extensions';
import contextMenuRootProto from './root.proto';
import contextMenuTriggerProto from './trigger.proto';
import contextMenuContentProto from './content.proto';
import contextMenuItemProto, { type ContextMenuItemProps } from './item.proto';

export const contextMenuRoot = contextMenuRootProto as Prototype<
  ContextMenuRootProps,
  ContextMenuRootExposes
>;
export const contextMenuTrigger = contextMenuTriggerProto as Prototype<
  ContextMenuTriggerProps,
  ContextMenuTriggerExposes
>;
export const contextMenuContent = contextMenuContentProto as Prototype<
  ContextMenuContentProps,
  ContextMenuContentExposes
>;
export const contextMenuItem = contextMenuItemProto as Prototype<
  ContextMenuItemProps,
  ContextMenuItemExposes
>;
export type { ContextMenuItemProps } from './item.proto';

const extensions = createDuostrapMenuExtensions({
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

export default contextMenuRoot;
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
  DuostrapMenuLabelProps as ContextMenuLabelProps,
  DuostrapMenuCheckboxItemProps as ContextMenuCheckboxItemProps,
  DuostrapMenuRadioItemProps as ContextMenuRadioItemProps,
  DuostrapMenuSubTriggerProps as ContextMenuSubTriggerProps,
} from '../menu-extensions';
