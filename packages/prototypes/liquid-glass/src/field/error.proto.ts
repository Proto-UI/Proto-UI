import { definePrototype, tw } from '@proto.ui/core/authoring';
import { FIELDSET_ROWS } from '../fieldset/rows-context';
import { TYPE_FOOTNOTE } from '../type-scale';
import { asFieldError } from '@proto.ui/prototypes-base/field/error/proto';

const fieldError = definePrototype({
  name: 'liquid-glass-field-error',
  setup(def) {
    const { message } = asFieldError();
    def.rule({
      when: () => true,
      style: tw(`block px-1 ${TYPE_FOOTNOTE} font-medium text-destructive-ink break-words`),
    });
    const row = def.context.consumeOptional(FIELDSET_ROWS);
    def.rule({
      when: (read) => read.get(row).kind === 'some',
      style: tw('col-span-full px-0 pb-3'),
    });
    return (r) => r.el('div', {}, [r.get(message)]);
  },
});
export default fieldError;
