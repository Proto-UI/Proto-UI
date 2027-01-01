import type { Prototype } from '@proto.ui/core/authoring';
import type { FormFieldProps, FormFieldExposes } from '@proto.ui/prototypes-base/form';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { ROW } from '../content-surface';
import { FIELDSET_ROWS } from '../fieldset/rows-context';
import { asFormField } from '@proto.ui/prototypes-base/form/field/proto';

const prototype = definePrototype({
  name: 'liquid-glass-form-field',
  setup(def) {
    const { invalid } = asFormField();
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-col text-foreground'),
    });
    def.rule({ when: (r) => r.get(invalid), style: tw('text-destructive-ink') });
    const row = def.context.consumeOptional(FIELDSET_ROWS);
    def.rule({
      when: (read) => read.get(row).kind === 'none',
      style: tw('gap-2'),
    });
    def.rule({
      when: (read) => read.get(row).kind === 'some',
      style: tw(ROW),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default prototype as Prototype<FormFieldProps, FormFieldExposes>;
