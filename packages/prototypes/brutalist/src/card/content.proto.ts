import { definePrototype } from '@proto.ui/core/authoring';
import { brutalistCardHorizontalPadding, setupBrutalistCardPartVisual } from './visual';

// P-BRUTALIST-CARD-CONTENT-VISUAL: child content and composed controls retain their own semantics.
export const BrutalistCardContent = definePrototype({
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
  name: 'brutalist-card-content',
  setup(def) {
    brutalistCardHorizontalPadding(def, setupBrutalistCardPartVisual(def));
    return (renderer) => renderer.slot();
  },
});

export default BrutalistCardContent;
