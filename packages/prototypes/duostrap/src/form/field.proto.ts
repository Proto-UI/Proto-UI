import type { FormFieldProps, FormFieldExposes } from '@proto.ui/prototypes-base/form';
import { definePrototype, tw } from '@proto.ui/core';
import { asFormField } from '@proto.ui/prototypes-base/form';

export default definePrototype<FormFieldProps, FormFieldExposes>({
  name: 'duostrap-form-field',
  modules: asFormField.modules,
  setup(def) {
    const inherited = asFormField();
    def.feedback.style.use(
      tw('block min-w-0 mb-[10px] text-foreground text-[14px] leading-[20px]')
    );
    def.rule({
      when: (w) => w.state(inherited.stateHandles!.invalid).eq(true),
      intent: (i) => i.feedback.style.use(tw('text-destructive')),
    });
    return inherited.render;
  },
});
