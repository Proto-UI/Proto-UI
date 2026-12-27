import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToastTitle } from '@proto.ui/prototypes-base/toast/title/proto';

const toastTitle = definePrototype({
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
  name: 'liquid-glass-toast-title',
  setup(def) {
    asToastTitle();
    def.rule({
      when: () => true,
      style: tw('font-heading font-semibold text-sm leading-5 tracking-tight text-current'),
    });
    return (r) => r.slot();
  },
});

export default toastTitle;
