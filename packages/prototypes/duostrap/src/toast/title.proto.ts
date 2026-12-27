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
  name: 'duostrap-toast-title',
  setup(def) {
    asToastTitle();
    // .alert h4 retains the alert ink and zero margin.
    def.rule({
      when: () => true,
      style: tw('block m-0 text-[17.5px] leading-[20px] font-bold text-inherit'),
    });
    return (r) => r.slot();
  },
});

export default toastTitle;
