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

export type DuostrapMenuLabelProps = MenuLabelProps & { inset?: boolean };
export type DuostrapMenuCheckboxItemProps = MenuCheckboxItemProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};
export type DuostrapMenuRadioItemProps = MenuRadioItemProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};
export type DuostrapMenuSubTriggerProps = MenuSubTriggerProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};

export type DuostrapMenuExtensionHooks = {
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

function setupDuostrapItemRules(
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
      'relative flex min-w-0 w-full items-center gap-[8px] px-[20px] py-[3px] text-[14px] font-normal leading-[20px] text-foreground whitespace-nowrap text-start cursor-pointer select-none'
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
      intent: (i: any) => i.feedback.style.use(tw('font-bold')),
    });
  }
  const activeCond = (w: any) =>
    states.highlighted
      ? w.any(w.state(states.focused).eq(true), w.state(states.highlighted).eq(true))
      : w.state(states.focused).eq(true);
  def.rule({
    when: (w: any) =>
      w.all(w.state(states.disabled).eq(false), w.prop('variant').eq('default'), activeCond(w)),
    intent: (i: any) =>
      i.feedback.style.use(tw('bg-[linear-gradient(#08c,#0077b3)] text-primary-foreground')),
  });
  def.rule({
    when: (w: any) =>
      w.all(w.state(states.disabled).eq(false), w.prop('variant').eq('destructive'), activeCond(w)),
    intent: (i: any) =>
      i.feedback.style.use(
        tw('bg-[#da4f49_linear-gradient(#ee5f5b,#bd362f)_0_0_repeat-x] text-primary-foreground')
      ),
  });
  def.rule({
    when: (w: any) => w.state(states.focusVisible).eq(true),
    intent: (i: any) => i.feedback.style.use(tw('ring-2 ring-ring ring-inset')),
  });
  def.rule({
    when: (w: any) => w.state(states.disabled).eq(true),
    intent: (i: any) => i.feedback.style.use(tw('text-[#999] cursor-default')),
  });
}

export function createDuostrapMenuExtensions(config: {
  slug: string;
  hooks: DuostrapMenuExtensionHooks;
}) {
  const { slug, hooks } = config;

  const group: Prototype<MenuGroupProps, MenuGroupExposes> | undefined = hooks.group
    ? definePrototype<MenuGroupProps, MenuGroupExposes>({
        name: `duostrap-${slug}-group`,
        modules: hooks.group.modules,
        setup() {
          return hooks.group!().render;
        },
      })
    : undefined;

  const label: Prototype<DuostrapMenuLabelProps, MenuLabelExposes> | undefined = hooks.label
    ? definePrototype<DuostrapMenuLabelProps, MenuLabelExposes>({
        name: `duostrap-${slug}-label`,
        modules: hooks.label.modules,
        setup(def) {
          def.props.define({ inset: { type: 'boolean', empty: 'fallback' } });
          def.props.setDefaults({ inset: false });
          const behavior = hooks.label!();
          def.feedback.style.use(
            tw(
              'block px-[20px] py-[3px] text-[11px] font-bold leading-[20px] text-paint-[#999_0_1px_0_rgb(255_255_255/50%)] uppercase'
            )
          );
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
        name: `duostrap-${slug}-separator`,
        modules: hooks.separator.modules,
        setup(def) {
          const behavior = hooks.separator!();
          def.feedback.style.use(
            tw('mx-[1px] my-[9px] h-[1px] overflow-hidden bg-[#e5e5e5] border-b border-b-[#fff]')
          );
          return behavior.render;
        },
      })
    : undefined;

  const checkboxItem = definePrototype<DuostrapMenuCheckboxItemProps, MenuCheckboxItemExposes>({
    name: `duostrap-${slug}-checkbox-item`,
    modules: hooks.checkboxItem.modules,
    setup(def) {
      const behavior = hooks.checkboxItem();
      setupDuostrapItemRules(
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
    name: `duostrap-${slug}-radio-group`,
    modules: hooks.radioGroup.modules,
    setup() {
      return hooks.radioGroup().render;
    },
  });

  const radioItem = definePrototype<DuostrapMenuRadioItemProps, MenuRadioItemExposes>({
    name: `duostrap-${slug}-radio-item`,
    modules: hooks.radioItem.modules,
    setup(def) {
      const behavior = hooks.radioItem();
      setupDuostrapItemRules(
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
    name: `duostrap-${slug}-sub`,
    modules: hooks.sub.modules,
    setup() {
      return hooks.sub().render;
    },
  });

  const subTrigger = definePrototype<DuostrapMenuSubTriggerProps, MenuSubTriggerExposes>({
    name: `duostrap-${slug}-sub-trigger`,
    modules: hooks.subTrigger.modules,
    setup(def) {
      const behavior = hooks.subTrigger();
      setupDuostrapItemRules(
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
    name: `duostrap-${slug}-sub-content`,
    modules: hooks.subContent.modules,
    setup(def) {
      const behavior = hooks.subContent();
      def.props.setDefaults({ side: 'right', align: 'start', sideOffset: 2 });
      def.feedback.style.use(
        tw(
          'z-[1000] min-w-[160px] max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto rounded-[6px] border border-[rgb(0_0_0/20%)] bg-background bg-clip-padding text-foreground py-[5px] shadow-[0_5px_10px_rgb(0_0_0/20%)]'
        )
      );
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
