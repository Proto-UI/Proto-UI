import type { FormFieldProps, FormFieldExposes } from '@proto.ui/prototypes-base/form';
import { definePrototype, tw } from '@proto.ui/core';
import { asFormField } from '@proto.ui/prototypes-base/form';

export default definePrototype<FormFieldProps, FormFieldExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'duostrap-form-field',
  modules: asFormField.modules,
  setup(def) {
    const inherited = asFormField();
    const field = inherited.getAsHookHandle!('as-field-root');
    if (!field?.stateHandles) throw new Error('[duostrap-form-field] Base Field facts required.');
    def.feedback.style.use(
      tw('block min-w-0 mb-[10px] text-foreground text-[14px] leading-[20px]')
    );
    def.rule({
      when: (w) => w.state(field.stateHandles!.invalid).eq(true),
      intent: (i) => i.feedback.style.use(tw('text-destructive')),
    });
    return inherited.render;
  },
});
