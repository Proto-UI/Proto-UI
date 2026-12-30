import type { FormFieldProps, FormFieldExposes } from '@proto.ui/prototypes-base/form';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { ROW } from '../content-surface';
import { FIELDSET_ROWS } from '../fieldset/rows-context';
import { projectBase, useBaseVisual } from '../field/base-projection';
import { asFormField } from '@proto.ui/prototypes-base/form';

const prototype = definePrototype({
  name: 'liquid-glass-form-field',
  setup(def) {
    const inherited = asFormField();
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-col text-foreground'),
    });
    const field = inherited.getAsHookHandle?.('as-field-root');
    if (!field) throw new Error('[liquid-glass-form-field] Base FieldRoot handle required.');
    // The Base Field owner supplies invalidity; its Core state carries the invalid ink.
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(field.stateHandles!.invalid).eq(true),
        intent: (i) => i.feedback.style.use(tw('text-destructive-ink')),
      });
    });
    const row = def.context.consumeOptional(FIELDSET_ROWS);
    def.rule({
      when: (read) => read.get(row).kind === 'none',
      style: tw('gap-2'),
    });
    def.rule({
      when: (read) => read.get(row).kind === 'some',
      style: tw(ROW),
    });
    return (r) => r.slot();
  },
});

export default projectBase<FormFieldProps, FormFieldExposes>(prototype, asFormField.modules);
