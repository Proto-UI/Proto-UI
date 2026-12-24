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
import {
  EDGE,
  MENU,
  MENU_INSET,
  MENU_INSET_MARK,
  MENU_LABEL,
  MENU_ROW,
  MENU_ROW_ACTIVE,
  MENU_SEPARATOR,
} from './overlay-surface';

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
  def.feedback.style.use(tw(MENU_ROW));
  def.rule({
    when: (w) => w.prop('inset').eq(false),
    intent: (i) => i.feedback.style.use(tw(MENU_INSET)),
  });
  def.rule({
    when: (w) => w.prop('inset').eq(true),
    intent: (i) => i.feedback.style.use(tw(MENU_INSET_MARK)),
  });
  def.rule({
    when: (w) => w.all(w.state(states.disabled).eq(false), w.prop('variant').eq('destructive')),
    intent: (i) => i.feedback.style.use(tw('text-destructive-ink')),
  });
  // Apple's normal red reaches only about 3.4:1 on the glass. It needs a host that
  // can say that nobody asked for more contrast; all others keep the strong red.
  def.rule({
    when: (w) =>
      w.all(
        w.state(states.disabled).eq(false),
        w.prop('variant').eq('destructive'),
        w.meta('preference.contrast').eq('no-preference')
      ),
    intent: (i) => i.feedback.style.use(tw('text-destructive')),
  });
  if (states.checked) {
    const { checked, indeterminate } = states;
    def.rule({
      when: (w) =>
        indeterminate
          ? w.any(w.state(checked).eq(true), w.state(indeterminate).eq(true))
          : w.state(checked).eq(true),
      intent: (i) => i.feedback.style.use(tw('font-semibold')),
    });
  }
  const { highlighted } = states;
  const activeCond = (w: WhenBuilder<StyledMenuItemProps>) =>
    highlighted
      ? w.any(w.state(states.focused).eq(true), w.state(highlighted).eq(true))
      : w.state(states.focused).eq(true);
  def.rule({
    when: (w) => w.all(w.state(states.disabled).eq(false), activeCond(w)),
    intent: (i) => i.feedback.style.use(tw(MENU_ROW_ACTIVE)),
  });
  // The fill takes contrast away, so the strong red comes back on it.
  def.rule({
    when: (w) =>
      w.all(w.prop('variant').eq('destructive'), w.state(states.disabled).eq(false), activeCond(w)),
    intent: (i) => i.feedback.style.use(tw('text-destructive-ink')),
  });
  def.rule({
    when: (w) => w.state(states.focusVisible).eq(true),
    intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS_INSET)),
  });
  def.rule({
    when: (w) => w.state(states.disabled).eq(true),
    intent: (i) => i.feedback.style.use(tw('text-disabled-foreground', COMMAND_DISABLED_FOCUSABLE)),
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
      def.feedback.style.use(tw(MENU_LABEL));
      def.rule({
        when: (w) => w.prop('inset').eq(false),
        intent: (i) => i.feedback.style.use(tw(MENU_INSET)),
      });
      def.rule({
        when: (w) => w.prop('inset').eq(true),
        intent: (i) => i.feedback.style.use(tw(MENU_INSET_MARK)),
      });
    },
    setupSeparator(def) {
      def.feedback.style.use(tw(MENU_SEPARATOR));
    },
    setupItem: setupLiquidGlassItemRules,
    setupSubContent(def, open) {
      def.props.define({
        material: { type: 'enum', options: ['auto', 'opaque'], empty: 'fallback' },
      });
      def.props.setDefaults({ material: 'auto' });
      def.feedback.style.use(
        tw(
          MENU,
          'z-50 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-x-hidden overflow-y-auto outline-none'
        )
      );
      // The glass draws its own edge. Without it the shape needs a line.
      def.rule({
        when: (w) =>
          w.any(
            w.meta('preference.contrast').eq('more'),
            w.meta('preference.forcedColors').eq('active')
          ),
        intent: (i) => i.feedback.style.use(tw(EDGE)),
      });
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
