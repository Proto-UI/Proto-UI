import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asSelectItem } from '@proto.ui/prototypes-base/select';
import { pointerForm } from '../control-profile';
import { COMMAND_DISABLED } from '../interactive-surface';
import { finishMenuRowPaint, setupMenuRowPaint } from '../menu-row';
import { MENU_INSET_TICK, MENU_INSET_TICK_FINE } from '../overlay-surface';
import { baseFact, useBaseVisual } from './authoring-facts';
import type { LiquidGlassSelectItemProps, LiquidGlassSelectItemExposes } from './types';

const TICK = 'm2.7 8.5 3.5 4 5.9-9';

/** A row of the menu, in a list whose rows all have a place for the tick. */
export default definePrototype({
  name: 'liquid-glass-select-item',
  setup(def) {
    const state = asSelectItem().stateHandles;
    if (!state)
      throw new Error('[liquid-glass-select-item] Required Base state handles are missing.');
    const { active: focused, hovered, pressed, selected, focusVisible, disabled } = state;
    const selectedFact = baseFact(def, 'selected', selected, true);
    useBaseVisual((base) => {
      const row = { disabled, focused, focusVisible, hovered, pressed };
      const active = setupMenuRowPaint(base, row, true);
      base.feedback.style.use(tw(MENU_INSET_TICK));
      pointerForm(base, MENU_INSET_TICK_FINE);
      finishMenuRowPaint(base, row, active, COMMAND_DISABLED);
    });
    return (r) =>
      r.el('div', {}, [
        r.el(
          'span',
          { style: tw('pointer-events-none absolute left-[2px] flex size-4 items-center') },
          [
            r.get(selectedFact)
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
                  r.svg.path({ d: TICK })
                )
              : null,
          ]
        ),
        r.slot(),
      ]);
  },
}) as unknown as Prototype<LiquidGlassSelectItemProps, LiquidGlassSelectItemExposes>;
