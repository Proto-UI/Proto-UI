import { tw, type Definition, type ReadHandle, type ReadContext } from '@proto.ui/core/authoring';
import {
  createStyledMenuExtensions,
  defineStyledMenuItemProps,
  type MenuCheckboxItemProps,
  type MenuExtensionHooks,
  type MenuRadioItemProps,
  type MenuSubContentProps,
  type MenuSubTriggerProps,
  type StyledMenuItemProps,
  type StyledMenuLabelProps,
} from '@proto.ui/prototypes-base/menu-primitives/styled';
import { asHeldMenu } from './held-panel.proto';
import { MENU_TICKS, MENU_ROW_STATE } from './menu-family';
import { TICK, DASH } from './menu-mark';
import { COMMAND_DISABLED_FOCUSABLE, COMMAND_FOCUS_INSET } from './interactive-surface';
import {
  MENU_INK_FINE,
  MENU_INSET,
  MENU_INSET_FINE,
  MENU_INSET_ICON,
  MENU_INSET_ICON_FINE,
  MENU_INSET_TICK,
  MENU_INSET_TICK_FINE,
  MENU_INSET_TICK_ICON,
  MENU_INSET_TICK_ICON_FINE,
  MENU_ROW,
  MENU_ROW_ACTIVE,
  MENU_ROW_ACTIVE_FINE,
  MENU_ROW_ACTIVE_FINE_STRONG,
  MENU_ROW_FINE,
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
      const { inset, variant } = defineStyledMenuItemProps(def, false);
      const { fine, usual, contrast } = menuProfile(def);
      const {
        disabled,
        hovered,
        pressed,
        focused,
        focusVisible,
        highlighted,
        checked,
        indeterminate,
      } = states;
      const active = (r: ReadContext) =>
        !r.get(disabled) &&
        ((r.get(hovered) && r.get(focused)) ||
          r.get(pressed) ||
          r.get(focusVisible) ||
          !!(highlighted && r.get(highlighted)));
      const destructive = (r: ReadContext) => r.get(variant) === 'destructive' && !r.get(disabled);
      def.context.provide(MENU_ROW_STATE, (r) => ({ current: active(r) }));
      def.rule({ when: () => true, style: tw(MENU_ROW) });
      def.rule({ when: fine, style: tw(MENU_ROW_FINE) });
      def.rule({ when: active, style: tw(MENU_ROW_ACTIVE) });
      menuInset(def, inset, fine);
      def.rule({ when: destructive, style: tw('text-destructive-ink') });
      def.rule({ when: (r) => destructive(r) && usual(r), style: tw('text-destructive-glass') });
      def.rule({ when: (r) => destructive(r) && active(r), style: tw('text-destructive-ink') });
      def.rule({
        when: (r) => destructive(r) && active(r) && r.get(contrast) === 'more',
        style: tw('bg-fill/50'),
      });
      def.rule({ when: (r) => destructive(r) && fine(r), style: tw('text-secondary-foreground') });
      def.rule({ when: (r) => fine(r) && usual(r), style: tw(MENU_INK_FINE) });
      def.rule({ when: (r) => fine(r) && active(r), style: tw(MENU_ROW_ACTIVE_FINE_STRONG) });
      def.rule({ when: (r) => fine(r) && active(r) && usual(r), style: tw(MENU_ROW_ACTIVE_FINE) });
      def.rule({ when: (r) => r.get(focusVisible), style: tw(COMMAND_FOCUS_INSET) });
      def.rule({ when: (r) => r.get(disabled), style: tw(COMMAND_DISABLED_FOCUSABLE) });
      def.rule({
        when: (r) => r.get(disabled) && !(fine(r) && usual(r)),
        style: tw('text-muted-foreground'),
      });
      def.rule({
        when: (r) => r.get(disabled) && fine(r) && usual(r),
        style: tw(MENU_INK_FAINT_FINE),
      });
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
    setupSubContent(def, open) {
      asHeldMenu();
      def.context.provide(MENU_TICKS, () => ({ rows: 0 }));
      const { material } = def.props.define({
        material: { type: 'enum', options: ['auto', 'opaque'], default: 'auto', empty: 'fallback' },
      });
      const { fine, contrast } = menuProfile(def);
      const forced = def.meta.preference('preference.forcedColors');
      def.rule({
        when: () => true,
        style: tw(
          MENU,
          'z-50 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-x-hidden overflow-y-auto outline-none'
        ),
      });
      def.rule({ when: fine, style: tw(MENU_FINE) });
      def.rule({
        when: (r) => r.get(contrast) === 'more' || r.get(forced) === 'active',
        style: tw(EDGE),
      });
      def.view.material({ source: { kind: 'in-app-backdrop' } });
      const glass = (r: ReadContext) => r.get(material) === 'auto' && r.get(open);
      def.rule({ when: (r) => glass(r) && !fine(r), material: { intent: 'liquid-glass' } });
      def.rule({
        when: (r) => glass(r) && fine(r),
        material: { intent: 'liquid-glass', variant: 'frosted' },
      });
    },
  });
}

function menuProfile(def: Definition) {
  const profile = def.meta.preference('preference.controlProfile');
  const contrast = def.meta.preference('preference.contrast');
  return {
    contrast,
    fine: (r: ReadContext) => r.get(profile) === 'fine',
    usual: (r: ReadContext) => r.get(contrast) === 'no-preference',
  };
}
function menuInset(def: Definition, inset: ReadHandle<boolean>, fine: (r: ReadContext) => boolean) {
  const panel = def.context.consumeOptional(MENU_TICKS);
  const ticks = def.derive('tickColumn', (r) => {
    const ctx = r.get(panel);
    return ctx.kind === 'some' && ctx.value.rows > 0;
  });
  for (const [tick, icon, touch, pointer] of [
    [false, false, MENU_INSET, MENU_INSET_FINE],
    [false, true, MENU_INSET_ICON, MENU_INSET_ICON_FINE],
    [true, false, MENU_INSET_TICK, MENU_INSET_TICK_FINE],
    [true, true, MENU_INSET_TICK_ICON, MENU_INSET_TICK_ICON_FINE],
  ] as const) {
    const matches = (r: ReadContext) => r.get(ticks) === tick && r.get(inset) === icon;
    def.rule({ when: matches, style: tw(touch) });
    def.rule({ when: (r) => matches(r) && fine(r), style: tw(pointer) });
  }
}
