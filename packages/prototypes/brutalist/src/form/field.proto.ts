import { projectBase, useBaseVisual } from '../field/base-projection';
import type { FormFieldProps, FormFieldExposes } from '@proto.ui/prototypes-base/form';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFormField } from '@proto.ui/prototypes-base/form';

const prototype = definePrototype({
  name: 'brutalist-form-field',
  setup(def) {
    const inherited = asFormField();
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-col gap-2 font-sans font-medium'),
    });
    const field = inherited.getAsHookHandle?.('as-field-root');
    if (!field) throw new Error('[form-field] Base FieldRoot handle required.');
    // The existing Field owner supplies invalidity; the composed Label inherits its ink.
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(field.stateHandles!.invalid).eq(true),
        intent: (i) => i.feedback.style.use(tw('text-destructive-ink')),
      });
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default projectBase<FormFieldProps, FormFieldExposes>(prototype, asFormField.modules);
