import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asSelectTrigger } from '@proto.ui/prototypes-base/select';
import { useBaseVisual } from './authoring-facts';
import type { LiquidGlassSelectTriggerProps, LiquidGlassSelectTriggerExposes } from './types';
import { setupSelectTriggerVisual } from './trigger-visual';

export default definePrototype({
  name: 'liquid-glass-select-trigger',
  setup() {
    const state = asSelectTrigger().stateHandles;
    if (!state)
      throw new Error('[liquid-glass-select-trigger] Required Base state handles are missing.');
    useBaseVisual((base) => setupSelectTriggerVisual(base, state));
    return (r) =>
      r.el('div', {}, [
        r.slot(),
        r.el(
          'span',
          { style: tw('pointer-events-none flex size-4 shrink-0 items-center justify-center') },
          [
            r.svg.root(
              {
                viewBox: '0 0 24 24',
                'aria-hidden': 'true',
                width: 16,
                height: 16,
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 2,
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
              },
              r.svg.path({ d: 'm7 15 5 5 5-5M7 9l5-5 5 5' })
            ),
          ]
        ),
      ]);
  },
}) as Prototype<LiquidGlassSelectTriggerProps, LiquidGlassSelectTriggerExposes>;
