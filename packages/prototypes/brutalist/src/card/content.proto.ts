import { definePrototype } from '@proto.ui/core/authoring';
import { brutalistCardHorizontalPadding, setupBrutalistCardPartVisual } from './visual';

// P-BRUTALIST-CARD-CONTENT-VISUAL: child content and composed controls retain their own semantics.
export const BrutalistCardContent = definePrototype({
  name: 'brutalist-card-content',
  setup(def) {
    brutalistCardHorizontalPadding(def, setupBrutalistCardPartVisual(def));
    return (renderer) => renderer.el('div', {}, [renderer.slot()]);
  },
});

export default BrutalistCardContent;
