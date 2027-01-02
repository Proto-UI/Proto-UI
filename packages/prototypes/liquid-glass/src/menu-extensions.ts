import { tw } from '@proto.ui/core/authoring';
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
import { setupLiquidGlassMenuPanel } from './menu-panel04';
import { MENU_TICKS } from './menu-family';
import { TICK, DASH } from './menu-mark';
import { menuInset, menuProfile, setupLiquidGlassMenuRow } from './menu-paint04';
import {
  MENU_INK_FAINT_FINE,
  MENU_LABEL,
  MENU_LABEL_FINE,
  MENU_LABEL_INK,
  MENU_SEPARATOR,
  MENU_SEPARATOR_FINE,
} from './overlay-surface';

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
    setupLabel(def, inset) {
      const { fine, usual } = menuProfile(def);
      def.rule({ when: () => true, style: tw(MENU_LABEL) });
      def.rule({ when: usual, style: tw(MENU_LABEL_INK) });
      def.rule({ when: fine, style: tw(MENU_LABEL_FINE) });
      def.rule({ when: (r) => fine(r) && usual(r), style: tw(MENU_INK_FAINT_FINE) });
      menuInset(def, inset, fine);
    },
    setupSeparator(def) {
      const { fine } = menuProfile(def);
      def.rule({ when: () => true, style: tw(MENU_SEPARATOR) });
      def.rule({ when: fine, style: tw(MENU_SEPARATOR_FINE) });
    },
    setupItem(def, states) {
      const highlight = states.highlighted;
      setupLiquidGlassMenuRow(def, states, (r) => highlight !== undefined && r.get(highlight));
      const { checked, indeterminate } = states;
      if (!checked) return;
      const count = (delta: number) =>
        def.action(delta > 0 ? 'addTick' : 'removeTick', (run) => {
          run.context.tryUpdate(MENU_TICKS, (prev) => ({ rows: prev.rows + delta }));
        });
      def.lifecycle.onMounted(count(1));
      def.lifecycle.onUnmounted(count(-1));
      return (r) => {
        const path = indeterminate && r.get(indeterminate) ? DASH : r.get(checked) ? TICK : null;
        return r.el('div', {}, [
          r.el(
            'span',
            { style: tw('pointer-events-none absolute left-[2px] flex size-4 items-center') },
            [
              path
                ? r.svg.root(
                    {
                      viewBox: '0 0 16 16',
                      'aria-hidden': 'true',
                      width: 16,
                      height: 16,
                      fill: 'none',
                      stroke: 'currentColor',
                      strokeWidth: 1.7,
                      strokeLinecap: 'round',
                      strokeLinejoin: 'round',
                    },
                    [r.svg.path({ d: path })]
                  )
                : null,
            ]
          ),
          r.slot(),
        ]);
      };
    },
    setupSubContent: setupLiquidGlassMenuPanel,
  });
}
