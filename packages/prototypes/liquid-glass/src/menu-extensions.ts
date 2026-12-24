import { tw, type WhenBuilder } from '@proto.ui/core';
import {
  createStyledMenuExtensions,
  defineStyledMenuItemProps,
  type MenuCheckboxItemProps,
  type MenuExtensionHooks,
  type MenuRadioItemProps,
  type MenuSubContentProps,
  type MenuSubTriggerProps,
  type StyledMenuItemDef,
  type StyledMenuItemProps,
  type StyledMenuItemStates,
  type StyledMenuLabelProps,
} from '@proto.ui/prototypes-base/menu-primitives/styled';
import { COMMAND_DISABLED_FOCUSABLE, COMMAND_FOCUS_INSET } from './interactive-surface';

export type LiquidGlassMenuLabelProps = StyledMenuLabelProps;
export type LiquidGlassMenuCheckboxItemProps = MenuCheckboxItemProps & StyledMenuItemProps;
export type LiquidGlassMenuRadioItemProps = MenuRadioItemProps & StyledMenuItemProps;
export type LiquidGlassMenuSubTriggerProps = MenuSubTriggerProps & StyledMenuItemProps;
export type LiquidGlassMenuSubContentProps = MenuSubContentProps & {
  material?: 'auto' | 'opaque';
};
export type LiquidGlassMenuExtensionHooks = MenuExtensionHooks;

function setupLiquidGlassItemRules(
  def: StyledMenuItemDef,
  states: StyledMenuItemStates,
  defaultInset: boolean
) {
  defineStyledMenuItemProps(def, defaultInset);
  def.feedback.style.use(
    tw(
      'relative flex min-w-0 w-full items-center gap-2 rounded-lg pr-3 py-2 text-sm whitespace-normal wrap-anywhere text-start cursor-default select-none outline-none'
    )
  );
  def.rule({
    when: (w) => w.prop('inset').eq(false),
    intent: (i) => i.feedback.style.use(tw('pl-3')),
  });
  def.rule({
    when: (w) => w.prop('inset').eq(true),
    intent: (i) => i.feedback.style.use(tw('pl-9')),
  });
  def.rule({
    when: (w) => w.all(w.state(states.disabled).eq(false), w.prop('variant').eq('destructive')),
    intent: (i) => i.feedback.style.use(tw('text-destructive-ink')),
  });
  if (states.checked) {
    const { checked, indeterminate } = states;
    def.rule({
      when: (w) =>
        indeterminate
          ? w.any(w.state(checked).eq(true), w.state(indeterminate).eq(true))
          : w.state(checked).eq(true),
      intent: (i) => i.feedback.style.use(tw('font-medium')),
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
    intent: (i) => i.feedback.style.use(tw('bg-accent text-accent-foreground')),
  });
  def.rule({
    when: (w) =>
      w.all(w.state(states.disabled).eq(false), w.prop('variant').eq('destructive'), activeCond(w)),
    intent: (i) => i.feedback.style.use(tw('bg-destructive/10 text-destructive-ink')),
  });
  def.rule({
    when: (w) =>
      w.all(
        w.state(states.disabled).eq(false),
        w.prop('variant').eq('destructive'),
        w.meta('colorScheme').eq('dark'),
        activeCond(w)
      ),
    intent: (i) => i.feedback.style.use(tw('bg-destructive/20')),
  });
  def.rule({
    when: (w) => w.state(states.focusVisible).eq(true),
    intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS_INSET)),
  });
  def.rule({
    when: (w) => w.state(states.disabled).eq(true),
    intent: (i) => i.feedback.style.use(tw(`text-muted-foreground ${COMMAND_DISABLED_FOCUSABLE}`)),
  });
}

export function createLiquidGlassMenuExtensions(config: {
  slug: string;
  hooks: LiquidGlassMenuExtensionHooks;
}) {
  return createStyledMenuExtensions<LiquidGlassMenuSubContentProps>({
    family: 'liquid-glass',
    slug: config.slug,
    hooks: config.hooks,
    setupLabel(def) {
      def.feedback.style.use(tw('pr-3 py-1 text-xs font-medium text-muted-foreground'));
      def.rule({
        when: (w) => w.prop('inset').eq(false),
        intent: (i) => i.feedback.style.use(tw('pl-3')),
      });
      def.rule({
        when: (w) => w.prop('inset').eq(true),
        intent: (i) => i.feedback.style.use(tw('pl-9')),
      });
    },
    setupSeparator(def) {
      def.feedback.style.use(tw('mx-2 my-1 h-px bg-border'));
    },
    setupItem: setupLiquidGlassItemRules,
    setupSubContent(def, open) {
      def.props.define({
        material: { type: 'enum', options: ['auto', 'opaque'], empty: 'fallback' },
      });
      def.props.setDefaults({ material: 'auto' });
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
    },
  });
}
