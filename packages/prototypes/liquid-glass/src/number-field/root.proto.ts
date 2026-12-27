import type {
  NumberFieldRootProps,
  NumberFieldRootExposes,
} from '@proto.ui/prototypes-base/number-field';
import { definePrototype, tw } from '@proto.ui/core';
import { fieldsetRow } from '../field-paint';
import { asNumberFieldRoot } from '@proto.ui/prototypes-base/number-field';
export default definePrototype<NumberFieldRootProps, NumberFieldRootExposes>({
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
  name: 'liquid-glass-number-field-root',
  modules: asNumberFieldRoot.modules,
  setup(def) {
    const inherited = asNumberFieldRoot();
    def.feedback.style.use(tw('flex w-full min-w-0 items-center font-sans text-foreground'));
    const row = fieldsetRow(def);
    def.rule({
      when: (w) => w.state(row).eq(true),
      intent: (i) => i.feedback.style.use(tw('w-auto flex-1')),
    });
    return inherited.render;
  },
});
