import { tw, type WhenBuilder } from '@proto.ui/core';
import {
  createStyledMenuExtensions,
  defineStyledMenuItemProps,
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
  defineStyledMenuItemProps(def, defaultInset);
  def.feedback.style.use(
    tw(
      'relative flex min-w-0 w-full items-center gap-[8px] pr-[20px] py-[3px] text-[14px] font-normal leading-[20px] text-foreground whitespace-nowrap text-start cursor-pointer select-none'
    )
  );
  def.rule({
    when: (w) => w.prop('inset').eq(false),
    intent: (i) => i.feedback.style.use(tw('pl-[20px]')),
  });
  def.rule({
    when: (w) => w.prop('inset').eq(true),
    intent: (i) => i.feedback.style.use(tw('pl-9')),
  });
  def.rule({
    when: (w) => w.all(w.state(states.disabled).eq(false), w.prop('variant').eq('destructive')),
    intent: (i) => i.feedback.style.use(tw('text-destructive')),
  });
  if (states.checked) {
    const { checked, indeterminate } = states;
    def.rule({
      when: (w) =>
        indeterminate
          ? w.any(w.state(checked).eq(true), w.state(indeterminate).eq(true))
          : w.state(checked).eq(true),
      intent: (i) => i.feedback.style.use(tw('font-bold')),
    });
  }
  const { highlighted } = states;
  const activeCond = (w: WhenBuilder<StyledMenuItemProps>) =>
    highlighted
      ? w.any(w.state(states.focused).eq(true), w.state(highlighted).eq(true))
      : w.state(states.focused).eq(true);
  def.rule({
    when: (w) =>
      w.all(w.state(states.disabled).eq(false), w.prop('variant').eq('default'), activeCond(w)),
    intent: (i) =>
      i.feedback.style.use(tw('bg-[linear-gradient(#08c,#0077b3)] text-primary-foreground')),
  });
  def.rule({
    when: (w) =>
      w.all(w.state(states.disabled).eq(false), w.prop('variant').eq('destructive'), activeCond(w)),
    intent: (i) =>
      i.feedback.style.use(
        tw('bg-[#da4f49_linear-gradient(#ee5f5b,#bd362f)_0_0_repeat-x] text-primary-foreground')
      ),
  });
  def.rule({
    when: (w) => w.state(states.focusVisible).eq(true),
    intent: (i) => i.feedback.style.use(tw('ring-2 ring-ring ring-inset')),
  });
  def.rule({
    when: (w) => w.state(states.disabled).eq(true),
    intent: (i) => i.feedback.style.use(tw('text-[#999] cursor-default')),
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
    setupLabel(def) {
      def.feedback.style.use(
        tw(
          'block pr-[20px] py-[3px] text-[11px] font-bold leading-[20px] text-paint-[#999_0_1px_0_rgb(255_255_255/50%)] uppercase'
        )
      );
      def.rule({
        when: (w) => w.prop('inset').eq(false),
        intent: (i) => i.feedback.style.use(tw('pl-[20px]')),
      });
      def.rule({
        when: (w) => w.prop('inset').eq(true),
        intent: (i) => i.feedback.style.use(tw('pl-9')),
      });
    },
    setupSeparator(def) {
      def.feedback.style.use(
        tw('mx-[1px] my-[9px] h-[1px] overflow-hidden bg-[#e5e5e5] border-b border-b-[#fff]')
      );
    },
    setupItem: setupDuostrapItemRules,
    setupSubContent(def) {
      def.props.setDefaults({ side: 'right', align: 'start', sideOffset: 2 });
      def.feedback.style.use(
        tw(
          'z-[1000] min-w-[160px] max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto rounded-[6px] border border-[rgb(0_0_0/20%)] bg-background bg-clip-padding text-foreground py-[5px] shadow-[0_5px_10px_rgb(0_0_0/20%)]'
        )
      );
    },
  });
}
