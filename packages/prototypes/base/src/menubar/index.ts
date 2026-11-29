import { createMenuFamily } from '../menu-primitives/family';
const protocol = createMenuFamily('menubar', false);
export const MENUBAR_FAMILY = protocol.family;
export const MENUBAR_GROUP_FAMILY = protocol.groupScopeFamily;
export const MENUBAR_RADIO_GROUP_FAMILY = protocol.radioGroupFamily;
export const MENUBAR_SUB_FAMILY = protocol.subFamily;
export const menubarRoot = protocol.root;
export const asMenubarRoot = protocol.rootHook;
export const menubarTrigger = protocol.trigger;
export const asMenubarTrigger = protocol.triggerHook;
export const menubarContent = protocol.content;
export const asMenubarContent = protocol.contentHook;
export const menubarItem = protocol.item;
export const asMenubarItem = protocol.itemHook;
export const menubarGroup = protocol.group;
export const asMenubarGroup = protocol.groupHook;
export const menubarLabel = protocol.label;
export const asMenubarLabel = protocol.labelHook;
export const menubarSeparator = protocol.separator;
export const asMenubarSeparator = protocol.separatorHook;
export const menubarCheckboxItem = protocol.checkboxItem;
export const asMenubarCheckboxItem = protocol.checkboxItemHook;
export const menubarRadioGroup = protocol.radioGroup;
export const asMenubarRadioGroup = protocol.radioGroupHook;
export const menubarRadioItem = protocol.radioItem;
export const asMenubarRadioItem = protocol.radioItemHook;
export const menubarSub = protocol.sub;
export const asMenubarSub = protocol.subHook;
export const menubarSubTrigger = protocol.subTrigger;
export const asMenubarSubTrigger = protocol.subTriggerHook;
export const menubarSubContent = protocol.subContent;
export const asMenubarSubContent = protocol.subContentHook;
export default menubarRoot;
export type {
  MenuRootProps as MenubarRootProps,
  MenuRootExposes as MenubarRootExposes,
  MenuRootAsHookContract as MenubarRootAsHookContract,
  MenuTriggerProps as MenubarTriggerProps,
  MenuTriggerExposes as MenubarTriggerExposes,
  MenuTriggerAsHookContract as MenubarTriggerAsHookContract,
  MenuContentProps as MenubarContentProps,
  MenuContentExposes as MenubarContentExposes,
  MenuContentAsHookContract as MenubarContentAsHookContract,
  MenuItemProps as MenubarItemProps,
  MenuItemExposes as MenubarItemExposes,
  MenuItemAsHookContract as MenubarItemAsHookContract,
} from '../menu-primitives/types';
export type {
  MenuCheckboxItemAsHookContract as MenubarCheckboxItemAsHookContract,
  MenuCheckboxItemExposes as MenubarCheckboxItemExposes,
  MenuCheckboxItemProps as MenubarCheckboxItemProps,
  MenuGroupAsHookContract as MenubarGroupAsHookContract,
  MenuGroupExposes as MenubarGroupExposes,
  MenuGroupProps as MenubarGroupProps,
  MenuLabelAsHookContract as MenubarLabelAsHookContract,
  MenuLabelExposes as MenubarLabelExposes,
  MenuLabelProps as MenubarLabelProps,
  MenuRadioGroupAsHookContract as MenubarRadioGroupAsHookContract,
  MenuRadioGroupExposes as MenubarRadioGroupExposes,
  MenuRadioGroupProps as MenubarRadioGroupProps,
  MenuRadioItemAsHookContract as MenubarRadioItemAsHookContract,
  MenuRadioItemExposes as MenubarRadioItemExposes,
  MenuRadioItemProps as MenubarRadioItemProps,
  MenuSeparatorAsHookContract as MenubarSeparatorAsHookContract,
  MenuSeparatorExposes as MenubarSeparatorExposes,
  MenuSeparatorProps as MenubarSeparatorProps,
  MenuSubAsHookContract as MenubarSubAsHookContract,
  MenuSubContentAsHookContract as MenubarSubContentAsHookContract,
  MenuSubContentExposes as MenubarSubContentExposes,
  MenuSubContentProps as MenubarSubContentProps,
  MenuSubExposes as MenubarSubExposes,
  MenuSubOpenRequest as MenubarSubOpenRequest,
  MenuSubProps as MenubarSubProps,
  MenuSubTriggerAsHookContract as MenubarSubTriggerAsHookContract,
  MenuSubTriggerExposes as MenubarSubTriggerExposes,
  MenuSubTriggerProps as MenubarSubTriggerProps,
} from '../menu-primitives/extensions';
