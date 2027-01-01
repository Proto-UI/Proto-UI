import type { FormFieldProps, FormFieldExposes } from '@proto.ui/prototypes-base/form';
import { definePrototype, tw } from '@proto.ui/core';
import { ROW } from '../content-surface';
import { fieldsetRow } from '../field-paint';
import { asFormField } from '@proto.ui/prototypes-base/form';

export default definePrototype<FormFieldProps, FormFieldExposes>({
  name: 'liquid-glass-form-field',
  modules: asFormField.modules,
  setup(def) {
    const inherited = asFormField();
    def.feedback.style.use(tw('flex w-full min-w-0 flex-col text-foreground'));
    def.rule({
      when: (w) => w.state(inherited.stateHandles!.invalid).eq(true),
      intent: (i) => i.feedback.style.use(tw('text-destructive-ink')),
    });
    const row = fieldsetRow(def);
    def.rule({
      when: (w) => w.state(row).eq(false),
      intent: (i) => i.feedback.style.use(tw('gap-2')),
    });
    def.rule({
      when: (w) => w.state(row).eq(true),
      intent: (i) => i.feedback.style.use(tw(ROW)),
    });
    return inherited.render;
  },
});
