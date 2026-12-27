import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asRadioGroupIndicator } from '@proto.ui/prototypes-base/radio-group/indicator/proto';

// Passive indicator: a dot of 6 in the circle of 16 when the Item is checked.
// No value, focus, event, input or material owner.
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
  name: 'liquid-glass-radio-group-indicator',
  setup(def) {
    const { checked } = asRadioGroupIndicator();
    // currentColor inherits the Item's state-owned foreground (primary-foreground
    // while filled), so the dot stays readable in every governed state pair.
    def.rule({
      when: () => true,
      style: tw('flex size-1.5 shrink-0 items-center justify-center'),
    });
    def.rule({ when: (read) => !read.get(checked), style: tw('opacity-0') });
    def.rule({ when: (read) => read.get(checked), style: tw('opacity-100') });

    // The Item already carries the radio role and its checked state, so the dot stays hidden.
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
