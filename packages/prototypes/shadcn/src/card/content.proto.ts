import { definePrototype } from '@proto.ui/core/authoring';
import { setupCardPartVisual04, cardHorizontalPadding04 } from './authoring';

export const ShadcnCardContent = definePrototype({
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
  name: 'shadcn-card-content',
  setup(def) {
    cardHorizontalPadding04(def, setupCardPartVisual04(def));
    return (r) => r.slot();
  },
});

export default ShadcnCardContent;
