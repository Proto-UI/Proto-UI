import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asRadioGroupIndicator } from '@proto.ui/prototypes-base/radio-group/indicator/proto';
import { BRUTALIST_FLAT_MOTION_TOKENS } from '../style';

// Source: neobrutalism-components radio-group.tsx@3306a802 — a Lucide Circle
// rendered `size-2 fill-current text-current`. The host-neutral SVG dot is
// passive: it is aria-hidden, never an activation or focus target, and derives
// checked purely from the containing Item through the inherited context.
const INDICATOR_SURFACE_TOKENS =
  'flex size-2 shrink-0 items-center justify-center text-current transition-none';

const radioGroupIndicator = definePrototype({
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
  name: 'brutalist-radio-group-indicator',
  setup(def) {
    const { checked } = asRadioGroupIndicator();
    def.rule({ when: () => true, style: tw(INDICATOR_SURFACE_TOKENS) });
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: (read) => read.get(reducedMotion) === 'no-preference',
      style: tw(BRUTALIST_FLAT_MOTION_TOKENS),
    });
    def.rule({ when: (read) => !read.get(checked), style: tw('opacity-0') });
    def.rule({ when: (read) => read.get(checked), style: tw('opacity-100') });

    return (r) => [
      r.slot(),
      r.svg.root(
        {
          viewBox: '0 0 24 24',
          'aria-hidden': 'true',
          width: '100%',
          height: '100%',
          fill: 'currentColor',
          stroke: 'none',
        },
        [r.svg.circle({ cx: 12, cy: 12, r: 12 })]
      ),
    ];
  },
});

export default radioGroupIndicator;
