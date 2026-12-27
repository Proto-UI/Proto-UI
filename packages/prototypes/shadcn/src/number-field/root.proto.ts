import type { NumberFieldRootExposes } from '@proto.ui/prototypes-base/number-field';
import { definePrototype, tw } from '@proto.ui/core';
import { asNumberFieldRoot } from '@proto.ui/prototypes-base/number-field';
import { setupShadcnStyleScope } from '../style-scope';
import type { ShadcnNumberFieldRootProps } from './types';
export default definePrototype<ShadcnNumberFieldRootProps, NumberFieldRootExposes>({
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
  name: 'shadcn-number-field-root',
  modules: asNumberFieldRoot.modules,
  setup(def) {
    const inherited = asNumberFieldRoot();
    // Proto composition layout has no claimed upstream NumberField equivalent.
    setupShadcnStyleScope(def);
    def.feedback.style.use(tw('flex w-full min-w-0 items-center gap-2 text-foreground'));
    return inherited.render;
  },
});
