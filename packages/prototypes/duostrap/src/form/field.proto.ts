import { projectBase, useBaseVisual, type BaseStyleHandle } from '../field/base-projection';
import type { FormFieldProps, FormFieldExposes } from '@proto.ui/prototypes-base/form';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFormField } from '@proto.ui/prototypes-base/form';

const prototype = definePrototype({
  name: 'duostrap-form-field',
  setup(def) {
    const inherited = asFormField();
    const field = inherited.getAsHookHandle!('as-field-root');
    if (field === undefined)
      throw new Error('[duostrap-form-field] Base Field facts required.');
    const state = field.stateHandles;
    if (state === undefined)
      throw new Error('[duostrap-form-field] Base Field facts required.');
    def.rule({
      when: () => true,
      style: tw('block min-w-0 mb-[10px] text-foreground text-[14px] leading-[20px]'),
    });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(state.invalid).eq(true),
        intent: (i) =>
          i.feedback.style.use(tw('text-destructive') as unknown as BaseStyleHandle),
      });
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default projectBase<FormFieldProps, FormFieldExposes>(prototype, asFormField.modules);
