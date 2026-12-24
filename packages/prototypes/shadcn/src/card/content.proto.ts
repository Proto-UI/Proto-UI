import { definePrototype } from '@proto.ui/core/authoring';
import { setupCardPartVisual04, cardHorizontalPadding04 } from './authoring';

export const ShadcnCardContent = definePrototype({
  name: 'shadcn-card-content',
  setup(def) {
    cardHorizontalPadding04(def, setupCardPartVisual04(def));
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default ShadcnCardContent;
