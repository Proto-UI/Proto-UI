import { definePrototype, tw, type AsHookCaller, type Prototype, type State } from '@proto.ui/core';
import type {
  MenubarCheckboxItemAsHookContract as MenuCheckboxItemAsHookContract,
  MenubarCheckboxItemExposes as MenuCheckboxItemExposes,
  MenubarCheckboxItemProps as MenuCheckboxItemProps,
  MenubarGroupAsHookContract as MenuGroupAsHookContract,
  MenubarGroupExposes as MenuGroupExposes,
  MenubarGroupProps as MenuGroupProps,
  MenubarLabelAsHookContract as MenuLabelAsHookContract,
  MenubarLabelExposes as MenuLabelExposes,
  MenubarLabelProps as MenuLabelProps,
  MenubarRadioGroupAsHookContract as MenuRadioGroupAsHookContract,
  MenubarRadioGroupExposes as MenuRadioGroupExposes,
  MenubarRadioGroupProps as MenuRadioGroupProps,
  MenubarRadioItemAsHookContract as MenuRadioItemAsHookContract,
  MenubarRadioItemExposes as MenuRadioItemExposes,
  MenubarRadioItemProps as MenuRadioItemProps,
  MenubarSeparatorAsHookContract as MenuSeparatorAsHookContract,
  MenubarSeparatorExposes as MenuSeparatorExposes,
  MenubarSeparatorProps as MenuSeparatorProps,
  MenubarSubAsHookContract as MenuSubAsHookContract,
  MenubarSubContentAsHookContract as MenuSubContentAsHookContract,
  MenubarSubContentExposes as MenuSubContentExposes,
  MenubarSubContentProps as MenuSubContentProps,
  MenubarSubExposes as MenuSubExposes,
  MenubarSubProps as MenuSubProps,
  MenubarSubTriggerAsHookContract as MenuSubTriggerAsHookContract,
  MenubarSubTriggerExposes as MenuSubTriggerExposes,
  MenubarSubTriggerProps as MenuSubTriggerProps,
} from '@proto.ui/prototypes-base/menubar';
import { COMMAND_DISABLED_FOCUSABLE, COMMAND_FOCUS_INSET } from './interactive-surface';

export type LiquidGlassMenuLabelProps = MenuLabelProps & { inset?: boolean };
export type LiquidGlassMenuCheckboxItemProps = MenuCheckboxItemProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};
export type LiquidGlassMenuRadioItemProps = MenuRadioItemProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};
export type LiquidGlassMenuSubTriggerProps = MenuSubTriggerProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};
export type LiquidGlassMenuSubContentProps = MenuSubContentProps & {
  material?: 'auto' | 'opaque';
};

export type LiquidGlassMenuExtensionHooks = {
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
};

function setupLiquidGlassItemRules(
  def: any,
  states: {
    disabled: State<boolean>;
    focused: State<boolean>;
    focusVisible: State<boolean>;
    highlighted?: State<boolean>;
    checked?: State<boolean>;
    indeterminate?: State<boolean>;
  },
  defaultInset: boolean
) {
  def.props.define({
    inset: { type: 'boolean', empty: 'fallback' },
    variant: { type: 'enum', empty: 'fallback', options: ['default', 'destructive'] },
  });
  def.props.setDefaults({ inset: defaultInset, variant: 'default' });
  def.feedback.style.use(
    tw(
      'relative flex min-w-0 w-full items-center gap-2 rounded-lg px-3 py-2 text-sm whitespace-normal wrap-anywhere text-start cursor-default select-none outline-none'
    )
  );
  def.rule({
    when: (w: any) => w.prop('inset').eq(true),
    intent: (i: any) => i.feedback.style.use(tw('pl-9')),
  });
  def.rule({
    when: (w: any) =>
      w.all(w.state(states.disabled).eq(false), w.prop('variant').eq('destructive')),
    intent: (i: any) => i.feedback.style.use(tw('text-destructive')),
  });
  if (states.checked) {
    def.rule({
      when: (w: any) =>
        states.indeterminate
          ? w.any(w.state(states.checked).eq(true), w.state(states.indeterminate).eq(true))
          : w.state(states.checked).eq(true),
      intent: (i: any) => i.feedback.style.use(tw('font-medium')),
    });
  }
  const activeCond = (w: any) =>
    states.highlighted
      ? w.any(w.state(states.focused).eq(true), w.state(states.highlighted).eq(true))
      : w.state(states.focused).eq(true);
  def.rule({
    when: (w: any) =>
      w.all(w.state(states.disabled).eq(false), w.prop('variant').eq('default'), activeCond(w)),
    intent: (i: any) => i.feedback.style.use(tw('bg-accent text-accent-foreground')),
  });
  def.rule({
    when: (w: any) =>
      w.all(w.state(states.disabled).eq(false), w.prop('variant').eq('destructive'), activeCond(w)),
    intent: (i: any) => i.feedback.style.use(tw('bg-destructive/10 text-destructive')),
  });
  def.rule({
    when: (w: any) =>
      w.all(
        w.state(states.disabled).eq(false),
        w.prop('variant').eq('destructive'),
        w.meta('colorScheme').eq('dark'),
        activeCond(w)
      ),
    intent: (i: any) => i.feedback.style.use(tw('bg-destructive/20')),
  });
  def.rule({
    when: (w: any) => w.state(states.focusVisible).eq(true),
    intent: (i: any) => i.feedback.style.use(tw(COMMAND_FOCUS_INSET)),
  });
  def.rule({
    when: (w: any) => w.state(states.disabled).eq(true),
    intent: (i: any) =>
      i.feedback.style.use(tw(`text-muted-foreground ${COMMAND_DISABLED_FOCUSABLE}`)),
  });
}

