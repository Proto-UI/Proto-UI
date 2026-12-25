import { tw, type RenderFn, type WhenBuilder } from '@proto.ui/core';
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
import { asHeldMenu } from './held-panel.proto';
import { renderMenuMark } from './menu-mark';
import { COMMAND_DISABLED_FOCUSABLE, COMMAND_FOCUS_INSET } from './interactive-surface';
import {
  EDGE,
  MENU,
  MENU_INSET,
  MENU_INSET_ICON,
  MENU_INSET_TICK,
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
): RenderFn | void {
  defineStyledMenuItemProps(def, defaultInset);
  def.feedback.style.use(tw(MENU_ROW));
  if (states.checked) {
    // The place of the mark is part of the row, so its label always lines up.
    def.feedback.style.use(tw(MENU_INSET_TICK));
  } else {
    def.rule({
      when: (w) => w.prop('inset').eq(false),
      intent: (i) => i.feedback.style.use(tw(MENU_INSET)),
    });
    def.rule({
      when: (w) => w.prop('inset').eq(true),
      intent: (i) => i.feedback.style.use(tw(MENU_INSET_ICON)),
    });
  }
  def.rule({
    when: (w) => w.all(w.state(states.disabled).eq(false), w.prop('variant').eq('destructive')),
    intent: (i) => i.feedback.style.use(tw('text-destructive-ink')),
  });
  // Apple's normal red reaches only about 3.6:1 on the glass. It needs a host that
  // can say that nobody asked for more contrast; all others keep the strong red.
  def.rule({
    when: (w) =>
      w.all(
        w.state(states.disabled).eq(false),
        w.prop('variant').eq('destructive'),
        w.meta('preference.contrast').eq('no-preference')
      ),
    intent: (i) => i.feedback.style.use(tw('text-destructive-glass')),
  });
  const { highlighted } = states;
  // Opening moves focus to the first row. Like Apple, a row shows its fill only under
  // the pointer, once the keyboard is in use, or while its submenu is open.
  const activeCond = (w: WhenBuilder<StyledMenuItemProps>) => {
    const pointed = w.all(w.state(states.hovered).eq(true), w.state(states.focused).eq(true));
    const held = w.state(states.pressed).eq(true);
    const keyboard = w.state(states.focusVisible).eq(true);
    return highlighted
      ? w.any(pointed, held, keyboard, w.state(highlighted).eq(true))
      : w.any(pointed, held, keyboard);
  };
  def.rule({
    when: (w) => w.all(w.state(states.disabled).eq(false), activeCond(w)),
    intent: (i) => i.feedback.style.use(tw(MENU_ROW_ACTIVE)),
  });
  // The fill takes contrast away, so the strong red comes back on it. That is our
  // choice for contrast; how Apple draws this row is not measured yet.
  def.rule({
    when: (w) =>
      w.all(w.prop('variant').eq('destructive'), w.state(states.disabled).eq(false), activeCond(w)),
    intent: (i) => i.feedback.style.use(tw('text-destructive-ink')),
  });
  // Half the fill lets the strong red reach 4.5:1 for people who ask for contrast.
  def.rule({
    when: (w) =>
      w.all(
        w.prop('variant').eq('destructive'),
        w.state(states.disabled).eq(false),
        activeCond(w),
        w.meta('preference.contrast').eq('more')
      ),
    intent: (i) => i.feedback.style.use(tw('bg-fill/50')),
  });
  def.rule({
    when: (w) => w.state(states.focusVisible).eq(true),
    intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS_INSET)),
  });
  def.rule({
    when: (w) => w.state(states.disabled).eq(true),
    intent: (i) => i.feedback.style.use(tw('text-muted-foreground', COMMAND_DISABLED_FOCUSABLE)),
  });
  return states.checked ? renderMenuMark(def, states.checked, states.indeterminate) : undefined;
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
        intent: (i) => i.feedback.style.use(tw(MENU_INSET_ICON)),
      });
    },
    setupSeparator(def) {
      def.feedback.style.use(tw(MENU_SEPARATOR));
    },
    setupItem: setupLiquidGlassItemRules,
    setupSubContent(def, open) {
      asHeldMenu();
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
