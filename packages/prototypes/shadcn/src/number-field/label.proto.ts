import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asNumberFieldLabel } from '@proto.ui/prototypes-base/number-field/label/proto';
import { setupFieldLabelVisual } from '../field/visual';

export default definePrototype({
  name: 'shadcn-number-field-label',
  setup(def) {
    asNumberFieldLabel();
    setupFieldLabelVisual(def);
    def.rule({ when: () => true, style: tw('w-full basis-full') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
