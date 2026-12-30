import { tw } from '@proto.ui/core';
import {
  createStyledMenuExtensions,
  type MenuCheckboxItemProps,
  type MenuExtensionHooks,
  type MenuRadioItemProps,
  type MenuSubContentProps,
  type MenuSubTriggerProps,
  type StyledMenuItemProps,
  type StyledMenuLabelProps,
} from '@proto.ui/prototypes-base/menu-primitives/styled';
import { asHeldMenu } from './held-panel.proto';
import { pointerForm } from './control-profile';
import {
  EDGE,
  MENU,
  MENU_FINE,
  MENU_INK_FAINT_FINE,
  MENU_LABEL,
  MENU_LABEL_FINE,
  MENU_LABEL_INK,
  MENU_SEPARATOR,
  MENU_SEPARATOR_FINE,
} from './overlay-surface';
import { setupMenuInset, setupMenuPanel, setupMenuRow } from './menu-row';

export type LiquidGlassMenuLabelProps = StyledMenuLabelProps;
export type LiquidGlassMenuCheckboxItemProps = MenuCheckboxItemProps & StyledMenuItemProps;
export type LiquidGlassMenuRadioItemProps = MenuRadioItemProps & StyledMenuItemProps;
export type LiquidGlassMenuSubTriggerProps = MenuSubTriggerProps & StyledMenuItemProps;
export type LiquidGlassMenuSubContentProps = MenuSubContentProps & {
  material?: 'auto' | 'opaque';
};
export type LiquidGlassMenuExtensionHooks = MenuExtensionHooks;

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
        when: (w) => w.meta('preference.contrast').eq('no-preference'),
        intent: (i) => i.feedback.style.use(tw(MENU_LABEL_INK)),
      });
      pointerForm(def, MENU_LABEL_FINE);
      def.rule({
        when: (w) =>
          w.all(
            w.meta('preference.controlProfile').eq('fine'),
            w.meta('preference.contrast').eq('no-preference')
          ),
        intent: (i) => i.feedback.style.use(tw(MENU_INK_FAINT_FINE)),
      });
      setupMenuInset(def);
    },
    setupSeparator(def) {
      def.feedback.style.use(tw(MENU_SEPARATOR));
      pointerForm(def, MENU_SEPARATOR_FINE);
    },
    setupItem: setupMenuRow,
    setupSubContent(def, open) {
      asHeldMenu();
      setupMenuPanel(def);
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
      pointerForm(def, MENU_FINE);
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
