import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupSearchGlass } from '../search-primitives/trigger';
import { asAutocompleteTrigger } from '@proto.ui/prototypes-base/autocomplete/trigger/proto';
import type { AutocompleteTriggerProps } from '@proto.ui/prototypes-base/autocomplete/trigger/proto';

export type LiquidGlassAutocompleteTriggerProps = AutocompleteTriggerProps & {
  variant?: 'regular' | 'prominent';
  material?: 'auto' | 'opaque';
};

export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'liquid-glass-autocomplete-trigger',
  setup(def) {
    const props = def.props.define({
      variant: {
        type: 'enum',
        options: ['regular', 'prominent'] as const,
        default: 'regular',
        empty: 'fallback',
      },
    });
    const behavior = asAutocompleteTrigger();
    setupSearchGlass(def, behavior, props.variant);

    return (renderer) => [
      renderer.slot(),
      renderer.el(
        'span',
        { style: tw('pointer-events-none flex size-4 shrink-0 items-center justify-center') },
        [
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
          ),
        ]
      ),
    ];
  },
});
