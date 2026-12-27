import { definePrototype, tw } from '@proto.ui/core/authoring';
import { DIALOG_FAMILY } from '@proto.ui/prototypes-base/dialog/authoring';

/** Passive Bootstrap modal-header wrapper; title content remains authored. */
const dialogHeader = definePrototype({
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
  name: 'duostrap-dialog-header',
  setup(def) {
    def.anatomy.claim(DIALOG_FAMILY, { role: 'header' });
    def.rule({
      when: () => true,
      style: tw('block min-w-0 pr-[48px] border-b border-border pl-[15px] py-[9px]'),
    });
    return (r) => r.slot();
  },
});

export default dialogHeader;
