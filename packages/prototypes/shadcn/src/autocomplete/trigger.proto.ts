import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAutocompleteTrigger } from '@proto.ui/prototypes-base/autocomplete/trigger/proto';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const TRIGGER_PROFILES = {
  vega: {
    base: 'h-9 px-3 rounded-md border-input bg-background text-sm shadow-xs',
    focus: 'border-ring ring-3 ring-ring/50',
  },
  nova: {
    base: 'h-8 px-2.5 rounded-lg border-input bg-background text-sm',
    focus: 'border-ring ring-3 ring-ring/50',
  },
  maia: {
    base: 'h-9 px-3 rounded-[var(--pui-radius-4xl)] border-input bg-input/30 text-sm',
    focus: 'border-ring ring-3 ring-ring/50',
  },
  lyra: {
    base: 'h-8 px-2.5 rounded-none border-input bg-background text-xs',
    focus: 'border-ring ring-1 ring-ring/50',
  },
  mira: {
    base: 'h-7 px-2 rounded-md border-input bg-input/20 text-xs leading-relaxed',
    focus: 'border-ring ring-2 ring-ring/30',
  },
  luma: {
    base: 'h-9 px-3 rounded-[var(--pui-radius-4xl)] border-transparent bg-input/50 text-sm',
    focus: 'border-ring ring-3 ring-ring/30',
  },
  sera: {
    base: 'h-10 px-3 rounded-none border-input bg-transparent text-xs',
    focus: 'border-ring',
  },
  rhea: {
    base: 'h-8 px-2.5 rounded-[var(--pui-radius-2xl)] border-transparent bg-input/50 text-sm',
    focus: 'border-ring ring-3 ring-ring/30',
  },
  'new-york-v4': {
    base: 'h-9 px-3 rounded-md border-input bg-background text-sm shadow-xs',
    focus: 'border-ring ring-3 ring-ring/50',
  },
} as const;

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
  name: 'shadcn-autocomplete-trigger',
  setup(def) {
    const motion = def.meta.preference('preference.reducedMotion');
    const { disabled, focusVisible, pressed, hovered } = asAutocompleteTrigger();
    const style = setupShadcnStyleSelection04(def, 'rhea');

    const props = def.props.define({
      size: { default: 'default', type: 'enum', empty: 'fallback', options: ['default', 'icon'] },
    });

    def.rule({
      when: () => true,
      style: tw(
        'inline-flex shrink-0 items-center justify-center gap-1.5 border text-foreground font-medium whitespace-nowrap select-none cursor-pointer outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(motion) === 'no-preference',
      style: tw('transition-colors'),
    });
    def.rule({
      when: (read) => read.get(motion) !== 'no-preference',
      style: tw('transition-none'),
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const id = SHADCN_STYLE_IDS[i]!;
      def.rule({
        when: (read) => read.get(style) === id,
        style: tw(TRIGGER_PROFILES[id].base),
      });
      def.rule({
        when: (read) => read.get(style) === id && read.get(focusVisible),
        style: tw(TRIGGER_PROFILES[id].focus),
      });
    }
    def.rule({
      when: (read) => read.get(props.size) === 'icon',
      style: tw('w-8 px-0'),
    });
    def.rule({
      when: (read) => read.get(hovered) && !read.get(disabled),
      style: tw('bg-accent text-accent-foreground'),
    });
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled),
      style: tw('bg-accent/80'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('pointer-events-none opacity-50 cursor-not-allowed'),
    });

    return (renderer) => [
      renderer.slot(),
      renderer.el(
        'span',
        {
          style: tw(
            'pointer-events-none flex size-4 shrink-0 items-center justify-center opacity-60'
          ),
        },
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
