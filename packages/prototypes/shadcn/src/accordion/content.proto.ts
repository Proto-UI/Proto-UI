import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAccordionContent } from '@proto.ui/prototypes-base/accordion';
import { setupShadcnProfilePaint04 } from '../style-scope/authoring';

export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-accordion-content',
  setup(def) {
    const { open } = asAccordionContent();
    def.rule({ when: () => true, style: tw('min-w-0 break-words overflow-x-auto') });
    setupShadcnProfilePaint04(
      def,
      [
        ['nova', 'pb-2.5 text-sm'],
        ['lyra', 'pb-2.5 text-xs'],
        ['mira', 'pb-4 px-2 text-xs leading-relaxed'],
        ['maia', 'pb-4 px-4 text-sm'],
        ['luma', 'pb-4 px-4 text-sm'],
        ['rhea', 'pb-4 px-4 text-sm'],
        ['vega', 'pb-4 text-sm'],
        ['sera', 'pb-4 text-sm'],
        ['new-york-v4', 'pb-4 text-sm'],
      ],
      'nova'
    );
    // The hidden rule of Base takes the fallback display of a Web Component away, so an open
    // panel says itself that it is a block. Base alone decides whether it is there.
    def.rule({ when: (read) => read.get(open), style: tw('block') });
    return (r) => r.slot();
  },
});
