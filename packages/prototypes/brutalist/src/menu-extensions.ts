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
import { BRUTALIST_PANEL_TOKENS } from './style';

const ITEM_BASE_TOKENS =
  'relative flex w-full cursor-default select-none items-center gap-2 rounded-base border-2 border-transparent bg-secondary-background px-2 py-1.5 text-left font-sans font-medium text-sm text-foreground outline-none';

export type BrutalistMenuLabelProps = MenuLabelProps & { inset?: boolean };
export type BrutalistMenuCheckboxItemProps = MenuCheckboxItemProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};
export type BrutalistMenuRadioItemProps = MenuRadioItemProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};
export type BrutalistMenuSubTriggerProps = MenuSubTriggerProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};

export type BrutalistMenuExtensionHooks = {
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

function setupBrutalistItemRules(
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
  def.feedback.style.use(tw(ITEM_BASE_TOKENS));
  def.rule({
    when: (w: any) => w.prop('inset').eq(true),
    intent: (i: any) => i.feedback.style.use(tw('pl-8')),
  });
  def.rule({
    when: (w: any) => w.prop('variant').eq('destructive'),
    intent: (i: any) => i.feedback.style.use(tw('text-destructive-ink')),
  });
  if (states.checked) {
    def.rule({
      when: (w: any) =>
        states.indeterminate
          ? w.any(w.state(states.checked).eq(true), w.state(states.indeterminate).eq(true))
          : w.state(states.checked).eq(true),
      intent: (i: any) => i.feedback.style.use(tw('font-bold')),
    });
  }
  const activeCond = (w: any) =>
    states.highlighted
      ? w.any(
          w.state(states.focused).eq(true),
          w.state(states.focusVisible).eq(true),
          w.state(states.highlighted).eq(true)
        )
      : w.any(w.state(states.focused).eq(true), w.state(states.focusVisible).eq(true));
  def.rule({
    when: (w: any) => w.all(w.prop('variant').eq('default'), activeCond(w)),
    intent: (i: any) => i.feedback.style.use(tw('bg-main text-main-foreground border-black')),
  });
  def.rule({
    when: (w: any) => w.all(w.prop('variant').eq('destructive'), activeCond(w)),
    intent: (i: any) =>
      i.feedback.style.use(tw('bg-destructive text-destructive-foreground border-black')),
  });
  def.rule({
    when: (w: any) => w.state(states.disabled).eq(true),
    intent: (i: any) =>
      i.feedback.style.use(tw('pointer-events-none bg-secondary-background text-muted-foreground')),
  });
}

export function createBrutalistMenuExtensions(config: {
  slug: string;
  hooks: BrutalistMenuExtensionHooks;
}) {
  const { slug, hooks } = config;

  const group: Prototype<MenuGroupProps, MenuGroupExposes> | undefined = hooks.group
    ? definePrototype<MenuGroupProps, MenuGroupExposes>({
        name: `brutalist-${slug}-group`,
        modules: hooks.group.modules,
        setup() {
          return hooks.group!().render;
        },
      })
    : undefined;

  const label: Prototype<BrutalistMenuLabelProps, MenuLabelExposes> | undefined = hooks.label
    ? definePrototype<BrutalistMenuLabelProps, MenuLabelExposes>({
        name: `brutalist-${slug}-label`,
        modules: hooks.label.modules,
        setup(def) {
          const behavior = hooks.label!();
          def.props.define({ inset: { type: 'boolean', empty: 'fallback' } });
          def.props.setDefaults({ inset: false });
          def.feedback.style.use(tw('px-2 py-1.5 text-sm font-heading font-bold'));
          def.rule({
            when: (w) => w.prop('inset').eq(true),
            intent: (i) => i.feedback.style.use(tw('pl-8')),
          });
          return behavior.render;
        },
      })
    : undefined;

  const separator: Prototype<MenuSeparatorProps, MenuSeparatorExposes> | undefined = hooks.separator
    ? definePrototype<MenuSeparatorProps, MenuSeparatorExposes>({
        name: `brutalist-${slug}-separator`,
        modules: hooks.separator.modules,
        setup(def) {
          const behavior = hooks.separator!();
          def.feedback.style.use(tw('-mx-1 my-1 h-0.5 bg-border'));
          return behavior.render;
        },
      })
    : undefined;

  const checkboxItem = definePrototype<BrutalistMenuCheckboxItemProps, MenuCheckboxItemExposes>({
    name: `brutalist-${slug}-checkbox-item`,
    modules: hooks.checkboxItem.modules,
    setup(def) {
      const behavior = hooks.checkboxItem();
      setupBrutalistItemRules(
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
    name: `brutalist-${slug}-radio-group`,
    modules: hooks.radioGroup.modules,
    setup() {
      return hooks.radioGroup().render;
    },
  });

  const radioItem = definePrototype<BrutalistMenuRadioItemProps, MenuRadioItemExposes>({
    name: `brutalist-${slug}-radio-item`,
    modules: hooks.radioItem.modules,
    setup(def) {
      const behavior = hooks.radioItem();
      setupBrutalistItemRules(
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
    name: `brutalist-${slug}-sub`,
    modules: hooks.sub.modules,
    setup() {
      return hooks.sub().render;
    },
  });

  const subTrigger = definePrototype<BrutalistMenuSubTriggerProps, MenuSubTriggerExposes>({
    name: `brutalist-${slug}-sub-trigger`,
    modules: hooks.subTrigger.modules,
    setup(def) {
      const behavior = hooks.subTrigger();
      setupBrutalistItemRules(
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

  const subContent = definePrototype<MenuSubContentProps, MenuSubContentExposes>({
    name: `brutalist-${slug}-sub-content`,
    modules: hooks.subContent.modules,
    setup(def) {
      const behavior = hooks.subContent();
      const open = behavior.getState!('open')!;
      def.feedback.style.use(
        tw(
          `z-50 max-h-[var(--proto-ui-available-height)] min-w-32 overflow-x-hidden overflow-y-auto p-1 outline-none transition-none ${BRUTALIST_PANEL_TOKENS}`
        )
      );
      def.rule({
        when: (w) => w.state(open).eq(true),
        intent: (i) => i.feedback.style.use(tw('animate-in fade-in-0 zoom-in-95')),
      });
      def.rule({
        when: (w) => w.state(open).eq(false),
        intent: (i) => i.feedback.style.use(tw('animate-out fade-out-0 zoom-out-95')),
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
