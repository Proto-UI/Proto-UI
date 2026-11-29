import contextMenuRoot from './root.proto';
import { CONTEXT_MENU_EXTENSIONS } from './shared';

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
} from '../menu-primitives/extensions';

export { asContextMenuRoot, default as contextMenuRoot } from './root.proto';
export { asContextMenuTrigger, default as contextMenuTrigger } from './trigger.proto';
export { asContextMenuContent, default as contextMenuContent } from './content.proto';
export { asContextMenuItem, default as contextMenuItem } from './item.proto';

export const CONTEXT_MENU_GROUP_FAMILY = CONTEXT_MENU_EXTENSIONS.groupScopeFamily;
export const CONTEXT_MENU_RADIO_GROUP_FAMILY = CONTEXT_MENU_EXTENSIONS.radioGroupFamily;
export const CONTEXT_MENU_SUB_FAMILY = CONTEXT_MENU_EXTENSIONS.subFamily;
export const contextMenuGroup = CONTEXT_MENU_EXTENSIONS.group;
export const asContextMenuGroup = CONTEXT_MENU_EXTENSIONS.groupHook;
export const contextMenuLabel = CONTEXT_MENU_EXTENSIONS.label;
export const asContextMenuLabel = CONTEXT_MENU_EXTENSIONS.labelHook;
export const contextMenuSeparator = CONTEXT_MENU_EXTENSIONS.separator;
export const asContextMenuSeparator = CONTEXT_MENU_EXTENSIONS.separatorHook;
export const contextMenuCheckboxItem = CONTEXT_MENU_EXTENSIONS.checkboxItem;
export const asContextMenuCheckboxItem = CONTEXT_MENU_EXTENSIONS.checkboxItemHook;
export const contextMenuRadioGroup = CONTEXT_MENU_EXTENSIONS.radioGroup;
export const asContextMenuRadioGroup = CONTEXT_MENU_EXTENSIONS.radioGroupHook;
export const contextMenuRadioItem = CONTEXT_MENU_EXTENSIONS.radioItem;
export const asContextMenuRadioItem = CONTEXT_MENU_EXTENSIONS.radioItemHook;
export const contextMenuSub = CONTEXT_MENU_EXTENSIONS.sub;
export const asContextMenuSub = CONTEXT_MENU_EXTENSIONS.subHook;
export const contextMenuSubTrigger = CONTEXT_MENU_EXTENSIONS.subTrigger;
export const asContextMenuSubTrigger = CONTEXT_MENU_EXTENSIONS.subTriggerHook;
export const contextMenuSubContent = CONTEXT_MENU_EXTENSIONS.subContent;
export const asContextMenuSubContent = CONTEXT_MENU_EXTENSIONS.subContentHook;

export default contextMenuRoot;
