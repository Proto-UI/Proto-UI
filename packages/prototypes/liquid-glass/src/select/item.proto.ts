import { definePrototype, tw } from '@proto.ui/core';
import { asSelectItem } from '@proto.ui/prototypes-base/select';
import { pointerForm } from '../control-profile';
import { COMMAND_DISABLED } from '../interactive-surface';
import { renderMenuMark } from '../menu-mark';
import { finishMenuRowPaint, setupMenuRowPaint } from '../menu-row';
import { MENU_INSET_TICK, MENU_INSET_TICK_FINE } from '../overlay-surface';
import type { LiquidGlassSelectItemProps, LiquidGlassSelectItemExposes } from './types';

/** A row of the menu, in a list whose rows all have a place for the tick. */
export default definePrototype<LiquidGlassSelectItemProps, LiquidGlassSelectItemExposes>({
  name: 'liquid-glass-select-item',
  setup(def) {
    const state = asSelectItem().stateHandles;
    if (!state)
      throw new Error('[liquid-glass-select-item] Required Base state handles are missing.');
    const { active: focused, hovered, pressed, selected, focusVisible, disabled } = state;
    const row = { disabled, focused, focusVisible, hovered, pressed };
    const active = setupMenuRowPaint(def, row, true);
    def.feedback.style.use(tw(MENU_INSET_TICK));
    pointerForm(def, MENU_INSET_TICK_FINE);
    finishMenuRowPaint(def, row, active, COMMAND_DISABLED);
    return renderMenuMark(def, selected);
  },
});
