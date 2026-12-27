import {
  definePrototype,
  type AsHookCaller,
  type DefHandle,
  type Prototype,
  type RenderFn,
  type State,
} from '@proto.ui/core';
import type {
  MenuCheckboxItemAsHookContract,
  MenuCheckboxItemExposes,
  MenuCheckboxItemProps,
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
  MenuSubExposes,
  MenuSubProps,
  MenuSubTriggerAsHookContract,
  MenuSubTriggerExposes,
  MenuSubTriggerProps,
} from '../extensions-types';

export type {
  MenuCheckboxItemAsHookContract,
  MenuCheckboxItemExposes,
  MenuCheckboxItemProps,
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
  MenuSubExposes,
  MenuSubProps,
  MenuSubTriggerAsHookContract,
  MenuSubTriggerExposes,
  MenuSubTriggerProps,
};

export interface MenuExtensionHooks {
  group?: AsHookCaller<MenuGroupProps, MenuGroupExposes, MenuGroupAsHookContract>;
  label?: AsHookCaller<MenuLabelProps, MenuLabelExposes, MenuLabelAsHookContract>;
  separator?: AsHookCaller<MenuSeparatorProps, MenuSeparatorExposes, MenuSeparatorAsHookContract>;
  checkboxItem: AsHookCaller<
    MenuCheckboxItemProps,
    MenuCheckboxItemExposes,
    MenuCheckboxItemAsHookContract
  >;
  radioGroup: AsHookCaller<
    MenuRadioGroupProps,
    MenuRadioGroupExposes,
    MenuRadioGroupAsHookContract
  >;
  radioItem: AsHookCaller<MenuRadioItemProps, MenuRadioItemExposes, MenuRadioItemAsHookContract>;
  sub: AsHookCaller<MenuSubProps, MenuSubExposes, MenuSubAsHookContract>;
  subTrigger: AsHookCaller<
    MenuSubTriggerProps,
    MenuSubTriggerExposes,
    MenuSubTriggerAsHookContract
  >;
  subContent: AsHookCaller<
    MenuSubContentProps,
    MenuSubContentExposes,
    MenuSubContentAsHookContract
  >;
}

export type StyledMenuLabelProps = MenuLabelProps & {
  inset?: boolean;
};

export type StyledMenuItemProps = {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};

export type StyledMenuItemStates = {
  disabled: State<boolean>;
  focused: State<boolean>;
  focusVisible: State<boolean>;
  hovered: State<boolean>;
  pressed: State<boolean>;
  highlighted?: State<boolean>;
  checked?: State<boolean>;
  indeterminate?: State<boolean>;
};

export type StyledMenuItemDef = DefHandle<StyledMenuItemProps>;

export interface StyledMenuExtensionsConfig<
  SubContentProps extends MenuSubContentProps = MenuSubContentProps,
> {
  family: string;
  slug: string;
  hooks: MenuExtensionHooks;
  setupGroup?: (def: DefHandle<MenuGroupProps, MenuGroupExposes>) => void;
  setupLabel: (def: DefHandle<StyledMenuLabelProps, MenuLabelExposes>) => void;
  setupSeparator: (def: DefHandle<MenuSeparatorProps, MenuSeparatorExposes>) => void;
  /** May return a render that adds family marks around the slotted label. */
  setupItem: (
    def: StyledMenuItemDef,
    states: StyledMenuItemStates,
    defaultInset: boolean
  ) => RenderFn | void;
  setupRadioGroup?: (def: DefHandle<MenuRadioGroupProps, MenuRadioGroupExposes>) => void;
  setupSub?: (def: DefHandle<MenuSubProps, MenuSubExposes>) => void;
  setupSubContent: (
    def: DefHandle<SubContentProps, MenuSubContentExposes>,
    open: State<boolean>
  ) => void;
}

export function defineStyledMenuItemProps<
  Props extends StyledMenuItemProps,
  Exposes = Record<string, unknown>,
>(def: DefHandle<Props, Exposes>, defaultInset: boolean): void {
  const cdef = def as unknown as StyledMenuItemDef;
  cdef.props.define({
    inset: { type: 'boolean', empty: 'fallback' },
    variant: { type: 'enum', empty: 'fallback', options: ['default', 'destructive'] },
  });
  cdef.props.setDefaults({ inset: defaultInset, variant: 'default' });
}

export function createStyledMenuExtensions<
  SubContentProps extends MenuSubContentProps = MenuSubContentProps,
