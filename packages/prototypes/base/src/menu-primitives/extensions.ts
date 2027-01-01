import { createAnatomyFamily, createContextKey } from '@proto.ui/core/authoring';
import { menuPart } from './parts';
import {
  MENU_GROUP_ROLES,
  MENU_GROUP_RULES,
  MENU_RADIO_ROLES,
  MENU_RADIO_RULES,
  MENU_SUB_ROLES,
  MENU_SUB_RULES,
} from './rows';
import type { MenuExtensionsEnv, MenuRadioGroupContext } from './extensions-item-helpers';
import type {
  MenuCheckboxItemAsHookContract,
  MenuCheckboxItemExposes,
  MenuCheckboxItemProps,
  MenuExtensionsConfig,
  MenuExtensionsProtocol,
  MenuGroupAsHookContract,
  MenuGroupExposes,
  MenuGroupProps,
  MenuLabelAsHookContract,
  MenuLabelExposes,
  MenuLabelProps,
  MenuRadioGroupAsHookContract,
  MenuRadioGroupExposes,
  MenuRadioGroupProps,
  MenuRadioItemAsHookContract,
  MenuRadioItemExposes,
  MenuRadioItemProps,
  MenuSeparatorAsHookContract,
  MenuSeparatorExposes,
  MenuSeparatorProps,
  MenuSubAsHookContract,
  MenuSubContentAsHookContract,
  MenuSubContentExposes,
  MenuSubContentProps,
  MenuSubContext,
  MenuSubExposes,
  MenuSubProps,
  MenuSubTriggerAsHookContract,
  MenuSubTriggerExposes,
  MenuSubTriggerProps,
} from './extensions-types';
import {
  setupMenuCheckboxItem,
  setupMenuGroup,
  setupMenuLabel,
  setupMenuRadioGroup,
  setupMenuRadioItem,
  setupMenuSeparator,
} from './selection-items-setup';
import { setupMenuSub, setupMenuSubContent, setupMenuSubTrigger } from './submenu-setup';

export type * from './extensions-types';

/** The submenus, checkbox rows, radio rows and groups of a menu. */
export function createMenuExtensions(config: MenuExtensionsConfig): MenuExtensionsProtocol {
  const { slug } = config;
  const groupFamily = createAnatomyFamily(`base-${slug}-group-scope`, {
    roles: MENU_GROUP_ROLES,
    ...MENU_GROUP_RULES,
  });
  const radioFamily = createAnatomyFamily(`base-${slug}-radio-group`, {
    roles: MENU_RADIO_ROLES,
    ...MENU_RADIO_RULES,
  });
  const radioContext = createContextKey<MenuRadioGroupContext>(`base-${slug}-radio-group`);
  const subFamily = createAnatomyFamily(`base-${slug}-sub`, {
    roles: MENU_SUB_ROLES,
    ...MENU_SUB_RULES,
  });
  const subContext = createContextKey<MenuSubContext>(`base-${slug}-sub`);
  const env: MenuExtensionsEnv = {
    ...config,
    subIdPrefix: `pui-${slug}-sub-`,
    groupFamily,
    radioFamily,
    radioContext,
    subFamily,
    subContext,
  };
  const group = menuPart<MenuGroupProps, MenuGroupExposes, MenuGroupAsHookContract>(
    `${slug}-group`,
    (def) => setupMenuGroup(def, env)
  );
  const label = menuPart<MenuLabelProps, MenuLabelExposes, MenuLabelAsHookContract>(
    `${slug}-label`,
    (def) => setupMenuLabel(def, env)
  );
  const separator = menuPart<MenuSeparatorProps, MenuSeparatorExposes, MenuSeparatorAsHookContract>(
    `${slug}-separator`,
    (def) => setupMenuSeparator(def, env),
    'separator'
  );
  const checkboxItem = menuPart<
    MenuCheckboxItemProps,
    MenuCheckboxItemExposes,
    MenuCheckboxItemAsHookContract
  >(`${slug}-checkbox-item`, (def) => setupMenuCheckboxItem(def, env));
  const radioGroup = menuPart<
    MenuRadioGroupProps,
    MenuRadioGroupExposes,
    MenuRadioGroupAsHookContract
  >(`${slug}-radio-group`, (def) => setupMenuRadioGroup(def, env));
  const radioItem = menuPart<MenuRadioItemProps, MenuRadioItemExposes, MenuRadioItemAsHookContract>(
    `${slug}-radio-item`,
    (def) => setupMenuRadioItem(def, env)
  );
  const sub = menuPart<MenuSubProps, MenuSubExposes, MenuSubAsHookContract>(`${slug}-sub`, (def) =>
    setupMenuSub(def, env)
  );
  const subTrigger = menuPart<
    MenuSubTriggerProps,
    MenuSubTriggerExposes,
    MenuSubTriggerAsHookContract
  >(`${slug}-sub-trigger`, (def) => setupMenuSubTrigger(def, env));
  const subContent = menuPart<
    MenuSubContentProps,
    MenuSubContentExposes,
    MenuSubContentAsHookContract
  >(`${slug}-sub-content`, (def) => setupMenuSubContent(def, env), 'panel');
  return {
    groupScopeFamily: groupFamily,
    radioGroupFamily: radioFamily,
    subFamily,
    subContext,
    group: group.prototype,
    groupHook: group.hook,
    label: label.prototype,
    labelHook: label.hook,
    separator: separator.prototype,
    separatorHook: separator.hook,
    checkboxItem: checkboxItem.prototype,
    checkboxItemHook: checkboxItem.hook,
    radioGroup: radioGroup.prototype,
    radioGroupHook: radioGroup.hook,
    radioItem: radioItem.prototype,
    radioItemHook: radioItem.hook,
    sub: sub.prototype,
    subHook: sub.hook,
    subTrigger: subTrigger.prototype,
    subTriggerHook: subTrigger.hook,
    subContent: subContent.prototype,
    subContentHook: subContent.hook,
  };
}
