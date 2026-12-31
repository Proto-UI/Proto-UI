import { createAnatomyFamily, createContextKey } from '@proto.ui/core/authoring';
import { menuPart, invoke, parts } from './parts';
import type { ActionContext } from '@proto.ui/core/authoring';
import type { MenuExtensionsEnv, MenuRadioGroupContext } from './extensions-item-helpers';
import type {
  MenuCheckboxItemAsHookContract,
  MenuCheckboxItemExposes,
  MenuCheckboxItemProps,
  MenuExtensionFocusReason,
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

let extensionSeq = 0;

export function createMenuExtensions<ParentCtx extends Record<string, any>>(
  config: MenuExtensionsConfig<ParentCtx>
): MenuExtensionsProtocol {
  const {
    slug,
    family,
    parentContext,
    panelContext,
    isParentOpen,
    isParentDisabled,
    requestParentClose,
    useParentCollection = false,
    focusableWhenDisabled = true,
    parentHandlesSubmenuArrowRight = false,
    parentHandlesSubmenuArrowLeft = false,
  } = config;

  const groupScopeFamily = createAnatomyFamily(`base-${slug}-group-scope`, {
    roles: {
      root: {},
      label: {},
    },
    cardinality: {
      root: { min: 1, max: 1 },
      label: { min: 0, max: 1 },
    },
    relations: [{ kind: 'contains', parent: 'root', child: 'label' }],
  });

  const radioGroupFamily = createAnatomyFamily(`base-${slug}-radio-group`, {
    roles: {
      root: {},
      radioItem: {},
    },
    cardinality: {
      root: { min: 1, max: 1 },
      radioItem: { min: 0, max: '*' },
    },
    relations: [{ kind: 'contains', parent: 'root', child: 'radioItem' }],
  });
  const radioGroupContext = createContextKey<MenuRadioGroupContext>(`base-${slug}-radio-group`);

  const subFamily = createAnatomyFamily(`base-${slug}-sub`, {
    roles: {
      root: {},
      trigger: { focusSelf: true },
      content: {},
    },
    cardinality: {
      root: { min: 1, max: 1 },
      trigger: { min: 0, max: 1 },
      content: { min: 0, max: 1 },
    },
    relations: [
      { kind: 'contains', parent: 'root', child: 'trigger' },
      { kind: 'contains', parent: 'root', child: 'content' },
    ],
  });
  const subContext = createContextKey<MenuSubContext>(`base-${slug}-sub`);

  const env: MenuExtensionsEnv<ParentCtx> = Object.freeze({
    slug,
    family,
    parentContext,
    panelContext,
    isParentOpen,
    isParentDisabled,
    requestParentClose,
    useParentCollection,
    focusableWhenDisabled,
    parentHandlesSubmenuArrowRight,
    parentHandlesSubmenuArrowLeft,
    groupScopeFamily,
    radioGroupFamily,
    radioGroupContext,
    subFamily,
    subContext,
    nextSubSequence: () => ++extensionSeq,
    requestSubOpen: (
      run: ActionContext,
      open: boolean,
      reason: string,
      focusReason: MenuExtensionFocusReason | null,
      entry: 'first' | 'last' | null = null
    ) => {
      const root = parts(run, subFamily, 'root')[0];
      return (
        invoke<boolean>(root, 'requestOpen', {
          open,
          reason,
          focusReason,
          entry: open ? entry : null,
        }) === true
      );
    },
  });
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
    groupScopeFamily,
    radioGroupFamily,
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
