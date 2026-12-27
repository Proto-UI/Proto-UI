import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAutocompleteTrigger } from '@proto.ui/prototypes-base/autocomplete/trigger/proto';
import {
  BRUTALIST_CONTROL_TOKENS,
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_MOTION_HIT_TOKENS,
  BRUTALIST_PRESS_TOKENS,
  BRUTALIST_ACTION_MOTION_TOKENS,
} from '../style';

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
  name: 'brutalist-autocomplete-trigger',
  setup(def) {
    const motion = def.meta.preference('preference.reducedMotion');
    const { disabled, focusVisible, pressed, hovered } = asAutocompleteTrigger();

    def.rule({
      when: () => true,
      style: tw(
        BRUTALIST_CONTROL_TOKENS,
        'h-10 shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-sm whitespace-nowrap select-none cursor-pointer outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(motion) === 'no-preference',
      style: tw(BRUTALIST_ACTION_MOTION_TOKENS),
    });
    def.rule({
      when: (read) => read.get(motion) !== 'no-preference',
      style: tw('transition-none'),
    });
    def.rule({
      when: (read) => read.get(hovered) && !read.get(disabled),
      style: tw('bg-main text-main-foreground'),
    });
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled),
      style: tw(BRUTALIST_PRESS_TOKENS, BRUTALIST_MOTION_HIT_TOKENS),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(BRUTALIST_FOCUS_TOKENS),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(BRUTALIST_DISABLED_TOKENS, 'cursor-not-allowed shadow-none'),
    });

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
