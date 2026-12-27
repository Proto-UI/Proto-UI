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
  name: 'brutalist-toast-description',
  setup(def) {
    asToastDescription();
    def.rule({
      when: () => true,
      style: tw('font-sans font-medium text-sm leading-5 text-current opacity-80'),
    });
    return (r) => r.slot();
  },
});

export default toastDescription;
