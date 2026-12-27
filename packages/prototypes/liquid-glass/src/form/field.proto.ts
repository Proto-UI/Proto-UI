import type { FormFieldProps, FormFieldExposes } from '@proto.ui/prototypes-base/form';
import { definePrototype, tw } from '@proto.ui/core';
import { ROW } from '../content-surface';
import { fieldsetRow } from '../field-paint';
import { asFormField } from '@proto.ui/prototypes-base/form';

export default definePrototype<FormFieldProps, FormFieldExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'liquid-glass-form-field',
  modules: asFormField.modules,
  setup(def) {
    const inherited = asFormField();
    const field = inherited.getAsHookHandle?.('as-field-root');
    if (!field) throw new Error('[liquid-glass-form-field] Base FieldRoot handle required.');
    def.feedback.style.use(tw('flex w-full min-w-0 flex-col text-foreground'));
    def.rule({
      when: (w) => w.state(field.stateHandles!.invalid).eq(true),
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
