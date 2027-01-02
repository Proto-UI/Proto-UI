import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asNumberFieldLabel } from '@proto.ui/prototypes-base/number-field/label/proto';

const prototype = definePrototype({
  name: 'liquid-glass-number-field-label',
  setup(def) {
    asNumberFieldLabel();
    def.rule({
      when: () => true,
      style: tw('me-2 block w-full font-sans text-sm font-medium text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default prototype;
