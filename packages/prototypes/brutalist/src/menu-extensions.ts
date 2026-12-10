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
import { BRUTALIST_PANEL_TOKENS } from './style';

const ITEM_BASE_TOKENS =
  'relative flex w-full cursor-default select-none items-center gap-2 rounded-base border-2 border-transparent bg-secondary-background pr-2 py-1.5 text-left font-sans font-medium text-sm text-foreground outline-none';

export type BrutalistMenuLabelProps = StyledMenuLabelProps;
export type BrutalistMenuCheckboxItemProps = MenuCheckboxItemProps & StyledMenuItemProps;
export type BrutalistMenuRadioItemProps = MenuRadioItemProps & StyledMenuItemProps;
export type BrutalistMenuSubTriggerProps = MenuSubTriggerProps & StyledMenuItemProps;
export type BrutalistMenuExtensionHooks = MenuExtensionHooks;

function setupBrutalistItemRules(
  def: StyledMenuItemDef,
  states: StyledMenuItemStates,
  defaultInset: boolean
) {
  defineStyledMenuItemProps(def, defaultInset);
  def.feedback.style.use(tw(ITEM_BASE_TOKENS));
  def.rule({
    when: (w) => w.prop('inset').eq(false),
    intent: (i) => i.feedback.style.use(tw('pl-2')),
  });
  def.rule({
    when: (w) => w.prop('inset').eq(true),
    intent: (i) => i.feedback.style.use(tw('pl-8')),
  });
  def.rule({
    when: (w) => w.prop('variant').eq('destructive'),
    intent: (i) => i.feedback.style.use(tw('text-destructive-ink')),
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
      ? w.any(
          w.state(states.focused).eq(true),
          w.state(states.focusVisible).eq(true),
          w.state(highlighted).eq(true)
        )
      : w.any(w.state(states.focused).eq(true), w.state(states.focusVisible).eq(true));
  def.rule({
    when: (w) => w.all(w.prop('variant').eq('default'), activeCond(w)),
    intent: (i) => i.feedback.style.use(tw('bg-main text-main-foreground border-black')),
  });
  def.rule({
    when: (w) => w.all(w.prop('variant').eq('destructive'), activeCond(w)),
    intent: (i) =>
      i.feedback.style.use(tw('bg-destructive text-destructive-foreground border-black')),
  });
  def.rule({
    when: (w) => w.state(states.disabled).eq(true),
    intent: (i) =>
      i.feedback.style.use(tw('pointer-events-none bg-secondary-background text-muted-foreground')),
  });
}

export function createBrutalistMenuExtensions(config: {
  slug: string;
  hooks: BrutalistMenuExtensionHooks;
}) {
  return createStyledMenuExtensions({
    family: 'brutalist',
    slug: config.slug,
    hooks: config.hooks,
    setupLabel(def) {
      def.feedback.style.use(tw('pr-2 py-1.5 text-sm font-heading font-bold'));
      def.rule({
        when: (w) => w.prop('inset').eq(false),
        intent: (i) => i.feedback.style.use(tw('pl-2')),
      });
      def.rule({
        when: (w) => w.prop('inset').eq(true),
        intent: (i) => i.feedback.style.use(tw('pl-8')),
      });
    },
    setupSeparator(def) {
      def.feedback.style.use(tw('-mx-1 my-1 h-0.5 bg-border'));
    },
    setupItem: setupBrutalistItemRules,
    setupSubContent(def, open) {
      def.feedback.style.use(
        tw(
          `z-50 max-h-[var(--proto-ui-available-height)] min-w-32 overflow-x-hidden overflow-y-auto p-1 outline-none transition-none ${BRUTALIST_PANEL_TOKENS}`
        )
      );
      def.rule({
        when: (w) =>
          w.all(w.state(open).eq(true), w.not(w.meta('preference.reducedMotion').eq('reduce'))),
        intent: (i) => i.feedback.style.use(tw('animate-in fade-in-0 zoom-in-95')),
      });
      def.rule({
        when: (w) =>
          w.all(w.state(open).eq(false), w.not(w.meta('preference.reducedMotion').eq('reduce'))),
        intent: (i) => i.feedback.style.use(tw('animate-out fade-out-0 zoom-out-95')),
      });
      def.rule({
        when: (w) => w.meta('preference.reducedMotion').eq('reduce'),
        intent: (i) => i.feedback.style.use(tw('animate-none transition-none')),
      });
    },
  });
}
