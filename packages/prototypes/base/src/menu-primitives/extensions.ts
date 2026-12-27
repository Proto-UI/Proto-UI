import {
  createAnatomyFamily,
  createContextKey,
  defineAsHook,
  definePrototype,
  tw,
  type DefHandle,
  type RunHandle,
} from '@proto.ui/core';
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
      root: { cardinality: { min: 1, max: 1 } },
      label: { cardinality: { min: 0, max: 1 } },
    },
    relations: [{ kind: 'contains', parent: 'root', child: 'label' }],
  });

  const radioGroupFamily = createAnatomyFamily(`base-${slug}-radio-group`, {
    roles: {
      root: { cardinality: { min: 1, max: 1 } },
      radioItem: { cardinality: { min: 0, max: '*' } },
    },
    relations: [{ kind: 'contains', parent: 'root', child: 'radioItem' }],
  });
  const radioGroupContext = createContextKey<MenuRadioGroupContext>(`base-${slug}-radio-group`);

  const subFamily = createAnatomyFamily(`base-${slug}-sub`, {
    roles: {
      root: { cardinality: { min: 1, max: 1 } },
      trigger: { cardinality: { min: 0, max: 1 } },
      content: { cardinality: { min: 0, max: 1 } },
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
    readParent: (run: RunHandle<any>): ParentCtx | null => {
      try {
        return run.context.read(parentContext);
      } catch (error) {
        if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
        throw error;
      }
    },
    readPanel: (run: RunHandle<any>): { value: string; open: boolean } | null => {
      if (!panelContext) return null;
      try {
        return run.context.tryRead(panelContext);
      } catch (error) {
        if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
        throw error;
      }
    },
    readSub: (run: RunHandle<any>): MenuSubContext | null => {
      try {
        return run.context.tryRead(subContext);
      } catch (error) {
        if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
        throw error;
      }
    },
    requestSubOpen: (
      run: RunHandle<any>,
      nextOpen: boolean,
      reason: string,
      focusReason: MenuExtensionFocusReason | null,
      entry: 'first' | 'last' | null = null
    ): boolean => {
      try {
        const subRoot = run.anatomy.partsOf(subFamily, 'root')[0];
        const fn = subRoot?.getExpose('requestOpen');
        return typeof fn === 'function'
          ? !!fn({ open: nextOpen, reason, focusReason, entry: nextOpen ? entry : null })
          : false;
      } catch (error) {
        if (
          ['CONTEXT_DISCONNECTED', 'ANATOMY_CLAIM_INVALID'].includes(
            (error as { code?: string }).code ?? ''
          )
        )
          return false;
        throw error;
      }
    },
  });

  const setupGroup = (def: DefHandle<MenuGroupProps, MenuGroupExposes>) => setupMenuGroup(def, env);
  const setupLabel = (def: DefHandle<MenuLabelProps, MenuLabelExposes>) => setupMenuLabel(def, env);
  const setupSeparator = (def: DefHandle<MenuSeparatorProps, MenuSeparatorExposes>) =>
    setupMenuSeparator(def, env);
  const setupCheckboxItem = (def: DefHandle<MenuCheckboxItemProps, MenuCheckboxItemExposes>) =>
    setupMenuCheckboxItem(def, env);
  const setupRadioGroup = (def: DefHandle<MenuRadioGroupProps, MenuRadioGroupExposes>) =>
    setupMenuRadioGroup(def, env);
  const setupRadioItem = (def: DefHandle<MenuRadioItemProps, MenuRadioItemExposes>) =>
    setupMenuRadioItem(def, env);
  const setupSub = (def: DefHandle<MenuSubProps, MenuSubExposes>) => setupMenuSub(def, env);
  const setupSubTrigger = (def: DefHandle<MenuSubTriggerProps, MenuSubTriggerExposes>) =>
    setupMenuSubTrigger(def, env);
  const setupSubContent = (def: DefHandle<MenuSubContentProps, MenuSubContentExposes>) =>
    setupMenuSubContent(def, env);

  const groupHook = defineAsHook<MenuGroupProps, MenuGroupExposes, MenuGroupAsHookContract>({
    name: `as-${slug}-group`,
    setup: setupGroup,
  });
  const labelHook = defineAsHook<MenuLabelProps, MenuLabelExposes, MenuLabelAsHookContract>({
    name: `as-${slug}-label`,
    setup: setupLabel,
  });
  const separatorHook = defineAsHook<
    MenuSeparatorProps,
    MenuSeparatorExposes,
    MenuSeparatorAsHookContract
  >({
    name: `as-${slug}-separator`,
    setup: setupSeparator,
  });
  const checkboxItemHook = defineAsHook<
    MenuCheckboxItemProps,
    MenuCheckboxItemExposes,
    MenuCheckboxItemAsHookContract
  >({
    name: `as-${slug}-checkbox-item`,
    setup: setupCheckboxItem,
  });
  const radioGroupHook = defineAsHook<
    MenuRadioGroupProps,
    MenuRadioGroupExposes,
    MenuRadioGroupAsHookContract
  >({
    name: `as-${slug}-radio-group`,
    setup: setupRadioGroup,
  });
  const radioItemHook = defineAsHook<
    MenuRadioItemProps,
    MenuRadioItemExposes,
    MenuRadioItemAsHookContract
  >({
    name: `as-${slug}-radio-item`,
    setup: setupRadioItem,
  });
  const subHook = defineAsHook<MenuSubProps, MenuSubExposes, MenuSubAsHookContract>({
    name: `as-${slug}-sub`,
    setup: setupSub,
  });
  const subTriggerHook = defineAsHook<
    MenuSubTriggerProps,
    MenuSubTriggerExposes,
    MenuSubTriggerAsHookContract
  >({
    name: `as-${slug}-sub-trigger`,
    setup: setupSubTrigger,
  });
  const subContentHook = defineAsHook<
    MenuSubContentProps,
    MenuSubContentExposes,
    MenuSubContentAsHookContract
  >({
    name: `as-${slug}-sub-content`,
    setup: setupSubContent,
  });

  return {
    groupScopeFamily,
    radioGroupFamily,
    subFamily,
    subContext,
    groupHook,
    labelHook,
    separatorHook,
    checkboxItemHook,
    radioGroupHook,
    radioItemHook,
    subHook,
    subTriggerHook,
    subContentHook,
    group: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-group`,
      setup: setupGroup,
    }),
    label: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-label`,
      setup: setupLabel,
    }),
    separator: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-separator`,
      setup: setupSeparator,
    }),
    checkboxItem: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-checkbox-item`,
      setup: setupCheckboxItem,
    }),
    radioGroup: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-radio-group`,
      setup: setupRadioGroup,
    }),
    radioItem: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-radio-item`,
      setup: setupRadioItem,
    }),
    sub: definePrototype({
      rootSurface: { 'resolution': { 'kind': 'host' }, 'layout': { 'kind': 'neutral' } },
      name: `base-${slug}-sub`,
      setup: setupSub,
    }),
    subTrigger: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-sub-trigger`,
      setup: setupSubTrigger,
    }),
    subContent: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-sub-content`,
      setup(def) {
        setupSubContent(def);
        def.feedback.style.use(tw('absolute z-40'));
      },
    }),
  };
}
