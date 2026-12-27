import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asHoverCardTrigger } from '@proto.ui/prototypes-base/hover-card/trigger/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const TRIGGER_BASE_TOKENS =
  'inline-flex cursor-pointer items-center rounded-sm text-sm font-medium underline-offset-4 outline-none';

const hoverCardTrigger = definePrototype({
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
  name: 'shadcn-hover-card-trigger',
  setup(def) {
    // P-SHADCN-HOVER-CARD-TRIGGER-BASE-INHERITANCE,
    // P-SHADCN-HOVER-CARD-TRIGGER-CURRENT-BASE-DEVIATIONS
    const hoverCard = asHoverCardTrigger();
    const { disabled, hovered, focusVisible } = hoverCard;
    setupShadcnStyleSelection04(def, 'new-york-v4');

    // P-SHADCN-HOVER-CARD-TRIGGER-CURRENT-VISUAL-SURFACE
    // Provide consistent link-like hover, focus-visible, and disabled feedback
    // across all Shadcn style profiles while keeping preview-only intent.
    def.rule({ when: () => true, style: tw(TRIGGER_BASE_TOKENS) });

    // P-SHADCN-HOVER-CARD-TRIGGER-STATE-DRIVEN-STYLES
    def.rule({
      when: (read) => read.get(hovered) && !read.get(disabled),
      style: tw('underline'),
    });

    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('ring-2 ring-ring ring-offset-2 ring-offset-background'),
    });

    def.rule({
      when: (read) => read.get(disabled),
      style: tw('pointer-events-none opacity-50'),
    });
    return (r) => r.slot();
  },
});

/** P-SHADCN-HOVER-CARD-TRIGGER-DIRECT-ENTRY; parity is bounded by P-SHADCN-HOVER-CARD-TRIGGER-COMPATIBILITY-SUBSET. */

export default hoverCardTrigger;
