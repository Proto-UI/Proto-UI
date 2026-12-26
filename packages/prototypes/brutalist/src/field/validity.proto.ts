import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldValidity } from '@proto.ui/prototypes-base/field/validity/proto';

const fieldValidity = definePrototype({
  name: 'brutalist-field-validity',
  setup(def) {
    asFieldValidity();
    def.rule({
      when: () => true,
      style: tw('block font-sans text-sm font-medium text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export default fieldValidity;
