import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldLabel } from '@proto.ui/prototypes-base/field/label/proto';
import { FIELDSET_ROWS } from '../fieldset/rows-context';
import { TYPE_BODY } from '../type-scale';
const fieldLabel = definePrototype({
  name: 'liquid-glass-field-label',
  setup(def) {
    const { disabled } = asFieldLabel();
    def.rule({
      when: () => true,
      style: tw(`block px-1 ${TYPE_BODY} font-normal select-none break-words`),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-50 cursor-not-allowed'),
    });
    const row = def.context.consumeOptional(FIELDSET_ROWS);
    def.rule({
      when: (read) => read.get(row).kind === 'some',
      style: tw('px-0 mr-4'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export default fieldLabel;
