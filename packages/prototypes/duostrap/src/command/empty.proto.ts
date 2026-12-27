import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCommandEmpty } from '@proto.ui/prototypes-base/command/empty/proto';
export default definePrototype({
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
  name: 'duostrap-command-empty',
  setup(def) {
    asCommandEmpty();
    def.rule({
      when: () => true,
      style: tw('px-[14px] py-[12px] text-center text-[14px] leading-[20px] text-[#999]'),
    });
    return (r) => r.slot();
  },
});
