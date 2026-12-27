import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToastDescription } from '@proto.ui/prototypes-base/toast/description/proto';

const toastDescription = definePrototype({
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
  name: 'duostrap-toast-description',
  setup(def) {
    asToastDescription();
    def.rule({ when: () => true, style: tw('block mt-1 text-[14px] leading-[20px] text-inherit') });
    return (r) => r.slot();
  },
});

export default toastDescription;
