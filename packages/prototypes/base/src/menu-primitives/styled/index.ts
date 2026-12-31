import {
  definePrototype,
  type PropHandle,
  type ReadHandle,
  type StateHandle,
  type Definition,
  type Renderer,
  type TemplateNode,
} from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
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
  disabled: ReadHandle<boolean>;
  focused: ReadHandle<boolean>;
  focusVisible: ReadHandle<boolean>;
  hovered: ReadHandle<boolean>;
  pressed: ReadHandle<boolean>;
  highlighted?: ReadHandle<boolean>;
  checked?: StateHandle<boolean>;
  indeterminate?: ReadHandle<boolean>;
};

export type StyledMenuItemDef = Definition;

type Paint = (def: Definition) => void;
type Render = (renderer: Renderer) => TemplateNode;
export interface StyledMenuExtensionsConfig<
  SubContentProps extends MenuSubContentProps = MenuSubContentProps,
> {
  family: string;
  slug: string;
  hooks: MenuExtensionHooks;
  setupGroup?: Paint;
  setupLabel(def: Definition, inset: ReadHandle<boolean>): void;
  setupSeparator: Paint;
  setupItem(def: Definition, states: StyledMenuItemStates, defaultInset: boolean): Render | void;
  setupRadioGroup?: Paint;
  setupSub?: Paint;
  setupSubContent?: (def: Definition, open: ReadHandle<boolean>) => void;
  subContent?: Prototype<SubContentProps, MenuSubContentExposes>;
}

export function defineStyledMenuItemProps(
  def: Definition,
  defaultInset: boolean
): {
  readonly inset: PropHandle<boolean>;
  readonly variant: PropHandle<'default' | 'destructive'>;
} {
  return def.props.define({
    inset: { type: 'boolean', empty: 'fallback', default: defaultInset },
    variant: {
      type: 'enum',
      empty: 'fallback',
      options: ['default', 'destructive'],
      default: 'default',
    },
  });
}

export function createStyledMenuExtensions<
  SubContentProps extends MenuSubContentProps = MenuSubContentProps,
>(config: StyledMenuExtensionsConfig<SubContentProps>) {
  const { hooks } = config;
  const prefix = `${config.family}-${config.slug}`;
  function part<P extends object, E>(suffix: string, setup: (def: Definition) => Render | void) {
    return definePrototype({
      name: `${prefix}-${suffix}`,
      setup(def) {
        const render = setup(def);
        return render ?? ((r) => r.el('div', {}, suffix === 'separator' ? [] : [r.slot()]));
      },
    }) as Prototype<P, E>;
  }
  // 旧调用签名描述捕获帧。在 authoring 内部调用同一钩子会直接取得声明句柄。
  function row<P extends object, E>(suffix: string, hook: () => unknown, defaultInset: boolean) {
    return part<P & StyledMenuItemProps, E>(suffix, (def) => {
      const state = hook() as StyledMenuItemStates & { expanded?: ReadHandle<boolean> };
      return config.setupItem(def, { ...state, highlighted: state.expanded }, defaultInset);
    });
  }
  return {
    group:
      hooks.group &&
      part<MenuGroupProps, MenuGroupExposes>('group', (def) => {
        hooks.group!();
        config.setupGroup?.(def);
      }),
    label:
      hooks.label &&
      part<StyledMenuLabelProps, MenuLabelExposes>('label', (def) => {
        hooks.label!();
        const { inset } = def.props.define({
          inset: { type: 'boolean', default: false, empty: 'fallback' },
        });
        config.setupLabel(def, inset);
      }),
    separator:
      hooks.separator &&
      part<MenuSeparatorProps, MenuSeparatorExposes>('separator', (def) => {
        hooks.separator!();
        config.setupSeparator(def);
      }),
    checkboxItem: row<MenuCheckboxItemProps, MenuCheckboxItemExposes>(
      'checkbox-item',
      hooks.checkboxItem,
      true
    ),
    radioGroup: part<MenuRadioGroupProps, MenuRadioGroupExposes>('radio-group', (def) => {
      hooks.radioGroup();
      config.setupRadioGroup?.(def);
    }),
    radioItem: row<MenuRadioItemProps, MenuRadioItemExposes>('radio-item', hooks.radioItem, true),
    sub: part<MenuSubProps, MenuSubExposes>('sub', (def) => {
      hooks.sub();
      config.setupSub?.(def);
    }),
    subTrigger: row<MenuSubTriggerProps, MenuSubTriggerExposes>(
      'sub-trigger',
      hooks.subTrigger,
      false
    ),
    subContent:
      config.subContent ??
      part<SubContentProps, MenuSubContentExposes>('sub-content', (def) => {
        const { open } = hooks.subContent() as unknown as { open: ReadHandle<boolean> };
        config.setupSubContent?.(def, open);
      }),
  };
}
