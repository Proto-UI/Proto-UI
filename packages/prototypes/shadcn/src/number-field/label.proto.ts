import type { NumberFieldLabelExposes } from '@proto.ui/prototypes-base/number-field';
import { definePrototype, tw } from '@proto.ui/core';
import { asNumberFieldLabel } from '@proto.ui/prototypes-base/number-field';
import { setupFieldTextVisual } from '../field/visual';
import type { ShadcnNumberFieldPartProps } from './types';
export default definePrototype<ShadcnNumberFieldPartProps, NumberFieldLabelExposes>({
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
  name: 'shadcn-number-field-label',
  modules: asNumberFieldLabel.modules,
  setup(def) {
    const inherited = asNumberFieldLabel();
    setupFieldTextVisual(def, 'label');
    def.feedback.style.use(tw('w-full basis-full'));
    return inherited.render;
  },
});
