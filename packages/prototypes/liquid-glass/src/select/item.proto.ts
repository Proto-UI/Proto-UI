import { definePrototype, tw } from '@proto.ui/core';
import { asSelectItem } from '@proto.ui/prototypes-base/select';
import { COMMAND_DISABLED } from '../interactive-surface';
import { renderMenuMark } from '../menu-mark';
import type { LiquidGlassSelectItemProps, LiquidGlassSelectItemExposes } from './types';
import { pointerForm } from '../control-profile';
import {
  MENU_INSET_FINE,
  MENU_INSET_TICK,
  MENU_ROW,
  MENU_ROW_ACTIVE,
  MENU_ROW_ACTIVE_FINE,
  MENU_ROW_FINE,
} from '../overlay-surface';

export default definePrototype<LiquidGlassSelectItemProps, LiquidGlassSelectItemExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'liquid-glass-select-item',
  setup(def) {
    const state = asSelectItem().stateHandles;
    if (!state)
      throw new Error('[liquid-glass-select-item] Required Base state handles are missing.');
    const { active, hovered, pressed, selected, focusVisible, disabled } = state;
    def.feedback.style.use(tw(MENU_ROW, MENU_INSET_TICK));
    pointerForm(def, `${MENU_ROW_FINE} ${MENU_INSET_FINE}`);
    // Opening moves focus to the first row. Like Apple, a row shows its fill only
    // under the pointer or once the keyboard is in use.
    def.rule({
      when: (w) =>
        w.all(
          w.state(disabled).eq(false),
          w.any(
            w.all(w.state(hovered).eq(true), w.state(active).eq(true)),
            w.state(pressed).eq(true),
            w.state(focusVisible).eq(true)
          )
        ),
      intent: (i) => i.feedback.style.use(tw(MENU_ROW_ACTIVE)),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(disabled).eq(false),
          w.any(
            w.all(w.state(hovered).eq(true), w.state(active).eq(true)),
            w.state(pressed).eq(true),
            w.state(focusVisible).eq(true)
          ),
          w.meta('preference.controlProfile').eq('fine')
        ),
      intent: (i) => i.feedback.style.use(tw(MENU_ROW_ACTIVE_FINE)),
    });
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) =>
        i.feedback.style.use(tw('forced-colors-focus-outline ring-2 ring-ring ring-inset')),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_DISABLED, 'text-muted-foreground')),
    });
    return renderMenuMark(def, selected);
  },
});
