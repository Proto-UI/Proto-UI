import { definePrototype } from '@proto.ui/core';
import { tw, type ReadContext } from '@proto.ui/core/authoring';
import {
  createStyledMenuExtensions,
  defineStyledMenuItemProps,
  type MenuSubContentProps,
  type MenuSubContentExposes,
  type MenuCheckboxItemProps,
  type MenuExtensionHooks,
  type MenuRadioItemProps,
  type MenuSubTriggerProps,
  type StyledMenuItemDef,
  type StyledMenuItemProps,
  type StyledMenuItemStates,
  type StyledMenuLabelProps,
} from '@proto.ui/prototypes-base/menu-primitives/styled';

export type DuostrapMenuLabelProps = StyledMenuLabelProps;
export type DuostrapMenuCheckboxItemProps = MenuCheckboxItemProps & StyledMenuItemProps;
export type DuostrapMenuRadioItemProps = MenuRadioItemProps & StyledMenuItemProps;
export type DuostrapMenuSubTriggerProps = MenuSubTriggerProps & StyledMenuItemProps;
export type DuostrapMenuExtensionHooks = MenuExtensionHooks;

function setupDuostrapItemRules(
  def: StyledMenuItemDef,
  states: StyledMenuItemStates,
  defaultInset: boolean
) {
  const { variant, inset } = defineStyledMenuItemProps(def, defaultInset);
  def.rule({
    when: () => true,
    style: tw(
      'relative flex min-w-0 w-full items-center gap-[8px] pr-[20px] py-[3px] text-[14px] font-normal leading-[20px] text-foreground whitespace-nowrap text-start cursor-pointer select-none'
    ),
  });
  def.rule({
    when: (w) => w.get(inset) === false,
    style: tw('pl-[20px]'),
  });
  def.rule({
    when: (w) => w.get(inset) === true,
    style: tw('pl-9'),
  });
  def.rule({
    when: (w) => !w.get(states.disabled) && w.get(variant) === 'destructive',
    style: tw('text-destructive'),
  });
  if (states.checked) {
    const { checked, indeterminate } = states;
    def.rule({
      when: (w) => (indeterminate ? w.get(checked) || w.get(indeterminate) : w.get(checked)),
      style: tw('font-bold'),
    });
  }
  const { highlighted } = states;
  const activeCond = (w: ReadContext) =>
    highlighted ? w.get(states.focused) || w.get(highlighted) : w.get(states.focused);
  def.rule({
    when: (w) => !w.get(states.disabled) && w.get(variant) === 'default' && activeCond(w),
    style: tw('bg-[linear-gradient(#08c,#0077b3)] text-primary-foreground'),
  });
  def.rule({
    when: (w) => !w.get(states.disabled) && w.get(variant) === 'destructive' && activeCond(w),
    style: tw('bg-[#da4f49_linear-gradient(#ee5f5b,#bd362f)_0_0_repeat-x] text-primary-foreground'),
  });
  def.rule({
    when: (w) => w.get(states.focusVisible),
    style: tw('ring-2 ring-ring ring-inset'),
  });
  def.rule({
    when: (w) => w.get(states.disabled),
    style: tw('text-[#999] cursor-default'),
  });
}

export function createDuostrapMenuExtensions(config: {
  slug: string;
  hooks: DuostrapMenuExtensionHooks;
}) {
  return createStyledMenuExtensions({
    family: 'duostrap',
    slug: config.slug,
    hooks: config.hooks,
    setupLabel(def, inset) {
      def.rule({
        when: () => true,
        style: tw(
          'block pr-[20px] py-[3px] text-[11px] font-bold leading-[20px] text-paint-[#999_0_1px_0_rgb(255_255_255/50%)] uppercase'
        ),
      });
      def.rule({
        when: (w) => w.get(inset) === false,
        style: tw('pl-[20px]'),
      });
      def.rule({
        when: (w) => w.get(inset) === true,
        style: tw('pl-9'),
      });
    },
    setupSeparator(def) {
      def.rule({
        when: () => true,
        style: tw(
          'mx-[1px] my-[9px] h-[1px] overflow-hidden bg-[#e5e5e5] border-b border-b-[#fff]'
        ),
      });
    },
    setupItem: setupDuostrapItemRules,
    subContent: definePrototype<MenuSubContentProps, MenuSubContentExposes>({
      name: `duostrap-${config.slug}-sub-content`,
      modules: config.hooks.subContent.modules,
      setup(def) {
        const behavior = config.hooks.subContent();
        def.props.setDefaults({ side: 'right', align: 'start', sideOffset: 2 });
        def.feedback.style.use(
          tw(
            'z-[1000] min-w-[160px] max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto rounded-[6px] border border-[rgb(0_0_0/20%)] bg-background bg-clip-padding text-foreground py-[5px] shadow-[0_5px_10px_rgb(0_0_0/20%)]'
          )
        );
        return behavior.render;
      },
    }),
  });
}
