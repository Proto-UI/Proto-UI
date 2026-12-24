import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asRadioGroupIndicator } from '@proto.ui/prototypes-base/radio-group/indicator/proto';

// Passive indicator: paints the Item-published checked fact as a concentric
// 8px dot inside the 20px circular Item control (~40% Apple HIG ratio).
// No value, focus, event, input or material owner.
const radioGroupIndicator = definePrototype({
  name: 'liquid-glass-radio-group-indicator',
  setup(def) {
    const { checked } = asRadioGroupIndicator();
    // currentColor inherits the Item's state-owned foreground (primary-foreground
    // while filled), so the dot stays readable in every governed state pair.
    def.rule({
      when: () => true,
      style: tw('flex size-2 shrink-0 items-center justify-center'),
    });
    def.rule({ when: (read) => !read.get(checked), style: tw('opacity-0') });
    def.rule({ when: (read) => read.get(checked), style: tw('opacity-100') });

    // The Item already carries the radio role and its checked state, so the dot stays hidden.
    return (r) =>
      r.el('div', {}, [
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
      ]);
  },
});

export default radioGroupIndicator;
