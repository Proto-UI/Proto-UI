import type { FormFieldProps, FormFieldExposes } from '@proto.ui/prototypes-base/form';
import { definePrototype, tw } from '@proto.ui/core';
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
  name: 'brutalist-form-field',
  modules: asFormField.modules,
  setup(def) {
    const inherited = asFormField();
    def.feedback.style.use(tw('flex w-full min-w-0 flex-col gap-2 font-sans font-medium'));
    const field = inherited.getAsHookHandle?.('as-field-root');
    if (!field) throw new Error('[form-field] Base FieldRoot handle required.');
    // The existing Field owner supplies invalidity; the composed Label inherits its ink.
    def.rule({
      when: (w) => w.state(field.stateHandles!.invalid).eq(true),
      intent: (i) => i.feedback.style.use(tw('text-destructive-ink')),
    });
    return inherited.render;
  },
});
