import { definePrototype, tw } from '@proto.ui/core';
import { setupGlassCommand } from '../glass-command';
import {
  asAutocompleteTrigger,
  type AutocompleteTriggerProps,
  type AutocompleteTriggerExposes,
} from '@proto.ui/prototypes-base/autocomplete';

export type LiquidGlassAutocompleteTriggerProps = AutocompleteTriggerProps & {
  variant?: 'regular' | 'prominent';
  material?: 'auto' | 'opaque';
};

export default definePrototype<LiquidGlassAutocompleteTriggerProps, AutocompleteTriggerExposes>({
  name: 'liquid-glass-autocomplete-trigger',
  modules: asAutocompleteTrigger.modules,
  setup(def) {
    const behavior = asAutocompleteTrigger();
    const disabled = behavior.getState!('disabled')!;
    const focusVisible = behavior.getState!('focusVisible')!;
    setupGlassCommand(def, { disabled, focusVisible }, 'variant');

    return (renderer) => [
      renderer.r.slot(),
      renderer.el(
        'span',
        { style: tw('pointer-events-none flex size-4 shrink-0 items-center justify-center') },
        renderer.svg.root(
          {
            viewBox: '0 0 24 24',
            'aria-hidden': 'true',
            width: 14,
            height: 14,
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 2,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          },
          renderer.svg.path({ d: 'm6 9 6 6 6-6' })
        )
      ),
    ];
  },
});
