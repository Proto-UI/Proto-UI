import { definePrototype, tw } from '@proto.ui/core';
import { asTransition } from '@proto.ui/prototypes-base/transition';
import {
  asAccordionContent,
  type AccordionContentProps,
  type AccordionContentExposes,
} from '@proto.ui/prototypes-base/accordion';
export default definePrototype<AccordionContentProps, AccordionContentExposes>({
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
  name: 'brutalist-accordion-content',
  setup(def) {
    const transition = asTransition();
    const inherited = asAccordionContent();
    inherited.bindPresence(transition);
    transition.configure({
      enterDuration: 200,
      leaveDuration: 150,
      interrupt: 'reverse',
      completion: { kind: 'presentation', timeoutMs: 300 },
    });
    def.feedback.style.presence({
      owner: transition.presentationOwner,
      closed: { blockSize: 0 },
      entered: { blockSize: 'intrinsic' },
      easing: [0.2, 0, 0, 1],
    });
    def.feedback.style.use(
      tw('block min-w-0 bg-secondary-background text-foreground font-sans font-medium')
    );
    return (renderer) =>
      renderer.el(
        'div',
        {
          style: tw(
            'border-t-2 border-border p-4 text-sm leading-relaxed break-words overflow-x-auto'
          ),
        },
        renderer.slot()
      );
  },
});