>(config: StyledMenuExtensionsConfig<SubContentProps>) {
  const {
    family,
    slug,
    hooks,
    setupGroup,
    setupLabel,
    setupSeparator,
    setupItem,
    setupRadioGroup,
    setupSub,
    setupSubContent,
  } = config;
  const prefix = `${family}-${slug}`;

  const group: Prototype<MenuGroupProps, MenuGroupExposes> | undefined = hooks.group
    ? definePrototype<MenuGroupProps, MenuGroupExposes>({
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
        name: `${prefix}-group`,
        modules: hooks.group.modules,
        setup(def) {
          const behavior = hooks.group!();
          setupGroup?.(def);
          return behavior.render;
        },
      })
    : undefined;

  const label: Prototype<StyledMenuLabelProps, MenuLabelExposes> | undefined = hooks.label
    ? definePrototype<StyledMenuLabelProps, MenuLabelExposes>({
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
        name: `${prefix}-label`,
        modules: hooks.label.modules,
        setup(def) {
          const behavior = hooks.label!();
          def.props.define({ inset: { type: 'boolean', empty: 'fallback' } });
          def.props.setDefaults({ inset: false });
          setupLabel(def);
          return behavior.render;
        },
      })
    : undefined;

  const separator: Prototype<MenuSeparatorProps, MenuSeparatorExposes> | undefined = hooks.separator
    ? definePrototype<MenuSeparatorProps, MenuSeparatorExposes>({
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
        name: `${prefix}-separator`,
        modules: hooks.separator.modules,
        setup(def) {
          const behavior = hooks.separator!();
          setupSeparator(def);
          return behavior.render;
        },
      })
    : undefined;

  const checkboxItem = definePrototype<
    MenuCheckboxItemProps & StyledMenuItemProps,
    MenuCheckboxItemExposes
  >({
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
    name: `${prefix}-checkbox-item`,
    modules: hooks.checkboxItem.modules,
    setup(def) {
      const behavior = hooks.checkboxItem();
      const render = setupItem(
        def as unknown as StyledMenuItemDef,
        {
          disabled: behavior.getState!('disabled')!,
          focused: behavior.getState!('focused')!,
          focusVisible: behavior.getState!('focusVisible')!,
          hovered: behavior.getState!('hovered')!,
          pressed: behavior.getState!('pressed')!,
          checked: behavior.getState!('checked')!,
          indeterminate: behavior.getState!('indeterminate')!,
        },
        true
      );
      return render ?? behavior.render;
    },
  });

  const radioGroup = definePrototype<MenuRadioGroupProps, MenuRadioGroupExposes>({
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
    name: `${prefix}-radio-group`,
    modules: hooks.radioGroup.modules,
    setup(def) {
      const behavior = hooks.radioGroup();
      setupRadioGroup?.(def);
      return behavior.render;
    },
  });

  const radioItem = definePrototype<MenuRadioItemProps & StyledMenuItemProps, MenuRadioItemExposes>(
    {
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
      name: `${prefix}-radio-item`,
      modules: hooks.radioItem.modules,
      setup(def) {
        const behavior = hooks.radioItem();
        const render = setupItem(
          def as unknown as StyledMenuItemDef,
          {
            disabled: behavior.getState!('disabled')!,
            focused: behavior.getState!('focused')!,
            focusVisible: behavior.getState!('focusVisible')!,
            hovered: behavior.getState!('hovered')!,
            pressed: behavior.getState!('pressed')!,
            checked: behavior.getState!('checked')!,
          },
          true
        );
        return render ?? behavior.render;
      },
    }
  );

  const sub = definePrototype<MenuSubProps, MenuSubExposes>({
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
    name: `${prefix}-sub`,
    modules: hooks.sub.modules,
    setup(def) {
      const behavior = hooks.sub();
      setupSub?.(def);
      return behavior.render;
    },
  });

  const subTrigger = definePrototype<
    MenuSubTriggerProps & StyledMenuItemProps,
    MenuSubTriggerExposes
  >({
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
    name: `${prefix}-sub-trigger`,
    modules: hooks.subTrigger.modules,
    setup(def) {
      const behavior = hooks.subTrigger();
      const render = setupItem(
        def as unknown as StyledMenuItemDef,
        {
          disabled: behavior.getState!('disabled')!,
          focused: behavior.getState!('focused')!,
          focusVisible: behavior.getState!('focusVisible')!,
          hovered: behavior.getState!('hovered')!,
          pressed: behavior.getState!('pressed')!,
          highlighted: behavior.getState!('expanded')!,
        },
        false
      );
      return render ?? behavior.render;
    },
  });

  const subContent = definePrototype<SubContentProps, MenuSubContentExposes>({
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
    name: `${prefix}-sub-content`,
    modules: hooks.subContent.modules,
    setup(def) {
      const behavior = hooks.subContent();
      const open = behavior.getState!('open')!;
      setupSubContent(def, open);
      return behavior.render;
    },
  });

  return {
    group,
    label,
    separator,
    checkboxItem,
    radioGroup,
    radioItem,
    sub,
    subTrigger,
    subContent,
  };
}
