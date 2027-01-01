import { asContextMenuItem as asContextMenuItem04 } from './item.proto';
import type {
  ContextMenuItemProps,
  ContextMenuItemExposes,
  ContextMenuItemAsHookContract,
} from './types';
import { asContextMenuTrigger as asContextMenuTrigger04 } from './trigger.proto';
import type {
  ContextMenuTriggerProps,
  ContextMenuTriggerExposes,
  ContextMenuTriggerAsHookContract,
} from './types';
import type { AsHookCaller } from '@proto.ui/core';
import contextMenuRoot from './root.proto';

export type {
  ContextMenuContentAsHookContract,
  ContextMenuContentExposes,
  ContextMenuContentProps,
  ContextMenuContentStateHandles,
  ContextMenuItemAsHookContract,
  ContextMenuItemExposes,
  ContextMenuItemProps,
  ContextMenuRootAsHookContract,
  ContextMenuRootExposes,
  ContextMenuRootProps,
  ContextMenuRootStateHandles,
  ContextMenuTriggerAsHookContract,
  ContextMenuTriggerExposes,
  ContextMenuTriggerProps,
} from './types';
export type {
  MenuCheckboxItemAsHookContract as ContextMenuCheckboxItemAsHookContract,
  MenuCheckboxItemExposes as ContextMenuCheckboxItemExposes,
  MenuCheckboxItemProps as ContextMenuCheckboxItemProps,
  MenuGroupAsHookContract as ContextMenuGroupAsHookContract,
  MenuGroupExposes as ContextMenuGroupExposes,
  MenuGroupProps as ContextMenuGroupProps,
  MenuLabelAsHookContract as ContextMenuLabelAsHookContract,
  MenuLabelExposes as ContextMenuLabelExposes,
  MenuLabelProps as ContextMenuLabelProps,
  MenuRadioGroupAsHookContract as ContextMenuRadioGroupAsHookContract,
  MenuRadioGroupExposes as ContextMenuRadioGroupExposes,
  MenuRadioGroupProps as ContextMenuRadioGroupProps,
  MenuRadioItemAsHookContract as ContextMenuRadioItemAsHookContract,
  MenuRadioItemExposes as ContextMenuRadioItemExposes,
  MenuRadioItemProps as ContextMenuRadioItemProps,
  MenuSeparatorAsHookContract as ContextMenuSeparatorAsHookContract,
  MenuSeparatorExposes as ContextMenuSeparatorExposes,
  MenuSeparatorProps as ContextMenuSeparatorProps,
  MenuSubAsHookContract as ContextMenuSubAsHookContract,
  MenuSubContentAsHookContract as ContextMenuSubContentAsHookContract,
  MenuSubContentExposes as ContextMenuSubContentExposes,
  MenuSubContentProps as ContextMenuSubContentProps,
  MenuSubExposes as ContextMenuSubExposes,
  MenuSubOpenRequest as ContextMenuSubOpenRequest,
  MenuSubProps as ContextMenuSubProps,
  MenuSubTriggerAsHookContract as ContextMenuSubTriggerAsHookContract,
  MenuSubTriggerExposes as ContextMenuSubTriggerExposes,
  MenuSubTriggerProps as ContextMenuSubTriggerProps,
} from '../menu-primitives/extensions-types';

export { asContextMenuRoot, default as contextMenuRoot } from './root.proto';
export { default as contextMenuTrigger } from './trigger.proto';
export const asContextMenuTrigger = asContextMenuTrigger04 as unknown as AsHookCaller<
  ContextMenuTriggerProps,
  ContextMenuTriggerExposes,
  ContextMenuTriggerAsHookContract
>;
export { asContextMenuContent, default as contextMenuContent } from './content.proto';
export { default as contextMenuItem } from './item.proto';
export const asContextMenuItem = asContextMenuItem04 as unknown as AsHookCaller<
  ContextMenuItemProps,
  ContextMenuItemExposes,
  ContextMenuItemAsHookContract
>;
export { asContextMenuGroup, default as contextMenuGroup } from './group.proto';
export { asContextMenuLabel, default as contextMenuLabel } from './label.proto';
export { asContextMenuSeparator, default as contextMenuSeparator } from './separator.proto';
export {
  asContextMenuCheckboxItem,
  default as contextMenuCheckboxItem,
} from './checkbox-item.proto';
export { asContextMenuRadioGroup, default as contextMenuRadioGroup } from './radio-group.proto';
export { asContextMenuRadioItem, default as contextMenuRadioItem } from './radio-item.proto';
export { asContextMenuSub, default as contextMenuSub } from './sub.proto';
export { asContextMenuSubTrigger, default as contextMenuSubTrigger } from './sub-trigger.proto';
export { asContextMenuSubContent, default as contextMenuSubContent } from './sub-content.proto';
export {
  CONTEXT_MENU_GROUP_FAMILY,
  CONTEXT_MENU_RADIO_GROUP_FAMILY,
  CONTEXT_MENU_SUB_FAMILY,
} from './authoring';

export default contextMenuRoot;
