import type { FormRootProps, FormRootExposes } from '@proto.ui/prototypes-base/form';
import { definePrototype, tw } from '@proto.ui/core';
import { asFormRoot } from '@proto.ui/prototypes-base/form';

export default definePrototype<FormRootProps, FormRootExposes>({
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
  name: 'duostrap-form-root',
  modules: asFormRoot.modules,
  setup(def) {
    const inherited = asFormRoot();
    def.feedback.style.use(
      tw('block min-w-0 m-0 mb-[20px] text-foreground text-[14px] leading-[20px]')
    );
    return inherited.render;
  },
});