export function createLiquidGlassMenuExtensions(config: {
  slug: string;
  hooks: LiquidGlassMenuExtensionHooks;
}) {
  const { slug, hooks } = config;

  const group: Prototype<MenuGroupProps, MenuGroupExposes> | undefined = hooks.group
    ? definePrototype<MenuGroupProps, MenuGroupExposes>({
        name: `liquid-glass-${slug}-group`,
        modules: hooks.group.modules,
        setup() {
          return hooks.group!().render;
        },
      })
    : undefined;

  const label: Prototype<LiquidGlassMenuLabelProps, MenuLabelExposes> | undefined = hooks.label
    ? definePrototype<LiquidGlassMenuLabelProps, MenuLabelExposes>({
        name: `liquid-glass-${slug}-label`,
        modules: hooks.label.modules,
        setup(def) {
          def.props.define({ inset: { type: 'boolean', empty: 'fallback' } });
          def.props.setDefaults({ inset: false });
          const behavior = hooks.label!();
          def.feedback.style.use(tw('px-3 py-1 text-xs font-medium text-muted-foreground'));
          def.rule({
            when: (w) => w.prop('inset').eq(true),
            intent: (i) => i.feedback.style.use(tw('pl-9')),
          });
          return behavior.render;
        },
      })
    : undefined;

  const separator: Prototype<MenuSeparatorProps, MenuSeparatorExposes> | undefined = hooks.separator
    ? definePrototype<MenuSeparatorProps, MenuSeparatorExposes>({
        name: `liquid-glass-${slug}-separator`,
        modules: hooks.separator.modules,
        setup(def) {
          const behavior = hooks.separator!();
          def.feedback.style.use(tw('mx-2 my-1 h-px bg-border'));
          return behavior.render;
        },
      })
    : undefined;

  const checkboxItem = definePrototype<LiquidGlassMenuCheckboxItemProps, MenuCheckboxItemExposes>({
    name: `liquid-glass-${slug}-checkbox-item`,
    modules: hooks.checkboxItem.modules,
    setup(def) {
      const behavior = hooks.checkboxItem();
      setupLiquidGlassItemRules(
        def,
        {
          disabled: behavior.getState!('disabled')!,
          focused: behavior.getState!('focused')!,
          focusVisible: behavior.getState!('focusVisible')!,
          checked: behavior.getState!('checked')!,
          indeterminate: behavior.getState!('indeterminate')!,
        },
        true
      );
      return behavior.render;
    },
  });

  const radioGroup = definePrototype<MenuRadioGroupProps, MenuRadioGroupExposes>({
    name: `liquid-glass-${slug}-radio-group`,
    modules: hooks.radioGroup.modules,
    setup() {
      return hooks.radioGroup().render;
    },
  });

  const radioItem = definePrototype<LiquidGlassMenuRadioItemProps, MenuRadioItemExposes>({
    name: `liquid-glass-${slug}-radio-item`,
    modules: hooks.radioItem.modules,
    setup(def) {
      const behavior = hooks.radioItem();
      setupLiquidGlassItemRules(
        def,
        {
          disabled: behavior.getState!('disabled')!,
          focused: behavior.getState!('focused')!,
          focusVisible: behavior.getState!('focusVisible')!,
          checked: behavior.getState!('checked')!,
        },
        true
      );
      return behavior.render;
    },
  });

  const sub = definePrototype<MenuSubProps, MenuSubExposes>({
    name: `liquid-glass-${slug}-sub`,
    modules: hooks.sub.modules,
    setup() {
      return hooks.sub().render;
    },
  });

  const subTrigger = definePrototype<LiquidGlassMenuSubTriggerProps, MenuSubTriggerExposes>({
    name: `liquid-glass-${slug}-sub-trigger`,
    modules: hooks.subTrigger.modules,
    setup(def) {
      const behavior = hooks.subTrigger();
      setupLiquidGlassItemRules(
        def,
        {
          disabled: behavior.getState!('disabled')!,
          focused: behavior.getState!('focused')!,
          focusVisible: behavior.getState!('focusVisible')!,
          highlighted: behavior.getState!('expanded')!,
        },
        false
      );
      return behavior.render;
    },
  });

  const subContent = definePrototype<LiquidGlassMenuSubContentProps, MenuSubContentExposes>({
    name: `liquid-glass-${slug}-sub-content`,
    modules: hooks.subContent.modules,
    setup(def) {
      def.props.define({
        material: { type: 'enum', options: ['auto', 'opaque'], empty: 'fallback' },
      });
      def.props.setDefaults({ material: 'auto' });
      const behavior = hooks.subContent();
      const open = behavior.getState!('open')!;
      def.feedback.style.use(
        tw(
          'z-50 min-w-36 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-x-hidden overflow-y-auto outline-none rounded-2xl border border-border ring-1 ring-inset ring-border bg-secondary text-secondary-foreground p-2 shadow-lg'
        )
      );
      def.feedback.material.declare({
        version: 2,
        shape: { kind: 'rounded-rect', geometry: 'style' },
        source: { kind: 'in-app-backdrop' },
        fallback: { fill: 'style', foreground: 'style' },
      });
      def.rule({
        when: (w) => w.all(w.prop('material').eq('auto'), w.state(open).eq(true)),
        intent: (i) => i.feedback.material.use({ intent: 'liquid-glass' }),
      });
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
